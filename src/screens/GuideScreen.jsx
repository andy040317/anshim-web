// 안내 중 (FR-07·08): 회전 안내, 남은 거리, 이탈 알림·재탐색, 위치공유 상태, SOS
// 위치는 두 가지 방식 (App.jsx)
//   실제 위치(gps): 폰의 실시간 위치(watchPosition)를 경로 위에 맞춰서 진행
//   시연 자동 이동(sim): 위치가 경로를 따라 자동으로 움직임 (PC 발표용)
// 지도 아래 안내 (src/lib/guideInfo.js)
//   - 앞쪽 도움 장소 한 줄: 비상벨·편의점·지구대/파출소·119 중 경로를 따라 가장 가까운 곳. 누르면 종류별 목록(+CCTV)과 지도 번호 표시
//   - 어두운 길 미리 알림: 어두운 시간(18~06시)에 보안등·CCTV·비상벨 없는 골목이 DARK_ALERT_AHEAD_M 앞에 있으면 알림
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext';
import Icon from '../components/Icon';
import KakaoMap from '../components/KakaoMap';
import { TopBar } from '../components/ui';
import { pointAlong, fmtDist, fmtMin, fmtClock } from '../lib/geo';
import { nextManeuver } from '../lib/router';
import { placesAlong, aheadList, darkRunsAlong } from '../lib/guideInfo';
import { COLORS, SOS_CANCEL_SEC, WALK_MPS, DARK_ALERT_AHEAD_M } from '../config';

export default function GuideScreen() {
  const app = useApp();
  const g = app.guide;
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false); // 앞쪽 시설 목록 펼침
  const view = useMemo(() => (g ? { type: 'fit', pts: g.route.pts.filter((_, i) => i % 3 === 0).concat([g.route.pts[g.route.pts.length - 1]]), pad: { top: 240, bottom: 250, left: 40, right: 40 }, key: 'guide-' + g.key } : null), [g && g.key]);
  // 경로를 따라 지나는 시설: 경로가 바뀔 때(재탐색 포함)와 시설 데이터를 다 불러왔을 때만 다시 계산
  const places = useMemo(() => (g ? placesAlong(g.route.pts) : []), [g && g.key, app.facVersion]);
  // 어두운 길 구간: 위험도 파일을 읽어야 해서 비동기로 계산 (경로가 바뀔 때마다, 그때의 앱 시각 기준)
  const [dark, setDark] = useState({ key: null, runs: [] });
  useEffect(() => {
    if (!g) return;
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
  const turnText = turn.kind === 'arrive' ? fmtDist(turn.meters) + ' 앞 목적지' : fmtDist(turn.meters) + ' 앞 ' + turn.text;
  const turnIcon = g.deviated ? 'alert' : turn.kind === 'arrive' ? 'flag' : turn.kind;

  // 실제 위치 모드: 위치 수신 상태 (15초 넘게 새 위치가 없으면 '신호 약함')
  const gps = g.mode === 'gps';
  const gi = app.gpsInfo;
  const waiting = gps && !gi.lastFixAt && !gi.error;
  const weak = gps && !!gi.lastFixAt && Date.now() - gi.lastFixAt > 15000;
  const userStale = gps ? weak || !!gi.error : app.demo.gpsLost;

  return (
    <div className="screen">
      <div className="map-area">
        {/* layers: 메인 화면 시트에서 켜 둔 시설 종류를 그대로 따라감 (기본 6종 전부) */}
        <KakaoMap view={view} routes={routes} user={pos} userStale={userStale} dest={g.dest} marks={marks}
          layers={app.layers} facVersion={app.facVersion} follow mapType={app.mapType} label="안내 중인 경로 지도" />
        <div className="float-top">
          <section className="turn-card card" aria-live="polite">
            <div className="turn-top">
              <span className="turn-ic"><Icon name={turnIcon} size={28} /></span>
              <div className="turn-text">
                <b>{g.deviated ? '경로를 벗어났어요' : turnText}</b>
                <span>{g.routeName}로 안내 중 · {g.dest.name}</span>
              </div>
            </div>
            <div className="turn-stats">
              <div><span>남은 거리</span><b>{fmtDist(remain)}</b></div>
              <div><span>남은 시간</span><b>{fmtMin(remain)}</b></div>
              <div><span>도착 예정</span><b>{fmtClock(app.clock() + (remain / WALK_MPS) * 1000)}</b></div>
            </div>
            {g.route.engine === 'straight' && <p className="small muted" style={{ marginTop: 8 }}>경로 서버 없이 목적지 방향(직선)으로 안내하고 있어요.</p>}
            <div className="guide-mode">
              {gps
                ? <span className="chip chip-good"><Icon name="pin" size={12} />실제 위치로 안내{gi.acc ? ' · 오차 약 ' + gi.acc + 'm' : ''}</span>
                : <span className="chip chip-muted"><Icon name="map" size={12} />시연 자동 이동</span>}
            </div>
          </section>
          {gps && gi.error && (
            <div className="banner banner-amber" role="alert">
              <Icon name="signal" size={22} />
              <div className="grow"><b>실제 위치를 받지 못하고 있어요</b><small>{gi.error}</small></div>
              <button className="btn btn-amber btn-sm" onClick={() => app.setGuideMode('sim')}>시연 이동</button>
            </div>
          )}
          {waiting && (
            <div className="banner banner-amber" role="status">
              <Icon name="signal" size={22} />
              <div className="grow"><b>실제 위치를 받는 중이에요</b><small>처음 위치를 잡는 데 몇 초 걸릴 수 있어요.</small></div>
            </div>
          )}
          {weak && !gi.error && (
            <div className="banner banner-amber" role="status">
              <Icon name="signal" size={22} />
              <div className="grow"><b>위치 신호가 약해요</b><small>마지막 위치({fmtClock(gi.lastFixAt, true)} 확인)를 표시하고 있어요.</small></div>
            </div>
          )}
          {!gps && app.demo.gpsLost && (
            <div className="banner banner-amber" role="status">
              <Icon name="signal" size={22} />
              <div className="grow"><b>GPS 신호를 받지 못하고 있어요</b><small>마지막 위치({fmtClock(app.demo.gpsLostAt || app.clock(), true)} 확인)를 표시하고 있어요.</small></div>
            </div>
          )}
          {g.deviated && (
            <div className="banner banner-amber" role="alert">
              <Icon name="alert" size={22} />
              <div className="grow"><b>경로에서 30m 이상 벗어났어요</b><small>알림을 못 쓰는 기기에서는 화면 안에서 알려요.</small></div>
              <button className="btn btn-amber btn-sm" disabled={busy} onClick={doReroute}>{busy ? '찾는 중…' : '재탐색'}</button>
            </div>
          )}
        </div>
        <div className="map-bottom">
          {/* 화면 낭독기용: 거리 숫자가 바뀔 때마다 읽지 않도록, 어두운 길에 들어가고 나올 때만 바뀌는 문장 */}
          <span className="sr-only" aria-live="polite">{darkNow ? '어두운 길을 지나는 중이에요' : darkNext ? '앞에 어두운 길이 있어요' : ''}</span>
          {(top || darkNow || darkNext) && (
            <div className="guide-chips">
              {/* 순서: 어두운 길 알림 → (펼친 목록) → 도움 장소 버튼. 목록이 자기 버튼 바로 위에 붙게 */}
              {(darkNow || darkNext) && (
                <span className="next-fac dark-alert">
                  <Icon name="moon" size={13} />
                  {darkNow ? '어두운 길 지나는 중 · ' + fmtDist(darkNow.to - g.d) + ' 남음'
                    : fmtDist(darkNext.from - g.d) + ' 앞 어두운 길 (약 ' + fmtDist(darkNext.to - darkNext.from) + ')'}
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
              <div className="share-row">
                <span className={'share-ic' + (s.type === 'sos' ? ' sos' : '')}><Icon name="users" size={18} /></span>
                <div className="grow"><b>{names || '보호자'}에게 {s.type === 'sos' ? '긴급 ' : ''}위치 공유 중</b><small>{s.expiresAt ? '도착하면 자동 종료 · 링크 만료 ' + fmtClock(s.expiresAt) : '상황을 종료할 때까지 공유'}</small></div>
                <button className="btn btn-ghost btn-sm" onClick={() => app.endShare('user')}>공유 종료</button>
              </div>
            ) : (
              <button className="share-row" onClick={() => app.setSheet('share')}>
                <span className="share-ic"><Icon name="link" size={18} /></span>
                <div className="grow"><b>보호자에게 위치 공유하기</b><small>{app.share ? (app.share.status === 'expired' ? '이전 링크는 만료되었어요' : '이전 공유는 종료되었어요') : '링크를 만들어 문자로 보낼 수 있어요'}</small></div>
                <Icon name="plus" size={18} />
              </button>
            )}
            <div className="guide-actions">
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={app.endGuide}>안내 종료</button>
              <button className="btn btn-sos" aria-label="SOS 긴급 도움 요청" onClick={app.startSos}><b>SOS</b><small>{SOS_CANCEL_SEC}초 안에 취소할 수 있어요</small></button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
