"""서버 설정값 (구현설계서 3.8.2 config.py, 환경변수 이름은 2.5.2)
환경변수에서 읽고, backend/.env 파일이 있으면 그 내용도 환경변수로 씀.
DB 비밀번호·메일 API 키는 코드에 넣지 않음 (SR-04)
다른 파일은 config.DATABASE_URL 처럼 바로 쓰거나, get_settings() 로 한 번에 받음
"""
import os
from pathlib import Path
from types import SimpleNamespace

BACKEND_DIR = Path(__file__).resolve().parents[2]  # backend 폴더 (app/core/config.py 에서 두 칸 위)


def _load_env_file():
    """backend/.env 파일을 읽어 환경변수로 등록 (이미 있는 환경변수는 그대로 둠)"""
    path = BACKEND_DIR / ".env"
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        if value:  # 빈 값은 '설정 안 함'으로 봄 → 기본값 사용
            os.environ.setdefault(key.strip(), value)


def _db_url(url):
    """DB 주소 정리: 비어 있으면 개발용 SQLite, PostgreSQL 이면 psycopg(3) 드라이버를 쓰도록 바꿈"""
    if not url:
        return "sqlite:///" + str(BACKEND_DIR / "anshim-dev.db")
    # 클라우드 DB가 주는 주소는 보통 postgres:// 또는 postgresql:// 로 시작함
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


_load_env_file()

DATABASE_URL = _db_url(os.getenv("DATABASE_URL", "").strip())
# Neon(`neon env pull`)은 주소를 두 개 줌: DATABASE_URL = 연결 묶음(pooled, 주소에 -pooler), DATABASE_URL_UNPOOLED = 직접 연결
# 평소 요청은 DATABASE_URL, 테이블 만들기(스키마 작업)는 직접 연결로 하라는 게 Neon 권장 → 없으면 DATABASE_URL 하나로 다 함
_unpooled = os.getenv("DATABASE_URL_UNPOOLED", "").strip()
DATABASE_URL_UNPOOLED = _db_url(_unpooled) if _unpooled else DATABASE_URL

# 웹(Vercel)은 /api 로 같은 주소처럼 부르므로(rewrites) CORS 가 필요 없음. 안드로이드 앱(https://localhost)·개발 PC 주소만 허용
# 설계서 이름 ALLOWED_ORIGINS, 예전 이름 CORS_ORIGINS 둘 다 읽음
CORS_ORIGINS = [o.strip() for o in (os.getenv("ALLOWED_ORIGINS") or os.getenv("CORS_ORIGINS") or "http://localhost:5173").split(",")
                if o.strip()]

SESSION_DAYS = int(os.getenv("SESSION_DAYS") or 7)                # 로그인 유지 기간(일) (구현설계서 9장)
SESSION_COOKIE = "session"                                        # 로그인 쿠키 이름
SHARE_EXPIRE_MIN = int(os.getenv("SHARE_EXPIRE_MIN") or 60)       # 일반 위치공유 링크 유효시간 (프론트 config.js 와 같은 값)

# 경로 계산 데이터 폴더 (위험도 칸 risk/, 도로망 칸 graph/, 안전시설 *.json)
# 기본값 = 저장소의 public/data (프론트와 같은 파일을 씀). Render 도 저장소 전체를 받으므로 그대로 동작
DATA_DIR = Path(os.getenv("DATA_DIR") or BACKEND_DIR.parent / "public" / "data")
RISK_TILE_CACHE = int(os.getenv("RISK_TILE_CACHE") or 400)    # 메모리에 남겨 둘 위험도 칸 최대 개수 (1칸 ≈ 1km)

# 경로 엔진(OSRM). 서버가 정해지면 OSRM_URL 만 바꾸면 됨 (지금은 공개 도보 서버, 1초에 1번 이하 호출 규칙)
OSRM_URL = (os.getenv("OSRM_URL") or "https://routing.openstreetmap.de/routed-foot").strip().rstrip("/")
OSRM_TOKEN = os.getenv("OSRM_TOKEN", "").strip()              # 팀 서버에 접근 확인값을 두면 X-OSRM-Token 머리말로 보냄
OSRM_MIN_GAP_MS = int(os.getenv("OSRM_MIN_GAP_MS") or 1100)   # 호출 간격 (공개 서버 규칙). 팀 서버로 바꾸면 0
OSRM_TIMEOUT_S = float(os.getenv("OSRM_TIMEOUT_S") or 2)      # 호출 하나당 최대 대기 (구현설계서 4.3)
ROUTE_DEADLINE_S = float(os.getenv("ROUTE_DEADLINE_S") or 3)  # POST /routes 응답 목표 시간. 넘으면 그때까지 평가한 후보로 고름

# 서버가 켜질 때 안전시설 파일(DATA_DIR/*.json)을 DB facilities 테이블에 넣을지 (내용이 같으면 건너뜀). 0 이면 안 넣음
FACILITY_SEED = (os.getenv("FACILITY_SEED") or "1").strip() != "0"

# 아이디·비밀번호 찾기 메일 (Brevo 메일 API, 구현설계서 2.5.3). 둘 다 있어야 보냄. 없으면 보내지 않고 기록만 남김
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
MAIL_FROM = os.getenv("MAIL_FROM", "").strip()                    # Brevo 에서 인증한 보내는 사람 주소

# 회원가입 이메일 인증번호 (설계 결정)
EMAIL_CODE_MIN = int(os.getenv("EMAIL_CODE_MIN") or 10)            # 인증번호 유효 시간(분)
EMAIL_CODE_RESEND_S = int(os.getenv("EMAIL_CODE_RESEND_S") or 60)  # 다시 받기까지 기다리는 시간(초)
EMAIL_CODE_MAX_TRY = int(os.getenv("EMAIL_CODE_MAX_TRY") or 5)     # 이만큼 틀리면 그 번호는 취소
EMAIL_VERIFIED_MIN = int(os.getenv("EMAIL_VERIFIED_MIN") or 30)    # 인증한 뒤 이 시간(분) 안에 가입해야 함
# 개발용: 메일 설정(BREVO_API_KEY, MAIL_FROM)이 없을 때 인증번호를 응답(devCode)으로 돌려줌. 배포 서버(Render)에는 넣지 않음
EMAIL_CODE_DEV = (os.getenv("EMAIL_CODE_DEV") or "0").strip() == "1"


def get_settings():
    """설정값 묶음 (구현설계서 3.8.2 get_settings). 이 파일의 대문자 이름을 그대로 담아 돌려줌"""
    return SimpleNamespace(**{k: v for k, v in globals().items() if k.isupper()})
