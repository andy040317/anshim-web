"""여러 스키마가 함께 쓰는 것: 입력 규칙(정규식), camelCase 변환 부모 클래스, 좌표 (구현설계서 4.2)
파이썬 안에서는 snake_case(guardian_ids), 주고받는 JSON 은 camelCase(guardianIds) → 프론트 코드와 이름이 같음
검사 규칙은 프론트 화면(SignupScreen, GuardianScreen)의 규칙과 같게 맞춤 (SR-05)
"""
import re

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

ID_RE = re.compile(r"^[a-z0-9]{4,20}$")                         # 아이디: 영문 소문자·숫자 4~20자 (구현설계서 4.2)
PW_RE = re.compile(r"^(?=.*[A-Za-z])(?=.*\d).{8,200}$")         # 비밀번호: 8~200자, 영문·숫자 각 1자 이상
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^01[016789]\d{7,8}$")                   # 숫자만 남긴 휴대폰 번호 (10~11자리)


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class LatLng(Camel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class DestIn(LatLng):
    name: str = Field(max_length=100)
