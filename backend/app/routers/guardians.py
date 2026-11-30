"""보호자 관리 API (UC-05 / FR-09, IDR-05, 구현설계서 3.8.7)
본인 보호자만 조회·수정·삭제 (SR-02). 없는 번호는 404, 남의 보호자는 403
전화번호는 숫자만 10~11자리로 저장. 같은 번호를 두 번 등록하면 409 GUARDIAN_DUPLICATED
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..models import Guardian, User
from ..schemas import GuardianIn, GuardianOut
from ..security import current_user

router = APIRouter(prefix="/guardians", tags=["보호자"])

MAX_GUARDIANS = 20  # 한 공유에 고를 수 있는 보호자 수(20명)와 같게


def out(g: Guardian) -> GuardianOut:
    return GuardianOut(id=g.id, name=g.name, phone=g.phone)


def get_owned(db: Session, user: User, guardian_id: int) -> Guardian:
    """내 보호자 하나 (없음 → 404, 남의 것 → 403). 공유·SOS 에서도 씀"""
    g = db.get(Guardian, guardian_id)
    if g is None:
        raise ApiError(404, "NOT_FOUND", "이미 삭제된 보호자")
    if g.user_id != user.login_id:
        raise ApiError(403, "FORBIDDEN", "다른 사용자의 보호자")
    return g


def phone_taken(db: Session, user: User, phone: str, exclude_id: int | None = None) -> bool:
    q = select(Guardian.id).where(Guardian.user_id == user.login_id, Guardian.phone == phone)
    if exclude_id is not None:
        q = q.where(Guardian.id != exclude_id)
    return db.scalar(q) is not None


def commit_or_duplicate(db: Session):
    try:
        db.commit()
    except IntegrityError:  # 같은 번호를 거의 동시에 두 번 보낸 경우 (DB 의 UNIQUE 가 막음)
        db.rollback()
        raise ApiError(409, "GUARDIAN_DUPLICATED", "이미 등록된 연락처")


@router.get("", response_model=list[GuardianOut])
def list_guardians(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Guardian).where(Guardian.user_id == user.login_id).order_by(Guardian.id))
    return [out(g) for g in rows]


@router.post("", response_model=GuardianOut, status_code=201)
def add_guardian(body: GuardianIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    count = db.scalar(select(func.count()).select_from(Guardian).where(Guardian.user_id == user.login_id))
    if count >= MAX_GUARDIANS:
        raise ApiError(422, "INVALID_INPUT", f"보호자는 {MAX_GUARDIANS}명까지 등록 가능")
    if phone_taken(db, user, body.phone):
        raise ApiError(409, "GUARDIAN_DUPLICATED", "이미 등록된 연락처")
    g = Guardian(user_id=user.login_id, name=body.name, phone=body.phone)
    db.add(g)
    commit_or_duplicate(db)
    return out(g)


@router.put("/{guardian_id}", response_model=GuardianOut)
def update_guardian(guardian_id: int, body: GuardianIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = get_owned(db, user, guardian_id)
    if phone_taken(db, user, body.phone, exclude_id=g.id):
        raise ApiError(409, "GUARDIAN_DUPLICATED", "이미 등록된 연락처")
    g.name, g.phone = body.name, body.phone
    commit_or_duplicate(db)
    return out(g)


@router.delete("/{guardian_id}", status_code=204)
def delete_guardian(guardian_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = get_owned(db, user, guardian_id)
    db.delete(g)  # 신규 공유 대상에서 빠짐. 이미 만든 공유 링크는 종료·만료 때까지 그대로 (구현설계서 3.6)
    db.commit()
    return Response(status_code=204)
