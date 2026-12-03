// 안내 중 (FR-07·08): 회전 안내, 남은 거리, 이탈 알림·재탐색, 위치공유 상태, SOS. 화면 문구는 구현설계서 7.5.9·7.5.11
// 위치는 두 가지 방식 (App.jsx)
//   실제 위치(gps): 폰의 실시간 위치(watchPosition)를 경로 위에 맞춰서 진행
//   시연 자동 이동(sim): 위치가 경로를 따라 자동으로 움직임 (PC 발표용)
// 지도 아래 안내 (src/lib/guideInfo.js)
//   - 앞쪽 도움 장소 한 줄: 비상벨·편의점·지구대/파출소·119 중 경로를 따라 가장 가까운 곳. 누르면 종류별 목록(+CCTV)과 지도 번호 표시
//   - 어두운 길 미리 알림: 어두운 시간(18~06시)에 보안등·CCTV·비상벨 없는 골목이 DARK_ALERT_AHEAD_M 앞에 있으면 알림
// 지도를 넓게 보이게 (UI 개선 9번)
//   - 위 안내 카드: 회전 안내 + 한 줄 요약(경로 · 남은 거리 · 남은 시간 · 도착 시각). 위치 오차는 클 때만 표시
//   - 아래: 위치공유 상태 한 줄(누르면 링크·공유 중지 창) + 안내 종료·SOS 버튼
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext';
import Icon from '../components/Icon';
import KakaoMap from '../components/KakaoMap';
import { TopBar, RecenterButton, Sheet } from '../components/ui';
import { pointAlong, fmtDist, fmtMin, fmtClock } from '../lib/geo';
import { nextManeuver } from '../lib/router';
import { placesAlong, aheadList, darkRunsAlong } from '../lib/guideInfo';
import { COLORS, SOS_CANCEL_SEC, WALK_MPS, DARK_ALERT_AHEAD_M, DARK_ALERT_MIN_M, GPS_STALE_MS, SHARE_EXPIRE_MIN } from '../config';

const ACC_SHOW_M = 30; // 실제 위치 모드에서 GPS 오차가 이보다 크면 안내 카드에 '위치 오차 약 Nm' 표시 (작으면 숨김)

export default function GuideScreen() {
  const app = useApp();
  const g = app.guide;
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false); // 앞쪽 시설 목록 펼침
  const [confirm, setConfirm] = useState(null); // 확인 창: 'end'(안내 종료) / 'stop'(공유 중지)
  const [shareOpen, setShareOpen] = useState(false); // 위치공유 창 (아래 한 줄을 누르면 열림: 링크·공유 중지)
  // 손으로 지도를 옮기면 내 위치 따라가기를 멈추고 "현재 위치로" 버튼을 띄움 (누르면 다시 따라감)
  const [paused, setPaused] = useState(false);
  const view = useMemo(() => (g ? { type: 'fit', pts: g.route.pts.filter((_, i) => i % 3 === 0).concat([g.route.pts[g.route.pts.length - 1]]), pad: { top: 140, bottom: 200, left: 40, right: 40 }, key: 'guide-' + g.key } : null), [g && g.key]);
  // 경로를 따라 지나는 시설: 경로가 바뀔 때(재탐색 포함)와 시설 데이터가 늘었을 때만 다시 계산
  const places = useMemo(() => (g ? placesAlong(g.route.pts) : []), [g && g.key, app.facVersion]);
  // 진짜 서버 모드: 경로 주변 시설을 아직 안 받았으면 서버에서 받음 (받으면 facVersion 이 바뀌어 위 목록이 다시 계산됨)
  useEffect(() => {
    if (!g) return;
    const lats = g.route.pts.map(p => p.lat), lngs = g.route.pts.map(p => p.lng);
    const m = 0.001; // 경로에서 약 100m 바깥까지
    app.ensureFacilities({ lat: Math.min(...lats) - m, lng: Math.min(...lngs) - m }, { lat: Math.max(...lats) + m, lng: Math.max(...lngs) + m });
  }, [g && g.key]);
  // 어두운 길 구간: 서버가 준 경로면 응답의 어두운 길 구간(darkSegments)을 그대로, 아니면 위험도 파일을 읽어 계산
  const [dark, setDark] = useState({ key: null, runs: [] });
  useEffect(() => {
    if (!g) return;
    if (g.route.darkRuns) { setDark({ key: g.key, runs: g.route.darkRuns.filter(r => r.to - r.from >= DARK_ALERT_MIN_M) }); return; }
    let alive = true; // 계산 중에 경로가 바뀌면 이전 결과는 버림
    darkRunsAlong(g.route.pts, new Date(app.clock()).getHours()).then(runs => { if (alive) setDark({ key: g.key, runs }); });
    return () => { alive = false; };
  }, [g && g.key]);

  if (!g) return (
    <div className="screen">
      <TopBar title="안내" onBack={() => app.go('main')} />
      <div className="state-msg"><b>진행 중인 안내가 없어요</b><button className="btn btn-primary btn-sm" onClick={() => app.go('main')}>지도로 가기</button></div>
    </div>
  );

  const pts = g.route.pts;
  const p = pointAlong(pts, g.d);
  const onRoute = { lat: p.lat, lng: p.lng };
  const pos = g.deviated ? g.devPos : onRoute;
  const remain = Math.max(0, g.total - g.d);
  const turn = nextManeuver(g.route, g.d, g.total);
  // 남은 길만 그림 (지나온 길은 지움: 갈 방향이 한눈에 보이게)
  const ahead = [onRoute, ...pts.slice(p.seg + 1)];
  const routes = [{ pts: ahead, color: COLORS.safe, width: 6 }];
  if (g.deviated) routes.push({ pts: [pos, onRoute], color: COLORS.deviate, dotted: true, width: 5 });
  const s = app.share && app.share.status === 'active' ? app.share : null;
  const names = s ? app.guardians.filter(x => s.guardianIds.includes(x.id)).map(x => x.name).join(', ') : '';
  // 경로를 벗어나 있으면 '앞쪽' 정보가 맞지 않으니 숨김
  const list = g.deviated ? [] : aheadList(places, g.d); // [0] = 한 줄로 보여 줄 곳
  const top = list[0];
  const runs = !g.deviated && dark.key === g.key ? dark.runs : [];
  const darkNow = runs.find(r => r.from <= g.d && g.d < r.to);                                       // 지나는 중
  const darkNext = !darkNow && runs.find(r => r.from > g.d && r.from - g.d <= DARK_ALERT_AHEAD_M);   // 곧 들어감
  // 목록을 펼치면 지도에 같은 번호로 위치 표시
  const marks = open ? list.map((x, i) => ({ lat: x.lat, lng: x.lng, label: String(i + 1), kind: x.type, title: x.label })) : undefined;
  const doReroute = () => { setBusy(true); app.reroute().catch(e => app.showToast(e.message)).finally(() => setBusy(false)); };
  // 위치공유 한 줄 문구
  const shareText = x => (x.sendFailed ? '위치를 보내지 못해 다시 시도하는 중이에요'
    : x.type === 'sos' ? '보호자 ' + x.guardianIds.length + '명에게 긴급 공유 중'
    : '보호자 ' + x.guardianIds.length + '명에게 공유 중 · ' + Math.max(0, Math.ceil((x.expiresAt - app.clock()) / 60000)) + '분 남음');
  const turnText = turn.kind === 'arrive' ? fmtDist(turn.meters) + ' 앞 목적지' : fmtDist(turn.meters) + ' 앞 ' + turn.text;
  const turnIcon = g.deviated ? 'alert' : turn.kind === 'arrive' ? 'flag' : turn.kind;

  // 실제 위치 모드: 위치 수신 상태 (15초 넘게 새 위치가 없으면 '신호 약함')
  const gps = g.mode === 'gps';
  const gi = app.gpsInfo;
  const waiting = gps && !gi.lastFixAt && !gi.error;
  const weak = gps && !!gi.lastFixAt && Date.now() - gi.lastFixAt > GPS_STALE_MS;
  const userStale = gps ? weak || !!gi.error : app.demo.gpsLost;

  return (
    <div className="screen">
      <div className="map-area">
        {/* layers: 메인 화면 시트에서 켜 둔 시설 종류를 그대로 따라감 (기본 6종 전부) */}
        <KakaoMap view={view} routes={routes} user={pos} userStale={userStale} avatar={app.me && app.me.avatar} dest={g.dest} marks={marks}
          layers={app.layers} facVersion={app.facVersion} follow={!paused} followPad={{ top: 140, bottom: 210 }} onUserMove={() => setPaused(true)}
          showHeading course={gps ? app.myPos : null} mapType={app.mapType} label="안내 중인 경로 지도" />
        <div className="float-top">
          <section className="turn-card card" aria-live="polite">
            <div className="turn-top">
              <span className="turn-ic"><Icon name={turnIcon} size={24} /></span>
              <div className="turn-text">
                <b>{g.deviated ? '경로 이탈' : turnText}</b>
                {/* 한 줄 요약: 경로 · 남은 거리 · 남은 시간 · 도착 시각 (목적지는 지도 위 빨간 핀) */}
                <span>{g.routeName} · {fmtDist(remain)} · {fmtMin(remain)} · {fmtClock(app.clock() + (remain / WALK_MPS) * 1000)} 도착</span>
              </div>
            </div>
            {g.route.engine === 'straight' && <p className="small muted" style={{ marginTop: 8 }}>경로 서버 없이 목적지 방향(직선)으로 안내하고 있어요</p>}
            {/* 안내 방식 표시: 시연 자동 이동일 때, 또는 실제 위치인데 오차가 클 때만 */}
            {(!gps || gi.acc > ACC_SHOW_M) && (
              <div className="guide-mode">
                {gps
                  ? <span className="chip chip-amber"><Icon name="pin" size={12} />위치 오차 약 {gi.acc}m</span>
                  : <span className="chip chip-muted"><Icon name="map" size={12} />시연 자동 이동</span>}
              </div>
            )}
          </section>
          {gps && gi.error && (
            <div className="banner banner-amber" role="alert">
              <Icon name="signal" size={22} />
              <div className="grow"><b>{gi.error}</b></div>
              <button className="btn btn-amber btn-sm" onClick={() => app.setGuideMode('sim')}>시연 이동</button>
            </div>
          )}
          {waiting && (
            <div className="banner banner-amber" role="status">
              <Icon name="signal" size={22} />
              <div className="grow"><b>실제 위치를 받는 중이에요</b><small>처음 위치를 잡는 데 몇 초 걸려요</small></div>
            </div>
          )}
          {weak && !gi.error && (
            <div className="banner banner-amber" role="status">
              <Icon name="signal" size={22} />
              <div className="grow"><b>GPS 신호가 없어요 · 마지막 위치 {fmtClock(gi.lastFixAt, true)}</b></div>
            </div>
          )}
          {!gps && app.demo.gpsLost && (
            <div className="banner banner-amber" role="status">
              <Icon name="signal" size={22} />
              <div className="grow"><b>GPS 신호가 없어요 · 마지막 위치 {fmtClock(app.demo.gpsLostAt || app.clock(), true)}</b></div>
            </div>
          )}
          {g.deviated && (
            <div className="banner banner-amber" role="alert">
              <Icon name="alert" size={22} />
              {/* 이탈이 확정되면 자동으로 새 경로를 찾음 (App.jsx reroute). 실패했을 때만 다시 찾기 버튼 */}
              <div className="grow"><b>경로를 벗어났어요 · {g.rerouteFailed ? '새 경로를 찾지 못했어요' : '새 경로를 찾는 중이에요'}</b><small>{g.prefer === 'safe' ? '안전 경로' : '최단 경로'} 기준으로 찾아요</small></div>
              {g.rerouteFailed && <button className="btn btn-amber btn-sm" disabled={busy || g.rerouting} onClick={doReroute}>{busy || g.rerouting ? '찾는 중…' : '다시 찾기'}</button>}
            </div>
          )}
        </div>
        <div className="map-bottom">
          {paused && <div className="map-tools"><RecenterButton onClick={() => setPaused(false)} /></div>}
          {/* 화면 낭독기용: 거리 숫자가 바뀔 때마다 읽지 않도록, 어두운 길에 들어가고 나올 때만 바뀌는 문장 */}
          <span className="sr-only" aria-live="polite">{darkNow ? '어두운 길 지나는 중' : darkNext ? '앞에 어두운 길 있음' : ''}</span>
          {(top || darkNow || darkNext) && (
            <div className="guide-chips">
              {/* 순서: 어두운 길 알림 → (펼친 목록) → 도움 장소 버튼. 목록이 자기 버튼 바로 위에 붙게 */}
              {(darkNow || darkNext) && (
                <span className="next-fac dark-alert">
                  <Icon name="moon" size={13} />
                  {darkNow ? '어두운 길을 지나는 중이에요 · 주변을 살펴 주세요'
                    : fmtDist(darkNext.from - g.d) + ' 앞 어두운 길 ' + fmtDist(darkNext.to - darkNext.from) + ' · 보안등·CCTV 없음'}
                </span>
              )}
              {open && top && (
                <ul id="ahead-list" className="ahead-list" aria-label="앞으로 지나갈 안전시설">
                  {list.map((x, i) => (
                    <li key={x.type}>
                      <span className={'ahead-num mk-bg-' + x.type}>{i + 1}</span>
                      <span className="grow"><b>{x.label}</b>{x.name && <small>{x.name}</small>}</span>
                      <span className="ahead-d">{fmtDist(x.left)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {top && (
                <button type="button" className="next-fac" aria-expanded={open ? 'true' : 'false'} aria-controls="ahead-list"
                  aria-label={'앞쪽 ' + top.label + ' 약 ' + fmtDist(top.left) + '. 누르면 앞으로 지나갈 시설 목록'} onClick={() => setOpen(o => !o)}>
                  <span className={'ldot mk-bg-' + top.type} />{top.label} 약 {fmtDist(top.left)}
                  <Icon name={open ? 'chevron-down' : 'chevron-up'} size={14} />
                </button>
              )}
            </div>
          )}
          <section className="guide-bottom" aria-label="위치공유와 긴급 버튼">
            {s ? (
              // 공유 중: 한 줄만 보이고, 누르면 위치공유 창(받는 사람·링크·공유 중지)
              <button type="button" className="share-row slim" aria-haspopup="dialog" onClick={() => { setConfirm(null); setShareOpen(true); }}>
                <span className={'share-ic' + (s.type === 'sos' ? ' sos' : '')}><Icon name="users" size={16} /></span>
                {/* 위치 전송이 실패하는 동안은 '공유 중'으로 표시하지 않음 */}
                <b className="grow">{shareText(s)}</b>
                <Icon name="chevron-up" size={18} />
              </button>
            ) : (
              // 위치를 받을 보호자(체크한 보호자)가 없으면 보호자 화면에서 고르고 → [완료]로 돌아오면 위치공유 시작 창이 열림
              <button className="share-row slim" onClick={() => (app.receivers.length ? app.setSheet('share') : app.openGuardianPick('guide'))}>
                <span className="share-ic"><Icon name="link" size={16} /></span>
                <span className="grow"><b>보호자에게 위치 공유하기</b>
                  {/* 이전 공유가 끝났을 때만 둘째 줄 */}
                  {app.share && <small>{app.share.status === 'expired' ? '공유 시간(' + SHARE_EXPIRE_MIN + '분)이 지나 위치공유가 끝났어요' : '이전 공유가 끝났어요'}</small>}</span>
                <Icon name="plus" size={18} />
              </button>
            )}
            {confirm === 'end' && (
              <div className="share-row" role="alertdialog" aria-label="안내 종료 확인">
                <div className="grow"><b>안내를 끝낼까요? 위치공유 중이면 함께 끝나요</b></div>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
                <button className="btn btn-primary btn-sm" onClick={() => { setConfirm(null); app.endGuide(); }}>종료</button>
              </div>
            )}
            <div className="guide-actions">
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setConfirm('end')}>안내 종료</button>
              <button className="btn btn-sos" aria-label="SOS 긴급 도움 요청" onClick={app.startSos}><b>SOS</b><small>{SOS_CANCEL_SEC}초 안에 취소 가능</small></button>
            </div>
          </section>
        </div>
      </div>
      {/* 위치공유 창: 받는 사람, 언제 끝나는지, 링크 다시 보기, 공유 중지(한 번 더 확인) */}
      {shareOpen && s && (
        <Sheet label="위치공유" onClose={() => { setShareOpen(false); setConfirm(null); }}>
          <h2>{shareText(s)}</h2>
          <p className="small muted">{names ? '받는 사람: ' + names + ' · ' : ''}{s.expiresAt ? '도착하면 자동으로 끝나요' : '상황을 끝낼 때까지 공유해요'}</p>
          {confirm === 'stop' ? (
            <div className="share-row" role="alertdialog" aria-label="공유 중지 확인">
              <div className="grow"><b>위치공유를 멈출까요? 보호자 링크도 바로 끊겨요</b></div>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>취소</button>
              <button className="btn btn-danger btn-sm" onClick={() => { app.endShare('user'); setConfirm(null); setShareOpen(false); app.showToast('위치공유를 끝냈어요'); }}>중지</button>
            </div>
          ) : (
            <div className="btn-row">
              {/* 링크: 보내기 전에 시트를 닫았어도 같은 링크를 다시 보고 보낼 수 있게 */}
              {s.token && <button className="btn btn-secondary" onClick={() => { setShareOpen(false); app.setSheet('share'); }}><Icon name="link" size={18} />링크 보기</button>}
              <button className="btn btn-ghost" onClick={() => setConfirm('stop')}>공유 중지</button>
            </div>
          )}
          <button className="btn btn-ghost" onClick={() => { setShareOpen(false); setConfirm(null); }}>닫기</button>
        </Sheet>
      )}
    </div>
  );
}
