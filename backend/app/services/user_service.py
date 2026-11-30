"""S2 내 정보 규칙 (구현설계서 3.8.6): 위치 동의, 회원 탈퇴"""
from sqlalchemy.orm import Session

from ..core.errors import AppError
from ..core.security import verify_password
from ..models import User
from ..repositories import sos_repo, user_repo
from ..schemas import UserOut
from . import share_service
from .auth_service import user_out


def get_profile(user: User) -> UserOut:
    return user_out(user)


def set_location_consent(db: Session, user: User, location: bool) -> UserOut:
    """동의를 거두면 진행 중인 공유를 종료하고 위치·목적지·경로를 비움 (SR-01)"""
    user_repo.update_location_consent(db, user.login_id, location)
    if not location:
        share_service.end_all_active(db, user.login_id, "user")
    db.commit()
    return user_out(user)


def withdraw(db: Session, user: User, pw: str):
    """회원 탈퇴
    1) 비밀번호가 맞아야 함 (잠금 풀린 폰을 다른 사람이 만져 탈퇴되는 것을 막음) → 틀리면 403 FORBIDDEN
    2) SOS 가 진행 중이면 막음 → 409 SOS_ACTIVE + sosId (앱이 바로 종료할 수 있게)
    3) users 행 하나만 지움. 세션·보호자·공유·SOS·경로는 DB 의 ON DELETE CASCADE 로 함께 지워짐 (구현설계서 5.2)
    """
    if not verify_password(pw, user.pw_hash):
        raise AppError(403, "FORBIDDEN", "비밀번호가 맞지 않음")
    active = sos_repo.get_active_by_user(db, user.login_id)
    if active is not None:
        raise AppError(409, "SOS_ACTIVE", "SOS 진행 중에는 탈퇴 불가. SOS 종료 후 다시 시도", sosId=active.id)
    user_repo.delete(db, user.login_id)
    db.commit()  # 한 트랜잭션: 중간에 오류가 나면 아무것도 지워지지 않음
