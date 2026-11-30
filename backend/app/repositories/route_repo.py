"""routes 테이블 접근 (구현설계서 3.8.11). 경로 추천 기록, 30일 보관"""
from datetime import datetime

from sqlalchemy import delete
from sqlalchemy.orm import Session

from ..models import RouteRecord


def save(db: Session, user_id: str, origin, dest, hour: int, result: dict) -> RouteRecord:
    """origin·dest: {lat, lng}"""
    rec = RouteRecord(user_id=user_id, origin_lat=origin["lat"], origin_lng=origin["lng"],
                      dest_lat=dest["lat"], dest_lng=dest["lng"], hour=hour, result=result)
    db.add(rec)
    return rec


def delete_before(db: Session, cutoff: datetime) -> int:
    """requested_at 이 기준 시각보다 이른 기록 삭제"""
    return db.execute(delete(RouteRecord).where(RouteRecord.requested_at < cutoff)).rowcount
