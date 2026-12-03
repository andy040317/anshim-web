"""라우터가 함께 쓰는 의존성 (구현설계서 3.8.2 deps.py)
current_user: 로그인이 필요한 API 에 붙이는 검사기. 쿠키 → 세션 확인 → 그 사용자
"""
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from ..models import User, as_utc, now_utc
from ..repositories import session_repo, user_repo
from .config import SESSION_COOKIE
from .db import get_db
from .errors import AppError
from .security import hash_token


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """쿠키 없음, 세션 없음, 만료 → 401 UNAUTHORIZED (만료된 행은 이 자리에서 지움)"""
    token = request.cookies.get(SESSION_COOKIE)
    if not token or len(token) > 100:
        raise AppError(401, "UNAUTHORIZED", "로그인해 주세요")
    sess = session_repo.get(db, hash_token(token))
    if sess is None:
        raise AppError(401, "UNAUTHORIZED", "로그인해 주세요")
    if as_utc(sess.expires_at) <= now_utc():
        session_repo.delete(db, sess.id)
        db.commit()
        raise AppError(401, "UNAUTHORIZED", "로그인 시간이 지났어요. 다시 로그인해 주세요")
    user = user_repo.get_by_id(db, sess.user_id)
    if user is None:
        raise AppError(401, "UNAUTHORIZED", "로그인해 주세요")
    return user
