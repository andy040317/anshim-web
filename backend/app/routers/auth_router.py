"""S1 인증 API (UC-01 / FR-01, SR-02, 구현설계서 3.8.5)
GET  /auth/check-id         아이디 중복 확인 (쓸 수 있으면 200, 이미 있으면 409)
POST /auth/email-code       회원가입 이메일 인증번호 받기 (6자리, 10분 유효, 60초 뒤 다시 받기) (설계 결정)
POST /auth/email-verify     받은 인증번호 확인 (5번 틀리면 번호 취소) (설계 결정)
POST /auth/signup           회원가입 (비밀번호는 해시로 저장, 이메일 필수, 인증한 이메일만)
POST /auth/login            로그인 → 세션 쿠키(HttpOnly) 내려줌
POST /auth/logout           로그아웃 → 세션 행 삭제 + 쿠키 삭제
POST /auth/find-id          가입한 이메일로 아이디 안내 (계정 유무와 관계없이 같은 응답)
POST /auth/reset-password   아이디+이메일이 맞으면 임시 비밀번호를 메일로 (같은 응답)
router 는 입력 검사와 응답 변환만, 규칙은 services/auth_service.py
"""
from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from ..core.config import SESSION_COOKIE
from ..core.db import get_db
from ..core.errors import AppError
from ..core.security import clear_session_cookie, set_session_cookie
from ..schemas import EmailCodeIn, EmailVerifyIn, FindIdIn, LoginIn, LoginOut, ResetPasswordIn, SignupIn, check_login_id
from ..services import auth_service

router = APIRouter(prefix="/auth", tags=["인증"])


@router.get("/check-id")
def check_id(id: str = Query(max_length=50), db: Session = Depends(get_db)):
    try:
        login_id = check_login_id(id)
    except ValueError as e:
        raise AppError(422, "INVALID_INPUT", str(e)) from None
    if not auth_service.is_id_available(db, login_id):
        raise AppError(409, "ID_DUPLICATED", "이미 사용 중인 아이디예요")
    return {"available": True}


@router.post("/email-code", status_code=202)
def email_code(body: EmailCodeIn, db: Session = Depends(get_db)):
    return auth_service.send_email_code(db, body.email)


@router.post("/email-verify")
def email_verify(body: EmailVerifyIn, db: Session = Depends(get_db)):
    auth_service.verify_email_code(db, body.email, body.code)
    return {"verified": True}


@router.post("/signup", status_code=201)
def signup(body: SignupIn, db: Session = Depends(get_db)):
    u = auth_service.register(db, body)
    return {"id": u.id, "name": u.name}


@router.post("/login", response_model=LoginOut)
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)):
    user, token, _expires_at = auth_service.login(db, body.id, body.pw)
    set_session_cookie(response, token)
    return LoginOut(user=user)


@router.post("/logout", status_code=204)
def logout(request: Request, db: Session = Depends(get_db)):
    auth_service.logout(db, request.cookies.get(SESSION_COOKIE))  # 쿠키가 없어도 204
    res = Response(status_code=204)
    clear_session_cookie(res)
    return res


@router.post("/find-id", status_code=202)
def find_id(body: FindIdIn, db: Session = Depends(get_db)):
    auth_service.send_id_reminder(db, body.email)
    return {"message": auth_service.FIND_MSG}


@router.post("/reset-password", status_code=202)
def reset_password(body: ResetPasswordIn, db: Session = Depends(get_db)):
    auth_service.reset_password(db, body.id, body.email)
    return {"message": auth_service.FIND_MSG}
