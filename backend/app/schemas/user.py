"""S1 인증·S2 내 정보 요청·응답 (구현설계서 4.2 SignupIn, LoginIn, UserOut 등)"""
from pydantic import Field, field_validator

from .common import EMAIL_RE, ID_RE, PW_RE, Camel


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
    name: str
    location_consent: bool | None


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
            raise ValueError("비밀번호는 8자 이상, 영문과 숫자 포함")
        return v


class WithdrawIn(Camel):
    pw: str = Field(max_length=200)  # 회원 탈퇴 전 본인 확인용 비밀번호
