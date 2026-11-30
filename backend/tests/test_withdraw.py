"""회원 탈퇴 테스트 (DELETE /users/me)
비밀번호 확인, SOS 진행 중 차단, 내 기록 전부 삭제, 다른 사용자 기록은 그대로 (SR-02)
"""
from sqlalchemy import func, select

from app.core.db import SessionLocal
from app.models import AuthSession, Guardian, Share, Sos, User, share_guardians

from .conftest import add_guardian, join

POS = {"lat": 35.8714, "lng": 128.6014}


def withdraw(client, headers, pw):
    # httpx 의 delete() 는 본문(json)을 받지 않아서 request() 로 보냄
    return client.request("DELETE", "/users/me", json={"pw": pw}, headers=headers)


def count(model_or_table, **where):
    """DB 에 남아 있는 줄 수 (where: 칸 이름=값)"""
    with SessionLocal() as db:
        cols = model_or_table.c if hasattr(model_or_table, "c") else model_or_table
        q = select(func.count()).select_from(model_or_table)
        for k, v in where.items():
            q = q.where(getattr(cols, k) == v)
        return db.scalar(q)


def user_pk(login_id):
    with SessionLocal() as db:
        return db.scalar(select(User.login_id).where(User.login_id == login_id))


def test_비밀번호가_틀리면_아무것도_지우지_않음(client):
    h = join(client, "aaaa1", "night2026")
    add_guardian(client, h)
    r = withdraw(client, h, "wrong-pass1")
    assert r.status_code == 403 and r.json()["code"] == "FORBIDDEN"
    assert client.get("/users/me", headers=h).status_code == 200  # 계정 그대로
    assert count(Guardian) == 1


def test_탈퇴하면_계정_보호자_공유_SOS기록이_모두_지워짐(client):
    h = join(client, "aaaa1", "night2026")
    gid = add_guardian(client, h)
    uid = "aaaa1"
    share = client.post("/shares", json={"type": "normal", "guardianIds": [gid], "pos": POS}, headers=h).json()
    sos = client.post("/sos", json={"pos": POS}, headers=h).json()
    assert client.post(f"/sos/{sos['id']}/end", headers=h).status_code == 204  # 끝난 SOS 기록 1건 남김

    r = withdraw(client, h, "night2026")
    assert r.status_code == 204 and "session=" in r.headers["set-cookie"]  # 쿠키도 지움
    assert user_pk("aaaa1") is None
    assert count(AuthSession, user_id=uid) == 0
    assert count(Guardian, user_id=uid) == 0
    assert count(Share, user_id=uid) == 0
    assert count(Sos, user_id=uid) == 0
    assert count(share_guardians) == 0
    # 보호자 링크는 더 이상 열리지 않고, 쓰던 로그인 쿠키도 못 씀
    assert client.get(f"/shares/{share['token']}").status_code in (404, 410)
    assert client.get("/users/me", headers=h).status_code == 401
    # 같은 아이디로 다시 가입할 수 있음
    assert client.get("/auth/check-id", params={"id": "aaaa1"}).json()["available"] is True


def test_SOS가_진행_중이면_탈퇴를_막고_종료하면_탈퇴됨(client):
    h = join(client, "aaaa1", "night2026")
    add_guardian(client, h)
    sos = client.post("/sos", json={"pos": POS}, headers=h).json()
    r = withdraw(client, h, "night2026")
    assert r.status_code == 409 and r.json()["code"] == "SOS_ACTIVE"
    assert r.json()["sosId"] == sos["id"]          # 앱이 바로 상황 종료를 부를 수 있게 알려 줌
    assert user_pk("aaaa1") is not None             # 아직 안 지워짐
    assert client.post(f"/sos/{r.json()['sosId']}/end", headers=h).status_code == 204
    assert withdraw(client, h, "night2026").status_code == 204


def test_다른_사용자의_기록은_그대로(client):
    mine = join(client, "aaaa1", "night2026")
    other = join(client, "bbbb2", "night2026")
    add_guardian(client, mine)
    other_gid = add_guardian(client, other, name="엄마", phone="010-2222-3333")
    other_share = client.post("/shares", json={"type": "normal", "guardianIds": [other_gid], "pos": POS}, headers=other).json()

    assert withdraw(client, mine, "night2026").status_code == 204
    assert client.get("/users/me", headers=other).status_code == 200
    assert [g["name"] for g in client.get("/guardians", headers=other).json()] == ["엄마"]
    assert client.get(f"/shares/{other_share['token']}").json()["status"] == "active"


def test_로그인_없이는_탈퇴할_수_없음(client):
    r = client.request("DELETE", "/users/me", json={"pw": "night2026"})
    assert r.status_code == 401
