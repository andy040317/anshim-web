"""S3 보호자 API (UC-05 / FR-09, IDR-05, 구현설계서 3.8.7)
본인 보호자만 조회·수정·삭제 (SR-02). 없는 번호는 404, 남의 보호자는 403
전화번호는 숫자만 10~11자리로 저장. 같은 번호를 두 번 등록하면 409 GUARDIAN_DUPLICATED
receive(위치 받기): 체크한 보호자만 위치공유·SOS 긴급 공유를 받음. PUT 으로 체크를 바꿈
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.deps import current_user
from ..models import User
from ..schemas import GuardianIn, GuardianOut
from ..services import guardian_service

router = APIRouter(prefix="/guardians", tags=["보호자"])


@router.get("", response_model=list[GuardianOut])
def list_guardians(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return guardian_service.list_guardians(db, user.login_id)


@router.post("", response_model=GuardianOut, status_code=201)
def create_guardian(body: GuardianIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return guardian_service.add_guardian(db, user.login_id, body.name, body.phone, body.receive)


@router.put("/{guardian_id}", response_model=GuardianOut)
def update_guardian(guardian_id: int, body: GuardianIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return guardian_service.update_guardian(db, user.login_id, guardian_id, body.name, body.phone, body.receive)


@router.delete("/{guardian_id}", status_code=204)
def delete_guardian(guardian_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    guardian_service.remove_guardian(db, user.login_id, guardian_id)
    return Response(status_code=204)
