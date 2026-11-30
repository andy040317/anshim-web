"""위치공유 API (UC-05·06·07 / FR-10·11, SR-03, SIR-03, 구현설계서 3.8.8)
POST   /shares                  공유 시작 → 추측하기 어려운 토큰이 든 링크 생성 (로그인 필요)
DELETE /shares/{id}             공유 종료 → 링크 즉시 무효화, 위치 삭제 (로그인 필요)
POST   /shares/{id}/locations   공유 중 내 위치 보내기, 5초마다 (로그인 필요)
GET    /shares/{token}          보호자가 링크로 위치 보기 (로그인 없음)
모든 요청에서 먼저 만료 여부를 확인함 (타이머 없이 이 시점에 판단). 끝난 공유는 410 SHARE_GONE + 종료 사유만
"""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Path, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import SHARE_EXPIRE_MIN
from ..db import get_db
from ..errors import ApiError
from ..models import Guardian, Share, User, now_utc, to_ms
from ..schemas import LastPos, LocationIn, PublicDest, PublicShareOut, ShareIn, ShareOut
from ..security import current_user, hash_share_token, new_share_token
from .guardians import get_owned

router = APIRouter(prefix="/shares", tags=["위치공유"])


# ── 여러 API 에서 같이 쓰는 도우미 (sos.py 도 사용) ──
def gone(s: Share):
    """끝난 공유 → 410 SHARE_GONE. 위치는 주지 않고 상태·종료 사유만 (만료는 status=expired, reason 없음)"""
    msg = {"arrived": "사용자가 목적지에 도착해 공유 종료", "user": "사용자가 공유를 종료함",
           "sos": "긴급(SOS) 공유로 바뀌어 이 링크는 종료됨"}.get(s.reason, "공유 시간(60분)이 지나 링크 만료")
    return ApiError(410, "SHARE_GONE", msg, status=s.status, reason=s.reason)


def last_pos(s: Share):
    if s.last_lat is None:
        return None
    return LastPos(lat=s.last_lat, lng=s.last_lng, accuracy=s.last_accuracy, at=to_ms(s.last_at))


def share_out(s: Share, token: str | None = None) -> ShareOut:
    return ShareOut(id=s.id, token=token, type=s.type, guardian_ids=[g.id for g in s.guardians],
                    started_at=to_ms(s.started_at), expires_at=to_ms(s.expires_at),
                    status=s.status, reason=s.reason, last=last_pos(s))


def active_shares(db: Session, user: User) -> list[Share]:
    """이 사용자의 진행 중인 공유 (만료된 건 이 자리에서 만료 처리)"""
    rows = db.scalars(select(Share).where(Share.user_id == user.login_id, Share.status == "active")).all()
    return [s for s in rows if not s.expire_if_due()]


def open_share(db: Session, user: User, kind: str, guardians: list[Guardian], pos=None, dest=None, route=None,
               end_reason="user"):
    """새 공유 만들기. 한 사람당 진행 중인 공유는 하나만 → 이전 공유는 end_reason 으로 끝냄
    (일반 공유를 새로 시작하면 user, SOS 로 바뀌면 sos). (공유, 토큰 원문) 을 돌려줌"""
    for old in active_shares(db, user):
        old.close(end_reason)
    token = new_share_token()
    now = now_utc()
    s = Share(user_id=user.login_id, type=kind, status="active", token_hash=hash_share_token(token), started_at=now,
              expires_at=now + timedelta(minutes=SHARE_EXPIRE_MIN) if kind == "normal" else None,  # SOS 공유는 상황 종료 때까지
              guardians=list(guardians))
    if pos is not None:
        s.last_lat, s.last_lng, s.last_at = pos.lat, pos.lng, now
    if dest is not None:
        s.dest_name, s.dest_lat, s.dest_lng = dest.name, dest.lat, dest.lng
    if route:
        s.route = [[round(a, 6), round(b, 6)] for a, b in route]
    db.add(s)
    db.flush()  # id 를 받기 위해 DB에 먼저 반영 (저장 확정은 commit 에서)
    return s, token


def my_share(db: Session, user: User, share_id: int) -> Share:
    """내 공유 하나 (없음 → 404, 남의 것 → 403)"""
    s = db.get(Share, share_id)
    if s is None:
        raise ApiError(404, "NOT_FOUND", "공유 없음")
    if s.user_id != user.login_id:
        raise ApiError(403, "FORBIDDEN", "다른 사용자의 공유")
    return s


# ── API ──
@router.post("", response_model=ShareOut, status_code=201)
def create_share(body: ShareIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.type == "normal" and user.location_consent is not True:
        raise ApiError(403, "CONSENT_REQUIRED", "위치 수집 동의 필요. 내 정보에서 변경 가능")
    ids = sorted(set(body.guardian_ids))
    if not ids:
        raise ApiError(422, "INVALID_INPUT", "공유할 보호자 1명 이상 선택 필요")
    guardians = [get_owned(db, user, gid) for gid in ids]  # 없는 번호 404, 남의 보호자 403
    s, token = open_share(db, user, body.type, guardians, body.pos, body.dest, body.route)
    db.commit()
    return share_out(s, token)


@router.delete("/{share_id}", status_code=204)
def end_share(share_id: int, reason: Literal["user", "arrived", "sos"] = Query("user"),
              user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = my_share(db, user, share_id)
    if not s.expire_if_due():
        s.close(reason)  # 이미 끝난 공유면 아무것도 안 함
    db.commit()
    return Response(status_code=204)


@router.post("/{share_id}/locations", status_code=204)
def send_location(share_id: int, body: LocationIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = my_share(db, user, share_id)
    s.expire_if_due()
    if not s.is_active():
        db.commit()
        raise gone(s)
    s.last_lat, s.last_lng, s.last_accuracy, s.last_at = body.lat, body.lng, body.accuracy, now_utc()
    db.commit()
    return Response(status_code=204)


@router.get("/{token}", response_model=PublicShareOut)
def view_share(response: Response, token: str = Path(max_length=100), db: Session = Depends(get_db)):
    """보호자 조회: 링크 토큰만으로 확인 (로그인 없음). 끝났거나 만료된 링크는 위치 없이 이유만 알려줌"""
    response.headers["Cache-Control"] = "no-store"  # 브라우저·중간 서버가 위치를 저장해 두지 않게
    s = db.scalar(select(Share).where(Share.token_hash == hash_share_token(token)))
    if s is None:
        raise ApiError(404, "NOT_FOUND", "잘못된 링크. 링크 주소 확인 필요")
    if s.expire_if_due():
        db.commit()
    if not s.is_active():
        raise gone(s)
    dest = PublicDest(name=s.dest_name, lat=s.dest_lat, lng=s.dest_lng) if s.dest_lat is not None else None
    return PublicShareOut(status="active", type=s.type, name=s.user.name, started_at=to_ms(s.started_at),
                          expires_at=to_ms(s.expires_at), last=last_pos(s), dest=dest, route=s.route)
