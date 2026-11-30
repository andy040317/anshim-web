"""S1 인증 규칙 (구현설계서 3.8.5)
비밀번호는 bcrypt 해시로 저장하고, 로그인하면 난수 세션 토큰을 만들어 그 해시를 sessions 에 남김
아이디·비밀번호 찾기는 계정이 있는지 응답으로 드러나지 않게 항상 같은 결과 (메일은 Brevo, core/mailer.py)
"""
import secrets
import string
from datetime import timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.config import SESSION_DAYS
from ..core.errors import AppError
from ..core.mailer import mail_ready, send_mail
from ..core.security import DUMMY_HASH, hash_password, hash_token, new_session_token, verify_password
from ..models import User, now_utc
from ..repositories import session_repo, user_repo
from ..schemas import SignupIn, UserOut

RESERVED_IDS = {"admin"}  # 쓸 수 없는 아이디
FIND_MSG = "입력한 정보와 맞는 계정이 있으면 가입한 이메일로 안내를 보냄"  # 계정이 있는지 드러나지 않게 항상 같은 문구


def user_out(u: User) -> UserOut:
    return UserOut(id=u.login_id, name=u.name, location_consent=u.location_consent)


def is_id_available(db: Session, login_id: str) -> bool:
    return login_id not in RESERVED_IDS and user_repo.get_by_login_id(db, login_id) is None


def register(db: Session, data: SignupIn) -> UserOut:
    if not is_id_available(db, data.id):
        raise AppError(409, "ID_DUPLICATED", "이미 사용 중인 아이디")
    if user_repo.get_by_email(db, data.email) is not None:
        raise AppError(409, "EMAIL_DUPLICATED", "이미 가입된 이메일. 아이디 찾기 이용")
    u = user_repo.create(db, data.id, hash_password(data.pw), data.name, data.email)
    try:
        db.commit()
    except IntegrityError:  # 같은 아이디·이메일로 거의 동시에 가입한 경우
        db.rollback()
        raise AppError(409, "ID_DUPLICATED", "이미 사용 중인 아이디. 다른 아이디로 중복 확인 필요") from None
    return user_out(u)


def login(db: Session, login_id: str, pw: str):
    """(UserOut, 세션 토큰 원문, 만료 시각). 토큰 원문은 쿠키로만 내려가고 DB 에는 해시만 남음"""
    user = user_repo.get_by_login_id(db, login_id.strip())
    ok = verify_password(pw, user.pw_hash if user else DUMMY_HASH)
    if not user or not ok:  # 아이디 없음과 비밀번호 틀림을 같은 응답으로
        raise AppError(401, "UNAUTHORIZED", "아이디 또는 비밀번호가 맞지 않음")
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
