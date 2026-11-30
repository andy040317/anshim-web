"""비밀번호 해시, 로그인 세션(쿠키), 공유 링크 토큰 (SR-02, SR-03, 구현설계서 3.8.2)
로그인하면 서버가 추측할 수 없는 난수(세션 토큰)를 만들어 HttpOnly 쿠키로 내려 주고,
DB sessions 에는 그 해시와 만료 시각만 남긴다. 요청마다 쿠키 값을 해시해서 sessions 에서 찾는다.
→ 로그아웃·탈퇴 때 행을 지우면 그 쿠키는 바로 무효. 스크립트는 HttpOnly 쿠키를 읽을 수 없어 토큰이 새지 않음
"""
import hashlib
import secrets
from datetime import timedelta

import bcrypt
from fastapi import Depends, Request, Response
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .config import SESSION_COOKIE, SESSION_DAYS
from .db import get_db
from .errors import ApiError
from .models import AuthSession, User, as_utc, now_utc


# ── 비밀번호: bcrypt 단방향 해시 (원문으로 되돌릴 수 없음) ──
# bcrypt 는 72바이트가 넘는 입력에서 오류가 나므로, SHA-256(64글자)으로 줄인 뒤 해시 (비밀번호는 최대 200자)
def _prehash(pw: str) -> bytes:
    return hashlib.sha256(pw.encode("utf-8")).hexdigest().encode()


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(_prehash(pw), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(_prehash(pw), hashed.encode())
    except ValueError:
        return False


# 없는 아이디로 로그인할 때도 비슷한 시간이 걸리게 하는 가짜 해시 (아이디 존재 여부를 시간으로 알 수 없게)
DUMMY_HASH = hash_password("dummy-password-1")


# ── 토큰 (세션·공유 링크 공통): 추측할 수 없는 난수, DB 에는 해시만 ──
def new_token() -> str:
    return secrets.token_urlsafe(32)  # 32바이트 난수 → URL 에 쓸 수 있는 43글자


def hash_token(token: str) -> str:
    """64자 SHA-256 16진수"""
    return hashlib.sha256(token.encode()).hexdigest()


# 예전 이름 (공유 링크 코드에서 사용)
new_share_token = new_token
hash_share_token = hash_token


# ── 로그인 세션 ──
def start_session(db: Session, user: User, response: Response):
    """세션 만들기 + 쿠키 내려주기. 쿠키 속성: HttpOnly; Secure; SameSite=None; Path=/; Max-Age=7일 (구현설계서 3.8.2)
    SameSite=None 은 안드로이드 앱(https://localhost)이 Render 주소를 직접 부를 때도 쿠키를 보내게 하려는 것"""
    token = new_token()
    now = now_utc()
    db.add(AuthSession(id=hash_token(token), user_id=user.login_id, created_at=now,
                       expires_at=now + timedelta(days=SESSION_DAYS)))
    response.set_cookie(SESSION_COOKIE, token, max_age=SESSION_DAYS * 86400, path="/",
                        httponly=True, secure=True, samesite="none")


def clear_cookie(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, secure=True, samesite="none")


def end_session(db: Session, request: Request):
    """로그아웃: 쿠키에 해당하는 세션 행을 지움 (쿠키가 없어도 오류 아님)"""
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        db.execute(delete(AuthSession).where(AuthSession.id == hash_token(token)))


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """로그인이 필요한 API 에 붙여서 쓰는 검사기: 쿠키 → 세션 확인 → 그 사용자를 돌려줌
    쿠키 없음, 세션 없음, 만료 → 401 UNAUTHORIZED (만료된 행은 이 자리에서 지움)"""
    token = request.cookies.get(SESSION_COOKIE)
    if not token or len(token) > 100:
        raise ApiError(401, "UNAUTHORIZED", "로그인 필요")
    sess = db.get(AuthSession, hash_token(token))
    if sess is None:
        raise ApiError(401, "UNAUTHORIZED", "로그인 필요")
    if as_utc(sess.expires_at) <= now_utc():
        db.delete(sess)
        db.commit()
        raise ApiError(401, "UNAUTHORIZED", "로그인 시간이 지남. 다시 로그인 필요")
    user = db.get(User, sess.user_id)
    if user is None:
        raise ApiError(401, "UNAUTHORIZED", "로그인 필요")
    return user
