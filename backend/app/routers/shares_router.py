"""S4 위치공유 API (UC-05·06·07 / FR-10·11, SR-03, SIR-03, 구현설계서 3.8.8)
POST   /shares                  공유 시작 → 추측하기 어려운 토큰이 든 링크 생성 (로그인 필요)
DELETE /shares/{id}             공유 종료 → 링크 즉시 무효화, 위치 삭제 (로그인 필요)
POST   /shares/{id}/locations   공유 중 내 위치 보내기, 5초마다 (로그인 필요)
GET    /shares/{token}          보호자가 링크로 위치 보기 (로그인 없음)
끝난 공유는 410 SHARE_GONE + 종료 사유만. 규칙은 services/share_service.py
"""
from typing import Literal

from fastapi import APIRouter, Depends, Path, Query, Response
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.deps import current_user
from ..models import User
from ..schemas import LocationIn, PublicShareOut, ShareIn, ShareOut
from ..services import share_service

router = APIRouter(prefix="/shares", tags=["위치공유"])


@router.post("", response_model=ShareOut, status_code=201)
def create_share(body: ShareIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return share_service.create_share(db, user, body)


@router.delete("/{share_id}", status_code=204)
def end_share(share_id: int, reason: Literal["user", "arrived", "sos"] = Query("user"),
              user: User = Depends(current_user), db: Session = Depends(get_db)):
    share_service.end_share(db, user, share_id, reason)
    return Response(status_code=204)


@router.post("/{share_id}/locations", status_code=204)
def post_location(share_id: int, body: LocationIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    share_service.record_location(db, user, share_id, body)
    return Response(status_code=204)


@router.get("/{token}", response_model=PublicShareOut)
def get_public_share(response: Response, token: str = Path(max_length=100), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"  # 브라우저·중간 서버가 위치를 저장해 두지 않게
    return share_service.get_public_share(db, token)
