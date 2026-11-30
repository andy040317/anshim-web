"""S4 위치공유 요청·응답 (구현설계서 4.2 ShareIn, ShareOut, PublicShareOut 등)"""
from typing import Literal

from pydantic import Field

from .common import Camel, DestIn, LatLng


# ── 위치·공유 ──

class ShareIn(Camel):
    type: Literal["normal", "sos"] = "normal"
    guardian_ids: list[int] = Field(max_length=20)
    pos: LatLng | None = None                      # 공유 시작 때 위치 (있으면)
    dest: DestIn | None = None                     # 보호자 화면에 보여줄 목적지
    route: list[tuple[float, float]] | None = Field(default=None, max_length=5000)  # 보호자 화면에 그릴 경로 [[위도, 경도], ...]


class LocationIn(LatLng):
    accuracy: float | None = Field(default=None, ge=0, le=100000)  # GPS 오차(m)


class LastPos(Camel):
    lat: float
    lng: float
    accuracy: float | None = None
    at: int              # 위치를 받은 시각 (밀리초)


class ShareOut(Camel):
    id: int
    token: str | None = None   # 링크 토큰. 만들 때 한 번만 알려줌 (서버에는 해시만 남음)
    type: str
    guardian_ids: list[int]
    started_at: int
    expires_at: int | None
    status: Literal["active", "ended", "expired"]
    reason: str | None = None
    last: LastPos | None = None


class PublicDest(Camel):
    name: str | None
    lat: float
    lng: float


class PublicShareOut(Camel):
    """보호자가 링크로 볼 수 있는 내용 (로그인 없음). 보호자 연락처 같은 건 넣지 않음 (SR-02)"""
    status: Literal["active"]
    type: str
    name: str            # 공유한 사용자 이름
    started_at: int
    expires_at: int | None
    last: LastPos | None
    dest: PublicDest | None
    route: list[tuple[float, float]] | None
