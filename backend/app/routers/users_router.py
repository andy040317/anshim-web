"""S2 내 정보 API (FR-02, SR-01, SR-02, 구현설계서 3.8.6)
GET    /users/me            내 정보
PUT    /users/me/consents   위치 수집 동의 저장. 동의를 거두면 진행 중인 위치공유를 종료하고 위치·목적지·경로를 비움
PUT    /users/me/password   비밀번호 바꾸기 (지금 비밀번호 확인, 다른 기기 로그인은 끊김) (설계 결정)
DELETE /users/me            회원 탈퇴: 비밀번호 확인 후 계정과 그 사람의 모든 기록 삭제
PATCH  /users/me            내 정보 수정: 이름·닉네임·이메일 (이메일은 새 주소 인증 후) (설계 결정)
PUT    /users/me/avatar     프로필 사진 저장 (512×512 data URL) / DELETE 로 지우기 (설계 결정)
GET    /users/me/records    위치공유·SOS 기록 보기 / DELETE 로 끝난 기록 지우기 (설계 결정)
"""
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from ..core.config import SESSION_COOKIE
from ..core.db import get_db
from ..core.deps import current_user
from ..core.security import clear_session_cookie
from ..models import User
from ..schemas import AvatarIn, ConsentIn, PasswordChangeIn, ProfileIn, RecordsOut, UserOut, WithdrawIn
from ..services import user_service

router = APIRouter(prefix="/users", tags=["내 정보"])


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(current_user)):
    return user_service.get_profile(user)


@router.patch("/me", response_model=UserOut)
def update_profile(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.update_profile(db, user, body)


@router.put("/me/avatar", response_model=UserOut)
def put_avatar(body: AvatarIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.set_avatar(db, user, body.image)


@router.delete("/me/avatar", response_model=UserOut)
def delete_avatar(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.set_avatar(db, user, None)


@router.get("/me/records", response_model=RecordsOut)
def get_records(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.list_records(db, user)


@router.delete("/me/records")
def delete_records(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.delete_records(db, user)


@router.put("/me/consents", response_model=UserOut)
def update_consents(body: ConsentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_service.set_location_consent(db, user, body.location)


@router.put("/me/password", status_code=204)
def change_password(body: PasswordChangeIn, request: Request, user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    user_service.change_password(db, user, body.current_pw, body.new_pw, request.cookies.get(SESSION_COOKIE))
    return Response(status_code=204)


@router.delete("/me", status_code=204)
def withdraw(body: WithdrawIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user_service.withdraw(db, user, body.pw)
    res = Response(status_code=204)
    clear_session_cookie(res)
    return res
