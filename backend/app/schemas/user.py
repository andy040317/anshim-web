"""S1 인증·S2 내 정보 요청·응답 (구현설계서 4.2 SignupIn, LoginIn, UserOut 등)"""
from pydantic import Field, field_validator

from .common import EMAIL_RE, ID_RE, PW_RE, Camel


# ── 인증 ──
def check_login_id(v: str) -> str:
    v = v.strip()
    if not ID_RE.match(v):
        raise ValueError("아이디는 영문 소문자·숫자 4~20자로 입력해 주세요")
    return v


def check_email(v: str) -> str:
    v = v.strip()
    if len(v) > 100 or not EMAIL_RE.match(v):
        raise ValueError("이메일 형식이 아니에요")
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
            raise ValueError("비밀번호는 8자 이상, 영문과 숫자를 넣어 주세요")
        return v

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        v = v.strip()
        if not 1 <= len(v) <= 20:
            raise ValueError("이름을 입력해 주세요 (20자 이내)")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return check_email(v)


class EmailCodeIn(Camel):
    """회원가입 이메일 인증번호 받기 (설계 결정)"""
    email: str

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return check_email(v)


class EmailVerifyIn(EmailCodeIn):
    """받은 인증번호 확인 (6자리 숫자)"""
    code: str = Field(max_length=10)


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
    name: str            # 실명 (보호자 문자·112 신고 문안에 씀)
    location_consent: bool | None
    email: str | None = None      # 가입한 이메일 (개인정보 관리 화면)
    nickname: str | None = None   # 앱 안에 보이는 이름. 없으면 실명 (설계 결정)
    avatar: str | None = None     # 프로필 사진 data URL (512×512 JPEG). 없으면 이름 첫 글자


class ProfileIn(Camel):
    """내 정보 수정 (설계 결정): 보낸 칸만 바꿈. nickname 을 빈 글자로 보내면 닉네임을 지움
    email 을 바꾸려면 새 이메일로 인증번호를 받아 확인한 뒤(POST /auth/email-code → /auth/email-verify) 보내야 함"""
    name: str | None = None
    nickname: str | None = None
    email: str | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        if v is None:
            return v
        v = v.strip()
        if not 1 <= len(v) <= 20:
            raise ValueError("이름은 1~20자로 입력해 주세요")
        return v

    @field_validator("nickname")
    @classmethod
    def _nickname(cls, v):
        if v is None:
            return v
        v = v.strip()
        if len(v) > 20:
            raise ValueError("닉네임은 20자 이내로 입력해 주세요")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        return None if v is None else check_email(v)


class AvatarIn(Camel):
    """프로필 사진: 앱이 원 안에 맞춰 자른 512×512 사진을 data URL 글자로 보냄 (300KB 이하)"""
    image: str = Field(max_length=420_000)


class ShareRecord(Camel):
    """위치공유 기록 한 줄 (개인정보 관리 화면)"""
    id: int
    type: str                    # normal / sos
    status: str                  # active / ended / expired
    reason: str | None
    started_at: int              # 밀리초
    ended_at: int | None
    guardian_count: int


class SosRecord(Camel):
    """SOS 기록 한 줄"""
    id: int
    started_at: int
    ended_at: int | None         # 없음 = 진행 중
    share_status: str            # shared / no_guardian


class RecordsOut(Camel):
    shares: list[ShareRecord]
    sos: list[SosRecord]


class LoginOut(Camel):
    user: UserOut        # 로그인 세션은 응답 머리말 Set-Cookie 로 전달 (HttpOnly 쿠키)


class ConsentIn(Camel):
    location: bool       # 위치 수집 동의 여부


class PasswordChangeIn(Camel):
    """로그인한 사용자의 비밀번호 바꾸기 (설계 결정, S2)"""
    current_pw: str = Field(max_length=200)   # 지금 비밀번호 (본인 확인)
    new_pw: str                               # 새 비밀번호: 가입 때와 같은 규칙

    @field_validator("new_pw")
    @classmethod
    def _new_pw(cls, v):
        if not PW_RE.match(v):
            raise ValueError("비밀번호는 8자 이상, 영문과 숫자를 넣어 주세요")
        return v


class WithdrawIn(Camel):
    pw: str = Field(max_length=200)  # 회원 탈퇴 전 본인 확인용 비밀번호
