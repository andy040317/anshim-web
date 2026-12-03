"""S5 긴급 요청·응답 (구현설계서 4.2 SosIn / SosOut)"""
from typing import Literal

from pydantic import Field

from .common import Camel, LatLng
from .share import ShareOut


# ── SOS ──
class SosIn(Camel):
    pos: LatLng | None = None        # 없으면 위치 미확인
    located_at: int | None = None    # 위치를 확인한 시각 (밀리초). 없으면 지금
    stale: bool = False              # True = 지금 위치가 아니라 마지막으로 받은 위치


class SosShareIn(Camel):
    guardian_ids: list[int] = Field(max_length=20)  # SOS 화면에서 고른 보호자 (위치 받기도 체크됨)


class SosOut(Camel):
    id: int
    share_status: Literal["shared", "no_guardian"]
    share: ShareOut | None       # 새로 만든 긴급 공유(토큰 포함) 또는 일반 → 긴급으로 바뀐 공유(토큰 없음)
