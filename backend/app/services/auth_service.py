"""S1 인증 규칙 (구현설계서 3.8.5)
비밀번호는 bcrypt 해시로 저장하고, 로그인하면 난수 세션 토큰을 만들어 그 해시를 sessions 에 남김
아이디·비밀번호 찾기는 계정이 있는지 응답으로 드러나지 않게 항상 같은 결과 (메일은 Brevo, core/mailer.py)
회원가입 전에 이메일 인증번호(6자리)로 본인 이메일인지 확인 (설계 결정): send_email_code → verify_email_code → register
"""
import logging
import secrets
import string
from datetime import timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core import config
from ..core.config import SESSION_DAYS
from ..core.errors import AppError
from ..core.mailer import mail_ready, send_mail
from ..core.security import DUMMY_HASH, hash_password, hash_token, new_session_token, verify_password
from ..models import User, as_utc, now_utc
from ..repositories import email_code_repo, session_repo, user_repo
from ..schemas import SignupIn, UserOut

log = logging.getLogger(__name__)
RESERVED_IDS = {"admin"}  # 쓸 수 없는 아이디
FIND_MSG = "입력한 정보와 맞는 계정이 있으면 가입한 이메일로 안내를 보냈어요"  # 계정이 있는지 드러나지 않게 항상 같은 문구


def user_out(u: User) -> UserOut:
    return UserOut(id=u.login_id, name=u.name, location_consent=u.location_consent, email=u.email,
                   nickname=u.nickname, avatar=u.avatar)


def is_id_available(db: Session, login_id: str) -> bool:
    return login_id not in RESERVED_IDS and user_repo.get_by_login_id(db, login_id) is None


# ── 회원가입 이메일 인증번호 (설계 결정) ──
def _code_hash(email: str, code: str) -> str:
    return hash_token(email + ":" + code)  # 이메일을 섞어서, 같은 번호라도 이메일마다 해시가 다르게


def new_email_code() -> str:
    """6자리 숫자 (000000~999999, 추측하기 어려운 난수)"""
    return f"{secrets.randbelow(1_000_000):06d}"


def send_email_code(db: Session, email: str) -> dict:
    """인증번호를 만들어 메일로 보냄. 이미 가입된 이메일 409, 60초 안에 다시 요청 429
    메일 설정이 없으면: 개발용 설정(EMAIL_CODE_DEV=1)일 때만 번호를 응답에 담아 줌, 아니면 503"""
    if user_repo.get_by_email(db, email) is not None:
        raise AppError(409, "EMAIL_DUPLICATED", "이미 가입된 이메일이에요. 아이디 찾기를 이용해 주세요")
    now = now_utc()
    row = email_code_repo.get(db, email)
    if row is not None:
        wait = config.EMAIL_CODE_RESEND_S - int((now - as_utc(row.sent_at)).total_seconds())
        if wait > 0:
            raise AppError(429, "TOO_MANY_REQUESTS", f"{wait}초 뒤 다시 받을 수 있어요", retryAfter=wait)
    code = new_email_code()
    email_code_repo.upsert(db, email, _code_hash(email, code), now, now + timedelta(minutes=config.EMAIL_CODE_MIN))
    out = {"message": "인증번호를 보냈어요. 메일함(스팸함 포함)을 확인해 주세요",
           "expiresIn": config.EMAIL_CODE_MIN * 60, "resendIn": config.EMAIL_CODE_RESEND_S}
    if mail_ready():
        sent = send_mail(email, "[안심귀갓길] 회원가입 인증번호",
                         f"인증번호: {code}\n{config.EMAIL_CODE_MIN}분 안에 회원가입 화면에 입력해 주세요.\n"
                         "본인이 요청하지 않았다면 이 메일은 무시하세요.")
        if not sent:
            db.rollback()  # 메일이 안 갔으면 번호도 남기지 않음 (바로 다시 받을 수 있게)
            raise AppError(503, "MAIL_FAILED", "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요")
    elif config.EMAIL_CODE_DEV:
        log.warning("메일 설정 없음 → 개발용으로 인증번호를 응답에 담음: %s", email)
        out["devCode"] = code
    else:
        db.rollback()
        raise AppError(503, "MAIL_FAILED", "인증 메일을 보낼 수 없어요 (메일 설정 없음)")
    db.commit()
    return out


def verify_email_code(db: Session, email: str, code: str):
    """번호 확인. 없음·만료 → 422 CODE_EXPIRED, 틀림 → 422 CODE_MISMATCH (5번 틀리면 번호 취소)"""
    row = email_code_repo.get(db, email)
    now = now_utc()
    if row is None or as_utc(row.expires_at) <= now:
        raise AppError(422, "CODE_EXPIRED", "인증번호가 만료됐어요. 다시 받아 주세요")
    if row.verified_at is not None:
        return  # 이미 인증함
    if row.code_hash != _code_hash(email, code.strip()):
        tries = email_code_repo.add_attempt(db, row)
        if tries >= config.EMAIL_CODE_MAX_TRY:
            email_code_repo.delete(db, email)
            db.commit()
            raise AppError(422, "CODE_EXPIRED", f"{config.EMAIL_CODE_MAX_TRY}번 틀려 인증번호가 취소됐어요. 다시 받아 주세요")
        db.commit()
        raise AppError(422, "CODE_MISMATCH", f"인증번호가 맞지 않아요 (남은 횟수 {config.EMAIL_CODE_MAX_TRY - tries}번)")
    email_code_repo.mark_verified(db, row, now)
    db.commit()


def _email_verified(db: Session, email: str) -> bool:
    """인증했고, 인증한 지 30분이 안 지났는지"""
    row = email_code_repo.get(db, email)
    return (row is not None and row.verified_at is not None
            and as_utc(row.verified_at) > now_utc() - timedelta(minutes=config.EMAIL_VERIFIED_MIN))


def register(db: Session, data: SignupIn) -> UserOut:
    if not is_id_available(db, data.id):
        raise AppError(409, "ID_DUPLICATED", "이미 사용 중인 아이디예요")
    if user_repo.get_by_email(db, data.email) is not None:
        raise AppError(409, "EMAIL_DUPLICATED", "이미 가입된 이메일이에요. 아이디 찾기를 이용해 주세요")
    if not _email_verified(db, data.email):
        raise AppError(403, "EMAIL_NOT_VERIFIED", "이메일 인증이 필요해요")
    u = user_repo.create(db, data.id, hash_password(data.pw), data.name, data.email)
    email_code_repo.delete(db, data.email)  # 다 쓴 인증 기록은 지움
    try:
        db.commit()
    except IntegrityError:  # 같은 아이디·이메일로 거의 동시에 가입한 경우
        db.rollback()
        raise AppError(409, "ID_DUPLICATED", "이미 사용 중인 아이디예요. 다른 아이디로 중복 확인해 주세요") from None
    return user_out(u)


def login(db: Session, login_id: str, pw: str):
    """(UserOut, 세션 토큰 원문, 만료 시각). 토큰 원문은 쿠키로만 내려가고 DB 에는 해시만 남음"""
    user = user_repo.get_by_login_id(db, login_id.strip())
    ok = verify_password(pw, user.pw_hash if user else DUMMY_HASH)
    if not user or not ok:  # 아이디 없음과 비밀번호 틀림을 같은 응답으로
        raise AppError(401, "UNAUTHORIZED", "아이디 또는 비밀번호가 맞지 않아요")
    token = new_session_token()
    expires_at = now_utc() + timedelta(days=SESSION_DAYS)
    session_repo.create(db, hash_token(token), user.login_id, expires_at)
    db.commit()
    return user_out(user), token, expires_at


def logout(db: Session, token: str | None):
    """쿠키에 해당하는 세션 행을 지움 (쿠키가 없어도 오류 아님)"""
    if token:
        session_repo.delete(db, hash_token(token))
        db.commit()


def send_id_reminder(db: Session, email: str):
    """가입된 이메일이면 아이디를 메일로 보냄. 발송 실패는 mailer 가 기록만 남김 (응답은 같게)"""
    user = user_repo.get_by_email(db, email.strip().lower())
    if user is not None:
        send_mail(user.email, "[안심귀갓길] 아이디 안내",
                  f"{user.name}님의 아이디는 {user.login_id} 입니다.\n본인이 요청하지 않았다면 이 메일은 무시하세요.")


def temp_password() -> str:
    """임시 비밀번호: 영문 8자 + 숫자 4자를 섞은 12자 (비밀번호 규칙을 만족)"""
    chars = [secrets.choice(string.ascii_letters) for _ in range(8)] + [secrets.choice(string.digits) for _ in range(4)]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def reset_password(db: Session, login_id: str, email: str):
    """아이디·이메일이 맞으면 임시 비밀번호를 메일로. 메일이 보내졌을 때만 비밀번호를 바꿈 (안 가면 계정이 잠기는 일을 막음)"""
    user = user_repo.get_by_login_id(db, login_id.strip())
    if user is None or user.email != email.strip().lower() or not mail_ready():
        return
    pw = temp_password()
    if send_mail(user.email, "[안심귀갓길] 임시 비밀번호 안내",
                 f"{user.name}님의 임시 비밀번호는 {pw} 입니다.\n로그인한 뒤 비밀번호를 바꿔 주세요.\n"
                 "본인이 요청하지 않았다면 이 메일은 무시하세요."):
        user_repo.update_password(db, user.login_id, hash_password(pw))
        session_repo.delete_by_user(db, user.login_id)  # 다른 기기의 로그인도 끊음
        db.commit()
