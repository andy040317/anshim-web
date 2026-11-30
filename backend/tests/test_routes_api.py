"""경로 API 테스트 (POST /routes)
로그인 필요, 서비스 지역 확인, 한국 시간 시간대, 응답 모양(구현설계서 4.4.1), 경로 서버 실패 시 직선, 기록 저장·삭제
OSRM 은 test_route_search.py 의 가짜(저장된 응답)로 바꿔 끼움
"""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

from app.core.db import SessionLocal
from app.main import app
from app.models import RouteRecord
from app.modules.osrm_client import OsrmError
from app.routers.routes_router import get_osrm
from app.services.route_service import hour_of

from .conftest import join
from .test_route_search import FIX, RecordedOsrm

CASE = next(c for c in FIX["cases"] if c["hours"]["21"]["reason"] is None)  # 21시에 안전 경로가 나오는 경우
KST = timezone(timedelta(hours=9))


def body(case=CASE, hour=21):
    # 한국 시간 그날 hour 시 → 밀리초
    at = datetime(2026, 11, 30, hour, 10, tzinfo=KST)
    return {"origin": case["start"], "dest": {**case["dest"], "name": "목적지"}, "departAt": int(at.timestamp() * 1000)}


@pytest.fixture
def fake_osrm():
    app.dependency_overrides[get_osrm] = lambda: RecordedOsrm(FIX["osrm"])
    yield
    app.dependency_overrides.pop(get_osrm, None)


def records():
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(RouteRecord))


def test_login_required(client):
    assert client.post("/routes", json=body()).status_code == 401


def test_out_of_area(client, fake_osrm):
    h = join(client)
    b = body()
    b["dest"] = {"lat": 37.5665, "lng": 126.978, "name": "서울시청"}
    r = client.post("/routes", json=b, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "OUT_OF_AREA"


def test_hour_is_korea_time():
    # 한국 시간 2026-11-30 23:30 = UTC 14:30 → 23시
    at = datetime(2026, 11, 30, 14, 30, tzinfo=timezone.utc)
    assert hour_of(int(at.timestamp() * 1000)) == 23


def test_recommend_shape_and_record(client, fake_osrm):
    h = join(client)
    r = client.post("/routes", json=body(), headers=h)
    assert r.status_code == 200
    d = r.json()
    want = CASE["hours"]["21"]
    assert d["hour"] == 21 and d["fallback"] is False and d["reason"] is None
    safe, short = d["safe"], d["shortest"]
    assert safe["risk"] == want["routes"][0]["risk"] and short["risk"] == want["routes"][1]["risk"]
    for item in (safe, short):
        assert set(item) >= {"source", "points", "lengthM", "etaSec", "risk", "riskLevel", "stats", "facilities",
                             "darkMaxM", "steps", "darkSegments"}
        assert abs(item["etaSec"] - item["lengthM"] / 1.25) < 1  # 둘 다 반올림 값이라 1초 미만 차이는 허용
        assert set(item["stats"]) == {"matchedPct", "lampPct", "alleyPct", "crimeHighM", "barZoneM", "motor"}
    assert safe["why"] and safe["basis"] in ("risk", "crime")
    assert {s["type"] for s in short["steps"]} >= {"depart", "arrive"}
    assert d["candidates"] and records() == 1  # 응답 뒤 기록 저장


def test_osrm_down_gives_straight(client):
    class Down:
        timeout = 2

        def wait_s(self):
            return 0

        def route(self, *a, **k):
            raise OsrmError("경로 서버 연결 실패")

    app.dependency_overrides[get_osrm] = lambda: Down()
    try:
        h = join(client)
        d = client.post("/routes", json=body(), headers=h).json()
    finally:
        app.dependency_overrides.pop(get_osrm, None)
    assert d["fallback"] is True and d["fallbackMessage"] == "경로 서버 연결 실패"
    assert d["shortest"]["source"] == "straight" and d["shortest"]["steps"] == [] and len(d["shortest"]["points"]) == 2
    assert d["safe"] is None and d["reason"] == "noAlt"


def test_old_records_removed_and_withdraw(client, fake_osrm):
    h = join(client)
    client.post("/routes", json=body(), headers=h)
    with SessionLocal() as db:  # 31일 전 기록으로 바꿔 둠
        rec = db.scalars(select(RouteRecord)).first()
        rec.requested_at = datetime.now(timezone.utc) - timedelta(days=31)
        db.commit()
    client.post("/routes", json=body(), headers=h)
    assert records() == 1  # 30일 지난 기록은 새로 저장할 때 지움
    assert client.request("DELETE", "/users/me", json={"pw": "safe1234"}, headers=h).status_code == 204
    assert records() == 0  # 탈퇴하면 경로 기록도 삭제
