"""안심귀갓길 API 서버 시작점
실행: (backend 폴더에서) uvicorn app.main:app --reload
API 문서: 서버를 켠 뒤 http://localhost:8000/docs
"""
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text

from . import errors, models  # noqa: F401  (models 를 불러와야 테이블 정의가 등록됨)
from .config import CORS_ORIGINS, DATA_DIR, FACILITY_SEED
from .db import Base, engine, schema_engine
from .modules.facility_seed import seed_in_background
from .routers import auth, facilities, guardians, routes, shares, sos, users


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 서버가 켜질 때 테이블이 없으면 만듦 (이미 있으면 그대로 둠). 직접 연결 주소가 있으면 그걸로 (db.schema_engine)
    # 나중에 테이블 구조를 바꿀 때는 마이그레이션 도구(Alembic)를 도입하는 게 좋음
    eng = schema_engine()
    Base.metadata.create_all(eng)
    if eng is not engine:
        eng.dispose()  # 테이블 만들기용 연결은 다 썼으니 닫음
    # 안전시설 데이터를 DB 에 넣기 (내용이 바뀌었을 때만). 시간이 걸려서 다른 스레드에서 → 서버는 바로 요청을 받음
    if FACILITY_SEED:
        threading.Thread(target=seed_in_background, args=(DATA_DIR,), daemon=True, name="facility-seed").start()
    yield


app = FastAPI(title="안심귀갓길 API", version="0.1.0", lifespan=lifespan)

# CORS: 다른 주소(프론트)의 웹페이지가 이 서버를 부를 수 있게 허용할 주소 목록
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
# 응답이 1KB 넘으면 압축해서 보냄 (경로 좌표·시설 목록이 커서 전송량이 크게 줄어듦)
app.add_middleware(GZipMiddleware, minimum_size=1000)
errors.install(app)

for r in (auth, users, guardians, shares, sos, routes, facilities):
    app.include_router(r.router)


@app.get("/health", tags=["상태"])
def health():
    """서버·DB가 살아 있는지 확인 (배포 서비스의 상태 점검용)"""
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"ok": True}
