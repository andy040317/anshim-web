"""S7 경로 규칙 (구현설계서 3.8.11)
① 서비스 지역 확인 ② 출발 시각을 한국 시간 시(0~23)로 ③ M4 recommend_routes ④ 응답 뒤 경로 기록 저장(백그라운드)
계산 자체는 app/modules (M3 위험도 조회, M4 경로 탐색)
"""
import logging
from datetime import datetime, timedelta, timezone

from ..core import config
from ..core.db import SessionLocal
from ..core.errors import AppError
from ..models import User, now_utc
from ..modules import route_config as C
from ..modules.geo import in_daegu
from ..modules.risk_eval import RiskDataMissing
from ..modules.route_search import js_round, recommend_routes, route_item
from ..repositories import route_repo
from ..schemas import RouteIn

log = logging.getLogger(__name__)
KST = timezone(timedelta(hours=9))
KEEP_DAYS = 30  # 경로 기록 보관 기간 (구현설계서 5.1)


def hour_of(depart_at):
    """출발 시각(밀리초) → 한국 시간 시(0~23). 서버 시계는 UTC 라서 꼭 바꿔야 함"""
    dt = datetime.fromtimestamp(depart_at / 1000, KST) if depart_at is not None else datetime.now(KST)
    return dt.hour


def check_service_area(point):
    """대구 밖이면 422 OUT_OF_AREA (SR-05)"""
    if not in_daegu(point, C.DAEGU_BOUNDS):
        raise AppError(422, "OUT_OF_AREA", "서비스 지역(대구) 밖 경로는 찾을 수 없어요")


def recommend(user: User, data: RouteIn, osrm, background) -> dict:
    """RouteOut 모양의 dict. background: 응답 뒤에 할 일을 맡길 곳 (FastAPI BackgroundTasks)"""
    origin = {"lat": data.origin.lat, "lng": data.origin.lng}
    dest = {"lat": data.dest.lat, "lng": data.dest.lng}
    check_service_area(origin)
    check_service_area(dest)
    hour = hour_of(data.depart_at)
    try:
        res = recommend_routes(origin, dest, hour, osrm, deadline_s=config.ROUTE_DEADLINE_S)
    except RiskDataMissing:
        raise AppError(503, "RISK_DATA_MISSING", "위험도 데이터가 없어요") from None
    out = {
        "hour": hour,
        "shortest": route_item(res["shortest"]),
        "safe": route_item(res["safe"]) if res["safe"] else None,
        "reason": res["reason"],
        "fallback": res["engine"] == "straight",
        "fallbackMessage": res["engineError"],
        "candidates": [{"source": c["source"], "src": c["src"], "lengthM": js_round(c["len"]), "risk": c["risk"],
                        "verdict": c["verdict"]} for c in res["candidates"]],
        "skipped": res["skipped"],
    }
    background.add_task(save_record, user.login_id, origin, dest, hour, out)
    return out


def save_record(user_id, origin, dest, hour, out):
    """응답을 보낸 뒤 실행: 경로 기록 저장 + 30일 지난 기록 삭제 (실패해도 응답에는 영향 없음)
    요청이 끝난 뒤라 DB 세션을 따로 열고 닫음"""
    def brief(r):  # 좌표는 [위도, 경도] 로 줄여서 저장
        return None if r is None else {"source": r["source"], "lengthM": r["lengthM"], "risk": r["risk"],
                                       "points": [[p["lat"], p["lng"]] for p in r["points"]]}
    db = SessionLocal()
    try:
        route_repo.delete_before(db, now_utc() - timedelta(days=KEEP_DAYS))
        route_repo.save(db, user_id, origin, dest, hour,
                        {"reason": out["reason"], "fallback": out["fallback"],
                         "shortest": brief(out["shortest"]), "safe": brief(out["safe"])})
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
        log.exception("경로 기록 저장 실패")
    finally:
        db.close()
