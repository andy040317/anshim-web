"""테스트 공통 준비
테스트용 DB: 환경변수 TEST_DATABASE_URL 이 있으면 그 PostgreSQL, 없으면 임시 SQLite 파일
(실제 DB를 건드리지 않도록, app 을 불러오기 전에 DATABASE_URL 을 테스트용으로 바꿈)
"""
import os
import tempfile

_SQLITE_FILE = os.path.join(tempfile.gettempdir(), "anshim-test.db")
if not os.getenv("TEST_DATABASE_URL") and os.path.exists(_SQLITE_FILE):
    os.remove(_SQLITE_FILE)  # 예전 구조의 테이블이 남아 있으면 외래키 검사에 걸리므로 매번 새 파일로 시작
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL") or "sqlite:///" + _SQLITE_FILE
# backend/.env 에 실제 Neon 주소가 있어도 테스트가 절대 건드리지 않게, 직접 연결 주소도 테스트 DB로 고정
os.environ["DATABASE_URL_UNPOOLED"] = os.environ["DATABASE_URL"]
os.environ["EMAIL_CODE_DEV"] = "1"  # 메일 없이 인증번호를 응답(devCode)으로 받아 가입 테스트
os.environ["BREVO_API_KEY"] = ""     # .env 에 실제 키가 있어도 테스트는 메일을 보내지 않게
os.environ["FACILITY_SEED"] = "0"  # 테스트마다 시설 8만 곳을 넣지 않게 (시설 테스트가 필요한 만큼 직접 넣음)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture
def client():
    # 테스트마다 빈 테이블로 시작
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    # 세션 쿠키는 Secure 라서 https 주소일 때만 오감 → 테스트도 https 로
    with TestClient(app, base_url="https://testserver") as c:
        yield c


def login_cookie(client, login_id="demo", pw="safe1234"):
    """로그인 → 세션 쿠키 값. 테스트에서 여러 사용자를 오가려고 클라이언트 쿠키 보관함은 비우고 값만 돌려줌"""
    r = client.post("/auth/login", json={"id": login_id, "pw": pw})
    assert r.status_code == 200, r.text
    token = r.cookies.get("session")
    client.cookies.clear()
    return token


def verify_email(client, email):
    """이메일 인증번호 받기 → 확인 (테스트는 개발용 설정이라 번호가 응답 devCode 로 옴)"""
    r = client.post("/auth/email-code", json={"email": email})
    assert r.status_code == 202, r.text
    r = client.post("/auth/email-verify", json={"email": email, "code": r.json()["devCode"]})
    assert r.status_code == 200, r.text


def join(client, login_id="demo", pw="safe1234", name="김안심", consent=True, email=None):
    """이메일 인증 → 가입 → 로그인 → (위치 동의) 후, 세션 쿠키가 든 요청 머리말을 돌려줌 (사용자마다 headers 로 구분)"""
    email = email or login_id + "@example.com"
    verify_email(client, email)
    r = client.post("/auth/signup", json={"id": login_id, "pw": pw, "name": name, "email": email})
    assert r.status_code == 201, r.text
    headers = {"Cookie": "session=" + login_cookie(client, login_id, pw)}
    if consent is not None:
        client.put("/users/me/consents", json={"location": consent}, headers=headers)
    return headers


def add_guardian(client, headers, name="친구", phone="010-1234-5678"):
    r = client.post("/guardians", json={"name": name, "phone": phone}, headers=headers)
    assert r.status_code == 201
    return r.json()["id"]
