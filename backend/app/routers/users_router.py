"""S2 내 정보 API (FR-02, SR-01, SR-02, 구현설계서 3.8.6)
GET    /users/me            내 정보
PUT    /users/me/consents   위치 수집 동의 저장. 동의를 거두면 진행 중인 위치공유를 종료하고 위치·목적지·경로를 비움
DELETE /users/me            회원 탈퇴: 비밀번호 확인 후 계정과 그 사람의 모든 기록 삭제
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.deps import current_user
from ..core.security import clear_session_cookie
from ..models import User
from ..schemas import ConsentIn, UserOut, WithdrawIn
from ..services import user_service

router = APIRouter(prefix="/users", tags=["내 정보"])


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(current_user)):
    return user_service.get_profile(user)


@router.put("/me/consents", response_model=UserOut)
def update_consents(body: ConsentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.set_location_consent(db, user, body.location)


@router.delete("/me", status_code=204)
def withdraw(body: WithdrawIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user_service.withdraw(db, user, body.pw)
    res = Response(status_code=204)
    clear_session_cookie(res)
    return res
