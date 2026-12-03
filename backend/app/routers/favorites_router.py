"""저장한 장소 API (설계 결정): 집 1곳 + 즐겨찾기 최대 30곳
GET    /favorites           내 저장한 장소 (집 먼저, 그다음 즐겨찾기 순서대로)
POST   /favorites           저장 (kind=home 이면 집: 이미 있으면 위치·이름을 바꿈)
PATCH  /favorites/{id}      이름 바꾸기
DELETE /favorites/{id}      삭제
PUT    /favorites/order     즐겨찾기 순서 바꾸기 (id 목록 순서대로)
"""
from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.deps import current_user
from ..models import User
from ..schemas import FavoriteIn, FavoriteOrderIn, FavoriteOut, FavoritePatch
from ..services import favorite_service

router = APIRouter(prefix="/favorites", tags=["저장한 장소"])


@router.get("", response_model=list[FavoriteOut])
def list_places(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return favorite_service.list_places(db, user)


@router.post("", response_model=FavoriteOut, status_code=201)
def add_place(body: FavoriteIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return favorite_service.add_place(db, user, body)


@router.put("/order", response_model=list[FavoriteOut])
def reorder(body: FavoriteOrderIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return favorite_service.reorder(db, user, body.ids)


@router.patch("/{fav_id}", response_model=FavoriteOut)
def rename_place(fav_id: int, body: FavoritePatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return favorite_service.rename_place(db, user, fav_id, body.name)


@router.delete("/{fav_id}", status_code=204)
def remove_place(fav_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    favorite_service.remove_place(db, user, fav_id)
    return Response(status_code=204)
