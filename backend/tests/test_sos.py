"""SOS 테스트 (FR-12, IDR-06, 규격서 3장 4절 예외 처리)"""
from app.core.db import SessionLocal
from app.models import Sos, to_ms

from .conftest import add_guardian, join

POS = {"lat": 35.8714, "lng": 128.6014}


def test_보호자가_없어도_SOS는_진행(client):
    h = join(client)
    r = client.post("/sos", json={"pos": POS}, headers=h)
    assert r.status_code == 201
    assert r.json()["shareStatus"] == "no_guardian" and r.json()["share"] is None
    assert client.post(f"/sos/{r.json()['id']}/end", headers=h).status_code == 204


def test_SOS_긴급_공유는_만료_없이_상황_종료까지(client):
    h = join(client)
    add_guardian(client, h)
    add_guardian(client, h, "엄마", "010-2222-3333")
    sos = client.post("/sos", json={"pos": POS, "locatedAt": 1700000000000, "stale": True}, headers=h).json()
    share = sos["share"]
    assert sos["shareStatus"] == "shared" and share["type"] == "sos" and share["expiresAt"] is None
    assert len(share["guardianIds"]) == 2 and share["token"]
    assert client.get("/shares/" + share["token"]).json()["type"] == "sos"

    with SessionLocal() as db:  # 기록: 사용한 위치와 확인 시각, '마지막 위치' 여부
        ev = db.get(Sos, sos["id"])
        assert (ev.lat, ev.stale, ev.share_status) == (POS["lat"], True, "shared")
        assert to_ms(ev.located_at) == 1700000000000

    assert client.post(f"/sos/{sos['id']}/end", headers=h).status_code == 204
    r = client.get("/shares/" + share["token"])
    assert r.status_code == 410 and r.json()["reason"] == "sos"


def test_일반_공유_중이면_종료하고_긴급_공유를_새로_만듦(client):
    # 구현설계서 6.7: 일반 공유는 reason=sos 로 끝내고 별도 SOS 공유 생성
    h = join(client)
    gid = add_guardian(client, h)
    normal = client.post("/shares", json={"type": "normal", "guardianIds": [gid], "pos": POS}, headers=h).json()
    sos = client.post("/sos", json={"pos": POS}, headers=h).json()
    assert sos["share"]["id"] != normal["id"] and sos["share"]["token"]
    r = client.get("/shares/" + normal["token"])
    assert r.status_code == 410 and r.json()["reason"] == "sos"
    assert r.json()["message"] == "긴급(SOS) 공유로 바뀌어 이 링크는 종료됨"
    v = client.get("/shares/" + sos["share"]["token"]).json()
    assert v["type"] == "sos" and v["expiresAt"] is None


def test_진행_중인_SOS가_있으면_그것을_돌려줌(client):
    h = join(client)
    add_guardian(client, h)
    first = client.post("/sos", json={"pos": POS}, headers=h)
    again = client.post("/sos", json={"pos": POS}, headers=h)   # 응답을 못 받아 다시 보낸 경우
    assert first.status_code == 201 and again.status_code == 200
    assert again.json()["id"] == first.json()["id"] and again.json()["share"]["id"] == first.json()["share"]["id"]
    assert again.json()["share"]["token"] is None                 # 토큰 원문은 처음 응답에만
    with SessionLocal() as db:
        assert len(db.query(Sos).all()) == 1


def test_위치를_모르면_위치_없이_기록(client):
    h = join(client)
    sos = client.post("/sos", json={}, headers=h).json()
    with SessionLocal() as db:
        ev = db.get(Sos, sos["id"])
        assert ev.lat is None and ev.located_at is None


def test_다른_사용자의_SOS는_종료할_수_없음(client):
    mine = join(client, "user1")
    other = join(client, "user2")
    sos = client.post("/sos", json={"pos": POS}, headers=mine).json()
    assert client.post(f"/sos/{sos['id']}/end", headers=other).status_code == 403
    assert client.post("/sos/99999/end", headers=other).status_code == 404
