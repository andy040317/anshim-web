"""email_codes 테이블 접근 (회원가입 이메일 인증번호, 설계 결정). SQL 만, commit 안 함"""
from datetime import datetime

from sqlalchemy import delete as sql_delete
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..models import EmailCode


def get(db: Session, email: str) -> EmailCode | None:
    return db.get(EmailCode, email)


def upsert(db: Session, email: str, code_hash: str, sent_at: datetime, expires_at: datetime) -> EmailCode:
    """새 번호로 바꿈 (틀린 횟수·인증 시각은 처음부터)"""
    row = db.get(EmailCode, email)
    if row is None:
        row = EmailCode(email=email)
        db.add(row)
    row.code_hash, row.sent_at, row.expires_at, row.attempts, row.verified_at = code_hash, sent_at, expires_at, 0, None
    return row


def mark_verified(db: Session, row: EmailCode, at: datetime):
    row.verified_at = at


def add_attempt(db: Session, row: EmailCode) -> int:
    row.attempts = (row.attempts or 0) + 1
    return row.attempts


def delete(db: Session, email: str):
    db.execute(sql_delete(EmailCode).where(EmailCode.email == email))


def delete_stale(db: Session, expired_before: datetime, verified_before: datetime) -> int:
    """못 쓰게 된 번호 삭제: 인증 안 하고 만료됐거나, 인증했는데 가입 기한이 지난 것"""
    q = sql_delete(EmailCode).where(or_(
        (EmailCode.verified_at.is_(None)) & (EmailCode.expires_at < expired_before),
        (EmailCode.verified_at.is_not(None)) & (EmailCode.verified_at < verified_before)))
    return db.execute(q).rowcount
