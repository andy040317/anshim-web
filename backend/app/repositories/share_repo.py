"""shares·share_guardians 테이블 접근 (구현설계서 3.8.8)
공유가 끝나면 행은 남기고(7일, 410 + 종료 사유 안내용) 위치·목적지·경로만 비움 (mark_ended)"""
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import Guardian, Share


def insert(db: Session, user_id: str, token_hash: str, type: str, started_at: datetime, expires_at: datetime | None,
           pos=None, dest=None, route=None) -> Share:
    """pos: LatLng(있으면 마지막 위치로), dest: DestIn, route: [[위도, 경도], ...]"""
    s = Share(user_id=user_id, type=type, status="active", token_hash=token_hash, started_at=started_at,
              expires_at=expires_at)
    if pos is not None:
        s.last_lat, s.last_lng, s.last_at = pos.lat, pos.lng, started_at
    if dest is not None:
        s.dest_name, s.dest_lat, s.dest_lng = dest.name, dest.lat, dest.lng
    if route:
        s.route = [[round(a, 6), round(b, 6)] for a, b in route]
    db.add(s)
    db.flush()  # id 를 받기 위해 DB 에 먼저 반영 (저장 확정은 service 의 commit)
    return s


def link_guardians(db: Session, share: Share, guardians: list[Guardian]):
    """받는 보호자 연결 (share_guardians)"""
    share.guardians = list(guardians)


def get(db: Session, share_id: int) -> Share | None:
    return db.get(Share, share_id)


def get_by_token_hash(db: Session, token_hash: str) -> Share | None:
    return db.scalar(select(Share).where(Share.token_hash == token_hash))


def update_last_location(db: Session, share: Share, lat: float, lng: float, accuracy: float | None, at: datetime):
    """마지막 위치 1건 덮어쓰기 (IDR-03)"""
    share.last_lat, share.last_lng, share.last_accuracy, share.last_at = lat, lng, accuracy, at


def set_sos(db: Session, share: Share):
    """진행 중인 공유를 긴급(SOS) 공유로 바꿈: 종류 sos, 만료 시각 없음(상황 종료 때까지). 토큰·위치·목적지·경로는 그대로"""
    share.type, share.expires_at = "sos", None


def mark_ended(db: Session, share: Share, status: str, reason: str | None, ended_at: datetime):
    """status(ended·expired)·reason·ended_at 을 기록하고 last_*, dest_*, route 를 비움"""
    share.status, share.reason, share.ended_at = status, reason, ended_at
    share.last_lat = share.last_lng = share.last_accuracy = share.last_at = None
    share.dest_name = share.dest_lat = share.dest_lng = None
    share.route = None


def list_active_by_user(db: Session, user_id: str) -> list[Share]:
    return db.scalars(select(Share).where(Share.user_id == user_id, Share.status == "active")).all()


def list_overdue(db: Session, now: datetime) -> list[Share]:
    """만료 시각이 지났는데 아직 active 로 남은 공유 (아무도 조회하지 않은 경우, 정리 작업이 만료 처리)"""
    return db.scalars(select(Share).where(Share.status == "active", Share.expires_at.is_not(None),
                                          Share.expires_at <= now)).all()


def delete_ended_before(db: Session, cutoff: datetime) -> int:
    """ended_at 이 기준 시각보다 이른 종료·만료 공유 삭제. share_guardians 는 CASCADE, sos.share_id 는 SET NULL"""
    return db.execute(delete(Share).where(Share.ended_at.is_not(None), Share.ended_at < cutoff)).rowcount


def list_by_user(db: Session, user_id: str) -> list[Share]:
    """내 공유 기록 (최근 것부터). 종료·만료된 공유는 7일 뒤 자동 삭제 (sos_service.purge_old)"""
    return db.scalars(select(Share).where(Share.user_id == user_id).order_by(Share.started_at.desc())).all()


def delete_ended_by_user(db: Session, user_id: str) -> int:
    """끝난(종료·만료) 공유 기록 삭제. 진행 중인 공유는 그대로"""
    return db.execute(delete(Share).where(Share.user_id == user_id, Share.status != "active")).rowcount
