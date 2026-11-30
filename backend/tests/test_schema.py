"""DB 구조 버전 맞추기 테스트 (app/db_schema.py) + 공통 응답 규칙"""
from sqlalchemy import create_engine, inspect, text

from app.core.db import Base
from app.core.db_schema import drop_old_schema


def test_예전_구조면_계정_테이블만_지우고_새로_만듦(tmp_path):
    eng = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with eng.begin() as c:  # 3단계 전 구조 흉내 (users.id 정수 + password_hash) + 시설 테이블
        c.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, login_id VARCHAR(12), password_hash VARCHAR(100))"))
        c.execute(text("CREATE TABLE sos_events (id INTEGER PRIMARY KEY, user_id INTEGER)"))
        c.execute(text("CREATE TABLE routes (id INTEGER PRIMARY KEY, user_id INTEGER)"))
        c.execute(text("CREATE TABLE facilities (id INTEGER PRIMARY KEY, type VARCHAR(6))"))
        c.execute(text("INSERT INTO users VALUES (1, 'demo', 'x')"))
        c.execute(text("INSERT INTO facilities VALUES (1, 'cctv')"))
    assert drop_old_schema(eng) is True
    names = set(inspect(eng).get_table_names())
    assert names == {"facilities"}                      # 시설은 그대로
    Base.metadata.create_all(eng)
    cols = {c["name"] for c in inspect(eng).get_columns("users")}
    assert {"login_id", "pw_hash", "email"} <= cols and "password_hash" not in cols
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM facilities")).scalar() == 1
    assert drop_old_schema(eng) is False                 # 이미 새 구조면 아무것도 안 함


def test_새_DB면_아무것도_안_함(tmp_path):
    eng = create_engine(f"sqlite:///{tmp_path / 'new.db'}")
    assert drop_old_schema(eng) is False


def test_상태확인과_캐시_금지(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert r.headers["cache-control"] == "no-store"  # Vercel CDN·브라우저가 API 응답을 저장하지 않게


def test_CORS_는_허용_주소만_쿠키_허용(client):
    r = client.options("/users/me", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert r.headers["access-control-allow-credentials"] == "true"
    r = client.options("/users/me", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in r.headers
