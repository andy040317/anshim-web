"""경로 API (구현설계서 3.8.11 S7 / FR-03~06)
POST /routes   출발·도착·출발 시각 → 최단 경로·안전 경로와 선정 사유 (3초 안에 응답)
계산은 app/modules (M3 위험도 조회, M4 경로 탐색). 결과는 응답한 뒤 routes 테이블에 따로 저장
"""
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy import delete

from .. import config
from ..db import SessionLocal
from ..errors import ApiError
from ..models import RouteRecord, User, now_utc
from ..modules import route_config as C
from ..modules.geo import in_daegu
from ..modules.osrm_client import default_client
from ..modules.risk_eval import RiskDataMissing
from ..modules.route_search import js_round, recommend_routes, route_item
from ..schemas import RouteIn, RouteOut
from ..security import current_user

router = APIRouter(prefix="/routes", tags=["경로"])
log = logging.getLogger(__name__)
KST = timezone(timedelta(hours=9))
KEEP_DAYS = 30  # 경로 기록 보관 기간 (구현설계서 5.1)


def get_osrm():
    """OSRM 호출 도구 (테스트에서 가짜로 바꿔 끼울 수 있게 따로 둠)"""
    return default_client()


def hour_of(depart_at):
    """출발 시각(밀리초) → 한국 시간 시(0~23). 서버 시계는 UTC 라서 꼭 바꿔야 함"""
    dt = datetime.fromtimestamp(depart_at / 1000, KST) if depart_at is not None else datetime.now(KST)
    return dt.hour


def save_route(user_id, body, hour, out):
    """응답을 보낸 뒤 실행: 경로 기록 저장 + 30일 지난 기록 삭제 (실패해도 응답에는 영향 없음)"""
    def brief(r):  # 좌표는 [위도, 경도] 로 줄여서 저장
        return None if r is None else {"source": r["source"], "lengthM": r["lengthM"], "risk": r["risk"],
                                       "points": [[p["lat"], p["lng"]] for p in r["points"]]}
    db = SessionLocal()
    try:
        db.execute(delete(RouteRecord).where(RouteRecord.requested_at < now_utc() - timedelta(days=KEEP_DAYS)))
        db.add(RouteRecord(user_id=user_id, origin_lat=body.origin.lat, origin_lng=body.origin.lng,
                           dest_lat=body.dest.lat, dest_lng=body.dest.lng, hour=hour,
                           result={"reason": out["reason"], "fallback": out["fallback"],
                                   "shortest": brief(out["shortest"]), "safe": brief(out["safe"])}))
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
        log.exception("경로 기록 저장 실패")
    finally:
        db.close()


@router.post("", response_model=RouteOut)
def post_routes(body: RouteIn, background: BackgroundTasks, user: User = Depends(current_user), osrm=Depends(get_osrm)):
    origin = {"lat": body.origin.lat, "lng": body.origin.lng}
    dest = {"lat": body.dest.lat, "lng": body.dest.lng}
    if not (in_daegu(origin, C.DAEGU_BOUNDS) and in_daegu(dest, C.DAEGU_BOUNDS)):
        raise ApiError(422, "OUT_OF_AREA", "서비스 지역(대구) 밖 경로는 조회 불가")
    hour = hour_of(body.depart_at)
    try:
        res = recommend_routes(origin, dest, hour, osrm, deadline_s=config.ROUTE_DEADLINE_S)
    except RiskDataMissing:
        raise ApiError(503, "RISK_DATA_MISSING", "위험도 데이터 없음") from None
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
    background.add_task(save_route, user.login_id, body, hour, out)
    return out
