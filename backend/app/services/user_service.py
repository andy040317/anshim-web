"""S2 내 정보 규칙 (구현설계서 3.8.6): 위치 동의, 회원 탈퇴
+ 내 정보 수정(이름·닉네임·이메일), 프로필 사진, 위치공유·SOS 기록 보기·삭제 (설계 결정, 개인정보 관리 화면)"""
import base64
import re

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.errors import AppError
from ..core.security import hash_password, hash_token, verify_password
from ..models import User, to_ms
from ..repositories import email_code_repo, session_repo, share_repo, sos_repo, user_repo
from ..schemas import ProfileIn, RecordsOut, ShareRecord, SosRecord, UserOut
from . import share_service
from .auth_service import _email_verified, user_out

AVATAR_MAX_BYTES = 300_000  # 512×512 JPEG 는 보통 50~150KB
AVATAR_RE = re.compile(r"^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$")
# 파일 앞부분 표시(매직 넘버)로 진짜 그림인지 확인
AVATAR_MAGIC = {"jpeg": (b"\xff\xd8\xff",), "png": (b"\x89PNG",), "webp": (b"RIFF",)}


def get_profile(user: User) -> UserOut:
    return user_out(user)


def set_location_consent(db: Session, user: User, location: bool) -> UserOut:
    """동의를 거두면 진행 중인 공유를 종료하고 위치·목적지·경로를 비움 (SR-01)"""
    user_repo.update_location_consent(db, user.login_id, location)
    if not location:
        share_service.end_all_active(db, user.login_id, "user")
    db.commit()
    return user_out(user)


def change_password(db: Session, user: User, current_pw: str, new_pw: str, session_token: str | None):
    """비밀번호 바꾸기 (설계 결정). 지금 비밀번호가 맞아야 하고, 바꾸면 지금 기기를 뺀 다른 기기의 로그인은 끊음
    (비밀번호가 새어 다른 사람이 로그인해 있었다면 그 로그인도 끝나게)"""
    if not verify_password(current_pw, user.pw_hash):
        raise AppError(403, "FORBIDDEN", "현재 비밀번호가 맞지 않아요")
    if current_pw == new_pw:
        raise AppError(422, "INVALID_INPUT", "현재 비밀번호와 다른 비밀번호를 입력해 주세요")
    user_repo.update_password(db, user.login_id, hash_password(new_pw))
    session_repo.delete_by_user_except(db, user.login_id, hash_token(session_token) if session_token else None)
    db.commit()


def withdraw(db: Session, user: User, pw: str):
    """회원 탈퇴
    1) 비밀번호가 맞아야 함 (잠금 풀린 폰을 다른 사람이 만져 탈퇴되는 것을 막음) → 틀리면 403 FORBIDDEN
    2) SOS 가 진행 중이면 막음 → 409 SOS_ACTIVE + sosId (앱이 바로 종료할 수 있게)
    3) users 행 하나만 지움. 세션·보호자·공유·SOS·경로는 DB 의 ON DELETE CASCADE 로 함께 지워짐 (구현설계서 5.2)
    """
    if not verify_password(pw, user.pw_hash):
        raise AppError(403, "FORBIDDEN", "비밀번호가 맞지 않아요")
    active = sos_repo.get_active_by_user(db, user.login_id)
    if active is not None:
        raise AppError(409, "SOS_ACTIVE", "SOS 진행 중에는 탈퇴할 수 없어요. SOS를 끝낸 뒤 다시 시도해 주세요", sosId=active.id)
    user_repo.delete(db, user.login_id)
    db.commit()  # 한 트랜잭션: 중간에 오류가 나면 아무것도 지워지지 않음


def update_profile(db: Session, user: User, data: ProfileIn) -> UserOut:
    """이름·닉네임·이메일 중 보낸 칸만 바꿈
    이메일을 바꿀 때: 다른 계정이 쓰는 주소면 409, 새 주소로 인증번호를 확인하지 않았으면 403 (가입 때와 같은 규칙)"""
    email = data.email
    if email is not None and email == user.email:
        email = None  # 같은 주소 → 바꿀 것 없음
    if email is not None:
        if user_repo.get_by_email(db, email) is not None:
            raise AppError(409, "EMAIL_DUPLICATED", "이미 다른 계정이 쓰는 이메일이에요")
        if not _email_verified(db, email):
            raise AppError(403, "EMAIL_NOT_VERIFIED", "새 이메일 인증이 필요해요")
        email_code_repo.delete(db, email)  # 다 쓴 인증 기록은 지움
    user_repo.update_profile(db, user, data.name, data.nickname, email)
    try:
        db.commit()
    except IntegrityError:  # 같은 이메일로 거의 동시에 바꾼 경우
        db.rollback()
        raise AppError(409, "EMAIL_DUPLICATED", "이미 다른 계정이 쓰는 이메일이에요") from None
    return user_out(user)


def set_avatar(db: Session, user: User, image: str | None) -> UserOut:
    """프로필 사진 저장(image) 또는 지우기(None). 형식·크기·파일 앞부분 표시를 확인해 그림이 아니면 422"""
    if image is not None:
        m = AVATAR_RE.match(image)
        if not m:
            raise AppError(422, "INVALID_INPUT", "사진 형식이 아니에요 (JPEG·PNG·WebP)")
        try:
            raw = base64.b64decode(m.group(2), validate=True)
        except ValueError:
            raise AppError(422, "INVALID_INPUT", "사진 형식이 아니에요 (JPEG·PNG·WebP)") from None
        if len(raw) > AVATAR_MAX_BYTES:
            raise AppError(422, "INVALID_INPUT", "사진이 너무 커요 (300KB 이하)")
        if not raw.startswith(AVATAR_MAGIC[m.group(1)]):
            raise AppError(422, "INVALID_INPUT", "사진 형식이 아니에요 (JPEG·PNG·WebP)")
    user_repo.set_avatar(db, user, image)
    db.commit()
    return user_out(user)


def list_records(db: Session, user: User) -> RecordsOut:
    """위치공유·SOS 기록 (최근 것부터). 보관 기간이 지나면 자동으로 지워짐 (공유 7일, SOS 30일)"""
    shares = [ShareRecord(id=s.id, type=s.type, status=s.status, reason=s.reason, started_at=to_ms(s.started_at),
                          ended_at=to_ms(s.ended_at), guardian_count=len(s.guardians))
              for s in share_repo.list_by_user(db, user.login_id)]
    sos = [SosRecord(id=e.id, started_at=to_ms(e.started_at), ended_at=to_ms(e.ended_at), share_status=e.share_status)
           for e in sos_repo.list_by_user(db, user.login_id)]
    return RecordsOut(shares=shares, sos=sos)


def delete_records(db: Session, user: User) -> dict:
    """끝난 위치공유·SOS 기록을 지움. 진행 중인 공유·SOS 는 그대로 (지우면 보호자 화면이 끊기므로)"""
    n_sos = sos_repo.delete_ended_by_user(db, user.login_id)
    n_share = share_repo.delete_ended_by_user(db, user.login_id)
    db.commit()
    return {"shares": n_share, "sos": n_sos}
