"""sos 테이블 접근 (구현설계서 3.8.9)"""
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import Sos


def insert(db: Session, user_id: str, share_id: int | None, lat: float | None, lng: float | None,
           located_at: datetime | None, stale: bool, share_status: str, started_at: datetime) -> Sos:
    ev = Sos(user_id=user_id, share_id=share_id, lat=lat, lng=lng, located_at=located_at, stale=stale,
             share_status=share_status, started_at=started_at)
    db.add(ev)
    db.flush()
    return ev


def get(db: Session, sos_id: int) -> Sos | None:
    return db.get(Sos, sos_id)


def get_active_by_user(db: Session, user_id: str) -> Sos | None:
    """종료되지 않은 SOS (가장 최근 것)"""
    return db.scalar(select(Sos).where(Sos.user_id == user_id, Sos.ended_at.is_(None))
                     .order_by(Sos.started_at.desc()).limit(1))


def attach_share(db: Session, ev: Sos, share_id: int):
    """SOS 기록에 나중에 만든 긴급 공유를 연결 (상황 종료 때 함께 끝나게)"""
    ev.share_id = share_id
    ev.share_status = "shared"
    db.flush()
    db.refresh(ev)


def mark_ended(db: Session, ev: Sos, ended_at: datetime):
    ev.ended_at = ended_at


def delete_ended_before(db: Session, cutoff: datetime) -> int:
    return db.execute(delete(Sos).where(Sos.ended_at.is_not(None), Sos.ended_at < cutoff)).rowcount


def list_by_user(db: Session, user_id: str) -> list[Sos]:
    """내 SOS 기록 (최근 것부터). 종료된 SOS 는 30일 뒤 자동 삭제"""
    return db.scalars(select(Sos).where(Sos.user_id == user_id).order_by(Sos.started_at.desc())).all()


def delete_ended_by_user(db: Session, user_id: str) -> int:
    """종료된 SOS 기록 삭제. 진행 중인 SOS 는 그대로"""
    return db.execute(delete(Sos).where(Sos.user_id == user_id, Sos.ended_at.is_not(None))).rowcount
