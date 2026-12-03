"""S5 긴급 API (UC-08 / FR-12, IDR-06, 구현설계서 3.8.9·6.7)
POST /sos            SOS 실행 확정(취소 대기가 끝난 뒤) → 기록 저장 + 보호자 긴급 공유 (이미 진행 중이면 그것을 200 으로)
POST /sos/{id}/share 받을 보호자가 없어 공유를 못 한 SOS 에, SOS 화면에서 고른 보호자로 긴급 공유를 붙임 (토큰 포함 응답)
POST /sos/{id}/end   상황 종료 → 긴급 공유도 끝냄
112 신고 문안은 앱에서 만들고 사용자가 직접 보냄. 서버는 실제 신고 접수를 다루지 않음
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.deps import current_user
from ..models import User
from ..schemas import ShareOut, SosIn, SosOut, SosShareIn
from ..services import sos_service

router = APIRouter(prefix="/sos", tags=["긴급"])


@router.post("", response_model=SosOut, status_code=201)
def start_sos(body: SosIn, response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)):
    out, created = sos_service.start_sos(db, user, body)
    if not created:
        response.status_code = 200
    return out


@router.post("/{sos_id}/share", response_model=ShareOut, status_code=201)
def share_sos(sos_id: int, body: SosShareIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return sos_service.share_sos(db, user, sos_id, body.guardian_ids)


@router.post("/{sos_id}/end", status_code=204)
def end_sos(sos_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sos_service.end_sos(db, user, sos_id)
    return Response(status_code=204)
