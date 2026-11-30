"""회원가입 이메일 인증번호 테스트 (POST /auth/email-code, /auth/email-verify, 설계 결정)
6자리·10분 유효·60초 뒤 다시 받기·5번 틀리면 취소·인증한 이메일만 가입·가입하면 기록 삭제
"""
from datetime import timedelta

from app.core import config
from app.core.db import SessionLocal
from app.models import EmailCode, now_utc
from app.services import auth_service

SIGNUP = {"id": "mailuser", "pw": "safe1234", "name": "김안심", "email": "mail@example.com"}


def send(client, email="mail@example.com"):
    return client.post("/auth/email-code", json={"email": email})


def verify(client, code, email="mail@example.com"):
    return client.post("/auth/email-verify", json={"email": email, "code": code})


def shift(email, **delta):
    """기록의 시각을 과거로 옮김 (시간이 지난 상황 만들기)"""
    with SessionLocal() as db:
        row = db.get(EmailCode, email)
        for k, v in delta.items():
            setattr(row, k, getattr(row, k) - v)
        db.commit()


def test_인증하지_않으면_가입_불가(client):
    r = client.post("/auth/signup", json=SIGNUP)
    assert r.status_code == 403 and r.json()["code"] == "EMAIL_NOT_VERIFIED"


def test_번호_받고_확인하면_가입되고_기록은_지움(client):
    r = send(client)
    assert r.status_code == 202
    d = r.json()
    assert len(d["devCode"]) == 6 and d["devCode"].isdigit() and d["expiresIn"] == 600 and d["resendIn"] == 60
    assert verify(client, d["devCode"]).json() == {"verified": True}
    assert client.post("/auth/signup", json=SIGNUP).status_code == 201
    with SessionLocal() as db:
        assert db.get(EmailCode, "mail@example.com") is None
        assert db.get(EmailCode, "mail@example.com") is None
    # 가입된 이메일로는 번호를 받을 수 없음
    r = send(client)
    assert r.status_code == 409 and r.json()["code"] == "EMAIL_DUPLICATED"


def test_DB에는_번호_원문을_저장하지_않음(client):
    code = send(client).json()["devCode"]
    with SessionLocal() as db:
        row = db.get(EmailCode, "mail@example.com")
        assert code not in row.code_hash and len(row.code_hash) == 64


def test_60초_안에는_다시_받기_불가(client):
    send(client)
    r = send(client)
    assert r.status_code == 429 and r.json()["code"] == "TOO_MANY_REQUESTS" and r.json()["retryAfter"] > 0
    shift("mail@example.com", sent_at=timedelta(seconds=61))
    assert send(client).status_code == 202


def test_틀리면_남은_횟수_5번_틀리면_취소(client):
    code = send(client).json()["devCode"]
    wrong = "000000" if code != "000000" else "111111"
    for left in (4, 3, 2, 1):
        r = verify(client, wrong)
        assert r.status_code == 422 and r.json()["code"] == "CODE_MISMATCH" and f"남은 횟수 {left}번" in r.json()["message"]
    r = verify(client, wrong)
    assert r.status_code == 422 and r.json()["code"] == "CODE_EXPIRED"
    assert verify(client, code).json()["code"] == "CODE_EXPIRED"  # 맞는 번호도 이제 못 씀


def test_10분_지나면_만료(client):
    code = send(client).json()["devCode"]
    shift("mail@example.com", expires_at=timedelta(minutes=11))
    r = verify(client, code)
    assert r.status_code == 422 and r.json()["code"] == "CODE_EXPIRED"


def test_인증하고_30분_지나면_다시_인증(client):
    verify(client, send(client).json()["devCode"])
    shift("mail@example.com", verified_at=timedelta(minutes=31))
    assert client.post("/auth/signup", json=SIGNUP).json()["code"] == "EMAIL_NOT_VERIFIED"


def test_다른_이메일로_인증하면_가입_불가(client):
    verify(client, send(client, "other@example.com").json()["devCode"], "other@example.com")
    assert client.post("/auth/signup", json=SIGNUP).json()["code"] == "EMAIL_NOT_VERIFIED"


def test_메일이_안_가면_503_번호도_남기지_않음(client, monkeypatch):
    monkeypatch.setattr(auth_service, "mail_ready", lambda: True)
    monkeypatch.setattr(auth_service, "send_mail", lambda *a: False)
    r = send(client)
    assert r.status_code == 503 and r.json()["code"] == "MAIL_FAILED" and "devCode" not in r.text
    with SessionLocal() as db:
        assert db.get(EmailCode, "mail@example.com") is None


def test_메일_설정도_개발용_설정도_없으면_503(client, monkeypatch):
    monkeypatch.setattr(config, "EMAIL_CODE_DEV", False)
    r = send(client)
    assert r.status_code == 503 and "devCode" not in r.text


def test_메일이_가면_번호는_응답에_없음(client, monkeypatch):
    sent = []
    monkeypatch.setattr(auth_service, "mail_ready", lambda: True)
    monkeypatch.setattr(auth_service, "send_mail", lambda to, subject, body: sent.append(body) or True)
    r = send(client)
    assert r.status_code == 202 and "devCode" not in r.json()
    assert len(sent) == 1 and "인증번호:" in sent[0]


def test_정리_작업이_못_쓰는_번호를_지움(client):
    from app.services.sos_service import purge_old
    send(client)
    shift("mail@example.com", expires_at=timedelta(hours=2))
    with SessionLocal() as db:
        assert purge_old(db, now_utc())["email_codes"] == 1
        db.commit()
