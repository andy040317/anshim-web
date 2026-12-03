"""S8 안전시설 규칙 (구현설계서 3.8.12)
지도 표시: 화면 범위(bbox) 안 시설 / SOS 대피 후보: 3km 안 편의점·지구대·119·비상벨을 종류별 2곳까지 모아 가까운 순 3곳
데이터는 서버가 켜질 때 public/data 의 시설 파일을 DB 에 넣어 둔 것 (app/modules/facility_seed.py)
"""
import math

from sqlalchemy.orm import Session

from ..core.errors import AppError
from ..modules import route_config as C
from ..modules.facility_index import NAMES
from ..modules.geo import dist_m, in_daegu, js_round
from ..repositories import facility_repo

SHELTER_TYPES = ("store", "police", "fire", "bell")
SHELTER_RADIUS_M = 3000
SHELTER_COUNT, SHELTER_PER_TYPE = 3, 2


def haversine(a, b) -> float:
    """두 좌표 사이 거리(m). 프론트 M1 distance 와 같은 식"""
    return dist_m(a, b)


def item(f) -> dict:
    """시설 한 줄 → 응답 (값이 있는 칸만)"""
    out = {"type": f.type, "lat": f.lat, "lng": f.lng}
    if f.type in ("cctv", "bell", "lamp"):
        out["count"] = f.count
    if f.name:
        out["name"] = f.name
    if f.brand:
        out["brand"] = f.brand
    return out


def list_facilities(db: Session, types, bbox) -> list[dict]:
    """bbox = (min_lat, max_lat, min_lng, max_lng). 범위는 서비스 지역 안으로 자름"""
    min_lat, max_lat, min_lng, max_lng = bbox
    b = C.DAEGU_BOUNDS
    rows = facility_repo.list_in_bbox(db, types, max(min_lat, b["latMin"]), min(max_lat, b["latMax"]),
                                      max(min_lng, b["lngMin"]), min(max_lng, b["lngMax"]))
    return [item(f) for f in rows]


def find_shelters(db: Session, lat: float, lng: float) -> list[dict]:
    """대피 후보 최대 3곳 (없으면 빈 목록). 3km 를 둘러싼 사각형으로 먼저 거른 뒤 거리 계산"""
    p = {"lat": lat, "lng": lng}
    if not in_daegu(p, C.DAEGU_BOUNDS):
        raise AppError(422, "OUT_OF_AREA", "서비스 지역(대구) 밖 위치예요")
    d_lat = SHELTER_RADIUS_M / 111320
    d_lng = SHELTER_RADIUS_M / (111320 * math.cos(lat * math.pi / 180))
    rows = facility_repo.list_in_bbox(db, SHELTER_TYPES, lat - d_lat, lat + d_lat, lng - d_lng, lng + d_lng)
    found = []
    for t in SHELTER_TYPES:  # 종류별로 3km 안에서 가까운 순 2곳
        near = sorted(((haversine(p, {"lat": f.lat, "lng": f.lng}), f) for f in rows if f.type == t),
                      key=lambda x: (x[0], x[1].id))
        found.extend([x for x in near if x[0] <= SHELTER_RADIUS_M][:SHELTER_PER_TYPE])
    found.sort(key=lambda x: (x[0], x[1].id))
    return [{"type": f.type, "name": f.name or NAMES[f.type], "lat": f.lat, "lng": f.lng, "distM": js_round(d)}
            for d, f in found[:SHELTER_COUNT]]
