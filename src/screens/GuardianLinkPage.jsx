// 보호자 조회 화면 SCR-12 (구현설계서 7.5.12, FR-11, UIR-GR-01)
// 보호자가 문자로 받은 링크 https://<사이트>/s/{token} 을 열면 앱(App) 대신 이 화면만 뜸 (main.jsx 에서 주소로 구분)
// 로그인 없이 GET /shares/{token} 을 5초마다 불러 이름·마지막 위치·목적지·경로·마지막 수신 시각을 보여줌
// 410(종료·만료)·404(잘못된 링크)가 오면 조회를 멈추고 위치 없이 이유만 보여줌
// 사용자가 일반 위치공유 중에 SOS 를 누르면 서버가 같은 링크를 긴급 공유로 바꿈 → 다음 조회(5초 안)에 type=sos 를 받아
// 화면 전체 경고 창을 한 번 띄우고, 탭 제목을 [긴급]으로 바꾼 뒤 빨간 띠 + 지도로 보여줌
// 지도를 크게 두고 정보는 올렸다 내렸다 하는 시트(DragSheet)에 넣음. 손으로 지도를 옮기면 따라가기를 멈추고 "현재 위치로" 버튼
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';
import KakaoMap from '../components/KakaoMap';
import { SosAlert, DragSheet, RecenterButton } from '../components/ui';
import { request } from '../lib/api';
import { loadKakaoMap } from '../lib/loadKakaoMap';
import { fmtClock } from '../lib/geo';
import { COLORS, USE_SERVER, SHARE_DELAY_SEC } from '../config';

const POLL_MS = 5000;   // 5초마다 다시 조회
const WAKE_MS = 5000;   // 첫 응답이 5초 넘게 없으면 '서버 깨우는 중' 안내 (구현설계서 7.4)

// 410 응답의 상태·사유 → 화면 문구 (구현설계서 7.5.12 표)
//   wasSos: 앞서 받은 공유가 SOS 공유였는지. SOS 공유가 상황 종료로 닫힌 경우는 'SOS 로 바뀜' 문구가 맞지 않아서 따로 씀
//   data.type: 서버가 알려 주는 공유 종류. 링크를 상황 종료 뒤에 처음 열어도 긴급 공유였는지 알 수 있음
function goneText(data, wasSos) {
  if (data && data.status === 'expired') return { title: '만료된 링크', why: '공유 시간(60분)이 지나 링크가 만료됐어요' };
  const reason = data ? data.reason : null;
  if (reason === 'arrived') return { title: '닫힌 링크', why: '목적지에 도착해 공유가 끝났어요' };
  if (reason === 'sos') return { title: '닫힌 링크', why: wasSos || data.type === 'sos' ? '긴급 상황이 끝나 공유도 끝났어요' : '긴급(SOS) 공유로 바뀌어 이 링크는 닫혔어요' };
  return { title: '닫힌 링크', why: '사용자가 공유를 끝냈어요' };
}

// 주소 /s/{token} 에서 토큰 꺼내기 (잘못된 형식이면 빈 문자열 → '잘못된 링크')
export function tokenFromPath(pathname) {
  const m = /^\/s\/([^/?#]+)\/?$/.exec(pathname || '');
  if (!m) return '';
  try { return decodeURIComponent(m[1]).slice(0, 100); } catch (e) { return ''; }
}

export default function GuardianLinkPage({ token }) {
  // view: 'loading' | 'active' | 'gone' | 'invalid'
  const [view, setView] = useState(token && USE_SERVER ? 'loading' : 'invalid');
  const [data, setData] = useState(null);       // 마지막으로 받은 PublicShareOut
  const [gone, setGone] = useState(null);       // 410 일 때 { title, why }
  const [netErr, setNetErr] = useState(false);  // 통신 오류 (마지막 표시 유지, 다음 주기에 다시 시도)
  const [slow, setSlow] = useState(false);      // 첫 응답이 늦음 (무료 서버가 잠에서 깨는 중)
  const [now, setNow] = useState(Date.now());   // 1초마다 갱신 → '몇 초 전'·남은 분 표시
  const [mapFail, setMapFail] = useState(false); // 지도(카카오맵)를 못 불러오면 좌표를 글자로 보여줌 (7.5.12)
  const wasSosRef = useRef(false);
  const [sosAlert, setSosAlert] = useState(false); // SOS 경고 창 표시 중
  const sosSeenRef = useRef(false);                 // 경고 창은 처음 SOS 를 받았을 때 한 번만
  const [paused, setPaused] = useState(false);      // 손으로 지도를 옮겨 따라가기를 멈춤

  // 탭 제목: SOS 중이면 [긴급] 을 붙여서 다른 탭에 있어도 보이게
  const sosNow = !!data && data.type === 'sos';
  const who = data ? data.name : '';
  useEffect(() => {
    document.title = sosNow ? '[긴급] ' + who + '님 SOS · 안심귀갓길' : '안심귀갓길 · 보호자 위치 조회';
  }, [sosNow, who]);
  useEffect(() => { loadKakaoMap().catch(() => setMapFail(true)); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // 5초마다 조회. 앞 요청이 끝나기 전에는 새 요청을 보내지 않음 (서버가 느릴 때 요청이 쌓이지 않게)
  useEffect(() => {
    if (!token || !USE_SERVER) return;
    let alive = true, busy = false, timer = null;
    const wake = setTimeout(() => { if (alive) setSlow(true); }, WAKE_MS);
    const stop = () => { alive = false; clearInterval(timer); };
    const poll = () => {
      if (busy || !alive) return;
      busy = true;
      request('GET', '/shares/' + encodeURIComponent(token))
        .then(r => {
          if (!alive) return;
          wasSosRef.current = r.type === 'sos';
          if (r.type === 'sos' && !sosSeenRef.current) { sosSeenRef.current = true; setSosAlert(true); } // 귀가 중 → SOS 로 바뀐 순간
          setData(r); setNetErr(false); setView('active');
        })
        .catch(e => {
          if (!alive) return;
          if (e.status === 410) { setGone(goneText(e.data, wasSosRef.current)); setData(null); setView('gone'); stop(); return; }
          if (e.status === 404 || e.status === 422) { setData(null); setView('invalid'); stop(); return; }
          setNetErr(true); // 연결 끊김·시간 초과·서버 오류 → 마지막 화면 유지, 다음 주기에 다시 시도
        })
        .finally(() => { busy = false; if (alive) { clearTimeout(wake); setSlow(false); } });
    };
    poll();
    timer = setInterval(poll, POLL_MS);
    return () => { stop(); clearTimeout(wake); };
  }, [token]);

  const last = data && data.last ? data.last : null;
  const pos = last ? { lat: last.lat, lng: last.lng } : null;
  const dest = data && data.dest ? data.dest : null;
  const routePts = useMemo(() => (data && data.route ? data.route.map(([lat, lng]) => ({ lat, lng })) : null), [data && data.route]);
  // 지도는 처음 위치를 받았을 때 한 번 맞춤 (이후에는 follow 로 내 위치를 따라감)
  const hasPos = !!pos;
  const mapView = useMemo(() => {
    const pts = [pos, dest].filter(Boolean);
    return pts.length ? { type: pts.length > 1 ? 'fit' : 'center', pts, p: pts[0], level: 4, pad: { top: 40, bottom: 200, left: 40, right: 40 }, key: 'gl' } : null;
  }, [hasPos]);

  const head = (
    <div className="gl-top"><Icon name="shield" size={16} /><span>안심귀갓길 · 보호자 위치 조회</span></div>
  );

  // 잘못된 링크(404·형식 오류) / 서버 없는 시연 사이트
  if (view === 'invalid') {
    return (
      <div className="screen">
        {head}
        <div className="state-msg" style={{ flex: 1, justifyContent: 'center' }}>
          <span className="big-ic amber"><Icon name="lock" size={26} /></span>
          <b>잘못된 링크</b>
          <span>{USE_SERVER ? '잘못된 링크예요. 링크 주소를 확인해 주세요' : '서버와 연결된 사이트에서만 열 수 있는 링크예요'}</span>
        </div>
      </div>
    );
  }
  // 종료·만료된 링크 (410): 위치를 보여주지 않음
  if (view === 'gone') {
    return (
      <div className="screen">
        {head}
        <div className="state-msg" style={{ flex: 1, justifyContent: 'center' }}>
          <span className="big-ic amber"><Icon name="lock" size={26} /></span>
          <b>{gone.title}</b>
          <span>{gone.why}</span>
        </div>
      </div>
    );
  }
  // 첫 응답 기다리는 중
  if (view === 'loading') {
    return (
      <div className="screen">
        {head}
        <div className="state-msg" style={{ flex: 1, justifyContent: 'center' }}>
          <span className="spinner" aria-hidden="true" />
          <b>위치를 불러오는 중이에요</b>
          {slow && <span>서버를 깨우는 중이에요. 오래 쉬었다가 처음 접속하면 1분쯤 걸려요</span>}
          {netErr && <span>연결이 끊겨 다시 연결하는 중이에요</span>}
        </div>
      </div>
    );
  }

  const sos = data.type === 'sos';
  const lagSec = last ? Math.max(0, Math.round((now - last.at) / 1000)) : 0;
  const delayed = !!last && lagSec > SHARE_DELAY_SEC; // 마지막 수신 후 30초 넘게 지남 → 수신 지연 (만료와 구분)
  const leftMin = data.expiresAt ? Math.max(0, Math.ceil((data.expiresAt - now) / 60000)) : null;

  return (
    <div className="screen">
      {head}
      {sos && <div className="gl-sos" role="alert"><Icon name="alert" size={18} />긴급(SOS) 상황 공유 중</div>}
      <div className="gv-head">
        <div><h1>{data.name}님의 위치</h1><p>{dest ? dest.name + '(으)로 이동 중' : '현재 위치'}</p></div>
        {sos ? <span className="chip chip-danger">긴급 SOS</span> : <span className="chip chip-accent">귀가 중</span>}
      </div>
      <div className="map-area">
        {/* 안전시설은 로그인한 사용자만 받을 수 있어서 보호자 화면에는 표시하지 않음 (위치·목적지·경로만, 7.5.12) */}
        {mapFail ? (
          <div className="state-msg">
            <b>지도를 불러오지 못했어요</b>
            <span>{last ? '위도 ' + last.lat.toFixed(5) + ', 경도 ' + last.lng.toFixed(5) + ' · ' + fmtClock(last.at, true) : '아직 위치를 받지 못했어요'}</span>
          </div>
        ) : (
          <KakaoMap view={mapView} routes={routePts ? [{ pts: routePts, color: COLORS.safe, width: 6, opacity: 0.85 }] : []}
            user={pos} userStale={delayed} dest={dest} follow={!paused} followPad={{ bottom: 160 }} onUserMove={() => setPaused(true)} label={data.name + '님의 마지막 위치 지도'} />
        )}
        <DragSheet label="위치 수신 정보"
          above={paused && <div className="map-tools"><RecenterButton onClick={() => setPaused(false)} /></div>}
          peek={
            // 접혀 있어도 보이는 것: 경고(연결 끊김·위치 없음·수신 지연) + 마지막 수신 시각
            <div className="gv-peek">
              {netErr && (
                <div className="banner banner-amber" role="status">
                  <Icon name="alert" size={22} />
                  <div className="grow"><b>연결이 끊겨 다시 연결하는 중이에요</b><small>마지막으로 받은 내용을 보여줘요</small></div>
                </div>
              )}
              {!last && (
                <div className="banner banner-amber" role="status">
                  <Icon name="clock" size={22} />
                  <div className="grow"><b>아직 위치를 받지 못했어요. 잠시 기다려 주세요</b></div>
                </div>
              )}
              {delayed && (
                <div className="banner banner-amber" role="status">
                  <Icon name="clock" size={22} />
                  <div className="grow"><b>위치가 늦게 오고 있어요 · 마지막 위치 {fmtClock(last.at, true)}</b><small>링크는 아직 열려 있어요</small></div>
                </div>
              )}
              {last && <p className="gv-line"><b>마지막 수신 {fmtClock(last.at, true)}</b><span>{lagSec}초 전</span></p>}
            </div>
          }>
          <div className="stat-grid two">
            <div className="stat">
              <span>마지막 수신</span>
              <b>{last ? fmtClock(last.at, true) : '-'}</b>
              <small>{last ? lagSec + '초 전' : '아직 없음'}</small>
            </div>
            <div className="stat">
              <span>공유</span>
              <b>{sos || leftMin === null ? '종료 시까지 공유' : leftMin + '분 남음'}</b>
              <small>{sos || leftMin === null ? '상황이 끝나면 닫혀요' : '도착하면 바로 닫혀요'}</small>
            </div>
          </div>
          <p className="small muted">위치는 {data.name}님이 앱을 켜 두었을 때 5초마다 바뀌어요</p>
        </DragSheet>
      </div>
      {sos && sosAlert && <SosAlert name={data.name} onClose={() => setSosAlert(false)} />}
    </div>
  );
}
