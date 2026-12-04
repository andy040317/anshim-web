// 앱 본체: 모든 상태(로그인, 위치, 경로, 안내, 공유, SOS)와 동작을 한곳에서 관리
// 화면들은 useApp() 으로 여기의 ctx 값을 꺼내 씀
import { useState, useEffect, useRef, useCallback } from 'react';
import { AppCtx } from './AppContext';
import {
  SOS_CANCEL_SEC, SHARE_EXPIRE_MIN, ARRIVE_M, SIM_STEP_M, OFF_ROUTE_M, OFF_ROUTE_COUNT, GPS_STALE_MS, DEMO_LOCATION, NIGHT_HOURS, USE_SERVER,
} from './config';
import { distM, pathLength, pointAlong, offsetM, inDaegu, fmtClock, makeToken, projectOnPath } from './lib/geo';
import { request } from './lib/api';
import { loadKakaoMap } from './lib/loadKakaoMap';
import { loadFacilities, geocodeFire, ensureArea, shelterCandidates } from './lib/facilities';
import { findRoutes, rerouteFrom } from './lib/router';
import { fromRouteOut, pickPreferred, candidateLines } from './lib/serverRoutes';
import { META } from './lib/meta';
import { showNotify } from './lib/notify';
import { getThemePref, setThemePref, effectiveTheme, applyTheme, onSystemThemeChange } from './lib/theme';
import Panel from './components/Panel';
import LoginScreen from './screens/LoginScreen';
import SignupScreen from './screens/SignupScreen';
import FindAccountScreen from './screens/FindAccountScreen';
import ConsentScreen from './screens/ConsentScreen';
import MainScreen from './screens/MainScreen';
import PickSheet from './screens/PickSheet';
import SearchScreen from './screens/SearchScreen';
import RouteCompareScreen from './screens/RouteCompareScreen';
import GuideScreen from './screens/GuideScreen';
import ArrivedSheet from './screens/ArrivedSheet';
import GuardianScreen from './screens/GuardianScreen';
import ShareSheet from './screens/ShareSheet';
import GuardianViewScreen from './screens/GuardianViewScreen';
import SosFlow from './screens/SosFlow';
import MyInfoScreen from './screens/MyInfoScreen';
import PrivacyScreen from './screens/PrivacyScreen';
import PlacesScreen from './screens/PlacesScreen';

// 화면 이름 → 컴포넌트
const SCREENS = {
  login: LoginScreen, signup: SignupScreen, findAccount: FindAccountScreen, consent: ConsentScreen, main: MainScreen, search: SearchScreen,
  routes: RouteCompareScreen, guide: GuideScreen, guardians: GuardianScreen, myinfo: MyInfoScreen,
  privacy: PrivacyScreen, places: PlacesScreen,
};
// 하단 시트 이름 → 컴포넌트
const SHEETS = { pick: PickSheet, share: ShareSheet, arrived: ArrivedSheet };

// 시연용 목적지 (패널에서 화면으로 바로 이동할 때 사용)
// 일반 공유 60분 만료 안내 (구현설계서 7.5.9)
const SHARE_EXPIRED_MSG = '공유 시간(' + SHARE_EXPIRE_MIN + '분)이 지나 위치공유가 끝났어요';
const DEMO_DEST = { lat: 35.8662, lng: 128.6052, name: '시연 목적지 (중구 삼덕동)', addr: '대구 중구 삼덕동' };

// 오늘 h시 정각의 시각(ms) — 시연 도구에서 시간대를 고를 때 사용
function todayAt(h) {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.getTime();
}

export default function App({ onReset }) {
  const [users, setUsers] = useState([]);             // 가짜 API 모드에서 가입한 사용자 (새로고침하면 사라짐)
  const [me, setMe] = useState(null);                 // 로그인한 사용자
  const [screen, setScreen] = useState('login');      // 지금 화면
  const [prefillId, setPrefillId] = useState('');
  const [findTab, setFindTab] = useState('id');      // 아이디·비밀번호 찾기 화면을 열 때 고를 탭: 'id' | 'pw'
  const [consent, setConsent] = useState(null);       // 위치 동의: true / false / null(아직)
  // guideMode: 안내 중 위치를 어디서 받을지
  //   'auto' = 실제 GPS 위치를 받는 중이면 실제 위치, 아니면(PC 시연 위치) 시연 자동 이동
  //   'gps'  = 항상 실제 위치 (폰으로 걸으며 테스트)   'sim' = 항상 자동 이동 (발표 시연)
  // hour: 시연 도구에서 고른 시간대 (null = 실제 시각), clockOffset: 앱 시계 - 실제 시각 (ms)
  const [demo, setDemo] = useState({ hour: null, clockOffset: 0, commError: false, routeFail: false, gpsLost: false, gpsLostAt: null, speed: 1, shareDelay: false, idStrip: false, guideMode: 'auto' });
  const [gpsInfo, setGpsInfo] = useState({ lastFixAt: null, acc: null, error: '' }); // 실시간 위치 수신 상태
  // 보호자 목록: 서버 연결 때는 로그인 후 서버에서 받아옴, 가짜 API 때는 직접 등록 (처음엔 비어 있음)
  //   g.receive: 위치 받기 체크. 체크한 보호자(receivers)만 일반 위치공유·SOS 긴급 공유를 받음 (보호자 화면에서 한 번만 고름)
  const [guardians, setGuardians] = useState([]);
  const receivers = guardians.filter(g => g.receive !== false);
  // 받을 보호자 고르기: 체크된 보호자가 없을 때 공유를 켜면 보호자 화면으로 보냄 → [완료]를 누르면 원래 화면으로
  //   { from: 'routes' | 'guide' | 그 밖의 화면 이름 }
  const [guardianPick, setGuardianPick] = useState(null);
  // 저장한 장소: 집 1곳(kind 'home') + 즐겨찾기 최대 30곳(kind 'fav'). 서버 GET /favorites (가짜 API 는 이 화면 안에만)
  const [places, setPlaces] = useState([]);
  const home = places.find(p => p.kind === 'home') || null;
  const favs = places.filter(p => p.kind === 'fav');
  const [myPos, setMyPos] = useState(null);           // 내 위치 { lat, lng, source: 'gps' | 'demo' }
  const [startPick, setStartPick] = useState(null);   // 직접 고른 출발지 (없으면 내 위치)
  const [destPick, setDestPick] = useState(null);     // 고른 목적지
  const [pickPoint, setPickPoint] = useState(null);   // 지도에서 누른 지점
  const [searchMode, setSearchMode] = useState('dest');
  const [recent, setRecent] = useState([]);           // 최근 목적지
  const [trip, setTrip] = useState(null);             // 경로 비교 결과
  const [guide, setGuide] = useState(null);           // 안내 중 상태
  const [share, setShare] = useState(null);           // 보호자 위치공유
  const [sos, setSos] = useState(null);               // SOS 진행 상태
  const [sheet, setSheet] = useState(null);           // 하단 시트: 'pick' | 'share' | 'arrived'
  const [toast, setToast] = useState(null);
  const [logs, setLogs] = useState([]);
  const [viewAs, setViewAs] = useState('user');       // 'user' 또는 'guardian'(보호자 시점)
  // 메인 지도 레이어 (기본 모두 켜짐. 유흥주점은 지도에 표시하지 않음)
  // 지도에 표시할 것: 시설 종류 + 저장한 장소(home = 집, fav = 즐겨찾기). 메인 화면 시트의 칩으로 켜고 끔
  const [layers, setLayers] = useState({ cctv: true, bell: true, lamp: true, police: true, fire: true, store: true, home: true, fav: true });
  // 지도 종류: 'roadmap'(일반) 또는 'hybrid'(위성+이름). 메인에서 바꾸면 모든 화면 지도에 같이 적용
  const [mapType, setMapType] = useState('roadmap');
  // 화면 모드: themePref = 'system'(시스템 설정 따르기) | 'light' | 'dark', theme = 지금 실제 모드 (src/lib/theme.js)
  const [themePref, setThemePrefState] = useState(getThemePref);
  const [theme, setTheme] = useState(() => effectiveTheme());
  const chooseTheme = pref => { setThemePrefState(pref); setTheme(setThemePref(pref)); };
  // '시스템 설정 따르기'면 폰 설정이 바뀔 때 같이 바뀜
  useEffect(() => onSystemThemeChange(() => { if (getThemePref() === 'system') setTheme(applyTheme('system')); }), []);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState('structure');
  const [kakaoState, setKakaoState] = useState({ status: 'loading', error: '' });
  const [facVersion, setFacVersion] = useState(0);    // 시설 데이터가 바뀔 때마다 +1
  const [facError, setFacError] = useState(false);    // 안전시설 조회 실패 → 메인 지도에 문구, 시설 토글 끔 (구현설계서 7.5.5)
  const [, setTick] = useState(0);
  const demoRef = useRef(demo);
  demoRef.current = demo;

  // ── 시계·토스트·기록 ──
  // 앱 시계: 기본은 실제 시각. 시연 도구에서 시간대를 고르면 그 시각 정각부터 흐름 (예: 22시 → 22:00, 22:01 …)
  // 경로 위험도 계산(출발 시각), 공유·SOS 시각 표시가 모두 이 시계를 씀
  const clock = useCallback(() => Date.now() + demoRef.current.clockOffset, []);
  const setDemoHour = h => setDemo(d => ({ ...d, hour: h, clockOffset: h === null ? 0 : todayAt(h) - Date.now() }));
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3000); return () => clearTimeout(t); }, [toast]);
  const showToast = msg => setToast({ msg, key: Date.now() });
  // local: 서버를 부르지 않고 브라우저에서 계산한 것 (API 기록에 '브라우저 계산'으로 표시)
  const pushLog = useCallback((method, path, status, note, local = false) => {
    setLogs(l => [{ id: Date.now() + Math.random(), at: fmtClock(clock(), true), method, path, status, ok: status === 200 || status === 201, note, local }, ...l].slice(0, 100));
  }, [clock]);

  // 가짜 백엔드 API 호출: 기록을 남기고, 시연 도구의 "통신 오류"를 켜면 실패
  // 진짜 서버 모드에서도 아직 서버로 옮기지 않은 것(경로 계산 등)은 이걸 써서 → '브라우저 계산'으로 기록
  const call = useCallback((method, path, run, opts = {}) => new Promise((resolve, reject) => {
    const local = USE_SERVER && method !== 'EXT'; // EXT(카카오 등 외부 서비스)는 원래 브라우저가 부르는 것
    setTimeout(async () => {
      if (demoRef.current.commError) {
        pushLog(method, path, '연결 실패', opts.note, local);
        reject({ code: 'NETWORK', message: '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요' });
        return;
      }
      try {
        const r = run ? await run() : null;
        pushLog(method, path, opts.status || 200, opts.note, local);
        resolve(r);
      } catch (e) {
        pushLog(method, path, e.status || 'ERR', e.message, local);
        reject(e);
      }
    }, opts.delay ?? 300);
  }), [pushLog]);
  const fail = (status, code, message) => { throw { status, code, message }; };

  // 진짜 백엔드 서버 호출 (config.js 의 USE_SERVER 가 true 일 때만 사용)
  // 가짜 API 와 똑같이 API 기록을 남기고, 시연 도구의 "통신 오류"도 그대로 적용됨
  // 로그인은 서버가 준 HttpOnly 쿠키로 확인 (앱 코드는 쿠키 값을 볼 수 없음, api.js 가 credentials: 'include' 로 보냄)
  const loggedInRef = useRef(false); // 로그인 상태 (지도 시설 요청 등 로그인이 필요한 호출을 미리 거르는 용도)
  const onUnauthorizedRef = useRef(() => {});
  const srv = useCallback((method, path, body, opts = {}) => {
    if (demoRef.current.commError) {
      pushLog(method, path, '연결 실패', opts.note);
      return Promise.reject({ code: 'NETWORK', message: '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요' });
    }
    return request(method, path, { body })
      .then(r => { pushLog(method, path, opts.status || 200, opts.note); return r; })
      .catch(e => {
        pushLog(method, path, e.status || 'ERR', e.message);
        // 로그인이 풀림(세션 만료·로그아웃된 쿠키) → 로그인 화면으로 (로그인 요청 자체·앱 시작 때 확인은 제외)
        if (e.status === 401 && !opts.allow401) onUnauthorizedRef.current();
        throw e;
      });
  }, [pushLog]);

  // ── 시작할 때: 시설 데이터 + 카카오맵 불러오기 ──
  useEffect(() => {
    // 서버 주소가 없을 때만 public/data 파일을 한 번에 읽음. 진짜 서버 모드는 지도 범위만큼 서버에서 받음 (ensureFacilities)
    if (!USE_SERVER) {
      loadFacilities()
        .then(s => { setFacVersion(v => v + 1); pushLog('GET', '/facilities', 200, 'CCTV ' + s.cctv.length + '곳 · 비상벨 ' + s.bell.length + '곳 · 119 ' + s.fire.length + '곳'); })
        .catch(e => { pushLog('GET', '/facilities', 'ERR', e.message); setFacError(true); });
    }
    loadKakaoMap()
      .then(() => setKakaoState({ status: 'ready', error: '' }))
      .catch(e => setKakaoState({ status: 'error', error: e.message }));
  }, []);
  // 지도와 시설 데이터가 준비되면 119안전센터 주소를 좌표로 바꿈 (한 번)
  const facLoaded = facVersion > 0;
  useEffect(() => {
    if (kakaoState.status !== 'ready' || !facLoaded) return;
    loadKakaoMap().then(kakao => geocodeFire(kakao)).then(n => {
      if (n) { setFacVersion(v => v + 1); pushLog('EXT', '카카오 주소→좌표 변환', 200, '119안전센터 ' + n + '곳'); }
    }).catch(() => {});
  }, [kakaoState.status, facLoaded]);

  // 진짜 서버 모드: 범위 sw~ne 의 안전시설을 아직 안 받았으면 GET /facilities 로 받아 둠 (지도 이동·안내 시작 때)
  //   새로 받은 게 있으면 facVersion +1 → 지도 시설 표시·안내 중 도움 장소가 다시 계산됨
  const ensureFacilities = useCallback((sw, ne) => {
    if (!USE_SERVER || !loggedInRef.current) return Promise.resolve(false);
    const get = (path, n) => srv('GET', path, undefined, { note: '지도 범위 안전시설 (' + n + '칸)' });
    return ensureArea(get, sw, ne)
      .then(changed => { setFacError(false); if (changed) setFacVersion(v => v + 1); return changed; })
      .catch(() => { setFacError(true); return false; }); // 실패해도 지도·검색·SOS는 계속 (메인 지도에 실패 문구, 구현설계서 7.5.5)
  }, [srv]);

  // ── 내 위치 (브라우저 Geolocation) ──
  const fallbackToDemo = reason => {
    setMyPos({ lat: DEMO_LOCATION.lat, lng: DEMO_LOCATION.lng, source: 'demo' });
    if (reason) showToast(reason + ' · 시연 위치(대구 중구)를 사용해요');
  };
  const locate = () => {
    if (!('geolocation' in navigator)) { fallbackToDemo('이 브라우저는 위치 기능을 지원하지 않아요'); return; }
    navigator.geolocation.getCurrentPosition(
      p => {
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        if (!inDaegu(pos)) { fallbackToDemo('현재 위치가 서비스 지역(대구) 밖이에요'); return; }
        setMyPos({ ...pos, source: 'gps' });
        pushLog('EXT', 'Geolocation API', 200, '현재 위치 받음');
      },
      err => fallbackToDemo(err.code === 1 ? '위치 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 위치 권한을 허용해 주세요' : '위치를 확인하지 못했어요'),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };
  useEffect(() => { if (consent === true && !myPos) locate(); if (consent === false) setMyPos(null); }, [consent]);

  // 지금 내 위치 (안내 중이면 경로 위의 위치)
  const guidePos = g => (g.deviated ? g.devPos : pointAlong(g.route.pts, g.d));
  const currentPos = guide ? guidePos(guide) : (consent === false ? startPick : myPos);
  const posRef = useRef(null);
  posRef.current = currentPos;
  const routeStart = () => startPick || (consent !== false ? myPos : null);

  // 서버 시각(실제 시각) ↔ 앱 시계 바꾸기 (실제 시각 모드면 차이 0, 시연 도구에서 시간대를 고르면 그만큼 차이)
  const toAppTime = ms => (ms == null ? ms : ms + (clock() - Date.now()));
  const toRealTime = ms => (ms == null ? ms : ms - (clock() - Date.now()));
  // 서버가 준 공유 정보 → 화면에서 쓰는 모양
  const fromServerShare = s => ({
    id: s.id, token: s.token, type: s.type, guardianIds: s.guardianIds, status: s.status, reason: s.reason,
    startedAt: toAppTime(s.startedAt), expiresAt: toAppTime(s.expiresAt), // 긴급 공유는 expiresAt 이 없음(null)
    last: s.last ? { pos: { lat: s.last.lat, lng: s.last.lng }, at: toAppTime(s.last.at) } : { pos: posRef.current, at: clock() },
  });

  /* ── 인증 ── */
  // 서버에 로그인된 사용자 정보로 앱 상태 채우기 (로그인 직후, 앱을 다시 열었을 때 공통)
  const enterAs = async (u, toast) => {
    loggedInRef.current = true;
    await loadGuardians();
    loadPlaces().catch(() => {}); // 저장한 장소는 못 받아도 로그인은 계속 (지도 칩만 안 보임)
    setConsent(u.locationConsent); // 서버에 저장된 위치 동의 (처음이면 null → 동의 화면)
    setMe(u);
    setScreen(u.locationConsent === null ? 'consent' : 'main');
    if (toast) showToast((u.nickname || u.name) + '님, 반가워요');
  };
  const login = (id, pw) => {
    if (USE_SERVER) return srv('POST', '/auth/login', { id, pw }, { allow401: true }).then(r => enterAs(r.user, true));
    return call('POST', '/auth/login', () => {
      const u = users.find(x => x.id === id && x.pw === pw);
      if (!u) fail(401, 'UNAUTHORIZED', '아이디 또는 비밀번호가 맞지 않아요');
      return u;
    }).then(u => { setMe(u); setScreen(consent === null ? 'consent' : 'main'); showToast((u.nickname || u.name) + '님, 반가워요'); });
  };
  // 앱을 열면 쿠키로 로그인 상태 확인 (구현설계서 7.3): 세션이 살아 있으면 바로 메인(또는 위치 동의), 401 이면 로그인 화면
  useEffect(() => {
    if (!USE_SERVER) return;
    srv('GET', '/users/me', undefined, { allow401: true, note: '로그인 상태 확인' })
      .then(u => enterAs(u, false))
      .catch(() => {}); // 로그인 안 된 상태 → 로그인 화면 그대로
  }, []);
  // 로그인이 풀린 채로 서버를 부르면(401) 로그인 화면으로. SOS 화면은 신고 문안을 계속 보여야 해서 이동하지 않음 (구현설계서 7.3)
  onUnauthorizedRef.current = () => {
    if (!loggedInRef.current || sos) return;
    loggedInRef.current = false;
    setGuardians([]); setPlaces([]); setShare(null); setMe(null); setGuide(null); setTrip(null); setSheet(null);
    setScreen('login');
    showToast('로그인 시간이 지났어요. 다시 로그인해 주세요');
  };
  // 아이디 중복 확인: 쓸 수 있으면 { available: true }, 이미 있으면 서버가 409 ID_DUPLICATED → { available: false }
  const checkId = id => (USE_SERVER
    ? srv('GET', '/auth/check-id?id=' + encodeURIComponent(id)).catch(e => {
      if (e.code === 'ID_DUPLICATED') return { available: false };
      throw e;
    })
    : call('GET', '/auth/check-id?id=' + id, () => ({ available: !users.some(u => u.id === id) && id !== 'admin' })));
  // 회원가입 이메일 인증번호 (설계 결정): 받기 → 확인 → 가입. 서버는 메일로 보내고, 가짜 API 는 메일이 없어 화면 안내로 번호를 보여줌
  const fakeCodes = useRef({}); // 가짜 API 용 { 이메일: { code, until, tries, verified } }
  const sendEmailCode = email => (USE_SERVER
    ? srv('POST', '/auth/email-code', { email }, { status: 202, note: '이메일 인증번호 받기' })
    : call('POST', '/auth/email-code', () => {
      if (users.some(u => u.email === email)) fail(409, 'EMAIL_DUPLICATED', '이미 가입된 이메일이에요. 아이디 찾기를 이용해 주세요');
      const code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
      fakeCodes.current[email] = { code, until: Date.now() + 600000, tries: 0, verified: false };
      return { message: '인증번호를 보냈어요. 메일함(스팸함 포함)을 확인해 주세요', expiresIn: 600, resendIn: 60, devCode: code };
    }, { status: 202, note: '이메일 인증번호 받기' }));
  const verifyEmailCode = (email, code) => (USE_SERVER
    ? srv('POST', '/auth/email-verify', { email, code }, { note: '이메일 인증번호 확인' })
    : call('POST', '/auth/email-verify', () => {
      const c = fakeCodes.current[email];
      if (!c || c.until <= Date.now()) fail(422, 'CODE_EXPIRED', '인증번호가 만료됐어요. 다시 받아 주세요');
      if (c.code !== code) {
        c.tries += 1;
        if (c.tries >= 5) { delete fakeCodes.current[email]; fail(422, 'CODE_EXPIRED', '5번 틀려 인증번호가 취소됐어요. 다시 받아 주세요'); }
        fail(422, 'CODE_MISMATCH', '인증번호가 맞지 않아요 (남은 횟수 ' + (5 - c.tries) + '번)');
      }
      c.verified = true;
      return { verified: true };
    }, { note: '이메일 인증번호 확인' }));
  const signup = data => (USE_SERVER
    ? srv('POST', '/auth/signup', data, { status: 201 })
    : call('POST', '/auth/signup', () => {
      if (users.some(u => u.id === data.id)) fail(409, 'ID_DUPLICATED', '이미 사용 중인 아이디예요. 다른 아이디로 중복 확인해 주세요');
      if (users.some(u => u.email === data.email)) fail(409, 'EMAIL_DUPLICATED', '이미 가입된 이메일이에요. 아이디 찾기를 이용해 주세요');
      if (!(fakeCodes.current[data.email] && fakeCodes.current[data.email].verified)) fail(403, 'EMAIL_NOT_VERIFIED', '이메일 인증이 필요해요');
      setUsers(us => [...us, data]);
      return true;
    }, { status: 201 })).then(() => { setPrefillId(data.id); setScreen('login'); showToast('가입했어요. 로그인해 주세요'); });
  // 아이디·비밀번호 찾기 (구현설계서 4.4.4): 계정이 있든 없든 같은 안내 문구 (계정이 있는지 드러나지 않게)
  //   가짜 API 는 메일을 보낼 수 없어서 같은 문구만 돌려줌
  const FIND_MSG = '입력한 정보와 맞는 계정이 있으면 가입한 이메일로 안내를 보냈어요';
  const findId = email => (USE_SERVER
    ? srv('POST', '/auth/find-id', { email }, { status: 202, note: '아이디 찾기' })
    : call('POST', '/auth/find-id', () => ({ message: FIND_MSG }), { status: 202, note: '아이디 찾기' }));
  const resetPassword = (id, email) => (USE_SERVER
    ? srv('POST', '/auth/reset-password', { id, email }, { status: 202, note: '비밀번호 재설정' })
    : call('POST', '/auth/reset-password', () => ({ message: FIND_MSG }), { status: 202, note: '비밀번호 재설정' }));
  // 위치 동의 바꾸기: 동의 화면·내 정보·경로 비교의 '권한 허용'·시연 도구가 모두 이 함수 하나를 씀
  // 진짜 서버면 서버에 저장 (저장 안 된 동의로는 서버가 위치공유를 막음)
  // 동의를 거두면 안내와 위치공유를 멈춤 (FR-07, SR-01)
  const changeConsent = ok => {
    const note = '위치 동의: ' + (ok ? '동의' : consent === true ? '철회' : '거부');
    return (USE_SERVER ? srv('PUT', '/users/me/consents', { location: ok }, { note }) : call('PUT', '/users/me/consents', () => true, { note }))
      .then(() => {
        setConsent(ok);
        if (ok) return;
        // 서버는 동의를 거두면 진행 중인 공유를 스스로 끝냄 → 화면에서도 끝난 상태로만 바꿈 (종료 요청을 또 보내지 않음)
        setShare(s => (s && s.status === 'active' ? { ...s, status: 'ended', reason: 'user' } : s));
        if (guide) { setGuide(null); setSheet(null); if (screen === 'guide') setScreen('main'); }
      });
  };
  // 로그인 직후 동의 화면에서 고를 때
  const decideConsent = ok => changeConsent(ok)
    .then(() => { setScreen('main'); if (!ok) showToast('출발지를 검색하거나 지도에서 골라 주세요'); })
    .catch(e => { showToast(e.message); throw e; });
  const logout = () => {
    if (share && share.status === 'active') endShare('user'); // 로그아웃하면 진행 중인 공유도 끝냄
    // 서버가 세션을 지우고 쿠키도 삭제 → 그 쿠키는 바로 무효
    (USE_SERVER ? srv('POST', '/auth/logout', undefined, { status: 204, allow401: true }) : call('POST', '/auth/logout', () => true)).catch(() => {});
    loggedInRef.current = false;
    if (USE_SERVER) { setGuardians([]); setPlaces([]); }
    setMe(null); setGuide(null); setTrip(null); setSos(null); setSheet(null); setGuardianPick(null); setScreen('login');
  };

  // 회원 탈퇴: 비밀번호 확인 후 계정·보호자·공유·SOS 기록 삭제 (서버 DELETE /users/me)
  //   성공하면 이 기기에 남은 정보도 지우고 로그인 화면으로. 실패하면 오류를 그대로 던짐 (확인 창이 문구를 보여 줌)
  //   SOS 가 진행 중이면 서버가 409 SOS_ACTIVE + sosId 를 돌려줌 → 확인 창에 '상황 종료' 버튼이 나옴
  const deleteAccount = pw => (USE_SERVER
    ? srv('DELETE', '/users/me', { pw }, { status: 204, note: '회원 탈퇴' })
    : call('DELETE', '/users/me', () => {
      // 가짜 API 도 서버와 같은 규칙
      const u = users.find(x => x.id === me.id);
      if (!u || u.pw !== pw) fail(403, 'FORBIDDEN', '비밀번호가 맞지 않아요');
      if (sos && sos.id) fail(409, 'SOS_ACTIVE', 'SOS 진행 중에는 탈퇴할 수 없어요. SOS를 끝낸 뒤 다시 시도해 주세요');
      setUsers(list => list.filter(x => x.id !== me.id));
    }, { status: 204, note: '회원 탈퇴' }))
    .then(() => {
      // 서버에서 공유·보호자가 이미 지워졌으니 종료 요청 없이 화면 상태만 비움
      loggedInRef.current = false;
      setGuardians([]); setPlaces([]); setShare(null); setConsent(null);
      setMe(null); setGuide(null); setTrip(null); setSos(null); setSheet(null);
      setStartPick(null); setDestPick(null); setGuardianPick(null);
      setScreen('login');
      showToast('탈퇴했어요');
    });
  // 비밀번호 바꾸기 (내 정보 → 비밀번호 변경). 서버가 다른 기기의 로그인은 끊고 지금 기기는 유지
  const changePassword = (currentPw, newPw) => (USE_SERVER
    ? srv('PUT', '/users/me/password', { currentPw, newPw }, { status: 204, note: '비밀번호 변경' })
    : call('PUT', '/users/me/password', () => {
      // 가짜 API 도 서버와 같은 규칙
      const u = users.find(x => x.id === me.id);
      if (!u || u.pw !== currentPw) fail(403, 'FORBIDDEN', '현재 비밀번호가 맞지 않아요');
      if (currentPw === newPw) fail(422, 'INVALID_INPUT', '현재 비밀번호와 다른 비밀번호를 입력해 주세요');
      setUsers(list => list.map(x => (x.id === me.id ? { ...x, pw: newPw } : x)));
    }, { status: 204, note: '비밀번호 변경' }));
  // 탈퇴를 막고 있는 SOS 끝내기 (앱이 SOS 화면을 이미 닫아 버린 경우에도 서버의 SOS 를 종료)
  const endSosForWithdraw = sosId => {
    if (!USE_SERVER || (sos && sos.serverId)) return endSos(); // 앱에 떠 있는 SOS 와 같은 기록이면 평소 '상황 종료'와 같게
    return srv('POST', '/sos/' + sosId + '/end', undefined, { status: 204, note: '상황 종료 (탈퇴 전)' })
      .then(() => {
        // 서버 기록 번호를 못 받은 채 떠 있던 SOS 화면도 닫음 (서버가 긴급 공유까지 끝냄)
        setShare(s => (s && s.status === 'active' && s.type === 'sos' ? { ...s, status: 'ended', reason: 'sos' } : s));
        setSos(null);
      });
  };

  /* ── 내 정보 (개인정보 관리 화면, 설계 결정) ── */
  // 이름·닉네임·이메일 중 보낸 칸만 바꿈. 닉네임은 앱 안에 보이는 이름, 실명은 보호자 문자·112 신고 문안에 씀
  //   이메일은 새 주소로 인증번호를 확인한 뒤에만 바꿀 수 있음 (서버가 확인)
  const updateProfile = data => (USE_SERVER
    ? srv('PATCH', '/users/me', data, { note: '내 정보 수정' })
    : call('PATCH', '/users/me', () => {
      if (data.email && data.email !== me.email) {
        if (users.some(u => u.email === data.email)) fail(409, 'EMAIL_DUPLICATED', '이미 다른 계정이 쓰는 이메일이에요');
        if (!(fakeCodes.current[data.email] && fakeCodes.current[data.email].verified)) fail(403, 'EMAIL_NOT_VERIFIED', '새 이메일 인증이 필요해요');
      }
      const n = { ...me };
      if (data.name !== undefined) n.name = data.name.trim();
      if (data.nickname !== undefined) n.nickname = data.nickname.trim() || null;
      if (data.email !== undefined) n.email = data.email;
      setUsers(list => list.map(x => (x.id === me.id ? { ...x, ...n } : x)));
      return n;
    }, { note: '내 정보 수정' })).then(u => { setMe(m => ({ ...m, ...u })); return u; });
  // 프로필 사진: 512×512 로 자른 사진(data URL) 저장 / 지우기 (지우면 이름 첫 글자로)
  const setAvatar = image => (USE_SERVER
    ? (image ? srv('PUT', '/users/me/avatar', { image }, { note: '프로필 사진 저장' }) : srv('DELETE', '/users/me/avatar', undefined, { note: '프로필 사진 삭제' }))
    : call(image ? 'PUT' : 'DELETE', '/users/me/avatar', () => ({ ...me, avatar: image }), { note: image ? '프로필 사진 저장' : '프로필 사진 삭제' }))
    .then(u => { setMe(m => ({ ...m, avatar: u.avatar })); return u; });
  // 위치공유·SOS 기록 보기·지우기 (끝난 기록만 지움). 가짜 API 는 서버 기록이 없어 빈 목록
  const loadRecords = () => (USE_SERVER
    ? srv('GET', '/users/me/records', undefined, { note: '위치공유·SOS 기록' })
    : call('GET', '/users/me/records', () => ({ shares: [], sos: [] }), { note: '위치공유·SOS 기록' }));
  const deleteRecords = () => (USE_SERVER
    ? srv('DELETE', '/users/me/records', undefined, { note: '끝난 기록 삭제' })
    : call('DELETE', '/users/me/records', () => ({ shares: 0, sos: 0 }), { note: '끝난 기록 삭제' }));

  /* ── 저장한 장소: 집 1곳 + 즐겨찾기 최대 30곳 (설계 결정) ── */
  const loadPlaces = () => (USE_SERVER
    ? srv('GET', '/favorites', undefined, { note: '저장한 장소' }).then(list => { setPlaces(list); return list; })
    : call('GET', '/favorites', () => places, { note: '저장한 장소' }));
  // 저장: kind 'home' 이면 집 (이미 있으면 위치·이름이 바뀜), 'fav' 면 즐겨찾기 (30곳까지)
  const savePlace = p => {
    const body = { kind: p.kind, name: p.name.trim().slice(0, 30), addr: (p.addr || '').slice(0, 200), lat: p.lat, lng: p.lng };
    const keep = n => setPlaces(l => (body.kind === 'home' ? [n, ...l.filter(x => x.kind !== 'home')] : [...l, n]));
    if (USE_SERVER) return srv('POST', '/favorites', body, { status: 201, note: body.kind === 'home' ? '집으로 저장' : '즐겨찾기에 저장' }).then(n => { keep(n); return n; });
    return call('POST', '/favorites', () => {
      if (body.kind === 'fav' && favs.length >= 30) fail(422, 'INVALID_INPUT', '즐겨찾기는 30곳까지 저장할 수 있어요');
      const n = { ...body, id: body.kind === 'home' && home ? home.id : Date.now() };
      keep(n); return n;
    }, { status: 201, note: body.kind === 'home' ? '집으로 저장' : '즐겨찾기에 저장' });
  };
  const renamePlace = (id, name) => (USE_SERVER
    ? srv('PATCH', '/favorites/' + id, { name }, { note: '장소 이름 바꾸기' })
    : call('PATCH', '/favorites/' + id, () => ({ ...places.find(x => x.id === id), name }), { note: '장소 이름 바꾸기' }))
    .then(n => { setPlaces(l => l.map(x => (x.id === id ? n : x))); return n; });
  const removePlace = id => (USE_SERVER
    ? srv('DELETE', '/favorites/' + id, undefined, { status: 204, note: '장소 삭제' })
    : call('DELETE', '/favorites/' + id, () => true, { status: 204, note: '장소 삭제' }))
    .then(() => setPlaces(l => l.filter(x => x.id !== id)));
  // 즐겨찾기 순서 바꾸기: 화면에 먼저 반영하고 서버에 저장 (실패하면 서버 목록으로 되돌림)
  const reorderPlaces = ids => {
    setPlaces(l => [...l.filter(x => x.kind === 'home'), ...ids.map(id => l.find(x => x.id === id)).filter(Boolean)]);
    const req = USE_SERVER ? srv('PUT', '/favorites/order', { ids }, { note: '즐겨찾기 순서' }) : call('PUT', '/favorites/order', () => null, { note: '즐겨찾기 순서' });
    return req.then(list => { if (list) setPlaces(list); }).catch(e => { loadPlaces().catch(() => {}); throw e; });
  };
  // 장소를 지도에서 보기 (즐겨찾기 목록·검색 화면의 저장한 장소): 경로 비교로 가지 않고
  //   지도를 그 위치로 옮기고 빨간 깃발 + 위치 시트(이름·주소, [출발지로] [도착지로], 수정)를 보여줌
  const showPlace = p => {
    setPickPoint({ lat: p.lat, lng: p.lng, place: p, center: true });
    setScreen('main');
    setSheet('pick');
  };

  // 아이디·비밀번호 찾기 화면 열기
  const openFind = tab => { setFindTab(tab); setScreen('findAccount'); };

  /* ── 지도에서 고른 지점 ── */
  const openPick = p => { setPickPoint(p); setSheet('pick'); };
  const choosePlace = (role, place) => {
    if (role === 'start') { setStartPick(place); showToast('출발지를 정했어요'); }
    else { setDestPick(place); showToast('목적지를 정했어요'); }
    setSheet(null);
  };

  /* ── 경로 ── */
  const requestRoutes = (dest, opts = {}) => {
    const start = opts.start || routeStart();
    if (!start) { showToast('출발지를 먼저 골라 주세요'); return Promise.resolve(); }
    if (distM(start, dest) <= ARRIVE_M) { showToast('출발지와 도착지가 너무 가까워요 (30m 이내)'); return Promise.resolve(); }
    // 출발 시각(0~23시): 앱 시계의 지금 시각 (7시 30분이면 7시). '다시 시도'는 처음 계산한 시각(opts.hour)을 그대로 씀
    const hour = opts.hour ?? new Date(clock()).getHours();
    const night = NIGHT_HOURS.includes(hour);
    setDestPick(dest);
    setRecent(r => [dest, ...r.filter(x => x.name !== dest.name)].slice(0, 5));
    // 서버에 보낼 출발 시각: 앱 시계 (시연 도구로 시간대를 고르면 그 시각). '다시 시도'는 처음 시각 그대로
    const departAt = opts.departAt ?? clock();
    setTrip({ dest, start, hour, night, departAt, status: 'loading' });
    setScreen('routes');
    return searchRoutes(start, dest, hour, departAt, dest.name + ' · ' + hour + '시 위험도 기준')
      .then(res => setTrip(t => ({ ...t, status: 'ready', routes: res.routes, engine: res.engine, engineError: res.engineError, reason: res.reason, selectedId: res.routes[0].id })))
      .catch(e => setTrip(t => ({ ...t, status: 'error', error: e })));
  };
  // 경로 찾기 (경로 비교·이탈 재탐색·SOS 대피 길찾기가 함께 씀) → { engine, engineError, reason, routes }
  //   진짜 서버 모드: POST /routes (서버가 OSRM·위험도 계산, 3초 목표)
  //   서버 주소가 없을 때: 같은 계산을 브라우저에서 (router.js findRoutes)
  const searchRoutes = (start, dest, hour, departAt, note) => {
    if (USE_SERVER) {
      if (demoRef.current.routeFail) return Promise.reject({ code: 'NO_ROUTE', message: '이 목적지까지 걷는 길을 찾지 못했어요' });
      // departAt: 앱 시계 시각을 그대로 보냄 → 시연 도구로 고른 시간대와 서버가 위험도를 계산하는 시간대가 같아짐
      const body = { origin: { lat: start.lat, lng: start.lng }, dest: { lat: dest.lat, lng: dest.lng, name: (dest.name || '목적지').slice(0, 100) }, departAt };
      return srv('POST', '/routes', body, { note }).then(out => {
        // 서버가 비교한 후보·판정을 API 기록에 남김 (기록은 최신이 위 → 거꾸로 넣어야 ①②③ 순서)
        [...candidateLines(out)].reverse().forEach(c => pushLog('계산', c.name, 200, c.note));
        if (out.skipped && out.skipped.length) pushLog('계산', '시간 안에 못 만든 후보', 200, out.skipped.join(', '));
        return fromRouteOut(out);
      });
    }
    return call('POST', '/routes', async () => {
      if (demoRef.current.routeFail) fail(422, 'NO_ROUTE', '이 목적지까지 걷는 길을 찾지 못했어요');
      if (!inDaegu(start) || !inDaegu(dest)) fail(422, 'OUT_OF_AREA', '서비스 지역(대구) 밖 경로는 찾을 수 없어요');
      await loadFacilities();
      return findRoutes(start, dest, hour, pushLog);
    }, { delay: 50, note });
  };
  // 안내 방식 결정: 'gps'(실제 위치) 또는 'sim'(시연 자동 이동)
  const resolveMode = m => (m === 'auto' ? (myPos && myPos.source === 'gps' ? 'gps' : 'sim') : m);
  const setGuideMode = m => {
    setDemo(d => ({ ...d, guideMode: m }));
    setGuide(g => g && ({ ...g, mode: resolveMode(m) }));
  };
  const startGuide = withShare => {
    const r = trip.routes.find(x => x.id === trip.selectedId);
    setGpsInfo({ lastFixAt: null, acc: null, error: '' });
    lastFixRef.current = null;
    // prefer: 처음 고른 경로 종류 (이탈 후 다시 찾을 때 같은 종류로, 구현설계서 6.6) / hour·departAt: 경로를 찾은 시각
    setGuide({ key: Date.now(), route: { pts: r.pts, steps: r.steps, engine: r.engine, darkRuns: r.darkRuns }, total: pathLength(r.pts), d: 0, offCount: 0, deviated: false, devPos: null, arrived: false, routeName: r.name, dest: trip.dest, mode: resolveMode(demo.guideMode), prefer: r.id === 'safe' ? 'safe' : 'shortest', rerouting: false, rerouteFailed: false });
    setScreen('guide');
    // 공유가 실패해도 안내는 계속하되, 실패했다는 건 알려 줌 (예: 서버에 위치 동의가 저장되지 않은 경우)
    // 받는 사람: 보호자 화면에서 위치 받기를 체크한 보호자
    if (withShare && receivers.length) createShare(receivers.map(g => g.id), 'normal').catch(e => showToast('위치공유를 시작하지 못했어요. ' + e.message));
  };
  const endGuide = () => {
    if (share && share.status === 'active' && share.type === 'normal') endShare('user');
    setGuide(null); setSheet(null); setScreen('main');
  };
  // 시연: 경로 옆으로 45m 벗어나게 만들기
  const triggerDeviation = () => {
    if (!guide || guide.arrived) return;
    const pts = guide.route.pts;
    const p = pointAlong(pts, guide.d);
    const a = pts[p.seg], b = pts[Math.min(p.seg + 1, pts.length - 1)];
    const north = (b.lat - a.lat) * 111320, east = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
    const L = Math.hypot(north, east) || 1;
    const off = OFF_ROUTE_M + 15;
    setGuide(g => ({ ...g, deviated: true, devPos: offsetM(p, (-east / L) * off, (north / L) * off) }));
  };
  // 이탈 확정 → 이탈 지점에서 경로 다시 찾기 (구현설계서 6.6: 자동으로, 한 번에 하나만, 처음 고른 경로 종류 유지)
  //   응답이 왔을 때 이미 도착했거나 안내를 끝냈으면(또는 다른 경로로 바뀌었으면) 적용하지 않음
  const rerouteRef = useRef(null); // 진행 중인 재탐색의 안내 key
  const guideRef = useRef(null);   // 지금 화면의 안내 상태 (응답이 늦게 왔는지 확인용)
  guideRef.current = guide;
  const reroute = () => {
    const g = guide;
    if (!g || !g.deviated || rerouteRef.current === g.key) return Promise.resolve();
    rerouteRef.current = g.key;
    setGuide(x => (x && x.key === g.key ? { ...x, rerouting: true, rerouteFailed: false } : x));
    const hour = new Date(clock()).getHours();
    return searchRoutes(g.devPos, g.dest, hour, clock(), '이탈 지점에서 재탐색 · ' + (g.prefer === 'safe' ? '안전 경로' : '최단 경로') + ' 우선')
      .then(res => {
        const r = pickPreferred(res, g.prefer);
        const now = guideRef.current; // 응답이 온 지금의 안내 상태
        if (!now || now.key !== g.key || now.arrived || !now.deviated) return; // 늦게 온 응답은 버림
        setGuide(x => (x && x.key === g.key
          ? { ...x, key: Date.now(), route: { pts: r.pts, steps: r.steps, engine: r.engine, darkRuns: r.darkRuns }, total: pathLength(r.pts), d: 0, offCount: 0, deviated: false, devPos: null, routeName: r.name, rerouting: false, rerouteFailed: false }
          : x));
        showToast(r.engine === 'osrm' ? '새 경로로 안내해요' : '새 경로를 찾지 못해 목적지 방향(직선)으로 안내해요');
      })
      .catch(e => {
        setGuide(x => (x && x.key === g.key ? { ...x, rerouting: false, rerouteFailed: true } : x));
        throw e;
      })
      .finally(() => { if (rerouteRef.current === g.key) rerouteRef.current = null; });
  };
  // 이탈이 확정되면 바로 재탐색 (실패하면 화면의 '다시 찾기' 버튼으로)
  const deviatedKey = guide && guide.deviated && !guide.arrived ? guide.key : null;
  useEffect(() => {
    if (deviatedKey === null) return;
    showNotify('안심귀갓길', '경로를 벗어나 새 경로를 찾고 있어요', 'guide'); // 알림 권한이 있으면 휴대폰 알림도 (SIR-02). 화면에는 이탈 배너
    reroute().catch(e => showToast(e.message));
  }, [deviatedKey]);
  const skipToArrival = () => setGuide(g => g && ({ ...g, deviated: false, devPos: null, d: g.total, arrived: true }));

  // ── 실제 위치 받기 (watchPosition) ──
  // 실제 위치 안내 중이거나, SOS 실행 중(실제 GPS를 쓰는 경우)에만 위치를 계속 받음
  const gpsGuide = !!guide && guide.mode === 'gps' && !guide.arrived;
  const gpsSos = !!sos && sos.phase === 'active' && myPos && myPos.source === 'gps';
  const watchOn = consent === true && (gpsGuide || gpsSos);
  const lastFixRef = useRef(null); // 마지막으로 판정에 쓴 위치의 수신 시각 (같은 위치 반복·끊김 확인용)
  useEffect(() => {
    if (!watchOn) return;
    if (!('geolocation' in navigator)) { setGpsInfo(s => ({ ...s, error: '위치 기능 미지원 브라우저' })); return; }
    const id = navigator.geolocation.watchPosition(
      p => {
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        const at = p.timestamp || Date.now(); // 이 위치를 잰 시각
        // 같은 위치를 다시 받은 경우(수신 시각이 같음)는 판정하지 않음 → 이탈 횟수가 저절로 늘지 않게
        if (lastFixRef.current === at) return;
        // 직전 위치 이후 15초 넘게 끊겼다가 다시 받으면, 끊기기 전 이탈 횟수는 이어서 세지 않음 (구현설계서 6.6)
        const resumed = lastFixRef.current !== null && at - lastFixRef.current > GPS_STALE_MS;
        lastFixRef.current = at;
        setGpsInfo({ lastFixAt: Date.now(), acc: Math.round(p.coords.accuracy), error: '' });
        // heading·speed: GPS 진행 방향(도)과 속도(m/s). 걷는 중이면 지도의 내 위치 방향 표시에 씀 (멈춰 있으면 null)
        setMyPos({ ...pos, source: 'gps', heading: p.coords.heading, speed: p.coords.speed });
        // 안내 중이면: 도착 먼저, 그다음 이탈, 그다음 진행 거리 (FR-08, 구현설계서 6.6 판정 순서)
        setGuide(g => {
          if (!g || g.mode !== 'gps' || g.arrived) return g;
          if (distM(pos, g.dest) <= ARRIVE_M) return { ...g, d: g.total, offCount: 0, deviated: false, devPos: null, arrived: true };
          const pr = projectOnPath(g.route.pts, pos);
          if (pr.off > OFF_ROUTE_M) {
            // 30m 넘게 벗어난 위치가 연속 OFF_ROUTE_COUNT(3)번 들어와야 이탈 확정. 그 전에는 진행 거리만 그대로 둠
            const offCount = (resumed ? 0 : g.offCount || 0) + 1;
            return offCount >= OFF_ROUTE_COUNT ? { ...g, offCount, deviated: true, devPos: pos } : { ...g, offCount };
          }
          // 경로 위로 돌아오면 이탈 횟수를 0으로
          return { ...g, d: Math.min(g.total, pr.along), offCount: 0, deviated: false, devPos: null };
        });
      },
      err => {
        const msg = err.code === 1 ? '위치 권한이 꺼져 안내를 멈췄어요. 위치 권한을 허용하고 다시 시작해 주세요'
          : '위치를 받지 못하고 있어요. 실외로 나가거나 잠시 기다려 주세요';
        setGpsInfo(s => ({ ...s, error: msg }));
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
    pushLog('EXT', 'Geolocation watchPosition', 200, gpsGuide ? '실제 위치 안내 시작' : 'SOS 위치 추적 시작');
    return () => navigator.geolocation.clearWatch(id); // 안내·SOS가 끝나면 위치 받기 중단 (위치정보 최소 수집)
  }, [watchOn]);

  // 안내 시뮬레이션(시연 자동 이동): 0.25초마다 경로를 따라 이동
  const guideRunning = !!guide && guide.mode === 'sim' && !guide.arrived && !guide.deviated && !demo.gpsLost;
  useEffect(() => {
    if (!guideRunning) return;
    const t = setInterval(() => setGuide(g => {
      if (!g || g.arrived || g.deviated) return g;
      const d = Math.min(g.total, g.d + SIM_STEP_M * demoRef.current.speed);
      const arrived = g.total - d <= ARRIVE_M; // 목적지 30m 안이면 도착
      return { ...g, d: arrived ? g.total : d, arrived };
    }), 250);
    return () => clearInterval(t);
  }, [guideRunning]);
  // 도착하면: 일반 위치공유 종료 + 도착 안내
  const arrived = !!guide && guide.arrived;
  useEffect(() => {
    if (!arrived) return;
    const sharing = !!share && share.status === 'active' && share.type === 'normal';
    if (sharing) endShare('arrived');
    setSheet('arrived');
    // 알림 권한이 있으면 휴대폰 알림도 (SIR-02). 화면에는 도착 안내 시트 (구현설계서 7.5.9 문구)
    showNotify('안심귀갓길', '목적지에 도착해 안내를 끝냈어요' + (sharing ? ' · 보호자 위치공유도 끝났어요' : ''), 'guide');
  }, [arrived]);

  /* ── 보호자·위치공유 ── */
  // 내 보호자 목록 받기 (로그인할 때, 보호자 화면을 열 때). 가짜 API 는 화면에 있는 목록이 곧 저장된 목록
  const loadGuardians = () => (USE_SERVER
    ? srv('GET', '/guardians', undefined, { note: '내 보호자 목록' }).then(list => { setGuardians(list); return list; })
    : call('GET', '/guardians', () => guardians, { note: '내 보호자 목록' }));
  // 새 보호자는 위치 받기가 체크된 상태로 시작 (등록 창에서 풀면 receive: false)
  const addGuardian = g => (USE_SERVER
    ? srv('POST', '/guardians', { name: g.name, phone: g.phone, receive: g.receive !== false }, { status: 201 }).then(n => { setGuardians(l => [...l, n]); return n; })
    : call('POST', '/guardians', () => {
      // 진짜 서버와 같게: 숫자만 저장, 같은 번호는 409
      const phone = g.phone.replace(/\D/g, '');
      if (guardians.some(x => x.phone === phone)) fail(409, 'GUARDIAN_DUPLICATED', '이미 등록된 연락처예요');
      const n = { name: g.name, phone, receive: g.receive !== false, id: Date.now() }; setGuardians(l => [...l, n]); return n;
    }, { status: 201 }));
  // 이름·번호·위치 받기 체크 수정 (receive 를 빼면 체크는 그대로)
  const updateGuardian = g => (USE_SERVER
    ? srv('PUT', '/guardians/' + g.id, { name: g.name, phone: g.phone, receive: g.receive }).then(n => { setGuardians(l => l.map(x => (x.id === n.id ? n : x))); return n; })
    : call('PUT', '/guardians/' + g.id, () => {
      const phone = g.phone.replace(/\D/g, '');
      if (guardians.some(x => x.id !== g.id && x.phone === phone)) fail(409, 'GUARDIAN_DUPLICATED', '이미 등록된 연락처예요');
      const old = guardians.find(x => x.id === g.id) || {};
      const n = { id: g.id, name: g.name, phone, receive: g.receive === undefined ? old.receive !== false : g.receive };
      setGuardians(l => l.map(x => (x.id === g.id ? n : x))); return n;
    }));
  // 보호자 화면의 체크 상자: 위치 받기 켜기·끄기 (다음 공유부터 적용, 진행 중인 공유는 그대로)
  //   누르자마자 화면에 반영하고 서버에 저장. 저장에 실패하면 원래대로 되돌림
  const setGuardianReceive = (g, on) => {
    const put = v => setGuardians(l => l.map(x => (x.id === g.id ? { ...x, receive: v } : x)));
    put(on);
    return updateGuardian({ ...g, receive: on }).catch(e => { put(!on); throw e; });
  };
  // 받을 보호자 고르기 시작 (체크된 보호자가 없을 때 공유를 켜면): 보호자 화면으로 이동
  const openGuardianPick = from => { setGuardianPick({ from }); setSheet(null); setScreen('guardians'); };
  // 보호자 화면의 [완료]: 원래 화면으로 돌아감. 고른 경로·안내 상태는 그대로
  //   경로 비교에서 왔으면 '출발하면서 위치 공유'를 켠 상태로, 안내 중에 왔으면 위치공유 시작 창을 연 상태로
  //   아무도 체크하지 않았으면 공유는 꺼진 상태로 둠
  const finishGuardianPick = () => {
    const from = guardianPick ? guardianPick.from : 'main';
    const any = receivers.length > 0;
    setGuardianPick(null);
    if (from === 'routes') setTrip(t => t && ({ ...t, withShare: any }));
    setScreen(from === 'guide' && !guide ? 'main' : from);
    if (from === 'guide' && guide && any) setSheet('share');
  };
  const removeGuardian = id => (USE_SERVER
    ? srv('DELETE', '/guardians/' + id).then(() => { setGuardians(l => l.filter(x => x.id !== id)); return true; })
    : call('DELETE', '/guardians/' + id, () => { setGuardians(l => l.filter(x => x.id !== id)); return true; }));
  // 공유 시작 때 서버에 보낼 내용: 받는 보호자, 지금 위치, 목적지·경로(있으면) → 보호자 화면에 표시
  const shareBody = (ids, type) => {
    const p = posRef.current;
    const sel = trip && trip.routes ? trip.routes.find(x => x.id === trip.selectedId) : null;
    const pts = guide ? guide.route.pts : sel ? sel.pts : null;
    const dest = guide ? guide.dest : trip ? trip.dest : null;
    const step = pts ? Math.ceil(pts.length / 2000) : 1; // 점이 아주 많으면 솎아서 보냄
    return {
      type, guardianIds: ids,
      pos: p ? { lat: p.lat, lng: p.lng } : null,
      dest: dest ? { name: (dest.name || '목적지').slice(0, 100), lat: dest.lat, lng: dest.lng } : null,
      route: pts ? pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map(q => [q.lat, q.lng]) : null,
    };
  };
  const createShare = (ids, type) => {
    const note = type === 'sos' ? '긴급(SOS) 공유' : '일반 공유';
    const req = USE_SERVER
      ? srv('POST', '/shares', shareBody(ids, type), { status: 201, note }).then(fromServerShare)
      : call('POST', '/shares', () => {
        // 진짜 서버와 똑같이: 위치 동의를 안 했으면 일반 공유는 거절 (SOS 긴급 공유는 동의와 상관없이 진행)
        if (type === 'normal' && consent !== true) fail(403, 'CONSENT_REQUIRED', '위치 수집 동의가 필요해요. 내 정보에서 바꿀 수 있어요');
        const t = clock();
        return { id: makeToken(6), token: makeToken(22), type, guardianIds: ids, startedAt: t, expiresAt: t + SHARE_EXPIRE_MIN * 60000, status: 'active', last: { pos: posRef.current, at: t } };
      }, { status: 201, note });
    return req.then(s => { setShare(s); return s; });
  };
  const endShare = reason => {
    if (!share) return;
    const note = { arrived: '도착 → 자동 종료', user: '사용자가 종료', sos: 'SOS 상황 종료' }[reason] || '';
    (USE_SERVER
      ? srv('DELETE', '/shares/' + share.id + '?reason=' + (['arrived', 'sos'].includes(reason) ? reason : 'user'), undefined, { note })
      : call('DELETE', '/shares/' + share.id, () => true, { note })).catch(() => {});
    setShare(s => s && ({ ...s, status: 'ended', reason }));
  };
  const expireShare = () => { setShare(s => s && ({ ...s, status: 'expired', reason: 'expired' })); showToast(SHARE_EXPIRED_MSG); };
  // 공유 중에는 5초마다 위치 전송 (시연 도구의 "수신 지연"을 켜면 멈춤)
  const shareActive = !!share && share.status === 'active';
  const shareRef = useRef(null);
  shareRef.current = share; // 5초 타이머 안에서 '지금' 공유 정보를 보기 위해
  // 앱(브라우저 탭)이 화면에 보이는지. 백그라운드로 가면 위치 전송을 멈추고, 돌아오면 다시 시작 (구현설계서 3.6)
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    if (!shareActive || !visible) return; // 백그라운드에서는 타이머 자체를 만들지 않음
    const t = setInterval(() => {
      if (demoRef.current.shareDelay || demoRef.current.gpsLost) return;
      setShare(s => (s && s.status === 'active' ? { ...s, last: { pos: posRef.current, at: clock() } } : s));
      const s = shareRef.current, p = posRef.current;
      if (USE_SERVER && s && p) {
        srv('POST', '/shares/' + s.id + '/locations', { lat: p.lat, lng: p.lng }, { note: '위치 전송 (5초 주기)' })
          .then(() => setShare(x => (x && x.sendFailed ? { ...x, sendFailed: false } : x)))
          .catch(e => {
            // 서버에서 이미 끝난(만료된) 공유면 화면도 끝난 상태로. 만료면 안내 (안내는 계속)
            if (e.status === 410) {
              const expired = !!e.data && e.data.status === 'expired';
              setShare(x => x && ({ ...x, status: expired ? 'expired' : 'ended', reason: e.data ? e.data.reason : 'user', sendFailed: false }));
              if (expired) showToast(SHARE_EXPIRED_MSG);
              return;
            }
            setShare(x => (x && x.status === 'active' ? { ...x, sendFailed: true } : x)); // 다음 5초에 다시 보냄
          });
      } else if (!USE_SERVER) {
        pushLog('POST', '/shares/{id}/locations', 200, '위치 전송 (5초 주기)');
      }
    }, 5000);
    return () => clearInterval(t);
  }, [shareActive, visible]);

  /* ── SOS ── */
  // 이미 카운트다운 중이거나 실행 중이면 새로 시작하지 않고 지금 SOS 화면을 그대로 보여 줌
  const startSos = () => { setSheet(null); setSos(s => s || { phase: 'countdown', left: SOS_CANCEL_SEC }); };
  const cancelSos = () => { setSos(null); showToast('SOS 취소됨 · 아무것도 보내지 않음'); };
  // 일반 공유 → 긴급 공유로 바꾼 상태 (같은 공유·같은 링크). 토큰과 위치 전송은 그대로 이어 씀
  //   normalGuardianIds: 일반 공유 때 링크를 받은 보호자 → SOS 화면에서 "보낸 링크도 긴급 화면으로 바뀜" 안내
  const toSosShare = (s, guardianIds) => ({
    ...s, type: 'sos', expiresAt: null, guardianIds,
    normalGuardianIds: s.normalGuardianIds || (s.type === 'normal' ? s.guardianIds : null),
  });
  // 서버에 SOS 기록 + 보호자 긴급 공유 요청 (처음 실행, '다시 시도'가 함께 씀)
  //   일반 공유 중이었으면 서버가 같은 공유를 긴급 공유로 바꿈 → 보호자가 받은 링크가 그대로 긴급 화면이 됨
  //   응답에 토큰이 없으면(서버는 토큰 원문을 저장하지 않음) 지금 공유 정보를 그대로 씀:
  //   일반 공유가 바뀐 경우, 또는 이미 진행 중인 SOS 를 다시 받은 경우 → 다시 보내도 중복 기록 없음
  const postSos = ({ pos, at, stale }) => {
    setSos(s => s && ({ ...s, serverFailed: false, sending: true }));
    const body = { pos: pos ? { lat: pos.lat, lng: pos.lng } : null, locatedAt: pos ? Math.round(toRealTime(at)) : null, stale };
    return srv('POST', '/sos', body, { status: 201, note: 'SOS 시작 · 보호자 긴급 공유' })
      .then(r => {
        setSos(s => s && ({ ...s, serverId: r.id, sending: false })); // 상황 종료 때 쓸 서버 기록 번호
        if (!r.share) return;                                        // 보호자가 없으면 공유 없이 진행
        if (r.share.token) setShare(fromServerShare(r.share));
        else setShare(s => (s && s.id === r.share.id ? toSosShare(s, r.share.guardianIds) : fromServerShare(r.share)));
      })
      .catch(() => setSos(s => s && ({ ...s, serverFailed: true, sending: false }))); // 통신 오류·401: 신고 문안은 그대로
  };
  const retrySos = () => { if (sos && sos.phase === 'active') postSos(sos); };
  const activateSos = () => {
    const stale = demoRef.current.gpsLost;
    const at = stale ? demoRef.current.gpsLostAt || clock() : clock();
    const pos = posRef.current;
    // noReceivers: 위치 받기를 체크한 보호자가 없어 긴급 공유를 못 함 → SOS 화면 안에서 보호자를 골라 보내게 함 (SosFlow)
    setSos(s => ({ ...s, phase: 'active', id: makeToken(6), pos, at, stale, alarm: true, shareFailed: false, serverFailed: false, noReceivers: !receivers.length }));
    if (USE_SERVER) { postSos({ pos, at, stale }); return; }
    call('POST', '/sos', () => true, { status: 201, note: 'SOS 시작' }).catch(() => {});
    // 가짜 API 도 서버와 같게: 일반 공유 중이면 같은 링크를 긴급 공유로 바꾸고(위치 받기를 체크한 보호자), 아니면 새 긴급 공유
    const ids = receivers.map(g => g.id);
    if (ids.length && share && share.status === 'active') setShare(s => ({ ...toSosShare(s, ids), last: { pos: pos || s.last.pos, at } }));
    else if (ids.length) createShare(ids, 'sos').catch(() => setSos(s => s && ({ ...s, shareFailed: true })));
    else if (share && share.status === 'active') setShare(s => ({ ...s, status: 'ended', reason: 'sos' }));
  };
  // SOS 화면에서 고른 보호자에게 긴급 공유 보내기 (위치 받기를 체크한 보호자가 없어 SOS 때 공유를 못 한 경우)
  //   서버: POST /sos/{id}/share → SOS 기록에 연결되어 상황 종료 때 함께 끝남. 고른 보호자는 위치 받기도 체크됨
  const sendSosShare = ids => {
    const markReceive = () => setGuardians(l => l.map(g => (ids.includes(g.id) ? { ...g, receive: true } : g)));
    if (USE_SERVER) {
      if (!sos || !sos.serverId) return Promise.reject({ message: '서버 연결 실패. 다시 시도' });
      return srv('POST', '/sos/' + sos.serverId + '/share', { guardianIds: ids }, { status: 201, note: 'SOS 화면에서 고른 보호자에게 긴급 공유' })
        .then(r => { setShare(fromServerShare(r)); markReceive(); setSos(x => x && ({ ...x, shareFailed: false })); });
    }
    return createShare(ids, 'sos').then(() => { markReceive(); setSos(x => x && ({ ...x, shareFailed: false })); });
  };
  useEffect(() => {
    if (!sos || sos.phase !== 'countdown') return;
    if (sos.left <= 0) { activateSos(); return; }
    const t = setTimeout(() => setSos(s => (s && s.phase === 'countdown' ? { ...s, left: s.left - 1 } : s)), 1000);
    return () => clearTimeout(t);
  }, [sos && sos.phase, sos && sos.left]);
  // 상황 종료: 서버가 종료를 확인한 뒤에만 닫음. 실패하면 SOS 화면과 공유를 그대로 두고 다시 시도 (구현설계서 7.5.13)
  //   서버에 SOS 기록이 만들어지지 않았으면(처음 요청부터 실패) 끝낼 것이 없어서 바로 닫음
  const endSos = () => {
    if (!sos) return Promise.resolve();
    const closeLocal = () => { setSos(null); showToast('상황 종료 · 긴급 공유도 종료'); };
    if (USE_SERVER) {
      if (!sos.serverId) { closeLocal(); return Promise.resolve(); }
      setSos(s => s && ({ ...s, ending: true, endFailed: false }));
      return srv('POST', '/sos/' + sos.serverId + '/end', undefined, { note: '상황 종료' })
        .then(() => {
          // 서버가 연결된 긴급 공유도 함께 끝냄 → 화면에서도 끝난 상태로만 바꿈
          setShare(s => (s && s.status === 'active' && s.type === 'sos' ? { ...s, status: 'ended', reason: 'sos' } : s));
          closeLocal();
        })
        .catch(e => { setSos(s => s && ({ ...s, ending: false, endFailed: true })); throw e; });
    }
    call('POST', '/sos/' + sos.id + '/end', () => true, { note: '상황 종료' }).catch(() => {});
    if (share && share.status === 'active' && share.type === 'sos') endShare('sos');
    closeLocal();
    return Promise.resolve();
  };

  /* ── 패널에서 화면으로 바로 이동 (시연용) ── */
  // 시연 계정이 없으므로 로그인·위치 동의·보호자 등록을 건너뛰지 않음: 빠진 단계가 있으면 그 화면으로 보냄
  const jumpTo = key => {
    setPanelOpen(false); setSheet(null); setSos(null);
    if (['login', 'signup', 'findAccount'].includes(key)) { setViewAs('user'); setScreen(key); return; } // 로그인 없이 보는 화면
    if (!me) { setViewAs('user'); setScreen('login'); showToast('로그인 필요. 처음이면 회원가입부터'); return; }
    if (key === 'consent') { setViewAs('user'); setScreen('consent'); return; }
    if (consent === null) { setViewAs('user'); setScreen('consent'); showToast('위치 동의 여부 먼저 선택 필요'); return; }
    const start = routeStart() || DEMO_LOCATION;
    if (key === 'guardianView') {
      // 보호자 화면은 위치공유 링크가 있어야 볼 수 있음
      if (shareActive) { setViewAs('guardian'); return; }
      if (!receivers.length) { setViewAs('user'); setScreen('guardians'); showToast('위치를 받을 보호자 먼저 등록·선택 필요'); return; }
      createShare(receivers.map(g => g.id), 'normal')
        .then(() => setViewAs('guardian'))
        .catch(e => showToast(e.message)); // 예: 위치 동의를 안 했으면 공유를 만들 수 없음
      return;
    }
    setViewAs('user');
    if (key === 'routes') { requestRoutes(destPick || DEMO_DEST, { start }); return; }
    if (key === 'guide') {
      if (guide) setScreen('guide');
      else if (trip && trip.status === 'ready') startGuide(false);
      else { requestRoutes(destPick || DEMO_DEST, { start }); showToast('경로 먼저 계산 · 끝나면 안내 시작 선택'); }
      return;
    }
    if (key === 'pickSheet') { setScreen('main'); openPick({ lat: start.lat + 0.002, lng: start.lng + 0.002 }); return; }
    if (key === 'shareSheet') { if (['login', 'signup', 'consent'].includes(screen)) setScreen('main'); setSheet('share'); return; }
    if (key === 'sos') { if (['login', 'signup', 'consent'].includes(screen)) setScreen('main'); startSos(); return; }
    setScreen(key);
  };

  // SOS 대피 후보 (가까운 순 3곳): 진짜 서버 모드는 GET /facilities/shelters, 아니면 브라우저 계산
  const findShelters = p => (USE_SERVER
    ? srv('GET', '/facilities/shelters?lat=' + p.lat.toFixed(6) + '&lng=' + p.lng.toFixed(6), undefined, { note: '3km 안 대피 후보' })
      .then(r => r.items.map(f => ({ ...f, d: f.distM, kind: f.type === 'police' ? (/파출소$/.test(f.name) ? '파출소' : '지구대') : undefined })))
    : Promise.resolve(shelterCandidates(p, 3, 3000)));
  // 대피 후보까지 도보 길찾기: 진짜 서버 모드는 POST /routes 의 최단 경로, 아니면 브라우저에서 OSRM 직접 호출
  const routeToShelter = (from, f) => (USE_SERVER
    ? searchRoutes(from, { lat: f.lat, lng: f.lng, name: f.name || '대피 후보' }, new Date(clock()).getHours(), clock(), 'SOS 대피 후보까지 도보 길찾기')
      .then(res => pickPreferred(res, 'shortest'))
    : rerouteFrom(from, f, pushLog));

  const metaKey = viewAs === 'guardian' ? 'guardianView' : sos ? 'sos' : sheet === 'share' ? 'shareSheet' : sheet === 'pick' ? 'pickSheet' : screen;
  const ctx = {
    users, me, displayName: me ? me.nickname || me.name : '', screen, go: setScreen, prefillId, consent, changeConsent, demo, setDemo, setDemoHour, guardians, receivers, loadGuardians, gpsInfo, setGuideMode,
    myPos, locate, startPick, setStartPick, destPick, setDestPick, pickPoint, openPick, choosePlace, searchMode, setSearchMode, recent,
    trip, setTrip, guide, share, sos, setSos, sheet, setSheet, toast, showToast, logs, setLogs, viewAs, setViewAs, layers, setLayers, mapType, setMapType,
    theme, themePref, chooseTheme,
    panelOpen, setPanelOpen, panelTab, setPanelTab, metaKey, kakaoState, facVersion, ensureFacilities, findShelters, routeToShelter,
    findId, resetPassword, updateProfile, setAvatar, loadRecords, deleteRecords,
    places, home, favs, loadPlaces, savePlace, renamePlace, removePlace, reorderPlaces, showPlace,
    clock, clockText: fmtClock(clock()), call, pushLog,
    login, checkId, signup, sendEmailCode, verifyEmailCode, decideConsent, logout, deleteAccount, endSosForWithdraw, changePassword, findTab, openFind, requestRoutes, routeStart, startGuide, endGuide, triggerDeviation, reroute, skipToArrival,
    addGuardian, updateGuardian, removeGuardian, setGuardianReceive, guardianPick, openGuardianPick, finishGuardianPick, sendSosShare,
    createShare, endShare, expireShare, startSos, cancelSos, endSos, retrySos, facError,
    currentPos, jumpTo, reset: onReset,
  };
  const Screen = SCREENS[screen] || MainScreen;
  const SheetComp = sheet ? SHEETS[sheet] : null;
  return (
    <AppCtx.Provider value={ctx}>
      <div className="stage">
        <div className="phone">
          <div className="demo-bar"><span>안심귀갓길 프로토타입</span><button onClick={() => setPanelOpen(true)}>구조·시연 도구</button></div>
          {demo.idStrip && <div className="id-strip"><b>{META[metaKey].comp}</b>{META[metaKey].ids.map(i => <span key={i}>· {i}</span>)}</div>}
          <div className="screen-wrap">
            {viewAs === 'guardian' ? <GuardianViewScreen /> : <Screen key={screen} />}
            {viewAs === 'user' && SheetComp && <SheetComp />}
            {viewAs === 'user' && sos && <SosFlow />}
            {toast && <div key={toast.key} className="toast" role="status">{toast.msg}</div>}
          </div>
        </div>
        <Panel />
      </div>
    </AppCtx.Provider>
  );
}
