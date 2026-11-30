"""S3 보호자 요청·응답 (구현설계서 4.2 GuardianIn / GuardianOut)"""
import re

from pydantic import field_validator

from .common import PHONE_RE, Camel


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
