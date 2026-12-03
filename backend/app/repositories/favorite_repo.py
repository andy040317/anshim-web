"""favorites 테이블 접근 (저장한 장소, 설계 결정). SQL 만, commit 안 함"""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Favorite


def list_by_user(db: Session, user_id: str) -> list[Favorite]:
    """집이 먼저, 그다음 즐겨찾기 순서(sort)대로"""
    return db.scalars(select(Favorite).where(Favorite.user_id == user_id)
                      .order_by((Favorite.kind != "home"), Favorite.sort, Favorite.id)).all()


def get(db: Session, fav_id: int) -> Favorite | None:
    return db.get(Favorite, fav_id)


def get_home(db: Session, user_id: str) -> Favorite | None:
    return db.scalar(select(Favorite).where(Favorite.user_id == user_id, Favorite.kind == "home").limit(1))


def count_favs(db: Session, user_id: str) -> int:
    return db.scalar(select(func.count()).select_from(Favorite).where(Favorite.user_id == user_id, Favorite.kind == "fav"))


def next_sort(db: Session, user_id: str) -> int:
    """새 즐겨찾기는 맨 아래로"""
    m = db.scalar(select(func.max(Favorite.sort)).where(Favorite.user_id == user_id, Favorite.kind == "fav"))
    return (m if m is not None else -1) + 1


def insert(db: Session, user_id: str, kind: str, name: str, addr: str, lat: float, lng: float, sort: int) -> Favorite:
    f = Favorite(user_id=user_id, kind=kind, name=name, addr=addr, lat=lat, lng=lng, sort=sort)
    db.add(f)
    db.flush()  # id 를 받기 위해
    return f


def delete(db: Session, f: Favorite):
    db.delete(f)
