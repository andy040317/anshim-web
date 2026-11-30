"""sessions 테이블 접근 (구현설계서 3.8.5). id = 쿠키 값(원문)의 SHA-256 해시"""
from datetime import datetime

from sqlalchemy import delete as sql_delete
from sqlalchemy.orm import Session

from ..models import AuthSession


def create(db: Session, session_id: str, user_id: str, expires_at: datetime) -> AuthSession:
    s = AuthSession(id=session_id, user_id=user_id, expires_at=expires_at)
    db.add(s)
    return s


def get(db: Session, session_id: str) -> AuthSession | None:
    return db.get(AuthSession, session_id)


def delete(db: Session, session_id: str):
    db.execute(sql_delete(AuthSession).where(AuthSession.id == session_id))


def delete_by_user(db: Session, user_id: str):
    """그 사용자의 로그인을 모두 끊음 (임시 비밀번호를 보냈을 때)"""
    db.execute(sql_delete(AuthSession).where(AuthSession.user_id == user_id))


def delete_expired(db: Session, now: datetime) -> int:
    return db.execute(sql_delete(AuthSession).where(AuthSession.expires_at <= now)).rowcount
