"""S6 상태 (구현설계서 3.8.10): 서버와 DB 가 살아 있는지만 확인 (OSRM 점검은 따로)"""
from sqlalchemy import text
from sqlalchemy.orm import Session


def check_db(db: Session) -> bool:
    """SELECT 1 이 되면 True, 실패하면 False (Neon 절전 뒤 첫 호출은 느릴 수 있음)"""
    try:
        db.execute(text("SELECT 1"))
        return True
    except Exception:  # noqa: BLE001
        return False
