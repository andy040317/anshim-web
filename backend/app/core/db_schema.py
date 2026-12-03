"""DB 구조 버전 맞추기
3단계에서 테이블 구조를 구현설계서 5.2 대로 바꿨다 (users 기본키 = 로그인 아이디, 이메일 추가, sessions 추가 등).
create_all 은 '없는 테이블만' 만들고 이미 있는 테이블은 고치지 않으므로,
예전 구조(users 에 password_hash 칸이 있음)가 남아 있으면 계정·보호자·공유·SOS·경로 테이블을 지우고 새로 만든다.
→ 예전 시연 계정은 지워짐 (2026-11-30 팀 결정. 지우기 전 Neon 에 demo-v1 브랜치로 복사해 둠)
안전시설(facilities)·적재 기록(batch_runs)은 구조가 같아서 그대로 둔다.

add_missing_columns: 이미 있는 테이블에 새로 생긴 칸을 붙임 (create_all 은 있는 테이블에 칸을 더하지 않음)
  데이터는 지우지 않고 칸만 더함. 새 칸을 만들 때마다 NEW_COLUMNS 에 한 줄씩 추가
"""
import logging

from sqlalchemy import inspect, text

log = logging.getLogger(__name__)

# 지우는 순서: 다른 테이블이 가리키는 테이블(users)을 맨 나중에
OLD_TABLES = ("share_guardians", "sos_events", "sos", "routes", "sessions", "shares", "guardians", "users")


# (테이블, 칸 이름, PostgreSQL 에서의 칸 정의, SQLite 에서의 칸 정의)
NEW_COLUMNS = (
    # 보호자 '위치 받기' 체크 (UI 개선 7번). 이미 등록된 보호자는 모두 체크된 상태로 시작 (지금까지처럼 전원에게 공유)
    ("guardians", "receive", "BOOLEAN NOT NULL DEFAULT TRUE", "BOOLEAN NOT NULL DEFAULT 1"),
    # 닉네임·프로필 사진 (UI 개선 4번). 비어 있으면 앱은 실명과 이름 첫 글자를 보여줌
    ("users", "nickname", "VARCHAR(20)", "VARCHAR(20)"),
    ("users", "avatar", "TEXT", "TEXT"),
)


def add_missing_columns(eng) -> list[str]:
    """없는 칸만 ALTER TABLE ... ADD COLUMN 으로 붙이고, 붙인 칸 이름 목록을 돌려줌"""
    insp = inspect(eng)
    names = set(insp.get_table_names())
    pg = eng.dialect.name == "postgresql"
    added = []
    with eng.begin() as conn:
        for table, col, ddl_pg, ddl_lite in NEW_COLUMNS:
            if table not in names:
                continue  # 테이블이 없으면 create_all 이 새 구조로 만듦
            if col in {c["name"] for c in insp.get_columns(table)}:
                continue
            conn.execute(text(f'ALTER TABLE "{table}" ADD COLUMN "{col}" {ddl_pg if pg else ddl_lite}'))
            added.append(f"{table}.{col}")
    if added:
        log.warning("DB 에 새 칸 추가: %s", ", ".join(added))
    return added


def drop_old_schema(eng) -> bool:
    """예전 구조면 지우고 True, 아니면 아무것도 안 하고 False"""
    insp = inspect(eng)
    names = set(insp.get_table_names())
    if "users" not in names:
        return False  # 새 DB
    cols = {c["name"] for c in insp.get_columns("users")}
    if "password_hash" not in cols:
        return False  # 이미 새 구조
    cascade = " CASCADE" if eng.dialect.name == "postgresql" else ""
    with eng.begin() as conn:  # 한 트랜잭션: 중간에 실패하면 아무것도 지워지지 않음
        for t in OLD_TABLES:
            if t in names:
                conn.execute(text(f'DROP TABLE IF EXISTS "{t}"{cascade}'))
    log.warning("예전 DB 구조를 지우고 새로 만듦 (지운 테이블: %s)", ", ".join(t for t in OLD_TABLES if t in names))
    return True
