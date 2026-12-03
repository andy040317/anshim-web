# 안심귀갓길 프로토타입 (Team North Star)

유동인구·범죄안전데이터 기반 도보 안심귀갓길 서비스의 **화면 구성과 동작 흐름**을 보여주는 React 프로토타입이다.
카카오맵 위에서 대구 전체를 대상으로 동작한다.

- 팀 사이트: https://anshim-web.vercel.app
- 로그인·위치 동의·보호자·위치공유·SOS·회원 탈퇴는 **서버**(`backend/`, FastAPI)에 저장된다.
- 경로 찾기와 위험도 계산은 아직 **브라우저**가 `public/data/` 파일로 직접 한다. (서버로 옮길 자리는 4장)

| 부분 | 쓰는 것 | 올려 둔 곳 |
|---|---|---|
| 프론트 (화면) | React + Vite + 카카오맵 | Vercel |
| 백엔드 (API 서버) | Python FastAPI | Render (무료 서버) |
| DB | PostgreSQL | Neon |
| 경로 엔진 | OSRM 도보 경로 | 공개 시연용 서버 (팀 서버로 바꿀 예정) |

> `.env`의 `VITE_API_URL`이 비어 있으면 서버 없이 브라우저 안의 **가짜 API**로 동작한다. 새로고침하면 가입 정보가 사라진다.

## 1. 시연 순서

1. 회원가입 → 로그인 → 위치 동의 (브라우저가 위치 권한을 묻는다. 대구 밖이거나 거부하면 시연 위치를 쓴다)
2. 메인 지도에서 **아무 곳이나 눌러** 도착지로 정한다 (또는 검색) → `경로 비교하기`
3. 최단 경로 / 안전 경로의 위험도와 근거(CCTV·비상벨·보안등·범죄주의 구간·어두운 길)를 비교한다
4. `보호자` 탭에서 보호자 등록 → 보호자에게 공유하며 안내 시작 → 위치 점이 경로를 따라 움직인다
   - 안내 화면 아래: 앞쪽 가장 가까운 도움 장소(누르면 목록), 밤에는 어두운 길 미리 알림 (4-1장)
5. 오른쪽 패널 `시연 도구`: 시간대(기본은 실제 시각, 낮에 발표할 때 22시 등을 골라 심야 경로 시연), 경로 이탈 → 재탐색, 도착, 보호자 화면, 수신 지연, 링크 만료, SOS
6. 오른쪽 패널 `구조`: 화면마다 요구사항 ID·컴포넌트·API (구조설계서용), `API 기록`: 호출 순서

## 2. 폴더 구조

| 위치 | 내용 |
|---|---|
| `backend/` | 백엔드 서버 (FastAPI + PostgreSQL). router → service → repository 3계층 (구현설계서 3.8.1). 켜는 법·폴더·API 목록·Render 배포는 `backend/README.md` |
| `render.yaml` | Render 배포 설정 (백엔드 서버를 어떻게 켤지) |
| `src/App.jsx` | 앱 전체 상태와 동작 (로그인, 위치, 경로, 안내, 공유, SOS). 서버/가짜 API 고르기도 여기서 |
| `src/config.js` | 설정값 (서버 주소, 안전 경로 기준, 어두운 길 기준, SOS 취소 시간 등 임시값) |
| `src/screens/` | 화면 하나당 파일 하나 (아래 표) |
| `src/components/KakaoMap.jsx` | 카카오맵 부품 (경로 선, 표시, 안전시설, 지도 클릭) |
| `src/components/Panel.jsx` | 오른쪽 구조·시연 도구·API 기록 패널 |
| `src/lib/api.js` | 서버(FastAPI) 호출 도우미 |
| `src/lib/pwa.js` · `public/sw.js` · `public/manifest.webmanifest` · `public/icons/` | 홈 화면 설치(PWA): 서비스 워커 등록, 앱 이름·아이콘 (아이콘은 `scripts/make_icons.py`로 만듦) |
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
| `scripts/` | 데이터 준비 스크립트 (데이터 담당, 3장·5장) |
| `data_sources/` | 위험도·도로망 계산에 쓰는 원천 파일 (공공데이터 등). 파일 설명·바꾸는 방법은 `data_sources/README.md` |
| `.github/workflows/` | 자동 작업: `data-update.yml` 위험도·도로망 월 1회 갱신, `purge-old.yml` 오래된 기록 하루 1회 정리 |

**화면 파일 (`src/screens/`)**

| 파일 | 화면 |
|---|---|
| `LoginScreen` · `SignupScreen` · `ConsentScreen` | 로그인 · 회원가입(비밀번호 보기 버튼, 약관 보기) · 위치 동의 |
| `FindAccountScreen` · `TermsSheet` | 아이디·비밀번호 찾기 (가입 이메일로 안내 메일) · 약관 보기 (**아직 뼈대**, 아래 참고) |
| `MainScreen` · `SearchScreen` · `PickSheet` | 메인 지도(끌어 올리는 아래 시트) · 장소 검색 · 지도에서 누른 곳을 출발지/도착지로 고르기 |
| `RouteCompareScreen` | 경로 비교 (최단 경로 / 안전 경로) |
| `GuideScreen` · `ArrivedSheet` | 안내 중 · 도착 |
| `GuardianScreen` · `ShareSheet` | 보호자 관리 · 공유 시작 |
| `GuardianLinkPage` · `GuardianViewScreen` | 보호자가 링크(`/s/{token}`)로 여는 화면 (서버에서 받아 표시) · 앱 안에서 보호자 시점을 미리 보는 시연 화면 |
| `SosFlow` | SOS (취소 대기 → 실행 화면, 대피 후보 지도) |
| `MyInfoScreen` · `WithdrawSheet` | 내 정보 (위치 동의 변경, 알림, 로그아웃) · 회원 탈퇴 확인 창 (비밀번호 다시 입력) |

> **아직 뼈대인 것**: 약관 글은 틀만 있어서 `src/lib/terms.js`에 내용을 채워야 한다.

## 3. 위험도 계산 (데이터 파이프라인 연결 버전)

**데이터 준비 (scripts 폴더, 데이터 담당)**: 순서대로 한 번 실행하면 `public/data/risk/`, `public/data/graph/`가 만들어진다.

먼저 원본 정리 (결과는 `data/` 폴더, GitHub에는 안 올라간다)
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
- 경로를 20m 간격 점으로 나누고, 점마다 35m 안의 가장 가까운 도로 구간의 **출발 시각 위험도**를 읽어 평균한다
- 근거: CCTV 경유 대수, 보안등 구간 %, 골목 %, 범죄주의 7등급 이상 구간 길이, 심야(22~04시) 유흥업소 밀집 구간 길이
- 유흥주점은 **지도에 표시하지 않고** 위험도 계산과 경로 카드 근거("심야 유흥업소 밀집 구간 통과")에만 쓴다
- 위험도 단계: 45 미만 낮음 · 55 미만 보통 · 그 이상 높음 (`src/config.js`의 `RISK_LEVELS`)
- `public/data/risk/`가 없으면 경로 비교 화면에 "step5_export_web.py 실행 필요" 안내가 나온다

**후보 경로 만들기** (`src/lib/router.js`)
1. OSRM에서 바로 가는 길 + 다른 길 몇 개 (OSRM alternatives)
2. CCTV가 많이 모인 지점을 경유하는 길 (최대 2개)
3. **위험도 반영 길 찾기** (`src/lib/safepath.js`): `public/data/graph/` 도로망에서 다익스트라(비용이 가장 적은 길을 찾는 방법)로 계산한다
   - 길마다 비용 = 길이 × (위험할수록 크게 늘어나는 값). 밤에는 어두운 길을 실제 길이의 4배로 쳐서 피한다
   - 찾은 길을 OSRM에 경유지로 넘겨서 회전 안내를 받는다
   - 데이터는 `step6_export_graph.py`가 만든다

**안전 경로 고르기** (기준값은 모두 `src/config.js`, 임시값)
- **최단 경로** = 가장 짧은 후보
- 최단보다 **30% 넘게 돌아가는** 후보는 뺀다 (`DETOUR_LIMIT`)
- 밤(18~06시)에 **어두운 길을 500m 이상** 이어서 지나는 후보는 뺀다 (최단 경로보다 어두운 길이 길 때만, `DARK_RUN_MAX_M`)
  - 어두운 길 = 위험도 자료가 없는 곳, 또는 보안등 없는 골목 + 50m 안에 CCTV·비상벨 없음
  - 밤 산길·공원 안쪽 길이 "범죄 자료가 없어서" 안전하다고 뽑히는 것을 막기 위함
- 남은 후보 중 아래 둘 중 하나라도 맞으면 안전 경로로 보여준다
  - ① 평균 위험도가 **2점 이상** 낮음 → 이름: **안전 경로**
  - ② 범죄주의 7등급 이상 구간이 **200m 이상, 30% 이상** 줄고, 평균 위험도도 **1점 이상** 낮음 → 이름: **안전 경로** (고른 근거에 범죄 잦은 구간 감소 표시)
- 맞는 후보가 없으면 경로를 하나만 보여주고, 그 이유(다른 길 없음 / 너무 돌아감 / 어두운 길 / 차이 작음)를 화면에 적는다
- 후보별 길이·위험도·판정은 오른쪽 패널 `API 기록`에서 볼 수 있다

## 4. 실제 서비스로 바꿀 자리

서버로 옮김: 로그인·위치 동의·보호자·위치공유·SOS·회원 탈퇴, 경로 추천(`POST /routes`), 안전시설(`GET /facilities`, `GET /facilities/shelters`) (`src/lib/api.js` → `backend/`, Render + Neon)
서버 주소(`VITE_API_URL`)가 없으면 지금처럼 브라우저가 `public/data` 파일과 `src/lib` 코드로 같은 계산을 한다.

| 지금 | 나중 (실제 서비스) |
|---|---|
| 공개 OSRM 서버 (서버 환경변수 `OSRM_URL`, 브라우저 계산은 `config.js`의 `ROUTER_URL`) | 팀 OSRM 서버 주소로 교체 |
| 위험도·도로망 칸 파일(`public/data/risk`, `graph`)을 서버가 그대로 읽음 | 월 1회 데이터 갱신 배치 |
| 안내 중 위치: 실제 위치(watchPosition) / 시연 자동 이동 전환 | 실제 위치만 사용 (시연 자동 이동 제거) |
| 앱이 화면 꺼짐·백그라운드일 때 위치 멈춤 (PWA 한계) | 네이티브 패키징 시 백그라운드 위치 |

공개 OSRM 서버는 **비상업·시연용**이고 **1초에 1번 이하**로만 호출해야 해서, 경로 비교에 몇 초가 걸린다.
연결이 안 되면 자동으로 직선 경로로 바뀌고 화면에 안내가 나온다.

## 4-1. 지도 레이어 · 안내 화면 · 실제 위치 안내 · SOS 지도

**지도 레이어 (기본 모두 켜짐)**: CCTV · 비상벨 · 보안등 · 지구대·파출소 · 119안전센터 · 편의점(대피 우선순위 높음)
- 보안등은 멀리 볼 때 숫자 묶음, 가까이 확대하면 작은 점으로 보인다
- 시설 표시 설정은 메인 화면 아래 시트를 끌어 올리면 보인다. 경로 비교·안내 중·보호자 화면도 같은 설정을 따른다

**안내 화면** (`src/screens/GuideScreen.jsx`, 계산은 `src/lib/guideInfo.js`)
- 지도에는 **남은 경로만** 그린다 (지나온 길은 지운다)
- **앞쪽 도움 장소**: 경로를 따라가며 가장 가까운 비상벨·편의점·지구대/파출소·119안전센터 하나를 아래에 한 줄로 보여준다 (경로를 따라간 거리)
  - 누르면 종류별 목록(CCTV는 맨 끝)과 지도 위 번호를 표시한다
  - 편의점은 영업시간 자료가 없어서 대부분 24시간인 큰 브랜드(CU·GS25·세븐일레븐·이마트24)만 쓴다 (`HELP_STORE_BRANDS`)
- **어두운 길 미리 알림**: 밤(18~06시)에 어두운 길이 **150m 앞**에 있으면 알려 주고, 지나는 동안 남은 거리를 보여준다
  - 3장의 '어두운 길'과 같은 기준. 60m보다 짧은 어두운 길은 알리지 않는다 (`DARK_ALERT_AHEAD_M`, `DARK_ALERT_MIN_M`)

**안내 위치 방식** (시연 도구 → 안내 위치 방식)
| 방식 | 동작 |
|---|---|
| 자동 (기본) | 실제 GPS 위치를 받는 중이면 실제 위치, PC 시연 위치면 자동 이동 |
| 실제 위치 | 폰 위치를 경로 위에 맞춰서 남은 거리·회전 안내 갱신, 30m 넘게 벗어난 위치가 연속 3번이면 이탈 알림(15초 넘게 끊겼다 돌아오면 다시 셈), 목적지 30m 안이면 도착, 화면이 꺼지거나 다른 앱으로 가면 위치공유 전송 멈춤 |
| 시연 자동 이동 | 위치가 경로를 따라 저절로 움직임 (발표용) |

- 폰에서 실제 위치를 쓰려면 **HTTPS 주소**가 필요하다. 화면이 꺼지면 위치가 멈춘다.
- PC에서 실제 위치 모드 시험: 크롬 F12 → 오른쪽 위 ⋮ → More tools → **Sensors** → Location에서 위도·경도를 직접 바꾼다

**SOS 실행 화면**
- 위쪽 지도에 내 위치(실제 GPS면 실시간)와 가까운 대피 후보 3곳(편의점·지구대·119·비상벨, 종류별 최대 2곳)을 번호로 표시한다
- 후보를 누르면 도보 경로를 그리고 남은 거리를 표시한다. **카카오맵으로 길찾기** 버튼으로 카카오맵(앱)에서 도보 길찾기를 한다
- 100m 넘게 움직이면 후보를 다시 찾는다

## 5. 데이터 다시 만들기

**월 1회 자동 갱신**: GitHub Actions `data-update` 가 매월 2일 03:00(한국 시간)에 `scripts/batch_update.py` 를 실행한다.
`data_sources/` 의 원천 파일과 OpenStreetMap 도로망으로 `public/data/` 전체(위험도 칸·도로망 칸·시설 파일)를 다시 만들고,
지난번과 데이터가 같으면 건너뛴다. 달라졌으면 경로 비교 테스트 파일을 다시 만들어 서버 테스트를 통과한 뒤 Pull Request 를 만든다.
- 내 PC 에서 같은 일: `pip install -r scripts/requirements.txt` → `python scripts/batch_update.py` (`--check` 준비물 확인만, `--force` 같아도 다시 만들기)
- 원천 파일 바꾸는 방법, 비밀값(`SAFEMAP_KEY`·`KAKAO_REST_KEY`·`DATABASE_URL`)은 `data_sources/README.md` 와 `.github/workflows/data-update.yml` 맨 위 설명

아래는 단계별로 직접 만드는 방법이다.

새 CSV를 받으면 프로젝트 최상위 폴더에서:
```
python scripts/prepare_data.py CCTV정보_대구광역시.csv 안전비상벨위치정보_대구광역시.csv "소방청 119안전센터 주소 및 전화번호20260701.csv"
```
- cp949 인코딩 처리, 대구 범위 밖 좌표(입력 오류) 제거, 같은 좌표 합치기를 한다.
- 지금 데이터: CCTV 20,728건 → 설치 지점 11,557곳(대구 밖 좌표 48건 제거), 비상벨 655건 → 428곳, 119안전센터 대구 51곳

지구대·파출소 / 119안전센터(좌표 포함) / 편의점 / 보안등 지도 파일 (`data/` 폴더의 정리된 파일 → `public/data/`):
```
py scripts/prepare_map_layers.py
```
- 결과: police.json 66곳, fire119.json 51곳, stores.json 1,954곳(대피 우선순위 높음), lamps.json 67,399곳(같은 좌표 합침)

## 6. 배포 (프론트: Vercel · 백엔드: Render · DB: Neon)

`main`에 합쳐지면 **프론트(Vercel)와 백엔드(Render) 둘 다 자동으로 다시 배포**된다. 처음 설정은 아래와 같다.

**백엔드 (Render + Neon)**: `backend/README.md`의 2장(Neon DB 주소 받기)과 7장(Render에 올리기)을 따른다.
- 설정은 `render.yaml`에 들어 있어서 Render 화면에서는 DB 주소 두 개만 붙여넣는다.

**프론트 (Vercel)**
1. Vercel → Add New Project → GitHub 저장소 Import → Framework는 Vite 자동 선택
2. Environment Variables에 두 개를 넣는다 (REST 키·생활안전지도 키는 넣지 않는다)
   | 이름 | 값 |
   |---|---|
   | `VITE_KAKAO_JS_KEY` | 카카오 **JavaScript 키** |
   | `VITE_API_URL` | Render 서버 주소 (`https://○○.onrender.com`, 끝에 `/` 없이). 값이 있으면 진짜 서버를 씀 |
   | `VITE_SOS_SMS_TO` | (선택) SOS 112 신고 문안을 문자 앱으로 열 때 채울 받는 번호. 시연 빌드는 112 대신 시험용 번호 (구현설계서 7.5.13). 비우면 번호 없이 열림 |
3. 카카오 디벨로퍼스의 사이트 도메인에 `https://○○.vercel.app`을 추가한다 (localhost는 그대로 둔다)
4. 이후에는 `main`에 합쳐질 때마다 Vercel이 자동으로 다시 배포한다

- 환경변수를 바꾸거나 추가하면 Vercel에서 **Redeploy**해야 반영된다 (`VITE_` 값은 빌드할 때 화면 코드에 들어가기 때문)
- 앱은 서버를 화면과 같은 주소의 `/api` 로 부르고, `vercel.json` 의 rewrites 가 `/api/*` 를 Render 서버로 넘긴다. 로그인 쿠키가 '같은 사이트 쿠키'가 되어 아이폰 Safari 등에서도 막히지 않는다. **Render 주소가 바뀌면 `vercel.json` 의 주소도 바꾼다**
- 보호자 링크 `/s/{token}` 도 `vercel.json` 의 rewrites 가 `index.html` 로 넘긴다. 앱은 주소가 `/s/` 로 시작하면 로그인·시연 도구 없이 보호자 조회 화면(`GuardianLinkPage`)만 띄우고 `GET /shares/{token}` 을 5초마다 부른다
- 내 PC에서는 `vite.config.js` 의 proxy 가 같은 일을 한다 (`/api/*` → `.env` 의 `VITE_API_URL`)
- `.env`·`data/`·`node_modules`는 `.gitignore` 때문에 GitHub에 안 올라간다
- Vercel 무료(Hobby) 요금제는 **비공개 저장소**에서 계정 주인이 아닌 사람의 커밋 배포를 막는다 → 그래서 공개 저장소로 둔다

**홈 화면 설치 (PWA)**: 배포 사이트를 휴대폰으로 열고 설치한다. 서비스 워커는 배포 빌드에서만 등록되고, 서버 API(`/api`) 응답은 저장하지 않는다
- 안드로이드 Chrome: 메뉴(⋮) → '홈 화면에 추가' 또는 '앱 설치'
- 아이폰 Safari: 공유 버튼 → '홈 화면에 추가'

**내 PC에서 화면 실행**: `.env`에 `VITE_KAKAO_JS_KEY`(서버를 쓰면 `VITE_API_URL`도)를 넣고 `npm install` → `npm run dev` → `http://localhost:5173`

## 7. 자주 나는 문제

| 증상 | 확인할 것 |
|---|---|
| "카카오 키가 없어요" | `.env` 파일 이름(앞에 점), 키 값, 서버 재실행. 배포 사이트면 Vercel Environment Variables + Redeploy |
| "지도를 준비하지 못했어요" | 지금 주소(`http://localhost:5173` 또는 `https://○○.vercel.app`)가 카카오에 등록됐는지, 카카오맵 사용 설정 ON |
| 경로가 직선으로만 나옴 | 공개 경로 서버 연결 실패 (잠시 뒤 다시 시도). `API 기록` 탭에서 사유 확인 |
| 지도가 회색 | 브라우저 창 크기를 한 번 바꿔 본다. F12 → Console 에러 확인 |
| 안내 중 "실제 위치 수신 안 됨" | 브라우저 위치 권한 허용, 폰은 HTTPS 주소인지 확인, 안 되면 배너의 "시연 이동" |
| 지구대·편의점·보안등이 안 보임 | `public/data/`에 police·stores·lamps.json이 있는지 (`py scripts/prepare_map_layers.py`) |
| "서버에 연결하지 못했어요" | Render 무료 서버는 잠들어 있으면 깨는 데 1분쯤 걸린다. 발표 전에 `https://○○.onrender.com/health`를 한 번 열어 둔다. 계속 안 되면 Vercel의 `VITE_API_URL` 값 확인 |
| 새로고침하면 가입한 아이디로 로그인이 안 됨 | `VITE_API_URL`이 비어 있어서 가짜 API로 동작 중이다 (가짜 API는 새로고침하면 지워진다) |
