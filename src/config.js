// 서비스 전체 설정값을 모아두는 곳
// 요구사항규격서에서 "설계 단계에서 확정"으로 남은 값은 임시값이에요. 정해지면 여기만 바꾸면 돼요.

// 카카오 JavaScript 키 (.env 파일의 VITE_KAKAO_JS_KEY)
export const KAKAO_KEY = import.meta.env.VITE_KAKAO_JS_KEY;

// 백엔드(FastAPI) 서버 주소 (.env 파일의 VITE_API_URL, 예: http://localhost:8000)
// 비워 두면 지금처럼 브라우저 안의 가짜 API로 동작 → 서버 없이도 시연 가능
export const USE_SERVER = (import.meta.env.VITE_API_URL || '').trim() !== '';
// 앱은 서버를 화면과 같은 주소의 /api 로 부름 → 로그인 쿠키가 '같은 사이트 쿠키'가 되어 브라우저가 막지 않음 (구현설계서 2.5.3)
//   배포(Vercel): vercel.json 의 rewrites 가 /api/* 를 Render 서버로 넘김
//   개발 PC: vite.config.js 의 proxy 가 /api/* 를 VITE_API_URL 로 넘김
//   안드로이드 앱처럼 서버를 직접 불러야 하면 VITE_API_BASE 에 서버 주소를 넣음
export const API_URL = USE_SERVER ? (import.meta.env.VITE_API_BASE || '/api').trim().replace(/\/+$/, '') : '';
export const API_TIMEOUT_MS = 90000; // 서버 응답 최대 대기 90초 (무료 서버가 잠들었다 깨는 시간 포함, 구현설계서 2.5.3)
// 진짜 서버 모드에서 안전시설을 지도 범위만큼 서버(GET /facilities)에서 받을 때 쓰는 칸 크기(도). 받은 칸은 다시 받지 않음
export const FAC_CHUNK = 0.05;

// 경로 엔진(OSRM) 주소: 서버 주소가 없을 때(브라우저 안 가짜 API) 브라우저가 직접 부르는 곳
// 진짜 서버 모드에서는 백엔드 POST /routes 가 OSRM 을 부름 (서버 환경변수 OSRM_URL)
// 지금은 공개 도보 서버(무료·시연용, 1초에 1번 이하 호출 규칙).
export const ROUTER_URL = 'https://routing.openstreetmap.de/routed-foot';
export const ROUTER_MIN_GAP_MS = 1100; // 공개 서버 호출 간격 (팀 서버로 바꾸면 0으로)

export const SOS_CANCEL_SEC = 5;   // SOS 취소 대기 시간 (임시값)
// 112 문자 신고를 받는 번호. 시험·시연 빌드는 112 대신 시험용 번호를 넣음 (구현설계서 7.5.13, 요구사항규격서 6장 긴급 대응 시험 원칙)
//   .env 또는 Vercel 환경변수 VITE_SOS_SMS_TO 로 정함. 비워 두면 받는 번호 없이 문자 앱을 엶 (사용자가 직접 입력)
export const SOS_SMS_TO = (import.meta.env.VITE_SOS_SMS_TO || '').trim();
export const SHARE_EXPIRE_MIN = 60; // 공유 링크 만료 시간 (임시값)
export const SHARE_DELAY_SEC = 30;  // 보호자 화면: 마지막 수신 후 이만큼(초) 지나면 '위치 수신 지연' (구현설계서 7.5.12)
export const DETOUR_LIMIT = 0.3;   // 우회 허용 한도: 기준 경로 대비 +30% (임시값)
// 안전 경로 판단 기준 (둘 중 하나만 맞으면 안전 경로로 보여줌)
//   ① 평균 위험도가 RISK_GAP 점 이상 낮음
//   ② 범죄주의 7등급↑ 구간이 CRIME_CUT_MIN_M 이상, 그리고 CRIME_CUT_RATIO 이상 줄어듦
//      + 평균 위험도도 CRIME_RISK_GAP 점 이상 낮을 때만 (점수가 같은데 '안전'이라고 하지 않도록)
//      → 먼 거리에서는 평균 차이가 묻히기 쉬워서 '위험 구간 길이'로도 비교 (임시값)
export const RISK_GAP = 2;
export const CRIME_RISK_GAP = 1;
// 어두운 길 (어두운 시간 18~06시에만 계산)
//   어두운 길 = 위험도 자료가 없는 곳, 또는 '보안등 없음 + 골목급 길 + CCTV·비상벨 DARK_FAC_M 밖'
//   (큰길·중간 길은 보안등 자료에 없는 가로등이 있다고 보고 제외)
//   안전 경로 후보가 어두운 길을 DARK_RUN_MAX_M 이상 이어서 지나고, 그 길이가 최단 경로보다 길면 후보에서 뺌
//   → 밤 산길·공원 안쪽 길이 '범죄 자료가 없어서' 안전 경로로 뽑히는 것을 막기 위함 (임시값)
export const DARK_RUN_MAX_M = 500;
export const DARK_FAC_M = 50;

// 안내 중 화면 (GuideScreen, src/lib/guideInfo.js)
// 앞쪽 도움 장소: 편의점은 영업시간 자료가 없어서, 대부분 24시간 문을 여는 큰 브랜드만 안내
export const HELP_STORE_BRANDS = ['CU', 'GS25', '세븐일레븐', '이마트24'];
// 어두운 길 미리 알림 (위 '어두운 길'과 같은 기준): 이만큼 앞에서 알려 주고, 이보다 짧은 어두운 길은 알리지 않음 (임시값)
export const DARK_ALERT_AHEAD_M = 150;
export const DARK_ALERT_MIN_M = 60;

// 위험도 반영 길 찾기 (src/lib/safepath.js, 데이터: public/data/graph/)
export const GRAPH_DIR = '/data/graph';
export const SAFE_DARK_MULT = 4;     // 어두운 시간에 어두운 길은 실제 길이의 4배로 쳐서 피하게 함 (임시값)
export const SAFE_MAX_TILES = 300;   // 한 번에 불러올 도로망 칸 최대 개수 (너무 먼 거리는 계산 안 함)
export const SAFE_VIA_STEP_M = 600;  // 찾은 길을 OSRM 에 넘길 때 경유지 간격
export const SAFE_MAX_VIAS = 20;     // 경유지 최대 개수
export const CRIME_CUT_MIN_M = 200;
export const CRIME_CUT_RATIO = 0.3;
export const OFF_ROUTE_M = 30;     // 경로 이탈 기준 30m (FR-08)
export const OFF_ROUTE_COUNT = 3;  // 30m 넘게 벗어난 위치가 연속 이만큼 들어와야 이탈 확정 (GPS 튐 방지, 구현설계서 6.6)
export const GPS_STALE_MS = 15000; // 새 위치가 이 시간(15초) 넘게 없으면 GPS 끊김으로 보고 판정 보류
export const ARRIVE_M = 30;        // 도착 판단 반경 30m (FR-08)
export const WALK_MPS = 1.25;      // 도보 속도 m/s (약 4.5km/h)
export const SIM_STEP_M = 8;       // 시연: 0.25초마다 8m씩 이동 (실제보다 빠르게)

// 구간 위험도 (데이터 담당 파이프라인 결과, public/data/risk/)
// 시간 구분은 scripts/config_risk.json 과 같게 맞춤
export const RISK_DIR = '/data/risk';
export const NIGHT_HOURS = [22, 23, 0, 1, 2, 3];                      // 심야: 유흥주점 가산
export const DARK_HOURS = [18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6]; // 어두운 시간: 보안등·골목 반영
export const RISK_MATCH_M = 35;   // 경로 위 점에서 이 거리 안의 도로 구간 위험도를 사용
export const RISK_LEVELS = { low: 45, mid: 55 };  // 경로 평균 위험도 45 미만 낮음, 55 미만 보통, 이상 높음

// 위험도 평가 기준 (CCTV·비상벨 경유 개수 세기, 경유지 고르기에 사용)
export const NEAR_FACILITY_M = 50; // 이 거리 안에 CCTV·비상벨이 있으면 "시설 가까운 구간"
export const PASS_FACILITY_M = 30; // 이 거리 안의 시설은 "경유"한 것으로 셈
export const SAMPLE_STEP_M = 20;   // 경로를 20m 간격으로 나눠 검사

// 서비스 지역: 대구 전체(군위군 포함)
export const DAEGU_BOUNDS = { latMin: 35.55, latMax: 36.35, lngMin: 128.3, lngMax: 129.0 };
export const DAEGU_CENTER = { lat: 35.8714, lng: 128.6014 };
// 위치를 못 받을 때 쓰는 시연 위치 (대구 중구 중앙로역 근처)
export const DEMO_LOCATION = { lat: 35.871, lng: 128.5941, name: '시연 위치 (대구 중구 중앙로역 근처)' };

// 지도에 그리는 색 (카카오맵은 CSS 변수를 못 읽어서 색을 직접 적음)
//   경로 비교: 안전 경로 = 파랑(safe), 최단 경로 = 회색(fast)
// safe = styles.css 의 --blue-500 (지도 선은 카카오 지도에 색 값을 직접 넘겨야 해서 여기에 같은 값을 둠)
export const COLORS = { safe: '#2E8BF0', fast: '#7B8494', passed: '#8A94A6', casing: '#FFFFFF', deviate: '#E8901A' };

// 안전시설 확대 단계별 표시: 지도 레벨이 이 값 이하(= 이만큼 확대)일 때만 그 종류를 그림
//   카카오맵 레벨은 1(가장 가까이)~14(가장 멀리). 메인 지도는 대구 전체 8, 내 위치 중심 4
//   멀리(6 이상): 지구대·파출소, 119 / 중간(4~5): + 편의점, 비상벨 / 가까이(3 이하): + CCTV, 보안등
export const FAC_SHOW_LEVEL = { police: 9, fire: 9, store: 5, bell: 5, cctv: 3, lamp: 3 };
// 대구 경계선: 대구 밖을 덮는 회색 반투명 + 테두리 (데이터: public/data/daegu_outline.json, scripts/make_daegu_outline.py)
export const DAEGU_MASK = { line: '#6B7684', lineWeight: 2, fill: '#6B7684', fillOpacity: 0.32 };
