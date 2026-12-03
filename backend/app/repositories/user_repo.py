"""users 테이블 접근 (구현설계서 3.8.5·3.8.6). SQL 만 다루고 commit 하지 않음"""
from sqlalchemy import delete as sql_delete
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import User


def get_by_login_id(db: Session, login_id: str) -> User | None:
    return db.get(User, login_id)


def get_by_id(db: Session, user_id: str) -> User | None:
    """사용자 ID = 로그인 아이디 (users 의 기본키)"""
    return db.get(User, user_id)


def get_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email))


def create(db: Session, login_id: str, pw_hash: str, name: str, email: str) -> User:
    """아이디·이메일이 이미 있으면 commit 할 때 IntegrityError"""
    u = User(login_id=login_id, pw_hash=pw_hash, name=name, email=email)
    db.add(u)
    return u


def update_password(db: Session, login_id: str, pw_hash: str):
    u = db.get(User, login_id)
    if u is not None:
        u.pw_hash = pw_hash


def update_location_consent(db: Session, user_id: str, value: bool):
    u = db.get(User, user_id)
    if u is not None:
        u.location_consent = value


def delete(db: Session, user_id: str):
    """users 행 하나만 지움. 세션·보호자·공유·SOS·경로는 DB 의 ON DELETE CASCADE 로 함께 지워짐 (구현설계서 5.2)"""
    db.execute(sql_delete(User).where(User.login_id == user_id))


def update_profile(db: Session, u: User, name: str | None, nickname: str | None, email: str | None):
    """보낸 칸만 바꿈 (None = 그대로). nickname 이 빈 글자면 닉네임을 지움(NULL)"""
    if name is not None:
        u.name = name
    if nickname is not None:
        u.nickname = nickname or None
    if email is not None:
        u.email = email


def set_avatar(db: Session, u: User, image: str | None):
    u.avatar = image
