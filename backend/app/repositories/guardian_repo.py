"""guardians 테이블 접근 (구현설계서 3.8.7)"""
from sqlalchemy import delete as sql_delete
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Guardian


def list_by_user(db: Session, user_id: str) -> list[Guardian]:
    return db.scalars(select(Guardian).where(Guardian.user_id == user_id).order_by(Guardian.id)).all()


def count_by_user(db: Session, user_id: str) -> int:
    return db.scalar(select(func.count()).select_from(Guardian).where(Guardian.user_id == user_id))


def get(db: Session, guardian_id: int) -> Guardian | None:
    return db.get(Guardian, guardian_id)


def list_receivers(db: Session, user_id: str) -> list[Guardian]:
    """위치 받기를 체크한 보호자만 (SOS 긴급 공유 대상)"""
    return db.scalars(select(Guardian).where(Guardian.user_id == user_id, Guardian.receive.is_(True)).order_by(Guardian.id)).all()


def insert(db: Session, user_id: str, name: str, phone: str, receive: bool = True) -> Guardian:
    g = Guardian(user_id=user_id, name=name, phone=phone, receive=receive)
    db.add(g)
    return g


def update(db: Session, guardian_id: int, name: str, phone: str, receive: bool | None = None) -> Guardian:
    """receive 가 None 이면 위치 받기 체크는 그대로 둠"""
    g = db.get(Guardian, guardian_id)
    g.name, g.phone = name, phone
    if receive is not None:
        g.receive = receive
    return g


def set_receive(db: Session, guardians: list[Guardian]):
    """이 보호자들의 위치 받기를 체크 (SOS 화면에서 고른 보호자)"""
    for g in guardians:
        g.receive = True


def delete(db: Session, guardian_id: int):
    """공유 연결표(share_guardians)의 행은 ON DELETE CASCADE 로 지워짐. 공유 자체는 그대로 (구현설계서 5.2)"""
    db.execute(sql_delete(Guardian).where(Guardian.id == guardian_id))


def exists_phone(db: Session, user_id: str, phone: str, exclude_id: int | None = None) -> bool:
    q = select(Guardian.id).where(Guardian.user_id == user_id, Guardian.phone == phone)
    if exclude_id is not None:
        q = q.where(Guardian.id != exclude_id)
    return db.scalar(q) is not None
