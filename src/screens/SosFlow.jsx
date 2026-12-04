// SOS (UC-08 / FR-12): 취소 대기 → 실행(지도·대피 후보, 경보음 표시, 위치, 보호자 긴급 공유·링크 보내기, 112 신고 문안) → 상황 종료
// 화면 문구는 구현설계서 7.5.13
// 실행 중 화면은 지도를 크게 두고, 내용은 올렸다 내렸다 하는 시트(DragSheet)에 넣음 (처음엔 반쯤 올라온 상태)
//   - 손으로 지도를 옮기면 내 위치 따라가기를 멈추고 "현재 위치로" 버튼을 띄움
//   - 메인 화면처럼 일반/위성 지도 전환 버튼
// 위치 받기를 체크한 보호자가 없어 긴급 공유를 못 했으면(sos.noReceivers): SOS 화면을 떠나지 않고
//   "보호자 긴급 공유" 카드를 시트 맨 위로 올려 보호자를 골라 [긴급 공유 보내기] (보호자가 아예 없으면 그 자리에서 추가)
//   여기서 고른 보호자는 보호자 화면의 위치 받기에도 체크됨 → 다음 SOS 부터는 바로 공유
//   - 내 위치(실제 GPS면 실시간으로 움직임) + 가까운 대피 후보 3곳(번호 표시)
//   - 후보를 누르면 그곳까지 도보 경로를 그리고 남은 거리를 알려줌
//   - '카카오맵으로 길찾기' 버튼: 카카오맵(앱이 있으면 앱)에서 도보 길찾기를 엶
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { Field, CopyButton, DragSheet, MapTypeButton, RecenterButton } from '../components/ui';
import Icon from '../components/Icon';
import KakaoMap from '../components/KakaoMap';
import SendLinkButtons from '../components/SendLinkButtons';
import { fmtClock, fmtDist, fmtMin, distM, pathLength, projectOnPath } from '../lib/geo';
import { FAC_NAME } from '../lib/facilities';
import { SOS_CANCEL_SEC, SOS_SMS_TO, COLORS, ARRIVE_M, OFF_ROUTE_M, USE_SERVER } from '../config';
import { isPhone, smsHref, shareMessage } from '../lib/shareSend';
import { formatPhone } from '../lib/phone';

const REFRESH_M = 100; // 처음 찾은 곳에서 100m 넘게 움직이면 대피 후보를 다시 찾음

// 112 문자신고 문안 (구현설계서 6.7.2 템플릿)
//   GPS 정상: 위치 + 확인 시각 / 끊김: 위치 + 마지막 확인 시각 (GPS 신호 끊김) / 좌표 없음: 사용자 입력 장소
function buildReport(name, pos, at, stale, place) {
  const lines = ['[긴급 신고] 도움이 필요합니다.', '이름: ' + name];
  if (pos) {
    lines.push('위치: 위도 ' + pos.lat.toFixed(6) + ', 경도 ' + pos.lng.toFixed(6));
    lines.push(stale ? '마지막 확인 시각 ' + fmtClock(at, true) + ' (GPS 신호 끊김)' : '확인 시각: ' + fmtClock(at, true));
  } else {
    lines.push('사용자 입력 장소: ' + place);
  }
  lines.push('상황: ');
  return lines.join('\n');
}

// 대피 후보 한 곳의 이름·설명
function shelterText(f) {
  if (f.type === 'store') return { name: f.name || '편의점', desc: '편의점 · 대피 우선순위 높음 (사람이 있는 곳)' };
  if (f.type === 'police') return { name: f.name, desc: (f.kind || '지구대·파출소') + ' · 경찰에 바로 도움 요청' };
  if (f.type === 'fire') return { name: f.name, desc: '119안전센터' + (f.tel ? ' · ' + f.tel : '') };
  return { name: FAC_NAME.bell, desc: '누르면 관제센터 연결' };
}
const keyOf = f => f.type + ':' + f.lat + ',' + f.lng;

// 카카오맵 도보 길찾기 링크 (공식 URL 형식: /link/by/walk/출발이름,위도,경도/도착이름,위도,경도)
// 이름 안의 쉼표·빗금은 주소 구분자와 헷갈리지 않게 빼고 넣음
function kakaoWalkUrl(from, to, toName) {
  const clean = s => encodeURIComponent(String(s).replace(/[,/]/g, ' '));
  return 'https://map.kakao.com/link/by/walk/' + clean('내 위치') + ',' + from.lat + ',' + from.lng + '/' + clean(toName) + ',' + to.lat + ',' + to.lng;
}

export default function SosFlow() {
  const app = useApp();
  const s = app.sos;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [report, setReport] = useState('');
  const [place, setPlace] = useState('');
  const [cands, setCands] = useState([]);       // 대피 후보 (가까운 순 3곳)
  const [base, setBase] = useState(null);       // 후보를 찾은 위치
  const [sel, setSel] = useState(null);         // 고른 후보
  const [route, setRoute] = useState(null);     // 고른 후보까지 도보 경로 { status, pts, len, engine }
  const [viewKey, setViewKey] = useState(0);    // 바뀔 때만 지도를 다시 맞춤
  const [shelterError, setShelterError] = useState(''); // 대피 후보 조회 실패 문구
  const reqRef = useRef('');                    // 마지막으로 요청한 경로 (늦게 온 옛 응답 무시용)
  const [paused, setPaused] = useState(false);  // 손으로 지도를 옮겨 내 위치 따라가기를 멈춤
  // SOS 화면에서 보호자 고르기 (체크한 보호자가 없을 때)
  const [picks, setPicks] = useState([]);       // 고른 보호자 id
  const [gForm, setGForm] = useState({ name: '', phone: '', agree: false }); // 보호자가 아예 없을 때 추가 칸
  const [pickBusy, setPickBusy] = useState(false);
  const [pickErr, setPickErr] = useState('');
  const [sentHere, setSentHere] = useState(false); // 이 화면에서 골라 보냄 → 문자로 보내기 버튼이 보이게 카드를 계속 맨 위에 둠
  const name = app.me ? app.me.name : '사용자';
  const phase = s ? s.phase : null;

  // 지금 내 위치: 실제 GPS면 걸을 때마다 바뀜 (App.jsx 의 watchPosition)
  const pos = phase === 'active' ? app.currentPos : null;
  const gi = app.gpsInfo;
  const gpsLive = !!app.myPos && app.myPos.source === 'gps';
  const stale = s && s.stale ? true : gpsLive && !!gi.lastFixAt && Date.now() - gi.lastFixAt > 15000;

  // 실행되면: 신고 문안 만들기 / 끝나거나 취소되면: 지난 SOS의 후보·경로 지우기
  useEffect(() => {
    if (phase !== 'active') {
      setCands([]); setBase(null); setSel(null); setRoute(null); setConfirmEnd(false); setShelterError(''); reqRef.current = '';
      setPicks([]); setGForm({ name: '', phone: '', agree: false }); setPickErr(''); setSentHere(false);
      return;
    }
    setReport(buildReport(name, s.pos, s.at, s.stale, ''));
  }, [phase]);

  // 대피 후보 찾기: 처음 한 번 + 100m 넘게 움직였을 때
  //   진짜 서버 모드: GET /facilities/shelters (App.jsx findShelters) / 서버 주소가 없을 때: 브라우저 계산
  const findingRef = useRef(false); // 찾는 중이면 겹쳐 부르지 않음
  useEffect(() => {
    if (phase !== 'active' || !pos || findingRef.current) return;
    if (base && distM(base, pos) < REFRESH_M) return;
    if (!USE_SERVER && app.facVersion === 0) return; // 시설 데이터를 아직 못 불러옴
    findingRef.current = true;
    const at = pos;
    app.findShelters(at)
      .then(list => {
        setCands(list);
        if (!base) setViewKey(k => k + 1); // 처음 찾았을 때만 후보가 다 보이게 지도 맞춤
        setBase(at);
        setShelterError('');
        if (!USE_SERVER) app.pushLog('GET', '/facilities/shelters', 200, '가까운 대피 후보 ' + list.length + '곳');
      })
      .catch(() => setShelterError('대피 후보를 불러오지 못함. 밝고 사람이 많은 큰길로 이동'))
      .finally(() => { findingRef.current = false; });
  }, [phase, pos && pos.lat, pos && pos.lng, app.facVersion]);

  // 후보 고르기 → 도보 경로 받기
  const pick = f => {
    if (!pos) return;
    const k = keyOf(f);
    setSel(f);
    if (route && route.key === k && route.status === 'ready') return;
    reqRef.current = k;
    setRoute({ key: k, status: 'loading' });
    app.routeToShelter(pos, f).then(r => {
      if (reqRef.current !== k) return; // 그 사이 다른 후보를 눌렀으면 무시
      setRoute({ key: k, status: 'ready', pts: r.pts, len: pathLength(r.pts), engine: r.engine });
      setViewKey(v => v + 1); // 경로 전체가 보이게 지도 맞춤
    }).catch(() => {
      // 길찾기 실패: 직선 방향 + 카카오맵 길찾기 링크 (구현설계서 7.5.13)
      if (reqRef.current !== k) return;
      setRoute({ key: k, status: 'ready', pts: [pos, { lat: f.lat, lng: f.lng }], len: distM(pos, f), engine: 'straight' });
      setViewKey(v => v + 1);
    });
  };
  // 경로에서 벗어났을 때 지금 위치에서 다시 찾기
  const repick = () => { if (sel) { setRoute(null); reqRef.current = ''; setTimeout(() => pick(sel), 0); } };

  // 지도에 그릴 것들
  const marks = useMemo(() => cands.map((f, i) => ({
    lat: f.lat, lng: f.lng, kind: f.type, label: String(i + 1), title: shelterText(f).name, selected: !!sel && keyOf(sel) === keyOf(f),
  })), [cands, sel]);
  const routeOk = route && route.status === 'ready' && sel && route.key === keyOf(sel);
  const mapRoutes = useMemo(() => (routeOk ? [{ pts: route.pts, color: COLORS.safe, width: 6 }] : []), [routeOk, route]);
  const view = useMemo(() => {
    if (!pos) return null;
    const pts = routeOk ? route.pts.filter((_, i) => i % 3 === 0).concat([route.pts[route.pts.length - 1], pos]) : [pos, ...cands];
    // 아래쪽은 시트(반쯤 올라온 높이)에 가려지므로 그만큼 비우고 맞춤
    return { type: 'fit', pts, pad: { top: 60, bottom: 360, left: 30, right: 30 }, key: 'sos-' + viewKey };
  }, [viewKey]);

  if (!s) return null;

  // 1) 취소 대기
  if (s.phase === 'countdown') {
    const C = 2 * Math.PI * 58;
    return (
      <div className="sos-layer" role="alertdialog" aria-modal="true" aria-labelledby="sos-title">
        <div className="sos-count">
          <p className="sos-kicker">SOS 실행 대기</p>
          <div className="ring" aria-hidden="true">
            <svg width="132" height="132" viewBox="0 0 132 132">
              <circle className="ring-track" cx="66" cy="66" r="58" />
              <circle className="ring-bar" cx="66" cy="66" r="58" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - s.left / SOS_CANCEL_SEC) }} />
            </svg>
            <b>{s.left}</b>
          </div>
          <h2 id="sos-title">{s.left}초 뒤 SOS 실행</h2>
          <p>실수로 눌렀다면 지금 취소 · 취소하면 보호자 공유 안 함</p>
          <button className="btn btn-cancel" autoFocus onClick={app.cancelSos}>취소</button>
          <button className="btn btn-line" onClick={() => app.setSos(x => ({ ...x, left: 0 }))}>기다리지 않고 바로 실행</button>
        </div>
      </div>
    );
  }

  // 2) 실행 중
  const sh = app.share && app.share.status === 'active' && app.share.type === 'sos' ? app.share : null;
  const targets = sh ? app.guardians.filter(g => sh.guardianIds.includes(g.id)) : [];
  // 위치를 받을 보호자가 없어 공유를 못 함 → 이 화면에서 고르게 함 (서버 연결 실패는 아래 '다시 시도'가 먼저)
  const needPick = !!s.noReceivers && !sh && !s.serverFailed;
  const shareTop = needPick || sentHere; // 보호자 긴급 공유 카드를 시트 맨 위에 둠
  let shareState;
  if (s.serverFailed || s.shareFailed) shareState = ['st-err', '서버 연결 실패 · 보호자 공유 안 됨. 신고 문안은 준비 완료'];
    // 일반 위치공유 링크가 긴급 공유로 바뀐 경우: 링크를 이미 받은 보호자가 바로 긴급 화면을 봄 → '공유 중'
  else if (sh && sh.normalGuardianIds) shareState = ['st-ok', '보호자 ' + sh.guardianIds.length + '명에게 긴급 공유 중'];
  // 새 링크: 사용자가 문자 앱 등으로 보내야 보호자가 볼 수 있음 (보냈는지는 앱이 알 수 없음) → '준비됨'
  else if (sh) shareState = ['', '공유 링크 준비됨 · 보호자에게 보내기'];
  else if (needPick) shareState = ['st-err', '보호자 긴급 공유 안 됨 · 받을 보호자를 골라 보내기'];
  else if (!app.guardians.length) shareState = ['muted', '등록된 보호자 없음 · 공유 안 함. 신고 문안은 준비 완료'];
  else shareState = ['muted', '보호자 공유 시작 중…'];
  // 보호자가 아예 없을 때: 이름·번호·동의만 받아 바로 추가 (위치 받기 체크된 상태) → 고른 목록에 넣음
  const addHere = () => {
    const name = gForm.name.trim();
    if (!name || name.length > 20) { setPickErr('보호자 이름을 입력해 주세요 (20자 이내)'); return; }
    if (!/^01[016789]\d{7,8}$/.test(gForm.phone.replace(/\D/g, ''))) { setPickErr('휴대전화 번호 형식이 아니에요 (예: 010-1234-5678)'); return; }
    if (!gForm.agree) { setPickErr('보호자 동의 확인이 필요해요'); return; }
    setPickBusy(true); setPickErr('');
    app.addGuardian({ name, phone: gForm.phone, receive: true })
      .then(n => { setPicks(p => [...p, n.id]); setGForm({ name: '', phone: '', agree: false }); })
      .catch(e => setPickErr(e.message))
      .finally(() => setPickBusy(false));
  };
  // 고른 보호자에게 긴급 공유 만들기 → 바로 아래에 문자로 보내기 버튼 묶음이 나옴
  const sendHere = () => {
    setPickBusy(true); setPickErr('');
    app.sendSosShare(picks)
      .then(() => setSentHere(true))
      .catch(e => setPickErr(e.message))
      .finally(() => setPickBusy(false));
  };
  // 보호자 링크 보내기 (구현설계서 1.5: 서버는 링크만 만들고 사용자가 문자 앱·공유 창·복사로 보냄)
  const send = sh && sh.token ? shareMessage(sh, name) : null;
  // 일반 위치공유 중에 SOS 를 눌렀으면 같은 링크가 긴급 공유로 바뀜 → 그 링크를 받은 보호자는 다시 보낼 필요 없음
  //   normalGuardianIds: 일반 공유 때 링크를 받은 보호자 (App.jsx postSos·activateSos)
  const switched = !!(sh && sh.normalGuardianIds);
  const hadLink = switched ? targets.filter(g => sh.normalGuardianIds.includes(g.id)) : [];
  const noLink = targets.filter(g => !hadLink.includes(g));
  // 문자 앱에는 아직 링크가 없는 보호자 번호를 채움 (모두 받았으면 전체)
  const smsPhones = (noLink.length ? noLink : targets).map(g => g.phone);
  // 112 신고 문안 → 문자 앱 (시험·시연 빌드는 112 대신 시험용 번호, config.js SOS_SMS_TO)
  const smsOk = isPhone();
  const testBuild = SOS_SMS_TO !== '112';
  const openReportSms = () => {
    app.pushLog('EXT', '문자 앱 열기', 200, testBuild ? '시험용 번호 (112 아님)' : '112');
    window.location.href = smsHref(SOS_SMS_TO ? [SOS_SMS_TO] : [], report);
  };

  // 고른 후보까지 남은 거리 (경로 위에 내 위치를 맞춰서 계산)
  let remain = null, off = false, reached = false;
  if (routeOk && pos) {
    const pr = projectOnPath(route.pts, pos);
    remain = Math.max(0, route.len - pr.along);
    off = pr.off > OFF_ROUTE_M;
    reached = distM(pos, sel) <= ARRIVE_M;
  }
  const selText = sel ? shelterText(sel) : null;

  // 보호자 긴급 공유 카드: 평소에는 아래쪽, 받을 보호자를 골라야 할 때(과 고른 뒤)는 시트 맨 위
  const shareCard = (
    <section className={'sos-card' + (needPick ? ' sos-pick-card' : '')} aria-label="보호자 긴급 공유">
      <h3>보호자 긴급 공유</h3>
      {/* 고르는 중에는 상태 줄 대신 아래 안내 문구 (같은 내용이 시트 윗줄에도 있음) */}
      {!needPick && <p className={'small ' + shareState[0]}>{shareState[1]}</p>}
      {needPick && (app.guardians.length ? (
        <>
          <p className="small">위치를 받을 보호자를 골라 주세요</p>
          <div className="sos-picks" role="group" aria-label="긴급 공유를 받을 보호자">
            {app.guardians.map(g => (
              <label key={g.id} className="sos-pick" htmlFor={'sos-pick-' + g.id}>
                <input id={'sos-pick-' + g.id} type="checkbox" checked={picks.includes(g.id)}
                  onChange={e => setPicks(p => (e.target.checked ? [...p, g.id] : p.filter(x => x !== g.id)))} />
                <span className="grow"><b>{g.name}</b><small className="mono">{formatPhone(g.phone)}</small></span>
              </label>
            ))}
          </div>
          <button className="btn btn-danger" disabled={!picks.length || pickBusy || (USE_SERVER && !s.serverId)} onClick={sendHere}>
            {pickBusy ? '보내는 중…' : '긴급 공유 보내기'}</button>
        </>
      ) : (
        <>
          <p className="small">등록된 보호자가 없어요. 추가하면 바로 보낼 수 있어요</p>
          <Field id="sos-g-name" label="이름" value={gForm.name} maxLength={20} placeholder="예: 친구" onChange={v => setGForm(f => ({ ...f, name: v }))} />
          <Field id="sos-g-phone" label="휴대폰 번호" type="tel" inputMode="numeric" value={gForm.phone} placeholder="010-0000-0000"
            onChange={v => setGForm(f => ({ ...f, phone: formatPhone(v) }))} />
          <label className="check" htmlFor="sos-g-agree">
            <input id="sos-g-agree" type="checkbox" checked={gForm.agree} onChange={e => setGForm(f => ({ ...f, agree: e.target.checked }))} />
            <span>보호자에게 위치공유·SOS 연락 목적을 알리고 동의를 받음</span>
          </label>
          <button className="btn btn-line" disabled={pickBusy} onClick={addHere}>{pickBusy ? '추가하는 중…' : '보호자 추가'}</button>
        </>
      ))}
      {needPick && pickErr && <p className="small st-err" role="alert">{pickErr}</p>}
      {sh && targets.length > 0 && <p className="small muted">{targets.map(g => g.name).join(', ')}</p>}
      {(s.serverFailed || s.shareFailed) && USE_SERVER && (
        <button className="btn btn-line btn-sm" disabled={s.sending} onClick={app.retrySos}>{s.sending ? '다시 보내는 중…' : '다시 시도'}</button>
      )}
      {send && (
        <>
          {switched
            ? <p className="small st-ok">{hadLink.length ? hadLink.map(g => g.name).join(', ') + '에게 ' : '이미 '}보낸 위치공유 링크도 긴급 화면으로 바뀜 · 링크가 없는 보호자에게만 보내기</p>
            : <p className="small">보호자에게 링크를 보내야 위치를 볼 수 있음</p>}
          {/* 문자로 보내기(큰 버튼) · 카카오톡 등 다른 앱 · 복사 (위치공유 시트와 같은 버튼 묶음) */}
          <SendLinkButtons send={send} phones={smsPhones} title="안심귀갓길 긴급 위치공유" sos />
        </>
      )}
    </section>
  );

  return (
    <div className="sos-layer" role="dialog" aria-modal="true" aria-label="SOS 실행 중">
      <header className="sos-top">
        <span className="sos-live"><span className="pulse-dot" aria-hidden="true" />SOS 실행 중</span>
        <span className="mono small">{fmtClock(app.clock(), true)}</span>
      </header>
      <div className="map-area sos-map">
        <KakaoMap view={view} user={pos} userStale={stale} avatar={app.me && app.me.avatar} routes={mapRoutes} marks={marks}
          onMarkClick={i => pick(cands[i])} facVersion={app.facVersion} follow={!paused} followPad={{ bottom: 340 }} onUserMove={() => setPaused(true)}
          showHeading course={gpsLive ? app.myPos : null} mapType={app.mapType} label="SOS 지도: 내 위치와 가까운 대피 후보" />
        {!pos && <div className="sos-map-msg">위치 확인 실패 · 지도 표시 불가</div>}
        {/* 올렸다 내렸다 하는 시트: 접힘(윗줄만) · 반쯤(처음) · 끝까지 3단계 */}
        <DragSheet label="SOS 도움 정보" className="sos" snaps={['peek', 320, 'full']} initial={1} maxRatio={0.85}
          above={
            <div className="fab-row">
              <MapTypeButton />
              {paused && <RecenterButton onClick={() => setPaused(false)} />}
            </div>
          }
          peek={
            // 접혀 있어도 보이는 두 줄: 보호자 공유 상태, 가장 가까운 대피 후보
            <div className="sos-peek">
              <p className={'small ' + shareState[0]}><Icon name="users" size={14} />{shareState[1]}</p>
              <p className="small muted"><Icon name="pin" size={14} />{cands.length
                ? '가장 가까운 대피 후보 ' + shelterText(cands[0]).name + ' · 약 ' + fmtDist(cands[0].d)
                : pos ? '가까운 대피 후보 찾는 중' : '위치 확인 후 대피 후보 표시'}</p>
            </div>
          }>
          {shareTop && shareCard}
          <section className="sos-card" aria-label="가까운 대피 후보">
            <h3>가까운 대피 후보 · 눌러서 길 찾기</h3>
            {cands.length ? cands.map((f, i) => {
              const t = shelterText(f);
              const on = !!sel && keyOf(sel) === keyOf(f);
              return (
                <button key={keyOf(f)} className={'shelter' + (on ? ' sel' : '')} aria-pressed={on ? 'true' : 'false'} onClick={() => pick(f)}>
                  <span className={'sh-num mk-bg-' + f.type}>{i + 1}</span>
                  <span className="grow"><b className="small" style={{ display: 'block' }}>{t.name}</b><span className="small muted">{t.desc}</span></span>
                  <span className="mono small">약 {fmtDist(f.d)}</span>
                </button>
              );
            }) : <p className="small muted">{shelterError || (pos ? (base ? '3km 안 대피 후보 없음 · 112 신고와 보호자 연락 우선' : '가까운 대피 후보 찾는 중') : '위치 확인 후 가까운 편의점·지구대·비상벨 표시')}</p>}
            {sel && (
              <div className="sos-route" role="status">
                {route && route.status === 'loading' && <p className="small"><span className="spinner sm" aria-hidden="true" /> {selText.name}까지 도보 경로 찾는 중…</p>}
                {routeOk && (reached
                  ? <p className="small st-ok"><b>{selText.name} 도착</b> · 안으로 들어가 도움 요청</p>
                  : <p className="small"><b>{selText.name}</b>까지 남은 거리 <b>{fmtDist(remain)}</b> · 약 {fmtMin(remain)}
                    {route.engine === 'straight' && <span className="muted"> (경로 서버 연결 실패, 직선 표시)</span>}</p>)}
                {routeOk && off && !reached && (
                  <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
                    <span className="small st-err">경로 이탈</span>
                    <button className="btn btn-line btn-sm" onClick={repick}>지금 위치에서 다시 찾기</button>
                  </div>
                )}
                {pos && (
                  <a className="btn btn-light btn-sm" href={kakaoWalkUrl(pos, sel, selText.name)} target="_blank" rel="noopener noreferrer"
                    onClick={() => app.pushLog('EXT', '카카오맵 길찾기 링크', 200, selText.name + '까지 도보')}>
                    <Icon name="map" size={16} />카카오맵 길찾기
                  </a>
                )}
                <p className="small muted">돌아와도 SOS는 계속 실행 중</p>
              </div>
            )}
          </section>
          <section className="sos-card alarm" aria-label="경보음">
            <div className={'bars' + (s.alarm ? '' : ' off')} aria-hidden="true"><span /><span /><span /><span /></div>
            <div className="grow"><b>{s.alarm ? '경보음 재생 중' : '경보음 꺼짐'}</b><small>무음·진동 모드에서도 울림. 앱 패키징 후 네이티브 기능으로 구현 예정</small></div>
            <button className="btn btn-line btn-sm" onClick={() => app.setSos(x => ({ ...x, alarm: !x.alarm }))}>{s.alarm ? '경보음 끄기' : '경보음 켜기'}</button>
          </section>
          <section className="sos-card" aria-label="내 위치">
            <h3>SOS 실행 위치</h3>
            {s.pos ? (
              <>
                <p className="mono">위도 {s.pos.lat.toFixed(6)} · 경도 {s.pos.lng.toFixed(6)}</p>
                <p className="small muted">{s.stale ? '마지막 확인 위치 ' + fmtClock(s.at, true) + ' (GPS 신호 끊김)' : fmtClock(s.at, true) + ' 확인'}
                  {gpsLive ? ' · 지도에는 현재 위치 실시간 표시' : ''}</p>
              </>
            ) : (
              <>
                <p className="small st-err">위치 미확인 · 현재 장소를 직접 입력</p>
                <Field id="sos-place" label="지금 있는 장소" value={place} placeholder="예: 반월당역 2번 출구 앞" maxLength={100}
                  onChange={v => { setPlace(v); setReport(buildReport(name, null, null, false, v)); }} />
              </>
            )}
          </section>
          {!shareTop && shareCard}
          <section className="sos-card" aria-label="112 신고 문안">
            <h3>112 신고 문안</h3>
            <label htmlFor="sos-report" className="sr-only">112 신고 문안</label>
            <textarea id="sos-report" className="input msg" rows={6} value={report} onChange={e => setReport(e.target.value)} />
            <div className="btn-row">
              <CopyButton text={report} label="문안 복사" />
              {smsOk && <button className="btn btn-secondary btn-sm" onClick={openReportSms}><Icon name="message" size={16} />문자 앱 열기</button>}
            </div>
            {!smsOk && <p className="small st-err">문자 앱을 열 수 없음 · 문안 복사 후 112에 직접 문자 전송</p>}
            {smsOk && testBuild && <p className="small muted">{SOS_SMS_TO ? '시험·시연 빌드 · 문자 수신 번호를 112 대신 시험용 번호로 채움' : '시험·시연 빌드 · 문자 수신 번호를 비워 둠 (112 아님)'}</p>}
            <p className="small muted">‘상황’은 비워도 됨. 실제 발송 여부는 앱이 알 수 없음</p>
          </section>
        </DragSheet>
      </div>
      <footer className="sos-foot">
        {s.endFailed && <p className="small st-err" role="alert">SOS 종료 실패. 다시 시도</p>}
        {confirmEnd ? (
          <>
            <p className="small">SOS 종료? 보호자 긴급 공유도 끝남</p>
            <div className="btn-row">
              <button className="btn btn-line" disabled={s.ending} onClick={() => setConfirmEnd(false)}>취소</button>
              <button className="btn btn-light" disabled={s.ending} onClick={() => app.endSos().catch(() => {})}>{s.ending ? '종료하는 중…' : '종료'}</button>
            </div>
          </>
        ) : <button className="btn btn-light" onClick={() => setConfirmEnd(true)}>상황 종료</button>}
      </footer>
    </div>
  );
}
