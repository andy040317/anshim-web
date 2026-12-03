"""DB 테이블 정의 (구현설계서 5.2 서버 테이블 정의)
  users          사용자 계정 + 위치 동의 (로그인 아이디가 기본키)
  sessions       로그인 세션 (쿠키 값의 해시, 7일)
  guardians      보호자 (IDR-05)
  shares         위치공유 상태 (IDR-07) + 공유 중 마지막 위치 (IDR-03)
  share_guardians 공유 ↔ 받는 보호자 연결
  sos            긴급 신고 기록 (IDR-06, 실제 112 접수·출동 상태는 관리하지 않음)
  routes         경로 추천 기록 (IDR-02, 요청 30일 뒤 삭제)
  facilities     안전시설 6종 위치 (지도 표시·SOS 대피 후보)
  batch_runs     데이터 적재 기록 (어떤 버전의 시설 데이터가 들어 있는지)
  email_codes    회원가입 이메일 인증번호 (설계 결정, 10분 유효, 가입하면 삭제)
  favorites      저장한 장소: 집 1곳 + 즐겨찾기 최대 30곳 (설계 결정)
시각은 모두 UTC(세계 표준시)로 저장하고, API 응답에서는 밀리초 숫자로 바꿔서 줌
"""
from datetime import datetime, timezone

from sqlalchemy import (JSON, REAL, Boolean, CheckConstraint, Column, DateTime, Float, ForeignKey, Index, SmallInteger,
                        String, Table, Text, UniqueConstraint, text, true)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .core.db import Base


def now_utc():
    return datetime.now(timezone.utc)


def as_utc(dt):
    """SQLite 는 시간대 정보를 버리고 저장하므로, 읽을 때 UTC 로 다시 붙여 줌 (PostgreSQL 은 그대로)"""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def to_ms(dt):
    """datetime → 밀리초 숫자 (프론트에서 쓰는 형식). 없으면 None"""
    dt = as_utc(dt)
    return int(dt.timestamp() * 1000) if dt else None


class User(Base):
    """사용자 계정 (구현설계서 5.2 users). 로그인 아이디가 기본키"""
    __tablename__ = "users"

    login_id: Mapped[str] = mapped_column(String(50), primary_key=True)          # 로그인 아이디 (영문 소문자·숫자 4~20자)
    pw_hash: Mapped[str] = mapped_column(String(100))                            # bcrypt 해시. 원문은 저장하지 않음 (SR-02)
    name: Mapped[str] = mapped_column(String(20))
    email: Mapped[str] = mapped_column(String(100), unique=True)                 # 아이디·비밀번호 찾기 메일 주소
    location_consent: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # 위치 동의: True / False / None(아직 응답 안 함)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    # 앱 안에 보이는 이름 (없으면 실명). 보호자 문자·112 신고 문안에는 실명(name)을 씀 (설계 결정)
    nickname: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # 프로필 사진: 512×512 JPEG 를 data URL(data:image/jpeg;base64,...) 글자로 저장. 없으면 이름 첫 글자 (설계 결정)
    avatar: Mapped[str | None] = mapped_column(Text, nullable=True)


class AuthSession(Base):
    """로그인 세션 (구현설계서 5.2 sessions). id = 쿠키 값(원문)의 SHA-256 해시 → DB가 새도 로그인할 수 없음
    로그아웃하면 행을 지워서 그 쿠키는 바로 무효가 됨"""
    __tablename__ = "sessions"
    __table_args__ = (Index("idx_sessions_user_id", "user_id"), Index("idx_sessions_expires_at", "expires_at"))

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.login_id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))       # 만든 시각 + SESSION_DAYS(기본 7일)


class Guardian(Base):
    """보호자 (IDR-05). 전화번호는 숫자만 10~11자리로 저장 (화면에는 010-1234-5678 형식으로 보여 줌)"""
    __tablename__ = "guardians"
    __table_args__ = (
        UniqueConstraint("user_id", "phone", name="uq_guardians_user_phone"),   # 같은 번호 중복 등록 방지
        # PostgreSQL 은 설계서대로 정규식 검사, 테스트용 SQLite 는 길이만 검사
        CheckConstraint("phone ~ '^[0-9]{10,11}$'", name="ck_guardians_phone").ddl_if(dialect="postgresql"),
        CheckConstraint("length(phone) BETWEEN 10 AND 11", name="ck_guardians_phone_len").ddl_if(dialect="sqlite"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.login_id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(20))
    phone: Mapped[str] = mapped_column(String(11))
    # 위치 받기: 체크한 보호자만 일반 위치공유·SOS 긴급 공유를 받음 (보호자 화면의 체크 상자, 새 보호자는 체크된 상태로 시작)
    receive: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())


# 공유 하나를 어떤 보호자들이 받는지 (공유 1개 ↔ 보호자 여러 명)
share_guardians = Table(
    "share_guardians", Base.metadata,
    Column("share_id", ForeignKey("shares.id", ondelete="CASCADE"), primary_key=True),
    Column("guardian_id", ForeignKey("guardians.id", ondelete="CASCADE"), primary_key=True),
    Index("idx_share_guardians_guardian", "guardian_id"),
)

JSONB_OR_JSON = JSON().with_variant(JSONB(), "postgresql")  # PostgreSQL 은 JSONB, SQLite 는 JSON


class Share(Base):
    """위치공유 (IDR-07). 링크 토큰은 원문 대신 해시만 저장 → DB가 새도 링크를 만들 수 없음 (SR-03)
    공유가 끝나면 행은 7일 남기고(410 + 종료 사유 안내용), 위치·목적지·경로는 바로 비움"""
    __tablename__ = "shares"
    __table_args__ = (
        CheckConstraint("type IN ('normal','sos')", name="ck_shares_type"),
        CheckConstraint("status IN ('active','ended','expired')", name="ck_shares_status"),
        CheckConstraint("reason IS NULL OR reason IN ('user','arrived','sos')", name="ck_shares_reason"),
        Index("idx_shares_user_status", "user_id", "status"),
        Index("idx_shares_active_expires", "expires_at",
              postgresql_where=text("status = 'active' AND expires_at IS NOT NULL"),
              sqlite_where=text("status = 'active' AND expires_at IS NOT NULL")),
        Index("idx_shares_ended_at", "ended_at",
              postgresql_where=text("ended_at IS NOT NULL"), sqlite_where=text("ended_at IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.login_id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)            # 링크 토큰의 SHA-256 해시
    type: Mapped[str] = mapped_column(String(6))                                # normal(일반) / sos(긴급)
    status: Mapped[str] = mapped_column(String(7), default="active")            # active / ended / expired
    reason: Mapped[str | None] = mapped_column(String(7), nullable=True)        # 종료 사유 user / arrived / sos (진행 중·만료는 없음)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # 없음 = SOS 공유 (종료 때까지)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)    # 종료·만료 시각 (삭제 기준)

    # 공유 중 마지막 위치 1개만 보관 (IDR-03). 공유가 끝나면 지움
    last_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_accuracy: Mapped[float | None] = mapped_column(REAL, nullable=True)    # GPS 오차(m)
    last_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # 보호자 화면에 보여줄 목적지·경로 (공유가 끝나면 지움)
    dest_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    dest_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    dest_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    route: Mapped[list | None] = mapped_column(JSONB_OR_JSON, nullable=True)   # [[위도, 경도], ...]

    user: Mapped[User] = relationship()
    guardians: Mapped[list[Guardian]] = relationship(secondary=share_guardians)

    def is_active(self):
        return self.status == "active"


class Sos(Base):
    """긴급 신고 기록 (IDR-06, 구현설계서 5.2 sos). 종료 30일 뒤 정리 작업이 지움.
    112 신고 문안은 앱에서 만들고 사용자가 직접 보내므로 서버에는 문안·발송 상태를 저장하지 않음"""
    __tablename__ = "sos"
    __table_args__ = (
        CheckConstraint("share_status IN ('shared','no_guardian')", name="ck_sos_share_status"),
        Index("idx_sos_user_started", "user_id", text("started_at DESC")),
        Index("idx_sos_share_id", "share_id",
              postgresql_where=text("share_id IS NOT NULL"), sqlite_where=text("share_id IS NOT NULL")),
        Index("idx_sos_ended_at", "ended_at",
              postgresql_where=text("ended_at IS NOT NULL"), sqlite_where=text("ended_at IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.login_id", ondelete="CASCADE"))
    share_id: Mapped[int | None] = mapped_column(ForeignKey("shares.id", ondelete="SET NULL"), nullable=True)
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)           # SOS 때 쓴 위치 (없으면 위치 미확인)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    located_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # 그 위치를 확인한 시각
    stale: Mapped[bool] = mapped_column(Boolean, default=False)              # True = GPS 가 끊겨 마지막 위치를 보냄
    share_status: Mapped[str] = mapped_column(String(11))                    # shared(공유함) / no_guardian(보호자 없음)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # 없음 = 진행 중

    share: Mapped[Share | None] = relationship()


class RouteRecord(Base):
    """경로 추천 기록 (IDR-02). POST /routes 요청과 결과. 이동 기록이라 요청 30일 뒤 지움 (구현설계서 5.1)"""
    __tablename__ = "routes"
    __table_args__ = (
        CheckConstraint("hour BETWEEN 0 AND 23", name="ck_routes_hour"),
        Index("idx_routes_user_requested", "user_id", text("requested_at DESC")),
        Index("idx_routes_requested_at", "requested_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.login_id", ondelete="CASCADE"))
    origin_lat: Mapped[float] = mapped_column(Float)
    origin_lng: Mapped[float] = mapped_column(Float)
    dest_lat: Mapped[float] = mapped_column(Float)
    dest_lng: Mapped[float] = mapped_column(Float)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    hour: Mapped[int] = mapped_column(SmallInteger)            # 위험도 평가에 쓴 시간대 (0~23, 한국 시간)
    result: Mapped[dict] = mapped_column(JSONB_OR_JSON)        # 최단·안전 경로(좌표·길이·위험도), 사유 코드


class Facility(Base):
    """안전시설 (구현설계서 5.2). public/data 의 시설 파일을 서버가 켜질 때 넣어 둠 (app/modules/facility_seed.py)"""
    __tablename__ = "facilities"
    __table_args__ = (Index("idx_facilities_type_pos", "type", "lat", "lng"),)  # 종류 → 위도 → 경도 범위로 거름

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String(6))                   # cctv / bell / lamp / police / fire / store
    name: Mapped[str | None] = mapped_column(String(100), nullable=True)  # 지구대·파출소, 119안전센터, 편의점 이름
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    count: Mapped[int] = mapped_column(SmallInteger, default=1)    # CCTV 대수, 보안등 개수 (나머지는 1)
    brand: Mapped[str | None] = mapped_column(String(20), nullable=True)  # 편의점 브랜드
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class BatchRun(Base):
    """데이터 적재 기록. version = 넣은 파일들의 내용 요약값 → 같으면 다시 넣지 않음"""
    __tablename__ = "batch_runs"
    __table_args__ = (Index("idx_batch_runs_job_started", "job", "started_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    job: Mapped[str] = mapped_column(String(8))                    # facility(서버 시작 때 시설 적재) · risk·graph(월 1회 배치 scripts/batch_update.py)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(10))                # running / ok / failed
    version: Mapped[str] = mapped_column(String(30))
    message: Mapped[str | None] = mapped_column(Text, nullable=True)


class EmailCode(Base):
    """회원가입 이메일 인증번호 (설계 결정). 이메일당 1개. 번호는 원문 대신 해시만 저장
    10분 지나면 못 쓰고, 5번 틀리면 지움. 인증한 뒤 30분 안에 가입해야 하고, 가입하면 지움. 남은 행은 정리 작업이 지움"""
    __tablename__ = "email_codes"
    __table_args__ = (Index("idx_email_codes_expires_at", "expires_at"),)

    email: Mapped[str] = mapped_column(String(100), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64))             # SHA-256(이메일 + 번호)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)    # 다시 받기 60초 제한 기준
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))                   # 보낸 시각 + 10분
    attempts: Mapped[int] = mapped_column(SmallInteger, default=0)                          # 틀린 횟수
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # 인증한 시각 (없음 = 아직)


class Favorite(Base):
    """저장한 장소 (설계 결정): kind = home(집, 1곳) / fav(즐겨찾기, 최대 30곳). 탈퇴하면 함께 삭제"""
    __tablename__ = "favorites"
    __table_args__ = (Index("idx_favorites_user", "user_id", "sort"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.login_id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(4))                 # home / fav
    name: Mapped[str] = mapped_column(String(30))                # 사용자가 붙인 이름 (예: 집, 회사, 학교)
    addr: Mapped[str] = mapped_column(String(200), default="")  # 주소 (지도에서 고른 곳·검색 결과의 주소)
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    sort: Mapped[int] = mapped_column(SmallInteger, default=0)   # 즐겨찾기 순서 (작을수록 위)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
