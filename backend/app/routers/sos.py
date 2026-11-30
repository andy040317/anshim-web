"""SOS API (UC-08 / FR-12, IDR-06, 구현설계서 3.8.9·6.7)
POST /sos            SOS 실행 확정(취소 대기가 끝난 뒤) → 기록 저장 + 보호자 긴급 공유
                     이미 진행 중인 SOS 가 있으면 새로 만들지 않고 그것을 돌려줌 (응답 유실 뒤 다시 보내도 중복 없음)
POST /sos/{id}/end   상황 종료 → 긴급 공유도 끝냄
112 신고 문안은 앱에서 만들고 사용자가 직접 보냄. 서버는 실제 신고 접수를 다루지 않음
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import Guardian, Sos, User, now_utc
from ..schemas import SosIn, SosOut
from ..security import current_user
from .shares import active_shares, open_share, share_out

router = APIRouter(prefix="/sos", tags=["긴급"])


@router.post("", response_model=SosOut, status_code=201)
def start_sos(body: SosIn, response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # 진행 중인 SOS 가 있으면 그대로 돌려줌 (토큰 원문은 서버에 없어서 share.token 은 비어 있음)
    current = db.scalar(select(Sos).where(Sos.user_id == user.login_id, Sos.ended_at.is_(None))
                        .order_by(Sos.started_at.desc()).limit(1))
    if current is not None:
        response.status_code = 200
        return SosOut(id=current.id, share_status=current.share_status,
                      share=share_out(current.share) if current.share is not None else None)

    now = now_utc()
    located_at = None
    if body.pos is not None:
        located_at = datetime.fromtimestamp(body.located_at / 1000, tz=timezone.utc) if body.located_at else now
    ev = Sos(user_id=user.login_id, started_at=now, stale=body.stale,
             lat=body.pos.lat if body.pos else None, lng=body.pos.lng if body.pos else None, located_at=located_at)

    guardians = db.scalars(select(Guardian).where(Guardian.user_id == user.login_id).order_by(Guardian.id)).all()
    share, token = None, None
    if guardians:
        # 일반 공유 중이었으면 그 공유는 reason=sos 로 끝내고(보호자 화면: "긴급(SOS) 공유로 바뀌어 이 링크는 종료됨"),
        # 등록된 보호자 모두에게 새 긴급 공유를 만듦 (위치 동의 확인 없이, 만료 없음)
        share, token = open_share(db, user, "sos", guardians, body.pos, end_reason="sos")
        if body.pos is not None:
            share.last_at = located_at
        db.flush()
        ev.share_id = share.id
        ev.share_status = "shared"
    else:
        for s in active_shares(db, user):  # 보호자가 없어도 진행 중인 일반 공유는 SOS 로 끝냄
            s.close("sos")
        ev.share_status = "no_guardian"  # 보호자가 없어도 SOS·신고 문안은 진행
    db.add(ev)
    db.commit()
    return SosOut(id=ev.id, share_status=ev.share_status, share=share_out(share, token) if share else None)


@router.post("/{sos_id}/end", status_code=204)
def end_sos(sos_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ev = db.get(Sos, sos_id)
    if ev is None:
        raise ApiError(404, "NOT_FOUND", "SOS 기록 없음")
    if ev.user_id != user.login_id:
        raise ApiError(403, "FORBIDDEN", "다른 사용자의 SOS")
    if ev.ended_at is None:
        ev.ended_at = now_utc()
    if ev.share is not None and ev.share.is_active() and ev.share.type == "sos":
        ev.share.close("sos")
    db.commit()
    return Response(status_code=204)
