"""저장한 장소 요청·응답 (설계 결정): 집 1곳 + 즐겨찾기 최대 30곳"""
from typing import Literal

from pydantic import Field, field_validator

from .common import Camel


def _clean_name(v: str) -> str:
    v = v.strip()
    if not 1 <= len(v) <= 30:
        raise ValueError("장소 이름은 1~30자로 입력해 주세요")
    return v


class FavoriteIn(Camel):
    kind: Literal["home", "fav"]          # home = 집 (이미 있으면 새 위치로 바뀜), fav = 즐겨찾기
    name: str
    addr: str = Field(default="", max_length=200)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)

    _name = field_validator("name")(classmethod(lambda cls, v: _clean_name(v)))


class FavoritePatch(Camel):
    name: str                             # 이름 바꾸기

    _name = field_validator("name")(classmethod(lambda cls, v: _clean_name(v)))


class FavoriteOrderIn(Camel):
    ids: list[int] = Field(max_length=31)  # 즐겨찾기 id 를 보여줄 순서대로 (집은 순서와 상관없음)


class FavoriteOut(Camel):
    id: int
    kind: str
    name: str
    addr: str
    lat: float
    lng: float
