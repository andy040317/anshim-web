"""저장한 장소 규칙 (설계 결정): 집 1곳 + 즐겨찾기 최대 30곳. 내 것만 다룸 (없음 404, 남의 것 403)
집을 다시 저장하면 새 집을 하나 더 만들지 않고 위치·이름을 바꿈. 탈퇴하면 DB 의 ON DELETE CASCADE 로 함께 삭제"""
from sqlalchemy.orm import Session

from ..core.errors import AppError
from ..models import Favorite, User
from ..repositories import favorite_repo
from ..schemas import FavoriteIn, FavoriteOut

MAX_FAVS = 30


def out(f: Favorite) -> FavoriteOut:
    return FavoriteOut(id=f.id, kind=f.kind, name=f.name, addr=f.addr or "", lat=f.lat, lng=f.lng)


def _owned(db: Session, user: User, fav_id: int) -> Favorite:
    f = favorite_repo.get(db, fav_id)
    if f is None:
        raise AppError(404, "NOT_FOUND", "이미 삭제된 장소예요")
    if f.user_id != user.login_id:
        raise AppError(403, "FORBIDDEN", "다른 사용자의 장소예요")
    return f


def list_places(db: Session, user: User) -> list[FavoriteOut]:
    return [out(f) for f in favorite_repo.list_by_user(db, user.login_id)]


def add_place(db: Session, user: User, data: FavoriteIn) -> FavoriteOut:
    if data.kind == "home":
        home = favorite_repo.get_home(db, user.login_id)
        if home is not None:  # 집은 하나만 → 위치·이름·주소를 바꿈
            home.name, home.addr, home.lat, home.lng = data.name, data.addr, data.lat, data.lng
            db.commit()
            return out(home)
        f = favorite_repo.insert(db, user.login_id, "home", data.name, data.addr, data.lat, data.lng, 0)
    else:
        if favorite_repo.count_favs(db, user.login_id) >= MAX_FAVS:
            raise AppError(422, "INVALID_INPUT", f"즐겨찾기는 {MAX_FAVS}곳까지 저장할 수 있어요")
        f = favorite_repo.insert(db, user.login_id, "fav", data.name, data.addr, data.lat, data.lng,
                                 favorite_repo.next_sort(db, user.login_id))
    db.commit()
    return out(f)


def rename_place(db: Session, user: User, fav_id: int, name: str) -> FavoriteOut:
    f = _owned(db, user, fav_id)
    f.name = name
    db.commit()
    return out(f)


def remove_place(db: Session, user: User, fav_id: int):
    favorite_repo.delete(db, _owned(db, user, fav_id))
    db.commit()


def reorder(db: Session, user: User, ids: list[int]) -> list[FavoriteOut]:
    """즐겨찾기 순서 바꾸기: ids 순서대로 0, 1, 2 … (목록에 없는 내 즐겨찾기는 그 뒤에 원래 순서대로)"""
    mine = [f for f in favorite_repo.list_by_user(db, user.login_id) if f.kind == "fav"]
    by_id = {f.id: f for f in mine}
    if any(i not in by_id for i in ids):
        raise AppError(404, "NOT_FOUND", "목록에 없는 장소가 있어요")
    ordered = [by_id[i] for i in dict.fromkeys(ids)] + [f for f in mine if f.id not in ids]
    for i, f in enumerate(ordered):
        f.sort = i
    db.commit()
    return list_places(db, user)
