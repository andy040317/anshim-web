"""안전시설 데이터 → DB facilities 테이블 (구현설계서 3.9 D1 의 시설 적재 부분)
서버가 켜질 때 다른 스레드에서 실행한다. public/data 의 시설 파일 내용이 지난번과 같으면 건너뛴다.
  version = 시설 파일 6개 내용의 SHA-1 앞 12글자 → batch_runs(job='facility') 의 마지막 성공 기록과 비교
지우기·넣기를 한 트랜잭션으로 해서, 넣는 동안에도 조회하는 쪽은 이전 데이터를 그대로 본다.
"""
import hashlib
import logging

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from .facility_index import TYPES, FacilityIndex

log = logging.getLogger(__name__)
FILES = ("cctv", "bells", "lamps", "police", "fire119", "stores")
CHUNK = 5000  # 한 번에 넣는 줄 수


def data_version(data_dir):
    h = hashlib.sha1()
    for name in FILES:
        path = data_dir / f"{name}.json"
        h.update(name.encode())
        h.update(path.read_bytes() if path.exists() else b"-")
    return h.hexdigest()[:12]


def _rows(data_dir, now):
    """시설 파일 → facilities 테이블 줄 (좌표 없는 것은 뺌)"""
    idx = FacilityIndex(data_dir)
    for t in TYPES:
        for f in idx._convert(t):
            if f.get("lat") is None:
                continue
            yield {"type": t, "name": f.get("name"), "lat": f["lat"], "lng": f["lng"],
                   "count": f.get("n") or 1, "brand": f.get("brand"), "updated_at": now}


def seed_facilities(engine, data_dir, force=False):
    """시설 데이터 넣기 → ('skipped' | 'loaded', 버전, 넣은 줄 수)"""
    from ..models import BatchRun, Facility, now_utc  # 순환 import 방지

    version = data_version(data_dir)
    with Session(engine) as db:
        last = db.scalar(select(BatchRun).where(BatchRun.job == "facility", BatchRun.status == "ok")
                         .order_by(BatchRun.started_at.desc(), BatchRun.id.desc()).limit(1))
        if last is not None and last.version == version and not force:
            return "skipped", version, 0
        run = BatchRun(job="facility", status="running", version=version, started_at=now_utc())
        db.add(run)
        db.commit()
        try:
            now = now_utc()
            db.execute(delete(Facility))
            n, chunk = 0, []
            for row in _rows(data_dir, now):
                chunk.append(row)
                if len(chunk) >= CHUNK:
                    db.execute(insert(Facility), chunk)
                    n += len(chunk)
                    chunk = []
            if chunk:
                db.execute(insert(Facility), chunk)
                n += len(chunk)
            run.status, run.ended_at, run.message = "ok", now_utc(), f"{n}곳"
            db.commit()  # 여기서 한 번에 바뀜
            return "loaded", version, n
        except Exception as e:
            db.rollback()
            db.add(run)  # rollback 뒤에도 실패 기록은 남김
            run.status, run.ended_at, run.message = "failed", now_utc(), str(e)[:500]
            db.commit()
            raise


def seed_in_background(data_dir):
    """서버 시작 때 스레드에서 부르는 함수. 많이 넣는 작업이라 직접 연결 주소로 함 (Neon 권장).
    실패해도 서버는 계속 동작 (로그만 남김)"""
    from ..core.db import engine, schema_engine

    eng = schema_engine()
    try:
        state, version, n = seed_facilities(eng, data_dir)
        log.info("안전시설 데이터 %s (버전 %s, %d곳)", state, version, n)
    except Exception:  # noqa: BLE001
        log.exception("안전시설 데이터 넣기 실패")
    finally:
        if eng is not engine:
            eng.dispose()
