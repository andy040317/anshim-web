# 안심귀갓길 프로토타입 (Team North Star)

유동인구·범죄안전데이터 기반 도보 안심귀갓길 서비스의 **화면 구성과 동작 흐름**을 보여주는 React 프로토타입입니다.
카카오맵 위에서 대구 전체를 대상으로 동작해요.

- 팀 사이트: https://anshim-web.vercel.app
- 로그인·위치 동의·보호자·위치공유·SOS는 **진짜 서버**(`backend/`, FastAPI)에 저장돼요.
- 경로 찾기와 위험도 계산은 아직 **브라우저**가 `public/data/` 파일로 직접 해요. (나중에 서버로 옮길 자리는 5장)

**지금 구성 (한눈에)**

| 부분 | 쓰는 것 | 올려 둔 곳 |
|---|---|---|
| 프론트 (화면) | React + Vite + 카카오맵 | Vercel |
| 백엔드 (API 서버) | Python FastAPI | Render (무료 서버) |
| DB | PostgreSQL | Neon |
| 경로 엔진 | OSRM 도보 경로 | 공개 시연용 서버 (팀 서버로 바꿀 예정) |

> `.env`에 `VITE_API_URL`이 비어 있으면 서버 없이 브라우저 안의 **가짜 API**로 동작해요. 서버 없이 화면만 볼 때 편해요. (새로고침하면 가입 정보가 사라짐)

## 1. 처음 실행하기

1. **카카오 디벨로퍼스 설정** (developers.kakao.com)
   - 애플리케이션 추가 → **JavaScript 키** 복사
   - JavaScript SDK 도메인에 `http://localhost:5173` 등록 (끝에 `/` 없이)
   - **카카오맵 사용 설정 켜기** (안 켜면 키가 맞아도 지도가 안 뜸)
2. **Node.js(LTS)** 설치 → 터미널에서 `node -v` 로 확인
3. VS Code에서 이 폴더 열기 → 메뉴 `터미널 > 새 터미널`
4. `.env.example` 을 복사해서 이름을 `.env` 로 바꾸고, 키를 붙여넣기
   ```
   VITE_KAKAO_JS_KEY=복사한_JavaScript_키
   VITE_API_URL=
   ```
   - `VITE_API_URL` 을 비워 두면 가짜 API로 동작해요. 서버를 쓰려면 `http://localhost:8000`(내 PC 서버) 또는 Render 서버 주소를 넣어요.
   - 서버를 내 PC에서 켜는 법은 `backend/README.md` 1장
5. 터미널에서 실행
   ```
   npm install     # 처음 한 번만 (필요한 패키지 설치)
   npm run dev     # 개발 서버 실행
   ```
6. 브라우저에서 `http://localhost:5173` 열기
   - 처음에는 회원가입부터 해 주세요. (시연용 계정은 없어요)
   - `.env` 를 고쳤다면 터미널에서 `Ctrl + C` 로 끄고 `npm run dev` 를 다시 실행해야 반영돼요.

## 2. 시연 순서 (추천)

1. 회원가입 → 로그인 → 위치 동의 (브라우저가 위치 권한을 물어봄. 대구 밖이거나 거부하면 시연 위치 사용)
2. 메인 지도에서 **아무 곳이나 눌러** 도착지로 정하기 (또는 검색) → `경로 비교하기`
3. 거리 우선 / 안전 경로의 위험도와 근거(CCTV·비상벨·보안등·범죄주의 구간·어두운 길) 비교
4. `보호자` 탭에서 보호자 등록 → 보호자에게 공유하며 안내 시작 → 위치 점이 경로를 따라 움직임
   - 안내 화면 아래: 앞쪽 가장 가까운 도움 장소(누르면 목록), 밤에는 어두운 길 미리 알림 (5-1장)
5. 오른쪽 패널 `시연 도구`: 시간대(기본은 실제 시각, 낮에 발표할 때 22시 등을 골라 심야 경로 시연), 경로 이탈 → 재탐색, 도착, 보호자 화면, 수신 지연, 링크 만료, SOS
6. 오른쪽 패널 `구조`: 화면마다 요구사항 ID·컴포넌트·API (구조설계서용), `API 기록`: 호출 순서

## 3. 폴더 구조

| 위치 | 내용 |
|---|---|
| `backend/` | 백엔드 서버 (FastAPI + PostgreSQL). 켜는 법·API 목록·Render 배포는 `backend/README.md` |
| `render.yaml` | Render 배포 설정 (백엔드 서버를 어떻게 켤지) |
| `src/App.jsx` | 앱 전체 상태와 동작 (로그인, 위치, 경로, 안내, 공유, SOS). 서버/가짜 API 고르기도 여기서 |
| `src/config.js` | 설정값 (서버 주소, 안전 경로 기준, 어두운 길 기준, SOS 취소 시간 등 임시값) |
| `src/screens/` | 화면 하나당 파일 하나 (아래 표) |
| `src/components/KakaoMap.jsx` | 카카오맵 부품 (경로 선, 표시, 안전시설, 지도 클릭) |
| `src/components/Panel.jsx` | 오른쪽 구조·시연 도구·API 기록 패널 |
| `src/lib/api.js` | 진짜 서버(FastAPI) 호출 도우미 |
| `src/lib/router.js` | OSRM 경로 받기 + 후보 평가 + 안전 경로 고르기 |
| `src/lib/risk.js` | 경로 위 도로 구간의 시간대별 위험도 읽기 (`public/data/risk/`) |
| `src/lib/safepath.js` | 위험도 반영 길 찾기 (`public/data/graph/` 도로망으로 직접 계산) |
| `src/lib/guideInfo.js` | 안내 중 앞쪽 도움 장소·어두운 길 계산 |
| `src/lib/facilities.js` | 안전시설 데이터 불러오기 + 주변 검색 |
| `src/lib/geo.js` | 거리·경로 계산 도우미 (거리 재기, 경로 위 위치, 거리 표시 등) |
| `src/lib/meta.js` | 화면별 요구사항 ID·API 목록 (패널에 표시) |
| `src/lib/terms.js` | 이용약관·개인정보 동의 글 (지금은 뼈대) |
| `public/data/*.json` | 지도에 올리는 안전시설: CCTV·비상벨·보안등·지구대·파출소·119안전센터·편의점 |
| `public/data/risk/` | 도로 구간 × 24시간 위험도 (1km 칸 파일) |
| `public/data/graph/` | 위험도 반영 길 찾기용 도로망 (칸 파일) |
| `scripts/` | 데이터 준비 스크립트 (데이터 담당, 4장·6장) |

**화면 파일 (`src/screens/`)**

| 파일 | 화면 |
|---|---|
| `LoginScreen` · `SignupScreen` · `ConsentScreen` | 로그인 · 회원가입(비밀번호 보기 버튼, 약관 보기) · 위치 동의 |
| `FindAccountScreen` · `TermsSheet` | 아이디·비밀번호 찾기 · 약관 보기 (**둘 다 아직 뼈대**, 아래 참고) |
| `MainScreen` · `SearchScreen` · `PickSheet` | 메인 지도(끌어 올리는 아래 시트) · 장소 검색 · 지도에서 누른 곳을 출발지/도착지로 고르기 |
| `RouteCompareScreen` | 경로 비교 (거리 우선 / 안전 경로) |
| `GuideScreen` · `ArrivedSheet` | 안내 중 · 도착 |
| `GuardianScreen` · `ShareSheet` · `GuardianViewScreen` | 보호자 관리 · 공유 시작 · 보호자가 링크로 보는 화면 |
| `SosFlow` | SOS (취소 대기 → 실행 화면, 대피 후보 지도) |
| `MyInfoScreen` | 내 정보 (위치 동의 변경, 알림, 로그아웃) |

> **아직 뼈대인 것**: 아이디·비밀번호 찾기는 화면만 있고 실제로 찾지는 않아요(가입 때 이메일을 받지 않아 본인 확인을 못 함). 약관 글도 틀만 있어서 `src/lib/terms.js` 에 내용을 채워야 해요.

## 4. 위험도 계산 (데이터 파이프라인 연결 버전)

**데이터 준비 (scripts 폴더, 데이터 담당)** — 순서대로 한 번 실행하면 `public/data/risk/`, `public/data/graph/` 가 만들어짐

먼저 원본 정리 (결과는 `data/` 폴더, GitHub에는 안 올라감)
```
py scripts/crime_grade.py            # 생활안전지도 범죄주의구간 그림 → 약 28m 격자 등급 CSV (.env 에 SAFEMAP_KEY 필요, 30분 이상)
py scripts/geocode.py                # 119안전센터·지구대·보안등 주소 → 좌표 (.env 에 KAKAO_REST_KEY 필요)
py scripts/step1_finish_data.py      # 보안등 좌표 재시도 · 심야 유흥업소 추출 · 행정동별 시간대 서비스인구
```

그다음 위험도 만들기
```
py scripts/step2_road_network.py     # 대구 도보 도로망 → 50m 구간
py scripts/step3_attach_features.py  # 구간마다 범죄주의·CCTV·비상벨·보안등·거점·유흥주점·행정동
py scripts/step4_risk_score.py       # 구간 × 24시간 위험도 (가중치: scripts/config_risk.json)
py scripts/step5_export_web.py       # 웹용 1km 칸 파일로 변환 → public/data/risk/
py scripts/step6_export_graph.py     # 위험도 반영 길 찾기용 도로망 칸 파일 → public/data/graph/ (step4 를 다시 돌리면 이것도 다시)
```

**웹에서 경로 위험도 계산** (`src/lib/risk.js`)
- 경로를 20m 간격 점으로 나누고, 점마다 35m 안의 가장 가까운 도로 구간의 **출발 시각 위험도**를 읽어 평균
- 근거: CCTV 경유 대수, 보안등 구간 %, 골목 %, 범죄주의 7등급 이상 구간 길이, 심야(22~04시) 유흥업소 밀집 구간 길이
- 유흥주점은 **지도에 표시하지 않고** 위험도 계산과 경로 카드 근거("심야 유흥업소 밀집 구간 통과")에만 씀
- 위험도 단계: 45 미만 낮음 · 55 미만 보통 · 그 이상 높음 (`src/config.js` 의 `RISK_LEVELS`)
- `public/data/risk/` 가 없으면 경로 비교 화면에 "step5_export_web.py 를 실행해 주세요" 안내가 나옴

**후보 경로 만들기** (`src/lib/router.js`)
1. OSRM 에서 바로 가는 길 + 다른 길 몇 개 (OSRM alternatives)
2. CCTV가 많이 모인 지점을 경유하는 길 (최대 2개)
3. **위험도 반영 길 찾기** (`src/lib/safepath.js`): `public/data/graph/` 도로망에서 다익스트라(비용이 가장 적은 길을 찾는 방법)로 계산
   - 길마다 비용 = 길이 × (위험할수록 크게 늘어나는 값). 밤에는 어두운 길을 실제 길이의 4배로 쳐서 피함
   - 찾은 길을 OSRM 에 경유지로 넘겨서 회전 안내를 받음
   - 데이터는 `step6_export_graph.py` 가 만듦

**안전 경로 고르기** (기준값은 모두 `src/config.js`, 임시값)
- **거리 우선** = 가장 짧은 후보
- 최단보다 **30% 넘게 돌아가는** 후보는 뺌 (`DETOUR_LIMIT`)
- 밤(18~06시)에 **어두운 길을 500m 이상** 이어서 지나는 후보는 뺌 (최단 경로보다 어두운 길이 길 때만, `DARK_RUN_MAX_M`)
  - 어두운 길 = 위험도 자료가 없는 곳, 또는 보안등 없는 골목 + 50m 안에 CCTV·비상벨 없음
  - 밤 산길·공원 안쪽 길이 "범죄 자료가 없어서" 안전하다고 뽑히는 것을 막기 위함
- 남은 후보 중 아래 둘 중 하나라도 맞으면 안전 경로로 보여줌
  - ① 평균 위험도가 **2점 이상** 낮음 → 이름: **안전시설 경유 경로**
  - ② 범죄주의 7등급 이상 구간이 **200m 이상, 30% 이상** 줄고, 평균 위험도도 **1점 이상** 낮음 → 이름: **범죄주의 구간 회피 경로**
- 맞는 후보가 없으면 경로를 하나만 보여주고, 그 이유(다른 길 없음 / 너무 돌아감 / 어두운 길 / 차이 작음)를 화면에 적어요
- 후보별 길이·위험도·판정은 오른쪽 패널 `API 기록` 에서 볼 수 있어요

## 5. 실제 서비스로 바꿀 자리

| 지금 (프로토타입) | 나중 (실제 서비스) |
|---|---|
| ~~`App.jsx` 의 `call(...)` 가짜 API~~ | ✅ **완료**: 로그인·동의·보호자·공유·SOS는 FastAPI 서버로 (`src/lib/api.js`, Render + Neon) |
| `public/data/*.json` | PostgreSQL + `GET /facilities` |
| 공개 OSRM 서버 (`config.js` 의 `ROUTER_URL`) | 팀 OSRM 서버 주소로 한 줄 교체 |
| `public/data/risk/` 칸 파일 + `src/lib/risk.js` | PostgreSQL 의 구간 위험도 테이블 + 백엔드 `POST /routes` (FR-06) |
| `public/data/graph/` + `src/lib/safepath.js` (브라우저에서 길 찾기) | 백엔드에서 같은 계산 (networkx 또는 pgRouting) |
| 안내 중 위치: 실제 위치(watchPosition) / 시연 자동 이동 전환 | 실제 위치만 사용 (시연 자동 이동 제거) |
| 앱이 화면 꺼짐·백그라운드일 때 위치 멈춤 (PWA 한계) | 네이티브 패키징 시 백그라운드 위치 |

공개 OSRM 서버는 **비상업·시연용**이고 **1초에 1번 이하**로만 호출해야 해서, 경로 비교에 몇 초가 걸립니다.
연결이 안 되면 자동으로 직선 경로로 바뀌고 화면에 안내가 나옵니다.

## 5-1. 지도 레이어 · 안내 화면 · 실제 위치 안내 · SOS 지도

**지도 레이어 (기본 모두 켜짐)**: CCTV · 비상벨 · 보안등 · 지구대·파출소 · 119안전센터 · 편의점(대피 우선순위 높음)
- 보안등은 멀리 볼 때 숫자 묶음, 가까이 확대하면 작은 점으로 보임
- 시설 표시 설정은 메인 화면 아래 시트를 끌어 올리면 보여요 (지도 위 요소는 최소로)

**안내 화면** (`src/screens/GuideScreen.jsx`, 계산은 `src/lib/guideInfo.js`)
- 지도에는 **남은 경로만** 그려요 (지나온 길은 지움)
- **앞쪽 도움 장소**: 경로를 따라가며 가장 가까운 비상벨·편의점·지구대/파출소·119안전센터 하나를 아래에 한 줄로 보여줌 (경로를 따라간 거리)
  - 누르면 종류별 목록(CCTV는 맨 끝)과 지도 위 번호 표시
  - 편의점은 영업시간 자료가 없어서 대부분 24시간인 큰 브랜드(CU·GS25·세븐일레븐·이마트24)만 (`HELP_STORE_BRANDS`)
- **어두운 길 미리 알림**: 밤(18~06시)에 어두운 길이 **150m 앞**에 있으면 알려 주고, 지나는 동안 남은 거리를 보여줌
  - 4장의 '어두운 길'과 같은 기준. 60m보다 짧은 어두운 길은 알리지 않음 (`DARK_ALERT_AHEAD_M`, `DARK_ALERT_MIN_M`)

**안내 위치 방식** (시연 도구 → 안내 위치 방식)
| 방식 | 동작 |
|---|---|
| 자동 (기본) | 실제 GPS 위치를 받는 중이면 실제 위치, PC 시연 위치면 자동 이동 |
| 실제 위치 | 폰 위치를 경로 위에 맞춰서 남은 거리·회전 안내 갱신, 30m 이탈 알림, 목적지 30m 안이면 도착 |
| 시연 자동 이동 | 위치가 경로를 따라 저절로 움직임 (발표용) |

- 폰에서 실제 위치를 쓰려면 **HTTPS 주소**가 필요해요 (배포 후 확인). 화면이 꺼지면 위치가 멈춰요.
- PC에서 실제 위치 모드 시험: 크롬 F12 → 오른쪽 위 ⋮ → More tools → **Sensors** → Location 에서 위도·경도를 직접 바꾸기

**SOS 실행 화면**
- 위쪽 지도에 내 위치(실제 GPS면 실시간)와 가까운 대피 후보 3곳(편의점·지구대·119·비상벨, 종류별 최대 2곳)을 번호로 표시
- 후보를 누르면 도보 경로를 그리고 남은 거리 표시, **카카오맵으로 길찾기** 버튼으로 카카오맵(앱)에서 도보 길찾기
- 100m 넘게 움직이면 후보를 다시 찾음

## 6. 데이터 다시 만들기

새 CSV를 받으면 프로젝트 최상위 폴더에서:
```
python scripts/prepare_data.py CCTV정보_대구광역시.csv 안전비상벨위치정보_대구광역시.csv "소방청 119안전센터 주소 및 전화번호20260701.csv"
```
- cp949 인코딩 처리, 대구 범위 밖 좌표(입력 오류) 제거, 같은 좌표 합치기를 합니다.
- 지금 데이터: CCTV 20,728건 → 설치 지점 11,557곳(대구 밖 좌표 48건 제거), 비상벨 655건 → 428곳, 119안전센터 대구 51곳

지구대·파출소 / 119안전센터(좌표 포함) / 편의점 / 보안등 지도 파일 (`data/` 폴더의 정리된 파일 → `public/data/`):
```
py scripts/prepare_map_layers.py
```
- 결과: police.json 66곳, fire119.json 51곳, stores.json 1,954곳(대피 우선순위 높음), lamps.json 67,399곳(같은 좌표 합침)

## 7. 배포 (프론트: Vercel · 백엔드: Render · DB: Neon)

`main` 에 합쳐지면 **프론트(Vercel)와 백엔드(Render) 둘 다 자동으로 다시 배포**돼요. 처음 한 번만 아래처럼 설정하면 돼요.

**백엔드 (Render + Neon)**: `backend/README.md` 의 2장(Neon DB 주소 받기)과 7장(Render에 올리기)을 따라 하기
- 설정은 `render.yaml` 에 들어 있어서 Render 화면에서는 DB 주소 두 개만 붙여넣으면 돼요.

**프론트 (Vercel)**
1. Vercel → Add New Project → GitHub 저장소 Import → Framework 는 Vite 자동 선택
2. Environment Variables 에 두 개 넣기 (REST 키·생활안전지도 키는 넣지 않음)
   | 이름 | 값 |
   |---|---|
   | `VITE_KAKAO_JS_KEY` | 카카오 **JavaScript 키** |
   | `VITE_API_URL` | Render 서버 주소 (`https://○○.onrender.com`, 끝에 `/` 없이) |
3. 카카오 디벨로퍼스의 사이트 도메인에 `https://○○.vercel.app` 추가 (localhost 는 그대로 둠)
4. 이후에는 `main` 에 합쳐질 때마다 Vercel 이 자동으로 다시 배포

- 환경변수를 바꾸거나 추가하면 Vercel 에서 **Redeploy** 해야 반영됨 (`VITE_` 값은 빌드할 때 화면 코드에 들어가기 때문)
- 프론트 주소가 바뀌면 Render 의 `CORS_ORIGINS`(서버를 불러도 되는 주소 목록)도 고쳐야 해요
- `.env`·`data/`·`node_modules` 는 `.gitignore` 때문에 GitHub에 안 올라가요
- Vercel 무료(Hobby) 요금제는 **비공개 저장소**에서 계정 주인이 아닌 사람의 커밋은 배포를 막음 → 그래서 공개 저장소로 둠

## 8. 자주 나는 문제

| 증상 | 확인할 것 |
|---|---|
| "카카오 키가 없어요" | `.env` 파일 이름(앞에 점), 키 값, 서버 재실행. 배포 사이트면 Vercel Environment Variables + Redeploy |
| "지도를 준비하지 못했어요" | 지금 주소(`http://localhost:5173` 또는 `https://○○.vercel.app`)가 카카오에 등록됐는지, 카카오맵 사용 설정 ON |
| `Port 5173 is in use` | 다른 터미널에서 이미 실행 중인지 확인 후 끄기 |
| 경로가 직선으로만 나옴 | 공개 경로 서버 연결 실패 (잠시 뒤 다시 시도). `API 기록` 탭에서 사유 확인 |
| 지도가 회색 | 브라우저 창 크기를 한 번 바꿔 보기, F12 → Console 에러 확인 |
| 안내 중 "실제 위치를 받지 못하고 있어요" | 브라우저 위치 권한 허용, 폰은 HTTPS 주소인지 확인, 안 되면 배너의 "시연 이동" |
| 지구대·편의점·보안등이 안 보임 | `public/data/` 에 police·stores·lamps.json 이 있는지 (`py scripts/prepare_map_layers.py`) |
| "서버에 연결하지 못했어요" (팀 사이트) | Render 무료 서버가 잠들어 있으면 깨는 데 1분쯤 걸려요. 발표 전에 `https://○○.onrender.com/health` 를 한 번 열어 두기. 계속 안 되면 Vercel 의 `VITE_API_URL` 값 확인 |
| "서버에 연결하지 못했어요" (내 PC) | `backend` 서버 터미널이 켜져 있는지, `.env` 의 `VITE_API_URL` 이 `http://localhost:8000` 인지 |
| 새로고침하면 가입한 아이디로 로그인이 안 됨 | `VITE_API_URL` 이 비어 있어서 가짜 API로 동작 중이에요 (가짜 API는 새로고침하면 지워짐) |
