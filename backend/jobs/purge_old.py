"""오래된 기록 정리 (구현설계서 3.8.9 purge_old, 5.2 보관 기간과 삭제 배치)
실행: (backend 폴더에서) python -m jobs.purge_old
GitHub Actions 가 하루 1번(한국 시간 03:00) 실행 (.github/workflows/purge-old.yml)

  - 만료 시각이 지났는데 아무도 조회하지 않아 'active' 로 남은 공유 → 만료 처리 (위치·목적지·경로 비움)
  - 종료·만료된 공유: 종료 7일 뒤 삭제 (받는 보호자 연결 포함). 그 공유를 가리키던 SOS 기록은 연결만 끊음
  - 종료된 SOS 기록: 종료 30일 뒤 삭제
  - 경로 추천 기록: 요청 30일 뒤 삭제
  - 만료된 로그인 세션: 바로 삭제
"""
from datetime import timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.db import engine
from app.models import AuthSession, RouteRecord, Share, Sos, now_utc, share_guardians

SHARE_KEEP = timedelta(days=7)
SOS_KEEP = timedelta(days=30)
ROUTE_KEEP = timedelta(days=30)


def purge_old(db: Session, now=None) -> dict:
    """지운(처리한) 줄 수를 돌려줌. commit 은 부른 쪽이 함"""
    now = now or now_utc()
    expired = 0
    for s in db.scalars(select(Share).where(Share.status == "active", Share.expires_at.is_not(None),
                                           Share.expires_at <= now)):
        expired += s.expire_if_due(now)

    old_shares = select(Share.id).where(Share.ended_at.is_not(None), Share.ended_at < now - SHARE_KEEP)
    db.execute(update(Sos).where(Sos.share_id.in_(old_shares)).values(share_id=None))  # ON DELETE SET NULL 과 같게
    db.execute(share_guardians.delete().where(share_guardians.c.share_id.in_(old_shares)))
    shares = db.execute(delete(Share).where(Share.ended_at.is_not(None), Share.ended_at < now - SHARE_KEEP)).rowcount
    sos = db.execute(delete(Sos).where(Sos.ended_at.is_not(None), Sos.ended_at < now - SOS_KEEP)).rowcount
    routes = db.execute(delete(RouteRecord).where(RouteRecord.requested_at < now - ROUTE_KEEP)).rowcount
    sessions = db.execute(delete(AuthSession).where(AuthSession.expires_at <= now)).rowcount
    return {"expired_shares": expired, "shares": shares, "sos": sos, "routes": routes, "sessions": sessions}


def main():
    with Session(engine) as db:
        result = purge_old(db)
        db.commit()
    print("정리 완료:", ", ".join(f"{k} {v}" for k, v in result.items()))


if __name__ == "__main__":
    main()
