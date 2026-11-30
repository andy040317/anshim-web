"""DB 구조 버전 맞추기
3단계에서 테이블 구조를 구현설계서 5.2 대로 바꿨다 (users 기본키 = 로그인 아이디, 이메일 추가, sessions 추가 등).
create_all 은 '없는 테이블만' 만들고 이미 있는 테이블은 고치지 않으므로,
예전 구조(users 에 password_hash 칸이 있음)가 남아 있으면 계정·보호자·공유·SOS·경로 테이블을 지우고 새로 만든다.
→ 예전 시연 계정은 지워짐 (2026-11-30 팀 결정. 지우기 전 Neon 에 demo-v1 브랜치로 복사해 둠)
안전시설(facilities)·적재 기록(batch_runs)은 구조가 같아서 그대로 둔다.
"""
import logging

from sqlalchemy import inspect, text

log = logging.getLogger(__name__)

# 지우는 순서: 다른 테이블이 가리키는 테이블(users)을 맨 나중에
OLD_TABLES = ("share_guardians", "sos_events", "sos", "routes", "sessions", "shares", "guardians", "users")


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
