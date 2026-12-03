// 경로 비교 (UIR-US-02 / FR-04·05): 최단 경로 vs 안전 경로, 위험도와 근거 표시
// 화면 구성 (네이버 구조 + 카카오 카드 + 구글·애플 말풍선)
//   - 지도를 크게: 제목 줄 없이 지도 위에 '‹ 출발 → 도착' 버튼만 띄움. 경로마다 걸리는 시간을 말풍선으로 표시 (누르면 그 경로 선택)
//   - 아래: 끌어 올리는 시트(DragSheet) 안에 옆으로 넘기는 경로 카드 (한 장씩)
//     처음에는 카드 윗부분(시간·위험도)까지만 보이고, 끌어 올리면 칩(CCTV·보안등 등)까지 보임. 끝까지 내리면 점만 남음
//     시트 윗줄의 점 = 몇 번째 카드인지. PC: 마우스로 카드 끌어서 넘기기 + ‹ › 버튼
//   - 맨 아래 고정: 위치 공유 한 줄 + "안내 시작" 버튼
// 색: 안전 경로 = 파랑, 최단 경로 = 회색
// 위험도 숫자·용어 설명·각주는 카드의 ⓘ 를 누르면 뜨는 설명 창(RiskInfoSheet)에 둠
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { TopBar, TimePill, Sheet, DragSheet } from '../components/ui';
import Icon from '../components/Icon';
import KakaoMap from '../components/KakaoMap';
import { riskLevel } from '../lib/router';
import { timeInfo } from '../lib/risk';
import { requestHeadingPermission } from '../lib/heading';
import { koError } from '../lib/errors';
import { fmtDist, walkMin, pathLength, pointAlong, projectOnPath } from '../lib/geo';
import { COLORS, DETOUR_LIMIT, RISK_GAP, DARK_RUN_MAX_M } from '../config';

// 경로가 하나만 나올 때: 카드에는 짧은 칩, 자세한 이유는 ⓘ 설명 창에 (router.js findRoutes 의 reason, 숫자는 config.js)
const SINGLE_CHIP = { noAlt: '최단 경로와 같은 길', smallDiff: '최단 경로와 같은 길', tooLong: '다른 길은 너무 멂', tooDark: '다른 길은 어두운 길이 김' };
const SINGLE_MSG = {
  noAlt: '다른 후보 경로가 없어 최단 경로만 보여줘요.',
  tooLong: '다른 경로는 최단 경로보다 ' + (1 + DETOUR_LIMIT) + '배 넘게 멀어서 뺐어요.',
  tooDark: '다른 후보는 어두운 길이 ' + DARK_RUN_MAX_M + 'm 넘게 이어져서 뺐어요.',
  smallDiff: '다른 후보와 위험도 차이가 ' + RISK_GAP + '점보다 작아 최단 경로만 보여줘요.',
};

// 경로 카드 칩 항목
//   better: 'low' = 낮을수록 좋음, 'high' = 높을수록 좋음
//   always: false 면 두 경로 모두 0일 때(min 이 있으면 min 미만일 때) 칩을 숨김
//   tone: 경로가 하나뿐일 때(비교 대상 없음) 쓰는 원래 색
const METRICS = [
  { key: 'barZoneM', better: 'low', icon: 'moon', tone: 'chip-amber',
    text: v => (v > 0 ? '심야 유흥업소 밀집 구간 ' + fmtDist(v) : '심야 유흥업소 밀집 구간 없음') },
  // 범죄 잦은 구간 = 범죄주의 등급 7 이상인 길을 지나는 길이 (ⓘ 설명 창에 용어 설명)
  { key: 'crimeHighM', better: 'low', tone: 'chip-amber', text: v => (v > 0 ? '범죄 잦은 구간 ' + fmtDist(v) : '범죄 잦은 구간 없음') },
  // 어두운 길: 보안등·CCTV·비상벨 없는 골목급 길이 가장 길게 이어지는 길이 (어두운 시간에만 값이 있음)
  { key: 'darkRunM', better: 'low', min: 100, icon: 'moon', tone: 'chip-amber',
    text: v => (v >= 100 ? '어두운 길 최대 ' + fmtDist(v) : '긴 어두운 길 없음') },
  { key: 'cameras', better: 'high', always: true, text: v => 'CCTV ' + v + '대' },
  { key: 'bell', better: 'high', text: v => '비상벨 ' + v + '개' },
  { key: 'lampPct', better: 'high', always: true, text: v => '보안등 ' + v + '%' },
  { key: 'alleyPct', better: 'low', always: true, tone: 'chip-muted', text: v => '골목길 ' + v + '%' },
];

// 다른 경로와 비교: 1 = 이 경로가 나음, -1 = 나쁨, 0 = 같음
function compare(m, r, other) {
  const d = r[m.key] - other[m.key];
  if (d === 0) return 0;
  return (m.better === 'low' ? -d : d) > 0 ? 1 : -1;
}

// 0~23시 → '오전 7시' / '오후 2시' (지도 위 시간 기준 표시)
export function hourText(h) {
  if (h < 12) return '오전 ' + (h === 0 ? 12 : h) + '시';
  return '오후 ' + (h === 12 ? 12 : h - 12) + '시';
}

// 말풍선 놓을 자리: 다른 경로와 가장 멀리 떨어진 점 (두 경로가 갈라지는 곳이 보이게). 경로가 하나면 가운데
function bubbleSpot(r, other) {
  if (!other) { const p = pointAlong(r.pts, pathLength(r.pts) / 2); return { lat: p.lat, lng: p.lng }; }
  const step = Math.max(1, Math.floor(r.pts.length / 60)); // 점이 많으면 솎아서 검사
  let best = r.pts[Math.floor(r.pts.length / 2)], bestOff = -1;
  for (let i = 0; i < r.pts.length; i += step) {
    const off = projectOnPath(other.pts, r.pts[i]).off;
    if (off > bestOff) { bestOff = off; best = r.pts[i]; }
  }
  return { lat: best.lat, lng: best.lng };
}

function RouteCard({ r, sel, base, other, single, onPick, onInfo, cardRef }) {
  const lv = riskLevel(r.risk);
  const mins = walkMin(r.len);
  const baseMin = base ? walkMin(base.len) : mins;
  const isFast = r.id !== 'safe';
  const tone = isFast ? 'chip-muted' : 'chip-accent';
  // 카드 안에 ⓘ 버튼이 있어서 카드 자체는 button 이 아닌 radio 역할의 div (button 안에 button 은 쓸 수 없음)
  const onKey = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } };
  return (
    <div ref={cardRef} className={'route-card' + (sel ? ' sel' : '')} role="radio" aria-checked={sel ? 'true' : 'false'} tabIndex={0}
      onClick={onPick} onKeyDown={onKey} style={{ '--rc': isFast ? 'var(--route-fast)' : 'var(--accent)' }}>
      <span className="rc-head">
        <span className="rc-swatch" />
        <span className="rc-name">{r.name}</span>
        {single && <span className="chip chip-muted">{single}</span>}
      </span>
      <span className="rc-main">
        <b>{mins}분</b><span>{fmtDist(r.len)}</span>
        {r.detour > 0 && <span className="tone-amber">+{fmtDist(r.detour)}{mins > baseMin ? ' · +' + (mins - baseMin) + '분' : ''}</span>}
      </span>
      {/* 안전 경로로 고른 이유 (예: 평균 위험도 3점 낮음 / 범죄 잦은 구간 1.9km 적음) */}
      {r.why && <span className="rc-why"><Icon name="shield" size={14} />{r.why}</span>}
      <span className="rc-risk">
        <span className="rc-risk-top">
          <span className="rc-risk-label">위험도
            <button type="button" className="info-btn" aria-label="위험도 설명 보기" onClick={e => { e.stopPropagation(); onInfo(); }}>
              <Icon name="info" size={15} />
            </button>
          </span>
          <b className={'tone-' + lv.tone}>{lv.label}</b>
        </span>
        <span className="bar"><span className={'bg-' + lv.tone} style={{ width: Math.max(4, r.risk) + '%' }} /></span>
      </span>
      <span className="rc-chips">
        {r.motor && <span className="chip chip-danger"><Icon name="alert" size={12} />자동차전용도로 포함</span>}
        {METRICS.map(m => {
          // 두 경로 모두 0이면 숨김 (CCTV·보안등·골목은 항상 표시)
          const shown = x => x && x[m.key] >= (m.min || 1);
          if (!m.always && !shown(r) && !shown(other)) return null;
          // 비교 대상이 있으면 ✓(더 나음, 초록) / ✕(더 나쁨, 빨강), 없으면 원래 색 (기호 뜻은 ⓘ 설명 창에)
          const c = other ? compare(m, r, other) : null;
          const cls = c === null ? (m.tone || tone) : c > 0 ? 'chip-good' : c < 0 ? 'chip-danger' : 'chip-muted';
          return (
            <span key={m.key} className={'chip ' + cls}>
              {c === 1 && <span aria-hidden="true">✓</span>}
              {c === -1 && <span aria-hidden="true">✕</span>}
              {m.icon && <Icon name={m.icon} size={12} />}
              {m.text(r[m.key])}
              {c !== null && c !== 0 && <span className="sr-only">{c > 0 ? ' (다른 경로보다 좋음)' : ' (다른 경로보다 나쁨)'}</span>}
            </span>
          );
        })}
      </span>
    </div>
  );
}

// ⓘ 위험도 설명 창: 위험도 숫자, 시간 기준, 경로가 하나뿐인 이유, 용어·기호 설명, 각주
function RiskInfoSheet({ t, onClose }) {
  const ti = timeInfo(t.hour);
  const lacking = t.routes.filter(r => r.matchedPct < 100);
  return (
    <Sheet label="위험도 설명" onClose={onClose}>
      <h2>위험도 설명</h2>
      <p className="risk-note">위험도는 두 경로를 비교한 값이에요. 실제 안전을 보장하지는 않아요.</p>
      <ul className="risk-nums">
        {t.routes.map(r => (
          <li key={r.id}><span className="rc-swatch" style={{ '--rc': r.id === 'safe' ? 'var(--accent)' : 'var(--route-fast)' }} />
            <span className="grow">{r.name}</span><b className="num">{r.risk}</b><span className="muted small">{riskLevel(r.risk).label}</span></li>
        ))}
      </ul>
      <ul className="dot-list small muted">
        <li>0~100 사이 값이고, 낮을수록 위험 요소가 적은 길이에요</li>
        <li>{hourText(t.hour)} 기준 · {ti.desc}</li>
        {t.routes[0].single && SINGLE_MSG[t.reason] && <li>{SINGLE_MSG[t.reason]}</li>}
        {lacking.map(r => <li key={r.id}>{r.name}: 위험도 자료가 없는 구간 {100 - r.matchedPct}%는 시간대 평균값으로 계산했어요</li>)}
        <li>범죄 잦은 구간: 생활안전지도 범죄주의 등급 7 이상인 길 (등급 숫자가 클수록 범죄가 잦은 곳)</li>
        <li>골목길: 큰길·중간 길이 아닌 좁은 길의 비율</li>
        {t.routes.length === 2 && <li><span className="tone-good">✓</span> 다른 경로보다 나음 · <span className="tone-danger">✕</span> 다른 경로보다 나쁨</li>}
      </ul>
      <button className="btn btn-primary" onClick={onClose}>확인</button>
    </Sheet>
  );
}

export default function RouteCompareScreen() {
  const app = useApp();
  const t = app.trip;
  const [needPerm, setNeedPerm] = useState(false);
  const [info, setInfo] = useState(false);     // ⓘ 위험도 설명 창
  const ready = !!t && t.status === 'ready';
  const stripRef = useRef(null);               // 옆으로 넘기는 카드 줄
  const cardRefs = useRef({});                 // 경로 id → 카드
  const scrollTimer = useRef(null);

  // 지도에 그릴 선: 선택한 경로를 맨 위에, 안전 경로 = 파랑, 최단 경로 = 회색
  const mapRoutes = useMemo(() => {
    if (!ready) return [];
    return [...t.routes]
      .sort((a, b) => (a.id === t.selectedId) - (b.id === t.selectedId))
      .map(r => ({ pts: r.pts, color: r.id === 'safe' ? COLORS.safe : COLORS.fast, width: r.id === t.selectedId ? 7 : 5, opacity: r.id === t.selectedId ? 1 : 0.55 }));
  }, [ready, t && t.routes, t && t.selectedId]);
  const view = useMemo(() => {
    if (!t) return null;
    const pts = ready ? t.routes.flatMap(r => [r.pts[0], ...r.pts.filter((_, i) => i % 5 === 0), r.pts[r.pts.length - 1]]) : [t.start, t.dest];
    return { type: 'fit', pts, pad: { top: 70, bottom: 250, left: 50, right: 50 }, key: 'routes-' + t.status + (ready ? t.routes.length : '') };
  }, [t && t.status, t && t.routes]);
  // 경로마다 시간 말풍선 (두 경로가 갈라지는 곳에)
  const spots = useMemo(() => {
    if (!ready) return [];
    return t.routes.map(r => bubbleSpot(r, t.routes.find(x => x.id !== r.id)));
  }, [ready, t && t.routes]);
  const bubbles = ready ? t.routes.map((r, i) => ({ ...spots[i], text: walkMin(r.len) + '분', tone: r.id === 'safe' ? 'safe' : 'fast', selected: r.id === t.selectedId })) : null;

  // 고른 경로의 카드가 보이게 카드 줄을 옮김 (말풍선을 눌러 고른 경우)
  const select = id => app.setTrip(x => ({ ...x, selectedId: id }));
  // 카드 줄을 그 경로의 카드 위치로 부드럽게 옮김
  const scrollToCard = id => {
    const strip = stripRef.current, card = cardRefs.current[id];
    if (!strip || !card) return;
    const left = card.offsetLeft - (strip.clientWidth - card.offsetWidth) / 2;
    if (Math.abs(strip.scrollLeft - left) > 4) strip.scrollTo({ left, behavior: 'smooth' });
  };
  useEffect(() => { if (ready) scrollToCard(t.selectedId); }, [ready, t && t.selectedId]);

  // 마우스로 카드 끌어서 넘기기 (폰 손가락은 브라우저가 알아서 넘김)
  //   5px 넘게 움직이면 끌기로 보고, 40px 넘게 끌었으면 옆 카드로, 아니면 제자리로 돌아감
  //   끌기가 끝난 직후의 클릭은 카드 선택으로 치지 않음 (dragged)
  const drag = useRef(null);
  const dragged = useRef(false);
  const onPointerDown = e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag.current = { x: e.clientX, left: stripRef.current.scrollLeft, moved: false, id: e.pointerId };
  };
  const onPointerMove = e => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 5) {
      d.moved = true;
      stripRef.current.classList.add('dragging');        // 끄는 동안은 칸 맞춤(스냅) 끔
      stripRef.current.setPointerCapture(d.id);           // 마우스가 카드 밖으로 나가도 계속 끌기
    }
    if (d.moved) stripRef.current.scrollLeft = d.left - dx;
  };
  const onPointerUp = e => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved) return;
    dragged.current = true;
    const dx = e.clientX - d.x;
    const idx = t.routes.findIndex(r => r.id === t.selectedId);
    const next = t.routes[Math.min(t.routes.length - 1, Math.max(0, idx + (dx < -40 ? 1 : dx > 40 ? -1 : 0)))];
    scrollToCard(next.id);
    select(next.id);
    setTimeout(() => stripRef.current && stripRef.current.classList.remove('dragging'), 400); // 다 옮겨진 뒤 스냅 다시 켬
  };
  const onClickCapture = e => { if (dragged.current) { dragged.current = false; e.stopPropagation(); e.preventDefault(); } };

  // 시트의 처음 높이: 카드의 위험도 막대까지 보이는 높이 (경로마다 '고른 이유' 줄이 있어서 가장 긴 카드 기준)
  //   카드가 아직 없을 때(찾는 중·오류)는 220px
  const [compactH, setCompactH] = useState(220);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!ready || !strip) return;
    const sheet = strip.closest('.dsheet');
    if (!sheet) return;
    const top = sheet.getBoundingClientRect().top;
    let h = 0;
    strip.querySelectorAll('.rc-risk').forEach(el => { h = Math.max(h, el.getBoundingClientRect().bottom - top); });
    if (h > 0) setCompactH(Math.round(h + 6));
  }, [ready, t && t.routes]);

  // 손으로 카드를 넘기면, 멈춘 뒤 가운데에 온 카드의 경로를 고름
  const onStripScroll = () => {
    if (drag.current) return; // 마우스로 끄는 중에는 고르지 않음
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const strip = stripRef.current;
      if (!strip || !ready) return;
      const mid = strip.scrollLeft + strip.clientWidth / 2;
      let best = null, bestD = Infinity;
      t.routes.forEach(r => {
        const c = cardRefs.current[r.id];
        if (!c) return;
        const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
        if (d < bestD) { bestD = d; best = r.id; }
      });
      if (best && best !== t.selectedId) select(best);
    }, 120);
  };

  const toSearch = () => { app.setSearchMode('dest'); app.go('search'); };
  if (!t) return (
    <div className="screen">
      <TopBar title="경로 비교" onBack={() => app.go('main')} />
      <div className="state-msg"><b>목적지를 먼저 골라 주세요</b><button className="btn btn-primary btn-sm" onClick={toSearch}>목적지 검색</button></div>
    </div>
  );

  const startName = app.startPick ? app.startPick.name : '현재 위치';
  const sel = ready ? t.routes.find(r => r.id === t.selectedId) : null;
  const base = ready ? t.routes.find(r => r.id === 'fast') : null;
  // 출발하면서 위치 공유: 이번에 공유할지는 체크로 정하고, 받는 사람은 보호자 화면에서 체크한 보호자 (app.receivers)
  //   체크 상태는 trip 에 둠 → 보호자 화면에 다녀와도 그대로 (App.jsx finishGuardianPick)
  const withShare = !!t.withShare;
  const names = app.receivers.map(g => g.name).join(', ');
  const toggleShare = on => {
    if (on && !app.receivers.length) { app.openGuardianPick('routes'); return; } // 받을 보호자가 없으면 보호자 화면에서 고르고 돌아옴
    app.setTrip(x => ({ ...x, withShare: on }));
  };
  const onStart = () => {
    if (app.consent === false) { setNeedPerm(true); return; }
    requestHeadingPermission(); // 아이폰: 안내 지도에 바라보는 방향을 표시하려면 버튼을 누른 순간 허락을 받아야 함
    app.startGuide(withShare);
  };
  const allowPerm = () => app.changeConsent(true) // 서버에도 동의 저장 (App.jsx)
    .then(() => { setNeedPerm(false); app.showToast('위치 권한을 허용했어요 · 안내를 시작할 수 있어요'); })
    .catch(e => app.showToast(e.message));
  const errTitle = { NETWORK: '서버 연결 실패', OUT_OF_AREA: '서비스 지역 밖', TOO_CLOSE: '이미 목적지 근처' }[t.error && t.error.code] || '경로를 만들지 못했어요';
  const ti = timeInfo(t.hour);
  const single = ready && t.routes[0].single && t.engine === 'osrm' ? (SINGLE_CHIP[t.reason] || SINGLE_CHIP.smallDiff) : null;

  // 시트 윗줄: 몇 번째 카드인지 점으로 표시 (누르면 그 카드로). ‹ › 버튼은 마우스를 쓰는 기기에서만 보임 (styles.css)
  //   점은 누를 때 시트가 접히거나 펼쳐지지 않게 stopPropagation (DragSheet 윗줄 누름 = 시트 한 단계 올리기)
  const idx = ready ? t.routes.findIndex(r => r.id === t.selectedId) : -1;
  const pager = ready && t.routes.length > 1 ? (
    <div className="rc-pager">
      <button type="button" className={'rc-arrow' + (idx <= 0 ? ' hide' : '')} aria-label="이전 경로" onClick={() => select(t.routes[idx - 1].id)}><Icon name="back" size={18} /></button>
      <span className="rc-dots" aria-hidden="true">
        {t.routes.map((r, i) => <span key={r.id} className={'rc-dot' + (i === idx ? ' on' : '')} onClick={e => { e.stopPropagation(); select(r.id); }} />)}
      </span>
      <button type="button" className={'rc-arrow' + (idx >= t.routes.length - 1 ? ' hide' : '')} aria-label="다음 경로" onClick={() => select(t.routes[idx + 1].id)}><Icon name="chevron-right" size={18} /></button>
    </div>
  ) : null;

  return (
    <div className="screen">
      <h1 className="sr-only">경로 비교</h1>
      <div className="map-area rc-map">
        {/* layers: 메인 화면 시트에서 켜 둔 시설 종류를 그대로 따라감 */}
        <KakaoMap view={view} routes={mapRoutes} start={t.start} dest={t.dest} layers={app.layers} facVersion={app.facVersion} mapType={app.mapType}
          bubbles={bubbles} onBubbleClick={i => select(t.routes[i].id)} label="후보 경로 지도" />
        {/* 맨 위 (제목 줄 대신 지도 위에 떠 있음): 뒤로 가기 + 출발 → 도착, 위험도를 계산한 시각 */}
        <div className="rc-float">
          <button type="button" className="rc-back" onClick={() => app.go('main')}>
            <Icon name="back" size={20} /><span className="sr-only">뒤로 가기 · </span>
            <span className="rc-trip">{startName} → {t.dest.name}</span>
          </button>
          {/* 해(낮)·달(어두운 시간) + '오후 2시 기준' */}
          <TimePill night={ti.dark} text={hourText(t.hour) + ' 기준'} />
        </div>

        <DragSheet label="경로 카드" className="rc-sheet" peek={pager} snaps={['peek', compactH, 'full']} initial={1} maxRatio={0.85}>
          {t.status === 'loading' && (
            <div className="state-msg">
              <span className="spinner" aria-hidden="true" />
              <b>경로 찾는 중</b>
            </div>
          )}
          {t.status === 'error' && (
            <div className="state-msg">
              <Icon name="alert" size={28} />
              <b>{errTitle}</b>
              <span>{koError(t.error.message)}</span>
              <div className="btn-row" style={{ width: '100%' }}>
                <button className="btn btn-primary btn-sm" onClick={() => app.requestRoutes(t.dest, { start: t.start, hour: t.hour })}>다시 시도</button>
                <button className="btn btn-ghost btn-sm" onClick={toSearch}>다른 목적지 검색</button>
              </div>
            </div>
          )}
          {ready && t.engine === 'straight' && (
            <p className="banner banner-amber rc-banner" role="status"><Icon name="alert" size={20} />
              <span className="grow"><b>경로 서버에 연결하지 못해 목적지 방향(직선)으로 안내해요</b>{t.engineError && <small>{koError(t.engineError)}</small>}</span></p>
          )}
          {/* 옆으로 넘기는 경로 카드 (한 장씩) */}
          {ready && (
            <div className={'rc-strip' + (t.routes.length === 1 ? ' one' : '')} ref={stripRef} onScroll={onStripScroll} role="radiogroup" aria-label="경로 선택"
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
              onClickCapture={onClickCapture} onDragStart={e => e.preventDefault()}>
              {t.routes.map(r => (
                <RouteCard key={r.id} r={r} sel={r.id === t.selectedId} base={base} single={single}
                  other={t.routes.length === 2 ? t.routes.find(x => x.id !== r.id) : null}
                  cardRef={el => { cardRefs.current[r.id] = el; }}
                  onPick={() => select(r.id)} onInfo={() => setInfo(true)} />
              ))}
            </div>
          )}
        </DragSheet>
      </div>

      {/* 맨 아래 고정: 위치 공유 한 줄 + 안내 시작
          경로를 찾는 동안에도 미리 보여 둠 → 경로가 나왔을 때 지도 칸 높이가 바뀌지 않아서, 맞춰 둔 지도 범위가 밀리지 않음 */}
      {t.status !== 'error' && (
        <div className="route-foot">
          <div className="share-line">
            <label className="check" htmlFor="with-share">
              <input id="with-share" type="checkbox" checked={withShare} onChange={e => toggleShare(e.target.checked)} />
              <span>출발하면서 위치 공유</span>
            </label>
            {/* 받는 사람(보호자 화면에서 체크한 보호자). 누르면 보호자 화면에서 바꾸고 돌아옴 */}
            <button type="button" className="share-who" aria-label={'받는 사람: ' + (names || '없음') + ' · 보호자 화면에서 변경'} onClick={() => app.openGuardianPick('routes')}>
              <span>{names || '받는 사람 고르기'}</span><Icon name="chevron-right" size={16} />
            </button>
          </div>
          {/* 위치공유를 켰는데 위치 동의를 안 했으면 구현설계서 7.5.8 문구 + '내 정보로' */}
          {needPerm && (
            <div className="banner banner-amber" role="alert">
              <Icon name="lock" size={22} />
              {withShare
                ? <div className="grow"><b>위치 수집 동의가 필요해요. 내 정보에서 바꿀 수 있어요</b></div>
                : <div className="grow"><b>안내하려면 위치 권한이 필요해요</b><small>권한 없이는 경로만 볼 수 있어요</small></div>}
              {withShare && <button className="btn btn-ghost btn-sm" onClick={() => app.go('myinfo')}>내 정보로</button>}
              <button className="btn btn-amber btn-sm" onClick={allowPerm}>권한 허용</button>
            </div>
          )}
          <button className="btn btn-primary" disabled={!ready} onClick={onStart}>{!ready ? '경로 찾는 중…' : sel ? sel.name + '로 안내 시작' : '안내 시작'}</button>
        </div>
      )}
      {info && ready && <RiskInfoSheet t={t} onClose={() => setInfo(false)} />}
    </div>
  );
}
