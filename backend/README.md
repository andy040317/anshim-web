# 안심귀갓길 API 서버 (FastAPI + PostgreSQL)

로그인·위치 동의·보호자·위치공유·SOS·경로 추천·안전시설 조회를 처리하는 백엔드 서버예요.
프론트(프로젝트 최상위 폴더)는 `.env`에 서버 주소(`VITE_API_URL`)가 있으면 이 서버를 쓰고, 없으면 지금처럼 브라우저 안의 가짜 API로 동작해요.

> 경로 추천 `POST /routes` 와 안전시설 `GET /facilities` 도 서버가 계산해요. 서버 모드의 프론트는 이 API 들을 써요.

**폴더 구조 (구현설계서 3.8.1)** — `app/` 이 설계서의 `server/` 에 해당해요.

| 위치 | 하는 일 |
|---|---|
| `app/main.py` | 앱 만들기, 라우터 등록, CORS·압축·오류 처리 |
| `app/core/` | 공통: `config.py`(설정) · `db.py`(DB 연결) · `security.py`(비밀번호 해시·토큰·쿠키) · `deps.py`(로그인 확인 `current_user`) · `errors.py`(오류 형식 `AppError`) · `mailer.py`(메일) · `db_schema.py`(예전 DB 구조 정리) |
| `app/routers/` | `<이름>_router.py`: 요청 검사와 응답 변환만 |
| `app/services/` | `<이름>_service.py`: 규칙 처리, 트랜잭션 시작·끝(commit) |
| `app/repositories/` | `<이름>_repo.py`: SQL 만, commit 하지 않음 |
| `app/schemas/` | 요청·응답 모양 (모듈별 파일, `from app.schemas import ShareIn` 처럼 꺼내 씀) |
| `app/models.py` | DB 테이블 (구현설계서 5.2) |
| `app/modules/` | 경로 계산: `risk_eval.py`(M3) · `route_search.py`(M4) · `osrm_client.py` 등 |
| `jobs/purge_old.py` | 오래된 기록 정리 (규칙은 `services/sos_service.py` 의 `purge_old`) |
| `tests/` | 자동 테스트 (pytest) |

규칙: router 는 repository 를 직접 부르지 않아요. 다른 모듈의 데이터가 필요하면 그 모듈의 service 를 불러요 (예: SOS 가 `share_service.open_share`).

## 1. 내 PC에서 서버 켜기

준비: Python 3.10 이상 (터미널에서 `py --version` 으로 확인, 맥은 `python3 --version`)

VS Code에서 `터미널 > 새 터미널`을 열고 차례로 입력하세요.

```
cd backend
py -m venv .venv                  # 가상환경 만들기 (처음 한 번). 이 프로젝트 전용 파이썬 설치 공간
.venv\Scripts\activate            # 가상환경 켜기 (맥: source .venv/bin/activate). 앞에 (.venv) 가 보이면 성공
pip install -r requirements.txt   # 라이브러리 설치 (처음 한 번)
uvicorn app.main:app --reload     # 서버 켜기. --reload = 코드를 고치면 자동으로 다시 시작
```

- 브라우저에서 `http://localhost:8000/docs` 를 열면 API 목록이 나오고, 각 API를 직접 눌러 시험해 볼 수 있어요.
- 끄기: 터미널에서 `Ctrl + C`
- 다음부터는 `cd backend` → 가상환경 켜기 → `uvicorn app.main:app --reload` 만 하면 돼요.
- DB를 따로 설정하지 않으면 `backend/anshim-dev.db` 파일(SQLite)에 저장해요. PC에서 바로 시험해 보기용이고, 배포할 때는 PostgreSQL을 써요 (아래 3번).

**프론트와 연결하기**
1. 프로젝트 최상위 폴더의 `.env` 에 한 줄 추가: `VITE_API_URL=http://localhost:8000`
2. 프론트 터미널에서 `Ctrl + C` 로 끄고 `npm run dev` 다시 실행
3. 회원가입 → 로그인한 뒤 **새로고침하고 같은 아이디로 다시 로그인**되면 연결된 거예요. (서버 없이 도는 가짜 API는 새로고침하면 가입 정보가 사라져요)

**문제 해결**
- `.venv\Scripts\activate` 에서 "스크립트를 실행할 수 없습니다" 오류 (Windows PowerShell): `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` 를 한 번 입력하고 `Y` 를 누른 뒤 다시 시도
- 프론트에서 "서버에 연결하지 못했어요": 서버 터미널이 켜져 있는지, `.env` 의 주소가 `http://localhost:8000` 인지 확인
- 프론트 주소가 `http://localhost:5173` 이 아니면: `backend/.env` 의 `CORS_ORIGINS` 에 그 주소를 넣고 서버 다시 시작

## 2. 설정 (backend/.env)

`.env.example` 을 복사해서 이름을 `.env` 로 바꾸고 필요한 값만 채우세요. `.env` 는 GitHub에 올라가지 않아요.

| 이름 | 뜻 | 기본값 |
|---|---|---|
| `DATABASE_URL` | DB 주소. PostgreSQL 예: `postgresql://사용자:비밀번호@호스트:5432/DB이름` | 개발용 SQLite 파일 |
| `DATABASE_URL_UNPOOLED` | (Neon) 직접 연결 주소. 있으면 테이블 만들기에 이 주소를 씀 | `DATABASE_URL` 과 같음 |
| `ALLOWED_ORIGINS` (또는 예전 이름 `CORS_ORIGINS`) | 이 서버를 직접 불러도 되는 화면 주소 (쉼표로 여러 개). 웹은 Vercel 의 `/api` 를 거쳐서 해당 없음, 안드로이드 앱(`https://localhost`)용 | `http://localhost:5173` |
| `SESSION_DAYS` | 로그인 유지 기간(일) | 7 |
| `BREVO_API_KEY`, `MAIL_FROM` | 회원가입 인증번호·아이디·비밀번호 찾기 메일 (Brevo 메일 API 키, Brevo 에서 인증한 보내는 사람 주소). 없으면 메일을 보내지 않고, 비밀번호도 바꾸지 않음 | 없음 |
| `EMAIL_CODE_DEV` | `1` 이면 메일 설정이 없을 때 회원가입 인증번호를 응답(`devCode`)으로 돌려줌. **내 PC 개발·테스트용, 배포 서버(Render)에는 넣지 않음**. 없으면 메일 설정 없이는 가입할 수 없음 | `0` |
| `SHARE_EXPIRE_MIN` | 일반 위치공유 링크 유효시간(분). 규격서 "설계 단계 확정" 항목이라 임시값 | 60 |
| `DATA_DIR` | 경로 계산 데이터 폴더 (위험도 칸 `risk/`, 도로망 칸 `graph/`, 안전시설 `*.json`) | 저장소의 `public/data` |
| `RISK_TILE_CACHE` | 메모리에 남겨 둘 위험도 칸 최대 개수 (1칸 ≈ 1km) | 400 |
| `OSRM_URL` | 도보 경로 엔진(OSRM) 주소. 서버가 정해지면 이 값만 바꿈 | 공개 도보 서버 `https://routing.openstreetmap.de/routed-foot` |
| `OSRM_MIN_GAP_MS` | OSRM 호출 간격(밀리초). 공개 서버 규칙(1초에 1번 이하). 팀 서버로 바꾸면 0 | 1100 |
| `OSRM_TIMEOUT_S` | OSRM 호출 하나당 최대 대기(초) | 2 |
| `OSRM_TOKEN` | 팀 OSRM 서버에 접근 확인값을 두면 `X-OSRM-Token` 머리말로 보냄 | 없음 |
| `ROUTE_DEADLINE_S` | `POST /routes` 응답 목표 시간(초). 넘으면 그때까지 만든 후보로 고름 | 3 |
| `FACILITY_SEED` | 서버가 켜질 때 안전시설 파일을 DB `facilities` 에 넣을지 (내용이 같으면 건너뜀). `0` 이면 안 넣음 | 1 |

**Neon DB 주소 받기 (PC 터미널, 프로젝트 최상위 폴더에서)**

```
npm i -g neon@latest
neon login                        # 브라우저가 열리면 Neon 계정으로 로그인
neon env pull --project-id odd-bird-44231513 --branch production --services postgres --file backend/.env
```

`backend/.env` 에 `DATABASE_URL`(연결 묶음, 주소에 `-pooler`)과 `DATABASE_URL_UNPOOLED`(직접 연결)가 들어가요. 다른 줄은 그대로 둬요.
서버는 평소 요청에 `DATABASE_URL`, 테이블 만들기에 `DATABASE_URL_UNPOOLED` 를 써요 (Neon 권장 방식).
CLI 대신 Neon 화면의 **Connect** 에서 주소 하나만 복사해 `DATABASE_URL` 에 넣어도 돼요.

## 3. 테스트

```
pytest                 # 임시 SQLite 로 테스트
```

**경로 계산 비교 테스트**: 서버의 경로 계산(`app/modules/`)이 브라우저 계산(`src/lib/`)과 같은 결과를 내는지 비교해요.
- `tests/test_risk_eval.py` — 경로 위험도 (`risk.js`), 42개 경로 × 6개 시간대
- `tests/test_route_search.py` — 위험도 반영 탐색·경로 추천 (`safepath.js`, `router.js`), 20개 출발·도착 × 3개 시간대. OSRM 은 비교 자료를 만들 때 저장한 응답을 돌려주는 가짜로 부름

비교 기준 파일 `tests/fixtures/*.json` 은 브라우저 코드로 만든 결과예요. `public/data/risk` 를 다시 만들었거나 `src/lib` 계산을 바꿨으면 저장소 맨 위 폴더에서 아래를 실행해 기준 파일을 다시 만드세요.

```
npm install                                  # 처음 한 번 (esbuild 가 필요)
node backend/tools/make_route_fixtures.mjs
```

PostgreSQL 로 테스트하려면 빈 테스트용 DB를 하나 만들고 `TEST_DATABASE_URL` 에 주소를 넣고 실행하세요. (테스트가 테이블을 지웠다 다시 만들어요. 실제 DB 주소를 넣지 마세요.)

규격서 6장 보안 확인 항목도 테스트에 들어 있어요: 다른 사용자의 보호자·공유 접근 차단, 공유 중·임의·만료·종료 토큰 각각 시험, 비밀번호 원문이 저장·응답에 없는지.

## 4. API 목록

| 방식 | 주소 | 로그인 | 하는 일 | 요구사항 |
|---|---|---|---|---|
| GET | `/auth/check-id?id=` | | 아이디 중복 확인 (쓸 수 있으면 200, 이미 있으면 409 `ID_DUPLICATED`) | FR-01 |
| POST | `/auth/email-code` | | 회원가입 이메일 인증번호(6자리)를 메일로. 10분 유효, 60초 안에 다시 요청하면 429 `TOO_MANY_REQUESTS`, 가입된 이메일은 409 `EMAIL_DUPLICATED`, 메일 발송 실패 503 `MAIL_FAILED` (설계 결정) | FR-01 |
| POST | `/auth/email-verify` | | 받은 인증번호 확인. 틀리면 422 `CODE_MISMATCH`(남은 횟수), 만료·5번 틀림은 422 `CODE_EXPIRED` (설계 결정) | FR-01 |
| POST | `/auth/signup` | | 회원가입 (아이디·비밀번호·이름·이메일. 비밀번호는 bcrypt 해시로 저장). 인증한 지 30분 안의 이메일만 (아니면 403 `EMAIL_NOT_VERIFIED`). 중복이면 409 `ID_DUPLICATED`·`EMAIL_DUPLICATED` | FR-01, SR-02 |
| POST | `/auth/login` | | 로그인 → 세션 쿠키 `session` (HttpOnly; Secure; SameSite=None, 7일) | FR-01 |
| POST | `/auth/logout` | | 로그아웃 → 세션 삭제(바로 무효) + 쿠키 삭제 | |
| POST | `/auth/find-id` | | 가입한 이메일로 아이디 안내. 계정 유무와 관계없이 202 + 같은 문구 | FR-01 |
| POST | `/auth/reset-password` | | 아이디·이메일이 맞으면 임시 비밀번호를 메일로. 같은 응답 | FR-01 |
| GET | `/users/me` | 필요 | 내 정보 | |
| PUT | `/users/me/consents` | 필요 | 위치 동의 저장. 동의를 거두면 진행 중인 공유도 종료 | FR-02, SR-01 |
| PUT | `/users/me/password` | 필요 | 비밀번호 바꾸기 (`currentPw`, `newPw`). 현재 비밀번호가 틀리면 403, 바꾸면 지금 기기를 뺀 다른 기기 로그인은 끊김 (설계 결정) | SR-02 |
| DELETE | `/users/me` | 필요 | 회원 탈퇴 (본문에 비밀번호). 계정·보호자·공유·SOS 기록을 한 번에 삭제. SOS 진행 중이면 409 + `sosId` | SR-02 |
| GET·POST | `/guardians` | 필요 | 내 보호자 목록·등록 (번호는 숫자만 10~11자리로 저장, 같은 번호는 409 `GUARDIAN_DUPLICATED`) | FR-09 |
| PUT·DELETE | `/guardians/{id}` | 필요 | 보호자 수정·삭제 (내 보호자만) | FR-09, SR-02 |
| POST | `/shares` | 필요 | 공유 시작 → 링크 토큰 (만들 때 한 번만 알려줌) | FR-10, SR-03 |
| DELETE | `/shares/{id}?reason=` | 필요 | 공유 종료 → 링크 즉시 차단, 위치 삭제 | FR-10 |
| POST | `/shares/{id}/locations` | 필요 | 공유 중 위치 보내기 (5초마다) | FR-11 |
| GET | `/shares/{token}` | **없음** | 보호자가 링크로 위치 보기. 끝난 링크는 410 + 이유 | FR-11, SIR-03 |
| POST | `/sos` | 필요 | SOS 기록 + 보호자 긴급 공유. 일반 공유 중이면 그 공유는 끝내고(`reason=sos`) 새 긴급 공유를 만듦. 진행 중인 SOS 가 있으면 그것을 돌려줌(200) | FR-12 |
| POST | `/sos/{id}/end` | 필요 | 상황 종료 → 긴급 공유 종료 | FR-12 |
| GET | `/facilities?minLat=&maxLat=&minLng=&maxLng=&types=` | 필요 | 지도 화면 범위 안의 안전시설 (CCTV·비상벨·보안등·지구대/파출소·119안전센터·편의점). `types` 는 쉼표로 구분, 없으면 6종 | OR-02 |
| GET | `/facilities/shelters?lat=&lng=` | 필요 | SOS 대피 후보: 3km 안 편의점·지구대/파출소·119안전센터·비상벨을 종류별 2곳까지 모아 가까운 순 3곳 | FR-12 |
| POST | `/routes` | 필요 | 출발·도착·출발 시각 → 최단 경로·안전 경로, 고르지 못한 사유 (3초 목표). 경로 서버가 실패하면 직선 1개 + `fallback: true`. 서비스 지역(대구) 밖이면 422 `OUT_OF_AREA` | FR-03~06 |
| GET | `/health` | | 서버·DB 상태 확인 (`{"ok": true}`, DB 가 응답하지 않으면 503 `DB_DOWN`) | |

로그인이 필요한 API 는 쿠키로 확인해요. 앱은 요청마다 `credentials: 'include'` 로 쿠키를 함께 보내요.

오류는 모두 `{"code": "...", "message": "화면에 보여줄 문구"}` 모양이에요 (프론트 가짜 API와 같은 모양). 코드는 구현설계서 3.8.3 과 같아요.

| 코드 | 상태 | 언제 |
|---|---|---|
| `UNAUTHORIZED` | 401 | 로그인 정보 불일치, 쿠키 없음·만료 |
| `FORBIDDEN` | 403 | 남의 보호자·공유·SOS 에 접근, 탈퇴·비밀번호 변경 때 비밀번호 불일치 |
| `CONSENT_REQUIRED` | 403 | 위치 동의 없이 일반 공유 시작 |
| `EMAIL_NOT_VERIFIED` | 403 | 이메일 인증 없이 회원가입 (설계 결정) |
| `NOT_FOUND` | 404 | 없는 자원, 없는 공유 링크 |
| `ID_DUPLICATED` / `EMAIL_DUPLICATED` / `GUARDIAN_DUPLICATED` | 409 | 아이디·이메일·보호자 번호 중복 |
| `SOS_ACTIVE` | 409 | SOS 진행 중 탈퇴 (응답에 `sosId`) |
| `SHARE_GONE` | 410 | 끝난·만료된 공유에 위치 전송 또는 링크 조회 (응답에 `status`, `reason` 만) |
| `CODE_MISMATCH` / `CODE_EXPIRED` | 422 | 이메일 인증번호가 틀림 / 만료·5번 틀림 (설계 결정) |
| `TOO_MANY_REQUESTS` | 429 | 이메일 인증번호를 60초 안에 다시 요청 (응답에 `retryAfter` 초) |
| `MAIL_FAILED` | 503 | 인증 메일을 보내지 못함 |
| `INVALID_INPUT` / `OUT_OF_AREA` | 422 | 입력값 오류(응답 `detail` 에 칸 이름) / 서비스 지역 밖 |
| `DB_DOWN` | 503 | `/health` 에서 DB 가 응답하지 않음 |

## 5. DB 테이블

정의: `app/models.py` · SQL 문: `docs/schema.sql` (구조설계서용. `python tools/dump_schema.py` 로 다시 만들 수 있음)

| 테이블 | 내용 | 요구사항 |
|---|---|---|
| `users` | 아이디(기본키), 비밀번호 해시, 이름, 이메일, 위치 동의 | SR-02 |
| `sessions` | 로그인 세션 (쿠키 값의 해시, 만료 시각). 로그아웃하면 행 삭제 | SR-02 |
| `guardians` | 사용자별 보호자 이름·번호(숫자만) | IDR-05 |
| `shares` | 공유 종류(일반/긴급)·상태(active/ended/expired)·종료 사유, 토큰 해시, 시작·만료·종료 시각, 최근 위치 1개, 목적지·경로. 끝나면 위치·목적지·경로를 비우고 7일 뒤 삭제 | IDR-03, IDR-07 |
| `share_guardians` | 공유 ↔ 받는 보호자 | |
| `sos` | SOS 시각, 사용한 위치와 확인 시각, GPS 끊김 여부, 공유 처리 상태. 종료 30일 뒤 삭제 | IDR-06 |
| `routes` | 경로 추천 요청(출발·도착·시간대)과 결과(최단·안전 경로 좌표·길이·위험도, 사유). 요청 30일 뒤 삭제 | IDR-02 |
| `facilities` | 안전시설 6종 위치·이름·대수·브랜드 (약 8만 곳) | FR-13 |
| `batch_runs` | 데이터 적재 기록 (작업 종류 facility·risk·graph, 시각, 상태, 데이터 버전) | FR-13 |

## 6. 설계 메모 (구조설계서에 옮겨 쓸 수 있음)

- **공유 링크 토큰**: 32글자 임의 문자열. DB에는 원문 대신 SHA-256 해시만 저장해서 DB가 새도 링크를 만들 수 없어요.
- **매 요청 만료 확인**: 공유 관련 요청이 올 때마다 만료 시각을 먼저 확인해요 (SR-03).
- **위치정보 최소 보관**: 공유 중에는 최근 위치 1개만 두고, 공유가 끝나면(도착·종료·만료·동의 철회) 위치·경로를 바로 지워요 (규격서 5장).
- **한 사람당 진행 중인 공유는 1개**: 새 공유를 시작하면 이전 링크는 끝나요(`reason=user`).
- **SOS**: 보호자가 없어도 기록과 신고 문안은 진행해요. 긴급 공유는 시간 만료 없이 상황 종료 때까지 가요. 일반 공유 중이었으면 그 링크는 끝나고(`reason=sos`) 새 긴급 링크가 생겨요 (구현설계서 6.7).
- **배포**: 서버는 Render(무료, 싱가포르), DB는 Neon(PostgreSQL, 싱가포르)으로 정함 (7장)
- **경로 계산**: `app/modules/` 가 브라우저(`src/lib/`)와 같은 계산을 해요. 위험도·도로망·시설 데이터는 저장소의 `public/data` 파일을 그대로 읽어요 (`DATA_DIR`).
- **경로 응답 3초**: 공개 OSRM 은 1초에 1번만 부를 수 있어 후보 4개를 다 못 받을 수 있어요. 그래서 위험도 반영 탐색은 OSRM 을 기다리는 동안 미리 계산하고, 바로 가는 길 → 위험도 반영 → CCTV 경유 순으로 시간 안에 받을 수 있는 만큼만 받아요. 못 만든 후보는 응답의 `skipped` 에 남아요.
- **로그인 세션**: 로그인하면 추측할 수 없는 난수를 HttpOnly 쿠키로 내려 주고, DB `sessions` 에는 그 해시만 저장해요. 요청마다 쿠키 값을 해시해서 찾으므로 로그아웃·탈퇴하면 바로 무효가 돼요. 스크립트는 HttpOnly 쿠키를 읽을 수 없어요.
- **이메일 인증번호**: 6자리 난수를 메일로 보내고 DB `email_codes` 에는 `SHA-256(이메일 + 번호)` 만 저장해요. 10분 유효, 5번 틀리면 취소, 60초 뒤 다시 받기. 인증한 뒤 30분 안에 가입해야 하고, 가입하면 기록을 지워요 (설계 결정).
- **비밀번호 해시**: bcrypt 는 72바이트가 넘는 입력에서 오류가 나서, SHA-256 으로 줄인 뒤 bcrypt 로 해시해요.
- **DB 구조 버전**: 3단계에서 테이블 구조를 구현설계서 5.2 대로 바꿨어요. 서버가 켜질 때 예전 구조(users 에 `password_hash` 칸)가 남아 있으면 계정·보호자·공유·SOS·경로 테이블을 지우고 새로 만들어요 (`app/core/db_schema.py`). 안전시설 테이블은 그대로예요.
- **위험도·도로망 월 1회 갱신**: GitHub Actions(`.github/workflows/data-update.yml`)가 매월 2일 03:00 에 `scripts/batch_update.py` 를 실행해 `public/data` 를 다시 만들고 Pull Request 를 올려요. 이때 `backend/data_version.json`(데이터 버전)도 바뀌어서, 합치면 Render 가 서버를 다시 배포해 새 데이터를 읽어요. `DATABASE_URL` 비밀값이 있으면 `batch_runs` 에 job `risk`·`graph` 로 기록해요.
- **오래된 기록 정리**: `jobs/purge_old.py` 를 GitHub Actions 가 하루 1번(한국 시간 03:00) 실행해요 (`.github/workflows/purge-old.yml`). 종료 공유 7일 · 종료 SOS 30일 · 경로 기록 30일 · 만료 세션 · 못 쓰게 된 이메일 인증번호를 지우고, 만료 시각이 지났는데 남아 있는 공유는 만료 처리해요. 저장소 Settings → Secrets and variables → Actions 에 `DATABASE_URL` 을 넣어야 실행돼요. 직접 실행: `python -m jobs.purge_old`
- **경로 기록 삭제**: 새 기록을 저장할 때도 30일 지난 기록을 함께 지워요.
- **탈퇴**: `users` 행 하나만 지우면 DB 의 `ON DELETE CASCADE` 로 세션·보호자·공유·SOS·경로가 함께 지워져요 (구현설계서 5.2). 테스트용 SQLite 도 외래키 규칙을 켜서 같은 동작을 해요 (`core/db.py`).
- **안전시설 데이터 넣기**: 서버가 켜질 때 `public/data` 의 시설 파일 6개 내용 요약값(버전)을 `batch_runs` 의 마지막 성공 기록과 비교해서, 다를 때만 `facilities` 를 통째로 바꿔요. 다른 스레드에서 하고 한 트랜잭션이라, 넣는 동안에도 조회는 이전 데이터로 돼요.
- **응답 압축**: 1KB 넘는 응답은 gzip 으로 보내요 (FastAPI 기본 기능).
- **아직 정할 것**: 테이블 구조를 다음에 바꿀 때 쓸 마이그레이션 도구(Alembic) 도입 여부

## 7. 클라우드(Render)에 올리기

설정은 프로젝트 최상위의 `render.yaml` 에 다 들어 있어서, Render 화면에서는 DB 주소 두 개만 붙여넣으면 돼요.

1. render.com → GitHub로 가입 → 오른쪽 위 **New** → **Blueprint**
2. 저장소 `andy040317/anshim-web` 연결 → `render.yaml` 을 읽어서 서비스 `anshim-api` 가 보임
3. 값을 묻는 칸 두 개에 `backend/.env` 의 값을 그대로 붙여넣기: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`
4. **Apply**(또는 Deploy Blueprint) → 빌드가 끝나면 `https://(서비스 주소).onrender.com/health` 에서 `{"ok":true}` 확인
5. Vercel → 프로젝트 Settings → Environment Variables → `VITE_API_URL` = 4번 주소 (끝에 `/` 없이) → Deployments 에서 **Redeploy**
6. 팀 사이트에서 회원가입 → 로그인 → 새로고침해도 로그인이 유지되면 끝 (쿠키 세션)

- 무료 서버는 15분 동안 요청이 없으면 잠들고, 다음 요청 때 깨어나는 데 1분쯤 걸려요. 발표 전에 `/health` 를 한 번 열어 깨워 두세요.
- `main` 에 서버 코드가 합쳐지면 Render가 자동으로 다시 배포해요.
- 웹 화면은 Vercel 의 `/api` 를 거쳐 이 서버를 불러요 (`vercel.json` rewrites). 서버 주소가 바뀌면 `vercel.json` 도 고쳐요.
