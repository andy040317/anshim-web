"""내 정보·위치 동의·회원 탈퇴 API (FR-02, SR-01, SR-02, 구현설계서 3.8.6)
GET    /users/me            내 정보
PUT    /users/me/consents   위치 수집 동의 저장. 동의를 거두면 진행 중인 위치공유를 종료하고 위치·목적지·경로를 비움
DELETE /users/me            회원 탈퇴: 비밀번호 확인 후 계정과 그 사람의 모든 기록 삭제
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import AuthSession, Guardian, RouteRecord, Share, Sos, User, share_guardians
from ..schemas import ConsentIn, UserOut, WithdrawIn
from ..security import clear_cookie, current_user, verify_password
from .auth import user_out

router = APIRouter(prefix="/users", tags=["내 정보"])


def end_all_active(db: Session, user: User, reason: str) -> int:
    """진행 중인 공유를 모두 종료 (동의 철회 때). 종료한 개수를 돌려줌"""
    n = 0
    for s in db.scalars(select(Share).where(Share.user_id == user.login_id, Share.status == "active")):
        if not s.expire_if_due():
            s.close(reason)
            n += 1
    return n


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.put("/me/consents", response_model=UserOut)
def set_consents(body: ConsentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.location_consent = body.location
    if not body.location:
        end_all_active(db, user, "user")  # 위치를 더 보내지 않으므로 공유를 끝내고 위치를 지움 (SR-01)
    db.commit()
    return user_out(user)


@router.delete("/me", status_code=204)
def withdraw(body: WithdrawIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """회원 탈퇴
    1) 비밀번호가 맞아야 함 (잠금 풀린 폰을 다른 사람이 만져 탈퇴되는 것을 막음) → 틀리면 403 FORBIDDEN
    2) SOS 가 진행 중이면 막음 → 409 SOS_ACTIVE + sosId (앱이 바로 종료할 수 있게)
    3) users 행을 지우면 DB 의 ON DELETE CASCADE 로 세션·보호자·공유·SOS·경로가 함께 지워짐 (구현설계서 5.2)
       테스트용 SQLite 는 CASCADE 를 기본으로 꺼 두므로 같은 순서로 직접도 지움 (한 트랜잭션)
    """
    if not verify_password(body.pw, user.pw_hash):
        raise ApiError(403, "FORBIDDEN", "비밀번호가 맞지 않음")
    active_sos = db.scalar(select(Sos.id).where(Sos.user_id == user.login_id, Sos.ended_at.is_(None)))
    if active_sos is not None:
        raise ApiError(409, "SOS_ACTIVE", "SOS 진행 중에는 탈퇴 불가. SOS 종료 후 다시 시도", sosId=active_sos)

    uid = user.login_id
    my_shares = select(Share.id).where(Share.user_id == uid)
    db.execute(delete(Sos).where(Sos.user_id == uid))
    db.execute(share_guardians.delete().where(share_guardians.c.share_id.in_(my_shares)))
    db.execute(delete(Share).where(Share.user_id == uid))      # 공유 링크도 사라져서 보호자는 더 이상 볼 수 없음
    db.execute(delete(Guardian).where(Guardian.user_id == uid))
    db.execute(delete(RouteRecord).where(RouteRecord.user_id == uid))
    db.execute(delete(AuthSession).where(AuthSession.user_id == uid))
    db.delete(user)
    db.commit()  # 여기서 한 번에 반영: 중간에 오류가 나면 아무것도 지워지지 않음
    res = Response(status_code=204)
    clear_cookie(res)
    return res
