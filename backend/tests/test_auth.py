"""인증·동의 테스트 (FR-01, FR-02, SR-02, 구현설계서 3.8.5)"""
from datetime import timedelta

from sqlalchemy import select

from app.core.db import SessionLocal
from app.models import AuthSession, User, now_utc
from app.core.security import hash_token

from .conftest import join, login_cookie, verify_email

SIGNUP = {"id": "demo", "pw": "safe1234", "name": "김안심", "email": "demo@example.com"}


def test_가입과_로그인_쿠키(client):
    assert client.get("/auth/check-id", params={"id": "demo"}).json() == {"available": True}
    verify_email(client, SIGNUP["email"])
    assert client.post("/auth/signup", json=SIGNUP).status_code == 201
    r = client.get("/auth/check-id", params={"id": "demo"})
    assert r.status_code == 409 and r.json()["code"] == "ID_DUPLICATED"

    r = client.post("/auth/login", json={"id": "demo", "pw": "safe1234"})
    assert r.status_code == 200
    assert r.json() == {"user": {"id": "demo", "name": "김안심", "locationConsent": None, "email": "demo@example.com",
                                 "nickname": None, "avatar": None}}  # 토큰은 본문에 없음
    cookie = r.headers["set-cookie"].lower()
    for attr in ("session=", "httponly", "secure", "samesite=none", "path=/", "max-age=604800"):
        assert attr in cookie  # HttpOnly; Secure; SameSite=None; 7일
    # 쿠키 보관함에 남은 쿠키로 바로 내 정보 조회
    assert client.get("/users/me").json()["id"] == "demo"
    assert "safe1234" not in r.text


def test_세션은_해시로만_저장(client):
    h = join(client)
    token = h["Cookie"].split("=", 1)[1]
    with SessionLocal() as db:
        sess = db.scalars(select(AuthSession)).all()
        u = db.get(User, "demo")
    assert len(sess) == 1 and sess[0].id == hash_token(token) and sess[0].id != token
    assert u.pw_hash != "safe1234" and u.pw_hash.startswith("$2")  # bcrypt 해시


def test_로그아웃하면_바로_무효(client):
    h = join(client)
    assert client.get("/users/me", headers=h).status_code == 200
    r = client.post("/auth/logout", headers=h)
    assert r.status_code == 204 and "session=" in r.headers["set-cookie"]  # 쿠키 삭제
    r = client.get("/users/me", headers=h)
    assert r.status_code == 401 and r.json()["code"] == "UNAUTHORIZED"
    assert client.post("/auth/logout").status_code == 204  # 쿠키가 없어도 204


def test_만료된_세션(client):
    h = join(client)
    with SessionLocal() as db:
        s = db.scalars(select(AuthSession)).one()
        s.expires_at = now_utc() - timedelta(minutes=1)
        db.commit()
    r = client.get("/users/me", headers=h)
    assert r.status_code == 401 and r.json()["code"] == "UNAUTHORIZED"
    with SessionLocal() as db:
        assert db.scalars(select(AuthSession)).all() == []  # 만료된 행은 지움


def test_쿠키_없음_가짜(client):
    assert client.get("/users/me").json()["code"] == "UNAUTHORIZED"
    assert client.get("/users/me", headers={"Cookie": "session=not-a-real-token"}).status_code == 401


def test_중복_아이디_이메일_예약어(client):
    join(client, email="demo@example.com")
    r = client.post("/auth/signup", json={**SIGNUP, "email": "other@example.com"})
    assert r.status_code == 409 and r.json()["code"] == "ID_DUPLICATED"
    r = client.post("/auth/signup", json={**SIGNUP, "id": "other", "email": "DEMO@example.com"})
    assert r.status_code == 409 and r.json()["code"] == "EMAIL_DUPLICATED"  # 대소문자만 달라도 같은 주소
    assert client.get("/auth/check-id", params={"id": "admin"}).status_code == 409


def test_입력값_검사(client):
    r = client.get("/auth/check-id", params={"id": "AB"})
    assert r.status_code == 422 and r.json()["code"] == "INVALID_INPUT"
    r = client.post("/auth/signup", json={**SIGNUP, "pw": "short"})
    assert r.status_code == 422 and r.json()["message"] == "비밀번호는 8자 이상, 영문과 숫자를 넣어 주세요"
    assert r.json()["detail"][0]["loc"] == ["body", "pw"]   # 앱이 해당 입력란 아래에 문구를 띄움
    assert "short" not in r.text                              # 입력값(비밀번호)을 응답에 다시 싣지 않음
    r = client.post("/auth/signup", json={**SIGNUP, "email": "not-email"})
    assert r.status_code == 422 and r.json()["message"] == "이메일 형식이 아니에요"
    assert client.post("/auth/signup", json={**SIGNUP, "id": "a" * 21}).status_code == 422  # 20자 초과
    # 긴 비밀번호(72바이트 넘음)도 가입·로그인 가능 (SHA-256 으로 줄여서 bcrypt)
    long_pw = "가" * 60 + "a1"
    verify_email(client, "l@example.com")
    assert client.post("/auth/signup", json={**SIGNUP, "id": "longpw", "email": "l@example.com", "pw": long_pw}).status_code == 201
    assert login_cookie(client, "longpw", long_pw)


def test_로그인_실패(client):
    join(client)
    for body in ({"id": "demo", "pw": "wrong1234"}, {"id": "nobody", "pw": "safe1234"}):
        r = client.post("/auth/login", json=body)
        assert r.status_code == 401
        assert r.json() == {"code": "UNAUTHORIZED", "message": "아이디 또는 비밀번호가 맞지 않아요"}


def test_위치_동의_저장(client):
    h = join(client, consent=None)
    assert client.get("/users/me", headers=h).json()["locationConsent"] is None
    assert client.put("/users/me/consents", json={"location": False}, headers=h).json()["locationConsent"] is False
    r = client.post("/auth/login", json={"id": "demo", "pw": "safe1234"})
    assert r.json()["user"]["locationConsent"] is False  # 다시 로그인해도 그대로


def test_아이디_비밀번호_찾기(client, monkeypatch):
    join(client)  # 가입(이메일 인증 포함)을 먼저 하고, 그다음 메일 보내기를 가짜로 바꿈
    sent = []
    monkeypatch.setattr("app.services.auth_service.send_mail", lambda to, subject, body: sent.append((to, subject, body)) or True)
    monkeypatch.setattr("app.services.auth_service.mail_ready", lambda: True)
    # 계정이 있든 없든 같은 응답 (202 + 같은 문구)
    a = client.post("/auth/find-id", json={"email": "demo@example.com"})
    b = client.post("/auth/find-id", json={"email": "nobody@example.com"})
    assert a.status_code == b.status_code == 202 and a.json() == b.json()
    assert len(sent) == 1 and sent[0][0] == "demo@example.com" and "demo" in sent[0][2]

    old = login_cookie(client)
    r = client.post("/auth/reset-password", json={"id": "demo", "email": "demo@example.com"})
    assert r.status_code == 202 and len(sent) == 2
    temp = sent[1][2].split("임시 비밀번호는 ")[1].split(" ")[0]
    assert client.post("/auth/login", json={"id": "demo", "pw": "safe1234"}).status_code == 401  # 예전 비밀번호 안 됨
    assert login_cookie(client, "demo", temp)                                                    # 임시 비밀번호로 로그인
    assert client.get("/users/me", headers={"Cookie": "session=" + old}).status_code == 401      # 예전 로그인은 끊김
    # 아이디·이메일이 안 맞으면 메일도, 비밀번호 변경도 없음 (응답은 같음)
    r = client.post("/auth/reset-password", json={"id": "demo", "email": "wrong@example.com"})
    assert r.status_code == 202 and len(sent) == 2


def test_메일_설정이_없으면_비밀번호를_바꾸지_않음(client):
    join(client)
    r = client.post("/auth/reset-password", json={"id": "demo", "email": "demo@example.com"})
    assert r.status_code == 202
    assert login_cookie(client)  # 메일을 못 보내니 예전 비밀번호 그대로 (계정이 잠기지 않음)
