"""안전시설 API (구현설계서 3.8.12 S8 / FR-12, OR-02)
GET /facilities           지도 화면 범위 안의 안전시설 6종 (지도 표시용)
GET /facilities/shelters  현재 위치 3km 안 대피 후보 3곳 (SOS)
데이터는 서버가 켜질 때 public/data 의 시설 파일을 DB 에 넣어 둔 것 (app/modules/facility_seed.py)
"""
import math

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import Facility, User
from ..modules import route_config as C
from ..modules.facility_index import NAMES, TYPES
from ..modules.geo import dist_m, in_daegu, js_round
from ..schemas import FacilitiesOut, SheltersOut
from ..security import current_user

router = APIRouter(prefix="/facilities", tags=["안전시설"])
SHELTER_TYPES = ("store", "police", "fire", "bell")
SHELTER_RADIUS_M = 3000
SHELTER_COUNT, SHELTER_PER_TYPE = 3, 2


def list_in_bbox(db, types, min_lat, max_lat, min_lng, max_lng):
    """종류·범위(사각형)로 시설 행 읽기. 지도 표시와 대피 후보 계산에 함께 씀"""
    q = (select(Facility).where(Facility.type.in_(types),
                                Facility.lat >= min_lat, Facility.lat <= max_lat,
                                Facility.lng >= min_lng, Facility.lng <= max_lng)
         .order_by(Facility.id))
    return db.scalars(q).all()


def item(t, lat, lng, count, name, brand):
    """시설 한 줄 → 응답 (값이 있는 칸만)"""
    out = {"type": t, "lat": lat, "lng": lng}
    if t in ("cctv", "bell", "lamp"):
        out["count"] = count
    if name:
        out["name"] = name
    if brand:
        out["brand"] = brand
    return out


@router.get("", response_model=FacilitiesOut, response_model_exclude_none=True)
def list_facilities(min_lat: float = Query(alias="minLat"), max_lat: float = Query(alias="maxLat"),
                    min_lng: float = Query(alias="minLng"), max_lng: float = Query(alias="maxLng"),
                    types: str | None = Query(default=None, description="쉼표로 구분 (없으면 6종 모두)"),
                    user: User = Depends(current_user), db: Session = Depends(get_db)):
    want = [t.strip() for t in types.split(",") if t.strip()] if types else list(TYPES)
    if not want or any(t not in TYPES for t in want):
        raise ApiError(422, "INVALID_INPUT", "시설 종류 오류")
    if not (min_lat < max_lat and min_lng < max_lng):
        raise ApiError(422, "INVALID_INPUT", "지도 범위 오류")
    b = C.DAEGU_BOUNDS  # 범위는 서비스 지역 안으로 자름
    # 넓게 보면 수만 곳이라, 필요한 칸만 읽고(ORM 객체를 만들지 않음) 응답 검사도 건너뛰어 빠르게 보냄 (모양은 FacilitiesOut 과 같음)
    q = (select(Facility.type, Facility.lat, Facility.lng, Facility.count, Facility.name, Facility.brand)
         .where(Facility.type.in_(want),
                Facility.lat >= max(min_lat, b["latMin"]), Facility.lat <= min(max_lat, b["latMax"]),
                Facility.lng >= max(min_lng, b["lngMin"]), Facility.lng <= min(max_lng, b["lngMax"]))
         .order_by(Facility.id))
    return JSONResponse({"items": [item(*row) for row in db.execute(q)]})


@router.get("/shelters", response_model=SheltersOut)
def get_shelters(lat: float = Query(ge=-90, le=90), lng: float = Query(ge=-180, le=180),
                 user: User = Depends(current_user), db: Session = Depends(get_db)):
    """편의점·지구대/파출소·119안전센터·비상벨을 종류별 2곳까지 모아 가까운 순 3곳 (없으면 빈 목록)"""
    p = {"lat": lat, "lng": lng}
    if not in_daegu(p, C.DAEGU_BOUNDS):
        raise ApiError(422, "OUT_OF_AREA", "서비스 지역(대구) 밖 위치")
    d_lat = SHELTER_RADIUS_M / 111320
    d_lng = SHELTER_RADIUS_M / (111320 * math.cos(lat * math.pi / 180))
    rows = list_in_bbox(db, SHELTER_TYPES, lat - d_lat, lat + d_lat, lng - d_lng, lng + d_lng)
    found = []
    for t in SHELTER_TYPES:  # 종류별로 3km 안에서 가까운 순 2곳
        near = sorted(((dist_m(p, {"lat": f.lat, "lng": f.lng}), f) for f in rows if f.type == t),
                      key=lambda x: (x[0], x[1].id))
        found.extend([x for x in near if x[0] <= SHELTER_RADIUS_M][:SHELTER_PER_TYPE])
    found.sort(key=lambda x: (x[0], x[1].id))
    return {"items": [{"type": f.type, "name": f.name or NAMES[f.type], "lat": f.lat, "lng": f.lng, "distM": js_round(d)}
                      for d, f in found[:SHELTER_COUNT]]}
