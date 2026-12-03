"""S6 상태 API (구현설계서 3.8.10)
GET /health   서버·DB 가 살아 있는지 (배포 서비스의 상태 점검용). DB 가 응답하지 않으면 503 DB_DOWN
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.errors import AppError
from ..services import health_service

router = APIRouter(tags=["상태"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    if not health_service.check_db(db):
        raise AppError(503, "DB_DOWN", "DB 응답이 없어요", ok=False)
    return {"ok": True}
