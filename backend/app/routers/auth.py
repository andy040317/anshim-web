"""인증 API (UC-01 / FR-01, SR-02, 구현설계서 3.8.5)
GET  /auth/check-id         아이디 중복 확인 (쓸 수 있으면 200, 이미 있으면 409)
POST /auth/signup           회원가입 (비밀번호는 해시로 저장, 이메일 필수)
POST /auth/login            로그인 → 세션 쿠키(HttpOnly) 내려줌
POST /auth/logout           로그아웃 → 세션 행 삭제 + 쿠키 삭제
POST /auth/find-id          가입한 이메일로 아이디 안내 (계정 유무와 관계없이 같은 응답)
POST /auth/reset-password   아이디+이메일이 맞으면 임시 비밀번호를 메일로 (같은 응답)
"""
import secrets
import string

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import ApiError
from ..mailer import mail_ready, send_mail
from ..models import AuthSession, User
from ..schemas import FindIdIn, LoginIn, LoginOut, ResetPasswordIn, SignupIn, UserOut, check_login_id
from ..security import DUMMY_HASH, clear_cookie, end_session, hash_password, start_session, verify_password

router = APIRouter(prefix="/auth", tags=["인증"])

RESERVED_IDS = {"admin"}  # 쓸 수 없는 아이디
FIND_MSG = "입력한 정보와 맞는 계정이 있으면 가입한 이메일로 안내를 보냄"  # 계정이 있는지 드러나지 않게 항상 같은 문구


def user_out(u: User) -> UserOut:
    return UserOut(id=u.login_id, name=u.name, location_consent=u.location_consent)


def id_taken(db: Session, login_id: str) -> bool:
    return login_id in RESERVED_IDS or db.get(User, login_id) is not None


@router.get("/check-id")
def check_id(id: str = Query(max_length=50), db: Session = Depends(get_db)):
    try:
        login_id = check_login_id(id)
    except ValueError as e:
        raise ApiError(422, "INVALID_INPUT", str(e))
    if id_taken(db, login_id):
        raise ApiError(409, "ID_DUPLICATED", "이미 사용 중인 아이디")
    return {"available": True}


@router.post("/signup", status_code=201)
def signup(body: SignupIn, db: Session = Depends(get_db)):
    if id_taken(db, body.id):
        raise ApiError(409, "ID_DUPLICATED", "이미 사용 중인 아이디")
    if db.scalar(select(User.login_id).where(User.email == body.email)) is not None:
        raise ApiError(409, "EMAIL_DUPLICATED", "이미 가입된 이메일. 아이디 찾기 이용")
    db.add(User(login_id=body.id, name=body.name, email=body.email, pw_hash=hash_password(body.pw)))
    try:
        db.commit()
    except IntegrityError:  # 같은 아이디·이메일로 거의 동시에 가입한 경우
        db.rollback()
        raise ApiError(409, "ID_DUPLICATED", "이미 사용 중인 아이디. 다른 아이디로 중복 확인 필요")
    return {"id": body.id, "name": body.name}


@router.post("/login", response_model=LoginOut)
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)):
    user = db.get(User, body.id.strip())
    ok = verify_password(body.pw, user.pw_hash if user else DUMMY_HASH)
    if not user or not ok:  # 아이디 없음과 비밀번호 틀림을 같은 응답으로
        raise ApiError(401, "UNAUTHORIZED", "아이디 또는 비밀번호가 맞지 않음")
    start_session(db, user, response)
    db.commit()
    return LoginOut(user=user_out(user))


@router.post("/logout", status_code=204)
def logout(request: Request, db: Session = Depends(get_db)):
    end_session(db, request)  # 쿠키가 없어도 204
    db.commit()
    res = Response(status_code=204)
    clear_cookie(res)
    return res


@router.post("/find-id", status_code=202)
def find_id(body: FindIdIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if user is not None:
        send_mail(user.email, "[안심귀갓길] 아이디 안내",
                  f"{user.name}님의 아이디는 {user.login_id} 입니다.\n본인이 요청하지 않았다면 이 메일은 무시하세요.")
    return {"message": FIND_MSG}


def temp_password() -> str:
    """임시 비밀번호: 영문 8자 + 숫자 4자를 섞은 12자 (비밀번호 규칙을 만족)"""
    chars = [secrets.choice(string.ascii_letters) for _ in range(8)] + [secrets.choice(string.digits) for _ in range(4)]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


@router.post("/reset-password", status_code=202)
def reset_password(body: ResetPasswordIn, db: Session = Depends(get_db)):
    user = db.get(User, body.id.strip())
    if user is not None and user.email == body.email.strip().lower() and mail_ready():
        # 메일을 먼저 보내고, 보내졌을 때만 비밀번호를 바꿈 (메일이 안 가면 계정이 잠기는 일을 막음)
        pw = temp_password()
        if send_mail(user.email, "[안심귀갓길] 임시 비밀번호 안내",
                     f"{user.name}님의 임시 비밀번호는 {pw} 입니다.\n로그인한 뒤 비밀번호를 바꿔 주세요.\n"
                     "본인이 요청하지 않았다면 이 메일은 무시하세요."):
            user.pw_hash = hash_password(pw)
            db.execute(delete(AuthSession).where(AuthSession.user_id == user.login_id))  # 다른 기기의 로그인도 끊음
            db.commit()
    return {"message": FIND_MSG}
