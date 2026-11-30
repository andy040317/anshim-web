"""오래된 기록 정리 테스트 (jobs/purge_old.py)"""
from datetime import timedelta

from sqlalchemy import func, select

from app.core.db import SessionLocal
from app.models import AuthSession, RouteRecord, Share, Sos, now_utc
from jobs.purge_old import purge_old

from .conftest import add_guardian, join

POS = {"lat": 35.8714, "lng": 128.6014}


def n(model):
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(model))


def test_보관_기간이_지난_기록만_지움(client):
    h = join(client)
    gid = add_guardian(client, h)
    # 공유: 일반 공유(사용자가 끝냄) · SOS 공유 · 만료 시각이 지났지만 active 로 남은 것
    live = client.post("/shares", json={"guardianIds": [gid], "pos": POS}, headers=h).json()
    client.delete(f"/shares/{live['id']}", headers=h)                       # 일반 공유를 먼저 끝냄 → SOS 는 새 공유를 만듦
    sos = client.post("/sos", json={"pos": POS}, headers=h).json()          # (공유 중이면 같은 공유를 SOS 로 바꿈, test_sos)
    client.post(f"/sos/{sos['id']}/end", headers=h)
    now = now_utc()
    with SessionLocal() as db:
        normal = db.get(Share, live["id"])
        normal.ended_at = now - timedelta(days=8)                            # 8일 전 종료 → 삭제 대상
        sos_row = db.get(Sos, sos["id"])
        sos_row.ended_at = now - timedelta(days=10)                          # 10일 전 종료 → 아직 보관(30일)
        sos_share = db.get(Share, sos["share"]["id"])
        sos_share.ended_at = now - timedelta(days=8)                         # SOS 공유도 8일 전 종료 → 삭제, SOS 는 연결만 끊음
        db.add(Share(user_id="demo", token_hash="h" * 64, type="normal", status="active",
                     started_at=now - timedelta(hours=2), expires_at=now - timedelta(hours=1), last_lat=35.0, last_lng=128.0))
        db.add(RouteRecord(user_id="demo", origin_lat=35.87, origin_lng=128.6, dest_lat=35.86, dest_lng=128.61,
                           hour=21, result={}, requested_at=now - timedelta(days=31)))
        db.add(RouteRecord(user_id="demo", origin_lat=35.87, origin_lng=128.6, dest_lat=35.86, dest_lng=128.61,
                           hour=21, result={}, requested_at=now - timedelta(days=1)))
        db.add(AuthSession(id="x" * 64, user_id="demo", created_at=now - timedelta(days=8), expires_at=now - timedelta(days=1)))
        db.commit()

    with SessionLocal() as db:
        r = purge_old(db, now)
        db.commit()
    assert r == {"expired_shares": 1, "shares": 2, "sos": 0, "routes": 1, "sessions": 1, "email_codes": 0}
    with SessionLocal() as db:
        left = db.scalars(select(Share)).all()
        assert len(left) == 1 and left[0].status == "expired" and left[0].last_lat is None  # 만료 처리 + 위치 비움
        assert db.get(Sos, sos["id"]).share_id is None                                       # SOS 기록은 남고 연결만 끊김
    assert n(RouteRecord) == 1 and n(AuthSession) == 1                                       # 로그인 중인 세션은 그대로
    assert client.get("/users/me", headers=h).status_code == 200


def test_종료_30일_지난_SOS는_삭제(client):
    h = join(client)
    sos = client.post("/sos", json={}, headers=h).json()
    client.post(f"/sos/{sos['id']}/end", headers=h)
    with SessionLocal() as db:
        db.get(Sos, sos["id"]).ended_at = now_utc() - timedelta(days=31)
        db.commit()
    with SessionLocal() as db:
        assert purge_old(db)["sos"] == 1
        db.commit()
    assert n(Sos) == 0
