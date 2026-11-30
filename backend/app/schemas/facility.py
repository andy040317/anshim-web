"""S8 안전시설 응답 (구현설계서 4.4.2·4.4.3)"""
from typing import Literal

from .common import Camel


# ── 안전시설 (구현설계서 4.4.2·4.4.3) ──
class FacilityOut(Camel):
    type: Literal["cctv", "bell", "lamp", "police", "fire", "store"]
    lat: float
    lng: float
    name: str | None = None    # 지구대·파출소, 119안전센터, 편의점
    count: int | None = None   # CCTV 대수, 비상벨·보안등 개수
    brand: str | None = None   # 편의점 브랜드


class FacilitiesOut(Camel):
    items: list[FacilityOut]


class ShelterOut(Camel):
    type: Literal["store", "police", "fire", "bell"]
    name: str
    lat: float
    lng: float
    dist_m: int                # 현재 위치까지 거리(m)


class SheltersOut(Camel):
    items: list[ShelterOut]
