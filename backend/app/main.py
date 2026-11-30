"""안심귀갓길 API 서버 시작점
실행: (backend 폴더에서) uvicorn app.main:app --reload
API 문서: 서버를 켠 뒤 http://localhost:8000/docs
"""
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text

from . import errors, models  # noqa: F401  (models 를 불러와야 테이블 정의가 등록됨)
from .config import CORS_ORIGINS, DATA_DIR, FACILITY_SEED
from .db import Base, engine, schema_engine
from .db_schema import drop_old_schema
from .errors import ApiError
from .modules.facility_seed import seed_in_background
from .routers import auth, facilities, guardians, routes, shares, sos, users


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 서버가 켜질 때 테이블이 없으면 만듦 (이미 있으면 그대로 둠). 직접 연결 주소가 있으면 그걸로 (db.schema_engine)
    # 예전 구조(3단계 전)가 남아 있으면 먼저 지움 (db_schema.py). 다음에 구조를 바꿀 때는 마이그레이션 도구(Alembic) 도입 권장
    eng = schema_engine()
    drop_old_schema(eng)
    Base.metadata.create_all(eng)
    if eng is not engine:
        eng.dispose()  # 테이블 만들기용 연결은 다 썼으니 닫음
    # 안전시설 데이터를 DB 에 넣기 (내용이 바뀌었을 때만). 시간이 걸려서 다른 스레드에서 → 서버는 바로 요청을 받음
    if FACILITY_SEED:
        threading.Thread(target=seed_in_background, args=(DATA_DIR,), daemon=True, name="facility-seed").start()
    yield


app = FastAPI(title="안심귀갓길 API", version="0.2.0", lifespan=lifespan)

# CORS: 다른 주소의 화면이 이 서버를 부를 때 허용할 주소 목록. 쿠키를 함께 받으려면 allow_credentials=True,
# 이때는 '*' 를 쓸 수 없고 주소를 하나씩 적어야 함 (구현설계서 2.5.3). 웹은 Vercel 의 /api 로 같은 주소처럼 불러서 해당 없음
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def no_store(request: Request, call_next):
    """API 응답은 저장하지 않게 (Vercel CDN·브라우저가 로그인 정보·위치를 캐시해 다른 사람에게 보여 주는 일 방지)"""
    res = await call_next(request)
    res.headers.setdefault("Cache-Control", "no-store")
    return res


# 응답이 1KB 넘으면 압축해서 보냄 (경로 좌표·시설 목록이 커서 전송량이 크게 줄어듦)
app.add_middleware(GZipMiddleware, minimum_size=1000)
errors.install(app)

for r in (auth, users, guardians, shares, sos, routes, facilities):
    app.include_router(r.router)


@app.get("/health", tags=["상태"])
def health():
    """서버·DB가 살아 있는지 확인 (배포 서비스의 상태 점검용). DB 가 응답하지 않으면 503 DB_DOWN"""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001
        raise ApiError(503, "DB_DOWN", "DB 응답 없음", ok=False) from None
    return {"ok": True}
