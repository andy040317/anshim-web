"""오래된 기록 정리 (구현설계서 3.8.9 purge_old, 5.2 보관 기간과 삭제 배치)
실행: (backend 폴더에서) python -m jobs.purge_old
GitHub Actions 가 하루 1번(한국 시간 03:00) 실행 (.github/workflows/purge-old.yml)
지우는 규칙은 app/services/sos_service.py 의 purge_old (종료 공유 7일·종료 SOS 30일·경로 30일·만료 세션)
"""
from sqlalchemy.orm import Session

from app.core.db import engine
from app.services.sos_service import purge_old


def main():
    with Session(engine) as db:
        result = purge_old(db)
        db.commit()
    print("정리 완료:", ", ".join(f"{k} {v}" for k, v in result.items()))


if __name__ == "__main__":
    main()
