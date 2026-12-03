"""S3 보호자 규칙 (구현설계서 3.8.7): 본인 보호자만 다룸 (SR-02). 없는 번호 404, 남의 보호자 403"""
import re

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.errors import AppError
from ..models import Guardian
from ..repositories import guardian_repo
from ..schemas import PHONE_RE, GuardianOut

MAX_GUARDIANS = 20  # 한 공유에 고를 수 있는 보호자 수(20명)와 같게


def out(g: Guardian) -> GuardianOut:
    return GuardianOut(id=g.id, name=g.name, phone=g.phone, receive=g.receive is not False)


def normalize_phone(phone: str) -> str:
    """숫자만 남긴 번호 (10~11자리). 형식이 맞지 않으면 422 (요청 검사에서 이미 거르지만 서비스에서도 한 번 더)"""
    digits = re.sub(r"\D", "", phone)
    if not PHONE_RE.match(digits):
        raise AppError(422, "INVALID_INPUT", "휴대전화 번호 형식이 아니에요 (예: 010-1234-5678)")
    return digits


def get_owned(db: Session, user_id: str, guardian_id: int) -> Guardian:
    """내 보호자 하나 (없음 → 404, 남의 것 → 403). S4·S5 도 사용"""
    g = guardian_repo.get(db, guardian_id)
    if g is None:
        raise AppError(404, "NOT_FOUND", "이미 삭제된 보호자예요")
    if g.user_id != user_id:
        raise AppError(403, "FORBIDDEN", "다른 사용자의 보호자예요")
    return g


def _commit_or_duplicate(db: Session):
    try:
        db.commit()
    except IntegrityError:  # 같은 번호를 거의 동시에 두 번 보낸 경우 (DB 의 UNIQUE 가 막음)
        db.rollback()
        raise AppError(409, "GUARDIAN_DUPLICATED", "이미 등록된 연락처예요") from None


def list_guardians(db: Session, user_id: str) -> list[GuardianOut]:
    return [out(g) for g in guardian_repo.list_by_user(db, user_id)]


def add_guardian(db: Session, user_id: str, name: str, phone: str, receive: bool | None = None) -> GuardianOut:
    """새 보호자는 위치 받기가 체크된 상태로 시작 (등록 창에서 풀었으면 receive=False)"""
    phone = normalize_phone(phone)
    if guardian_repo.count_by_user(db, user_id) >= MAX_GUARDIANS:
        raise AppError(422, "INVALID_INPUT", f"보호자는 {MAX_GUARDIANS}명까지 등록할 수 있어요")
    if guardian_repo.exists_phone(db, user_id, phone):
        raise AppError(409, "GUARDIAN_DUPLICATED", "이미 등록된 연락처예요")
    g = guardian_repo.insert(db, user_id, name, phone, receive is not False)
    _commit_or_duplicate(db)
    return out(g)


def update_guardian(db: Session, user_id: str, guardian_id: int, name: str, phone: str, receive: bool | None = None) -> GuardianOut:
    """이름·번호 수정, 위치 받기 체크 바꾸기 (체크를 바꾸면 다음 공유부터 적용. 진행 중인 공유는 그대로)"""
    phone = normalize_phone(phone)
    g = get_owned(db, user_id, guardian_id)
    if guardian_repo.exists_phone(db, user_id, phone, exclude_id=g.id):
        raise AppError(409, "GUARDIAN_DUPLICATED", "이미 등록된 연락처예요")
    g = guardian_repo.update(db, g.id, name, phone, receive)
    _commit_or_duplicate(db)
    return out(g)


def remove_guardian(db: Session, user_id: str, guardian_id: int):
    """신규 공유 대상에서 빠짐. 이미 만든 공유 링크는 종료·만료 때까지 그대로 (구현설계서 3.6)"""
    g = get_owned(db, user_id, guardian_id)
    guardian_repo.delete(db, g.id)
    db.commit()
