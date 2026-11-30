"""API 요청·응답 모양 + 입력값 검사 (SR-05)
파이썬 안에서는 snake_case(guardian_ids), 주고받는 JSON 은 camelCase(guardianIds) → 프론트 코드와 이름이 같음
검사 규칙은 프론트 화면(SignupScreen, GuardianScreen)의 규칙과 같게 맞춤
"""
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

ID_RE = re.compile(r"^[a-z0-9]{4,20}$")                         # 아이디: 영문 소문자·숫자 4~20자 (구현설계서 4.2)
PW_RE = re.compile(r"^(?=.*[A-Za-z])(?=.*\d).{8,200}$")         # 비밀번호: 8~200자, 영문·숫자 각 1자 이상
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^01[016789]\d{7,8}$")                   # 숫자만 남긴 휴대폰 번호 (10~11자리)


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ── 인증 ──
def check_login_id(v: str) -> str:
    v = v.strip()
    if not ID_RE.match(v):
        raise ValueError("아이디는 영문 소문자·숫자 4~20자")
    return v


def check_email(v: str) -> str:
    v = v.strip()
    if len(v) > 100 or not EMAIL_RE.match(v):
        raise ValueError("이메일 형식이 아님")
    return v.lower()  # 대소문자만 다른 같은 주소로 두 번 가입하지 못하게


class SignupIn(Camel):
    id: str
    pw: str
    name: str
    email: str

    @field_validator("id")
    @classmethod
    def _id(cls, v):
        return check_login_id(v)

    @field_validator("pw")
    @classmethod
    def _pw(cls, v):
        if not PW_RE.match(v):
            raise ValueError("비밀번호는 8자 이상, 영문과 숫자 포함")
        return v

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        v = v.strip()
        if not 1 <= len(v) <= 20:
            raise ValueError("이름 입력 필요 (20자 이내)")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return check_email(v)


class FindIdIn(Camel):
    email: str = Field(max_length=100)


class ResetPasswordIn(Camel):
    id: str = Field(max_length=50)
    email: str = Field(max_length=100)


class LoginIn(Camel):
    id: str = Field(max_length=50)
    pw: str = Field(max_length=200)


class UserOut(Camel):
    id: str              # 로그인 아이디
    name: str
    location_consent: bool | None


class LoginOut(Camel):
    user: UserOut        # 로그인 세션은 응답 머리말 Set-Cookie 로 전달 (HttpOnly 쿠키)


class ConsentIn(Camel):
    location: bool       # 위치 수집 동의 여부


class WithdrawIn(Camel):
    pw: str = Field(max_length=200)  # 회원 탈퇴 전 본인 확인용 비밀번호


# ── 보호자 ──
class GuardianIn(Camel):
    name: str
    phone: str

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        v = v.strip()
        if not 1 <= len(v) <= 20:
            raise ValueError("보호자 이름은 1~20자")
        return v

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        v = re.sub(r"\D", "", v)  # 010-1234-5678 처럼 보내도 숫자만 남겨서 저장 (구현설계서 7.5.10)
        if not PHONE_RE.match(v):
            raise ValueError("휴대전화 번호 형식이 아님 (예: 010-1234-5678)")
        return v


class GuardianOut(Camel):
    id: int
    name: str
    phone: str           # 숫자만 10~11자리


# ── 위치·공유 ──
class LatLng(Camel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class DestIn(LatLng):
    name: str = Field(max_length=100)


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


# ── SOS ──
class SosIn(Camel):
    pos: LatLng | None = None        # 없으면 위치 미확인
    located_at: int | None = None    # 위치를 확인한 시각 (밀리초). 없으면 지금
    stale: bool = False              # True = 지금 위치가 아니라 마지막으로 받은 위치


class SosOut(Camel):
    id: int
    share_status: Literal["shared", "no_guardian"]
    share: ShareOut | None       # 새로 만든 긴급 공유(토큰 포함) 또는 일반 → 긴급으로 바뀐 공유(토큰 없음)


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
