"""S8 안전시설 API (구현설계서 3.8.12 / FR-12, OR-02)
GET /facilities           지도 화면 범위 안의 안전시설 6종 (지도 표시용)
GET /facilities/shelters  현재 위치 3km 안 대피 후보 3곳 (SOS)
"""
from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.deps import current_user
from ..core.errors import AppError
from ..models import User
from ..modules.facility_index import TYPES
from ..schemas import FacilitiesOut, SheltersOut
from ..services import facility_service

router = APIRouter(prefix="/facilities", tags=["안전시설"])


@router.get("", response_model=FacilitiesOut, response_model_exclude_none=True)
def list_facilities(min_lat: float = Query(alias="minLat"), max_lat: float = Query(alias="maxLat"),
                    min_lng: float = Query(alias="minLng"), max_lng: float = Query(alias="maxLng"),
                    types: str | None = Query(default=None, description="쉼표로 구분 (없으면 6종 모두)"),
                    user: User = Depends(current_user), db: Session = Depends(get_db)):
    want = [t.strip() for t in types.split(",") if t.strip()] if types else list(TYPES)
    if not want or any(t not in TYPES for t in want):
        raise AppError(422, "INVALID_INPUT", "시설 종류가 올바르지 않아요")
    if not (min_lat < max_lat and min_lng < max_lng):
        raise AppError(422, "INVALID_INPUT", "지도 범위가 올바르지 않아요")
    # 넓게 보면 수만 곳이라 응답 검사를 건너뛰고 바로 보냄 (모양은 FacilitiesOut 과 같음)
    return JSONResponse({"items": facility_service.list_facilities(db, want, (min_lat, max_lat, min_lng, max_lng))})


@router.get("/shelters", response_model=SheltersOut)
def get_shelters(lat: float = Query(ge=-90, le=90), lng: float = Query(ge=-180, le=180),
                 user: User = Depends(current_user), db: Session = Depends(get_db)):
    """편의점·지구대/파출소·119안전센터·비상벨을 종류별 2곳까지 모아 가까운 순 3곳 (없으면 빈 목록)"""
    return {"items": facility_service.find_shelters(db, lat, lng)}
