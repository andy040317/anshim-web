"""내 정보·저장한 장소 테스트 (UI 개선 4번, 설계 결정)
닉네임·프로필 사진·이메일 변경, 위치공유·SOS 기록 보기·삭제, 집 1곳 + 즐겨찾기 30곳, 탈퇴하면 함께 삭제"""
import base64

from .conftest import add_guardian, join, verify_email

JPEG = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 2000).decode()
POS = {"lat": 35.8714, "lng": 128.6014}


def test_닉네임과_실명(client):
    h = join(client)
    r = client.patch("/users/me", json={"nickname": "현도"}, headers=h)
    assert r.status_code == 200 and r.json()["nickname"] == "현도" and r.json()["name"] == "김안심"  # 실명은 그대로
    assert client.get("/users/me", headers=h).json()["nickname"] == "현도"
    assert client.patch("/users/me", json={"nickname": ""}, headers=h).json()["nickname"] is None  # 빈 글자 = 지움
    assert client.patch("/users/me", json={"name": "  "}, headers=h).status_code == 422
    assert client.patch("/users/me", json={"name": "김민수"}, headers=h).json()["name"] == "김민수"


def test_이메일_바꾸기는_새_주소_인증_후(client):
    h = join(client)
    join(client, "other1")
    r = client.patch("/users/me", json={"email": "new@example.com"}, headers=h)
    assert r.status_code == 403 and r.json()["code"] == "EMAIL_NOT_VERIFIED"
    assert client.patch("/users/me", json={"email": "other1@example.com"}, headers=h).status_code == 409  # 남의 주소
    verify_email(client, "new@example.com")
    r = client.patch("/users/me", json={"email": "New@Example.com"}, headers=h)  # 대소문자는 소문자로
    assert r.status_code == 200 and r.json()["email"] == "new@example.com"


def test_프로필_사진_저장과_삭제(client):
    h = join(client)
    r = client.put("/users/me/avatar", json={"image": JPEG}, headers=h)
    assert r.status_code == 200 and r.json()["avatar"] == JPEG
    assert client.get("/users/me", headers=h).json()["avatar"] == JPEG
    # 그림이 아닌 것·형식이 다른 것·너무 큰 것은 거절
    fake = "data:image/jpeg;base64," + base64.b64encode(b"not an image").decode()
    assert client.put("/users/me/avatar", json={"image": fake}, headers=h).status_code == 422
    assert client.put("/users/me/avatar", json={"image": "data:text/html;base64,PGI+"}, headers=h).status_code == 422
    big = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * 310_000).decode()
    assert client.put("/users/me/avatar", json={"image": big}, headers=h).status_code == 422
    assert client.delete("/users/me/avatar", headers=h).json()["avatar"] is None


def test_위치공유_SOS_기록_보기와_삭제(client):
    h = join(client)
    gid = add_guardian(client, h)
    share = client.post("/shares", json={"type": "normal", "guardianIds": [gid], "pos": POS}, headers=h).json()
    client.delete(f"/shares/{share['id']}?reason=arrived", headers=h)
    sos = client.post("/sos", json={"pos": POS}, headers=h).json()        # 진행 중
    rec = client.get("/users/me/records", headers=h).json()
    assert [s["status"] for s in rec["shares"]][-1] == "ended" and rec["shares"][-1]["guardianCount"] == 1
    assert rec["sos"][0]["endedAt"] is None
    # 지우기: 끝난 것만 (진행 중인 SOS 와 그 긴급 공유는 남음)
    assert client.delete("/users/me/records", headers=h).json() == {"shares": 1, "sos": 0}
    rec = client.get("/users/me/records", headers=h).json()
    assert len(rec["sos"]) == 1 and all(s["status"] == "active" for s in rec["shares"])
    client.post(f"/sos/{sos['id']}/end", headers=h)
    assert client.delete("/users/me/records", headers=h).json() == {"shares": 1, "sos": 1}
    assert client.get("/users/me/records", headers=h).json() == {"shares": [], "sos": []}


def test_집은_하나만_즐겨찾기는_30곳까지(client):
    h = join(client)
    home = client.post("/favorites", json={"kind": "home", "name": "집", "addr": "대구 중구", **POS}, headers=h)
    assert home.status_code == 201
    again = client.post("/favorites", json={"kind": "home", "name": "새 집", "lat": 35.86, "lng": 128.59}, headers=h).json()
    assert again["id"] == home.json()["id"] and again["name"] == "새 집"   # 새로 만들지 않고 바꿈
    ids = [client.post("/favorites", json={"kind": "fav", "name": f"장소{i}", **POS}, headers=h).json()["id"] for i in range(30)]
    r = client.post("/favorites", json={"kind": "fav", "name": "31번째", **POS}, headers=h)
    assert r.status_code == 422
    listed = client.get("/favorites", headers=h).json()
    assert listed[0]["kind"] == "home" and len(listed) == 31
    assert client.post("/favorites", json={"kind": "fav", "name": " ", **POS}, headers=h).status_code == 422


def test_즐겨찾기_이름_순서_삭제_권한(client):
    h = join(client)
    a = client.post("/favorites", json={"kind": "fav", "name": "학교", **POS}, headers=h).json()["id"]
    b = client.post("/favorites", json={"kind": "fav", "name": "회사", **POS}, headers=h).json()["id"]
    assert client.patch(f"/favorites/{a}", json={"name": "도서관"}, headers=h).json()["name"] == "도서관"
    assert [f["id"] for f in client.put("/favorites/order", json={"ids": [b, a]}, headers=h).json()] == [b, a]
    h2 = join(client, "other1")
    assert client.patch(f"/favorites/{a}", json={"name": "x"}, headers=h2).status_code == 403
    assert client.delete(f"/favorites/{a}", headers=h2).status_code == 403
    assert client.put("/favorites/order", json={"ids": [a]}, headers=h2).status_code == 404
    assert client.delete(f"/favorites/{a}", headers=h).status_code == 204
    assert client.delete(f"/favorites/{a}", headers=h).status_code == 404


def test_탈퇴하면_저장한_장소도_삭제(client):
    from app.core.db import SessionLocal
    from app.models import Favorite
    h = join(client)
    client.post("/favorites", json={"kind": "home", "name": "집", **POS}, headers=h)
    assert client.request("DELETE", "/users/me", json={"pw": "safe1234"}, headers=h).status_code == 204
    with SessionLocal() as db:
        assert db.query(Favorite).count() == 0
