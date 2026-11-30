"""S7 경로 요청·응답 (구현설계서 4.4.1 RouteIn / RouteOut)"""
from typing import Literal

from pydantic import Field

from .common import Camel, DestIn, LatLng


# ── 경로 (구현설계서 4.4.1 POST /routes) ──
class RouteIn(Camel):
    origin: LatLng
    dest: DestIn
    depart_at: int | None = Field(default=None, ge=0, le=4102444800000)  # 출발 시각 (밀리초). 없으면 지금


class RouteStep(Camel):
    """회전 안내 하나 (OSRM steps). dist_m = 이 지점부터 다음 안내 지점까지 거리"""
    lat: float
    lng: float
    type: str          # depart / turn / arrive 등
    modifier: str      # left / right / straight 등 (없으면 빈 글자)
    dist_m: float


class DarkSegment(Camel):
    start_m: int       # 출발점부터 경로를 따라간 거리(m)
    end_m: int


class RouteStats(Camel):
    matched_pct: int   # 위험도 자료와 맞춘 점 비율(%)
    lamp_pct: int      # 보안등 설치 구간 비율(%)
    alley_pct: int     # 골목 비율(%)
    crime_high_m: int  # 범죄주의 7등급 이상 구간 길이(m)
    bar_zone_m: int    # 심야 유흥주점 밀집 구간 길이(m)
    motor: bool        # 자동차전용도로를 지나는지


class RouteFacilities(Camel):
    cctv: int          # 경로 30m 안 CCTV 카메라 수
    bell: int          # 경로 30m 안 비상벨 수


class RouteItem(Camel):
    source: Literal["osrm", "cctv", "risk", "straight"]  # 후보를 만든 방법
    points: list[LatLng]
    length_m: int
    eta_sec: int
    risk: int
    risk_level: Literal["낮음", "보통", "높음"]
    stats: RouteStats
    facilities: RouteFacilities
    dark_max_m: int
    steps: list[RouteStep]
    dark_segments: list[DarkSegment]
    basis: Literal["risk", "crime"] | None = None  # 안전 경로를 고른 기준 (평균 위험도 / 범죄 잦은 구간)
    why: str | None = None                         # 안전 경로를 고른 근거 문구


class RouteCandidate(Camel):
    """비교한 후보 하나와 판정 (API 기록 화면용)"""
    source: str
    src: str
    length_m: int
    risk: int
    verdict: str


class RouteOut(Camel):
    hour: int
    shortest: RouteItem
    safe: RouteItem | None
    reason: Literal["noAlt", "tooLong", "tooDark", "smallDiff"] | None
    fallback: bool                       # 경로 서버 실패로 직선을 썼으면 True
    fallback_message: str | None = None  # 경로 서버 실패 이유
    candidates: list[RouteCandidate]
    skipped: list[str]                   # 응답 시간(3초) 안에 만들지 못한 후보
