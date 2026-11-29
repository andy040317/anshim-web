"""내 정보·위치 동의·회원 탈퇴 API (FR-02, SR-01, SR-02)
GET    /users/me            내 정보
PUT    /users/me/consents   위치 수집 동의 저장. 동의를 거두면 진행 중인 위치공유도 끝냄
DELETE /users/me            회원 탈퇴: 비밀번호 확인 후 계정과 그 사람의 모든 기록 삭제
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import Guardian, RouteRecord, Share, SosEvent, User, now_utc, share_guardians
from ..schemas import ConsentIn, UserOut, WithdrawIn
from ..security import current_user, verify_password
from .auth import user_out

router = APIRouter(prefix="/users", tags=["내 정보"])


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.put("/me/consents", response_model=UserOut)
def set_consents(body: ConsentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.location_consent = body.location
    user.consent_at = now_utc()
    if not body.location:
        # 위치 동의를 거두면 더 이상 위치를 보내지 않으므로 진행 중인 공유를 끝내고 위치를 지움
        for s in db.scalars(select(Share).where(Share.user_id == user.id, Share.ended_at.is_(None))):
            s.close("consent")
    db.commit()
    return user_out(user)


@router.delete("/me", status_code=204)
def withdraw(body: WithdrawIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """회원 탈퇴
    1) 비밀번호가 맞아야 함 (잠금 풀린 폰을 다른 사람이 만져 탈퇴되는 것을 막음)
    2) SOS 가 진행 중이면 막음 (긴급 상황 중 보호자 링크가 끊기지 않게). 앱에서 바로 종료할 수 있게 sosId 를 알려 줌
    3) SOS 기록 → 공유(받는 보호자 연결 포함) → 보호자 → 경로 기록 → 계정 순서로 한 번에 삭제
       - SOS 기록도 함께 지움: 긴급 기록 보존 기간이 정해지면(구조설계서 '설계 확정 필요 사항') 그때 다시 정함
    """
    if not verify_password(body.pw, user.password_hash):
        raise ApiError(403, "WRONG_PASSWORD", "비밀번호 불일치")
    active_sos = db.scalar(select(SosEvent.id).where(SosEvent.user_id == user.id, SosEvent.ended_at.is_(None)))
    if active_sos is not None:
        raise ApiError(409, "SOS_ACTIVE", "SOS 진행 중이라 탈퇴 불가. 상황 종료 후 다시 시도", sosId=active_sos)

    # DB 의 '같이 지우기(CASCADE)' 설정에만 맡기지 않고 직접 순서대로 지움 (SQLite 테스트에서도 똑같이 동작)
    my_shares = select(Share.id).where(Share.user_id == user.id)
    db.execute(delete(SosEvent).where(SosEvent.user_id == user.id))
    db.execute(share_guardians.delete().where(share_guardians.c.share_id.in_(my_shares)))
    db.execute(delete(Share).where(Share.user_id == user.id))      # 공유 링크도 사라져서 보호자는 더 이상 볼 수 없음
    db.execute(delete(Guardian).where(Guardian.user_id == user.id))
    db.execute(delete(RouteRecord).where(RouteRecord.user_id == user.id))  # 경로 추천 기록
    db.delete(user)
    db.commit()  # 여기서 한 번에 반영 (트랜잭션): 중간에 오류가 나면 아무것도 지워지지 않음
    return Response(status_code=204)
