// 카카오맵 부품
// 사용 예:
//   <KakaoMap view={{ type: 'center', p: {lat, lng}, level: 4, key: 1 }}
//             user={내위치} start={출발} dest={도착} pick={지도에서 고른 위치} routes={[{ pts, color, dotted, width, opacity }]}
//             layers={{ cctv: true, bell: true, lamp: true, fire: true, police: true, store: true }} facVersion={app.facVersion}
//             marks={[{ lat, lng, label: '1', kind: 'store', selected }]} onMarkClick={i => ...}
//             bubbles={[{ lat, lng, text: '12분', tone: 'safe' | 'fast', selected }]} onBubbleClick={i => ...}
//             saved={[{ id, kind: 'home' | 'fav', name, lat, lng }]} onSavedClick={place => ...}   (집 = 보라 + 집 모양, 즐겨찾기 = 분홍 + 별)
//             onMapClick={p => ...} follow onUserMove={() => ...} showHeading course={{ heading, speed }} mapType="roadmap" avatar={사진 data URL} />
// follow: 내 위치(user)가 화면 가장자리로 가면 따라감. 손으로 지도를 끌면 onUserMove 를 부름
//   followPad={{ top, bottom }}: 위·아래 카드나 시트에 가려지는 높이(px). 따라갈 때 가려지지 않는 부분의 가운데에 내 위치를 둠
//   → 화면에서 follow 를 끄고 "현재 위치로" 버튼을 띄움. 다시 follow 를 켜면 바로 내 위치로 이동
// showHeading: 내 위치 점에 바라보는 방향을 파란 빛으로 표시 (src/lib/heading.js, 나침반이 없는 PC 는 점만)
//   course: GPS 진행 방향 {heading(도), speed(m/s)}. 걷는 중이면 나침반 대신 이 방향을 씀
// mapType: 'roadmap'(일반 지도, 기본값) 또는 'hybrid'(위성 사진 + 도로·건물 이름)
// view.key 가 바뀔 때만 지도를 그 위치로 옮김 (사용자가 끌어서 움직인 지도를 함부로 되돌리지 않기 위해)
//   view.type: 'center'(한 점 중심) / 'fit'(여러 점이 다 보이게) / 'reveal'(그 점이 가려져 있을 때만 옮김, pad = 가려진 위·아래 높이)
// 지도 표시 색·모양: 고른 위치 = 빨간 깃발, 목적지 = 빨간 핀, 출발지 = 파란 동그라미
//   내 위치 = 파란 테두리 동그라미 + 아래 꼬리(꼬리 끝이 그 위치). 동그라미 안은 avatar(프로필 사진), 없으면 기본 사람 그림
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { loadKakaoMap } from '../lib/loadKakaoMap';
import { inBounds, FAC_NAME } from '../lib/facilities';
import { DAEGU_CENTER, COLORS, FAC_SHOW_LEVEL, DAEGU_MASK } from '../config';
import { iconSvg } from './Icon';
import { subscribeHeading } from '../lib/heading';

const FAC_ICON = { cctv: 'cctv', bell: 'bell', fire: 'fire', police: 'shield', store: 'store' };
const PIN_RED = '#E5383B'; // 고른 위치(깃발)·목적지(핀) 색
const COURSE_MIN_MPS = 0.7; // 이보다 빠르게 움직이면(걷는 중) 나침반 대신 GPS 진행 방향을 씀

// 지도 위에 올릴 HTML 요소 만들기
function el(className, html) {
  const d = document.createElement('div');
  d.className = className;
  if (html) d.innerHTML = html;
  return d;
}

// 빨간 깃발 (지도를 눌러 고른 위치, 아직 출발지·목적지로 정하지 않은 곳). 깃대 아래 끝이 그 위치
const FLAG_SVG = '<svg width="30" height="38" viewBox="0 0 30 38" aria-hidden="true">'
  + '<ellipse cx="6" cy="35.5" rx="5" ry="2" fill="rgba(0,0,0,.28)"/>'
  + '<path d="M6 35V4" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>'
  + '<path d="M6 35V4" stroke="#3B1416" stroke-width="2.2" stroke-linecap="round"/>'
  + '<path d="M7 4h18l-5 7 5 7H7z" fill="' + PIN_RED + '" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/></svg>';
// 빨간 핀 (목적지). 핀 아래 뾰족한 끝이 그 위치
const DEST_SVG = '<svg width="32" height="42" viewBox="-2 -2 34 44" aria-hidden="true">'
  + '<path d="M15 0C6.7 0 0 6.6 0 14.8 0 25.6 15 40 15 40S30 25.6 30 14.8C30 6.6 23.3 0 15 0z" fill="' + PIN_RED + '" stroke="#FFFFFF" stroke-width="2.5"/>'
  + '<circle cx="15" cy="14.5" r="5.5" fill="#FFFFFF"/></svg>';

// 내 위치 핀 동그라미 안의 기본 그림 (프로필 사진이 없을 때): 사람 머리·어깨. 색은 styles.css .person-fg (파랑 400)
const PERSON_SVG = '<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true">'
  + '<circle class="person-fg" cx="20" cy="15.5" r="7.5"/><path class="person-fg" d="M5 40c0-9 6.7-14.5 15-14.5S35 31 35 40z"/></svg>';
// 내 위치 핀: 방향 빛(beam)·퍼지는 원(halo)은 꼬리 끝(실제 위치)에, 그 위에 동그라미(head) + 꼬리(tail)
function makeUserPin() {
  return el('pin-user', '<span class="pin-beam"></span><span class="pin-halo"></span><span class="pin-head"></span><span class="pin-tail"></span>');
}
// 동그라미 안을 사진(있으면) 또는 기본 그림으로 채움. 같은 사진이면 다시 그리지 않음
function setPinPhoto(node, avatar) {
  const key = avatar || 'none';
  if (node.dataset.av === key) return;
  node.dataset.av = key;
  const head = node.querySelector('.pin-head');
  head.textContent = '';
  if (avatar) {
    const img = document.createElement('img'); // 사진 주소를 HTML 문자열에 끼우지 않고 src 로 넣음
    img.src = avatar;
    img.alt = '';
    head.appendChild(img);
  } else head.innerHTML = PERSON_SVG;
}

// 대구 바깥선 데이터 (한 번만 받아 두고 모든 지도가 같이 씀)
let outlinePromise = null;
function loadOutline() {
  if (!outlinePromise) {
    outlinePromise = fetch('/data/daegu_outline.json')
      .then(r => (r.ok ? r.json() : []))
      .catch(() => []); // 못 받아도 지도는 그대로 (경계선만 안 보임)
  }
  return outlinePromise;
}
// 도형 꼭짓점의 도는 방향 (넓이 부호): 양수 = 반시계, 음수 = 시계
const ringSign = ring => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i][1] * ring[i + 1][0] - ring[i + 1][1] * ring[i][0];
  return Math.sign(s);
};

export default function KakaoMap({ view, user, userStale, start, dest, pick, routes = [], layers, facVersion, marks, onMarkClick, onMapClick, follow,
  followPad, onUserMove, showHeading, course, bubbles, onBubbleClick, saved, onSavedClick, label, mapType = 'roadmap', avatar }) {
  const markClickRef = useRef(onMarkClick);
  markClickRef.current = onMarkClick;
  const userMoveRef = useRef(onUserMove);
  userMoveRef.current = onUserMove;
  const boxRef = useRef(null);     // 지도가 그려질 div
  const mapRef = useRef(null);     // kakao.maps.Map
  const kakaoRef = useRef(null);
  const lines = useRef([]);        // 경로 선들
  const pins = useRef({});         // 내 위치·출발·도착 표시
  const facOverlays = useRef([]);  // 안전시설 표시
  const clickRef = useRef(onMapClick);
  clickRef.current = onMapClick;   // 항상 최신 함수를 쓰도록
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0); // '다시 시도'를 누를 때마다 +1 → 지도를 다시 불러옴
  const [idle, setIdle] = useState(0); // 지도 이동이 끝날 때마다 +1 → 시설 다시 그림
  const app = useApp();

  // 1) 지도 만들기 (처음 한 번)
  useEffect(() => {
    let alive = true;
    loadKakaoMap()
      .then(kakao => {
        if (!alive || !boxRef.current) return;
        kakaoRef.current = kakao;
        const map = new kakao.maps.Map(boxRef.current, { center: new kakao.maps.LatLng(DAEGU_CENTER.lat, DAEGU_CENTER.lng), level: 5 });
        mapRef.current = map;
        kakao.maps.event.addListener(map, 'click', e => {
          if (clickRef.current) clickRef.current({ lat: e.latLng.getLat(), lng: e.latLng.getLng() });
        });
        kakao.maps.event.addListener(map, 'idle', () => setIdle(n => n + 1));
        // 손으로 지도를 끌기 시작함 (코드로 옮길 때는 생기지 않는 이벤트) → 따라가기를 멈추라고 화면에 알림
        kakao.maps.event.addListener(map, 'dragstart', () => { if (userMoveRef.current) userMoveRef.current(); });
        setReady(true);
      })
      .catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [attempt]);

  // 화면 크기가 바뀌면 지도에 알려줌 (안 하면 지도 일부가 회색으로 남음)
  useEffect(() => {
    if (!ready || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mapRef.current && mapRef.current.relayout());
    ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, [ready]);

  // 지도 종류 바꾸기: 일반 지도 ↔ 위성(HYBRID)
  // HYBRID = 위성 사진 위에 도로·건물 이름을 같이 보여주는 카카오맵 기본 지도 종류 (추가 키 필요 없음)
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current;
    mapRef.current.setMapTypeId(mapType === 'hybrid' ? kakao.maps.MapTypeId.HYBRID : kakao.maps.MapTypeId.ROADMAP);
  }, [ready, mapType]);

  // 대구 경계선: 대구 밖을 회색 반투명으로 덮고, 경계에 회색 테두리
  //   큰 사각형(한반도 남부를 덮는 크기)에 대구 모양 구멍을 뚫은 다각형 하나로 그림
  //   구멍은 바깥 사각형과 꼭짓점 도는 방향이 반대여야 뚫려서, 방향이 같으면 뒤집음
  useEffect(() => {
    if (!ready) return;
    let alive = true, poly = null;
    loadOutline().then(rings => {
      if (!alive || !rings.length) return;
      const kakao = kakaoRef.current;
      const outer = [[32.5, 123.5], [32.5, 132.5], [39.5, 132.5], [39.5, 123.5], [32.5, 123.5]];
      const holes = rings.map(r => (ringSign(r) === ringSign(outer) ? [...r].reverse() : r));
      const path = [outer, ...holes].map(r => r.map(([lat, lng]) => new kakao.maps.LatLng(lat, lng)));
      poly = new kakao.maps.Polygon({
        map: mapRef.current, path, zIndex: 0,
        strokeWeight: DAEGU_MASK.lineWeight, strokeColor: DAEGU_MASK.line, strokeOpacity: 1, strokeStyle: 'solid',
        fillColor: DAEGU_MASK.fill, fillOpacity: DAEGU_MASK.fillOpacity,
      });
    });
    return () => { alive = false; if (poly) poly.setMap(null); };
  }, [ready]);

  // 2) 보는 위치 옮기기: 'center'(한 점 중심) / 'fit'(여러 점이 다 보이게) / 'reveal'(가려져 있을 때만)
  const viewKey = view ? view.key : null;
  useEffect(() => {
    if (!ready || !view) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    const LL = p => new kakao.maps.LatLng(p.lat, p.lng);
    if (view.type === 'reveal') {
      // 그 점이 화면 밖이거나 위(검색창)·아래(시트)에 가려지는 곳이면 지도 가운데로 옮김. 잘 보이면 그대로 둠
      const pt = map.getProjection().containerPointFromCoords(LL(view.p));
      const box = boxRef.current, pd = view.pad || {};
      const hidden = pt.x < 20 || pt.x > box.clientWidth - 20 || pt.y < (pd.top ?? 0) || pt.y > box.clientHeight - (pd.bottom ?? 0);
      if (hidden) map.panTo(LL(view.p));
      return;
    }
    if (view.type === 'center' || (view.pts && view.pts.length === 1)) {
      if (view.level) map.setLevel(view.level);
      map.setCenter(LL(view.p || view.pts[0]));
    } else if (view.type === 'fit' && view.pts && view.pts.length) {
      const b = new kakao.maps.LatLngBounds();
      view.pts.forEach(p => b.extend(LL(p)));
      const pd = view.pad || {};
      map.setBounds(b, pd.top ?? 40, pd.right ?? 40, pd.bottom ?? 40, pd.left ?? 40);
    }
  }, [ready, viewKey]);

  // 3) 경로 선 그리기 (실선은 흰 테두리 선을 아래에 깔아 잘 보이게)
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    const specs = [];
    routes.forEach((r, i) => {
      const op = r.opacity ?? 1;
      if (!r.dotted) specs.push({ pts: r.pts, color: COLORS.casing, weight: (r.width || 6) + 4, opacity: op * 0.9, style: 'solid', z: i * 2 + 1 });
      specs.push({ pts: r.pts, color: r.color, weight: r.width || 6, opacity: op, style: r.dotted ? 'shortdot' : 'solid', z: i * 2 + 2 });
    });
    specs.forEach((s, i) => {
      const path = s.pts.map(p => new kakao.maps.LatLng(p.lat, p.lng));
      let line = lines.current[i];
      if (!line) { line = new kakao.maps.Polyline({ map, path }); lines.current[i] = line; }
      line.setPath(path);
      line.setOptions({ strokeWeight: s.weight, strokeColor: s.color, strokeOpacity: s.opacity, strokeStyle: s.style });
      line.setZIndex(s.z);
      line.setMap(map);
    });
    lines.current.splice(specs.length).forEach(l => l.setMap(null)); // 남는 선은 지움
  }, [ready, routes]);

  // 4) 내 위치·출발·도착·고른 위치 표시
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    // xAnchor·yAnchor: 그림의 어느 점을 그 위치에 맞출지 (0~1, 0.5·0.5 = 가운데, 0.5·1 = 아래 가운데)
    const place = (key, p, make, z, yAnchor, xAnchor = 0.5) => {
      let o = pins.current[key];
      if (!p) { if (o) o.setMap(null); return null; }
      const pos = new kakao.maps.LatLng(p.lat, p.lng);
      if (!o) {
        o = new kakao.maps.CustomOverlay({ position: pos, content: make(), xAnchor, yAnchor, zIndex: z });
        pins.current[key] = o;
      }
      o.setPosition(pos);
      o.setMap(map);
      return o;
    };
    place('start', start, () => el('pin-start'), 6, 0.5);
    place('dest', dest, () => el('pin-dest', DEST_SVG), 7, 1);
    // 깃발: 깃대 아래 끝(가로 6/30 지점, 세로 35/38 지점)이 고른 위치
    place('pick', pick, () => el('pin-flag', FLAG_SVG), 9, 35 / 38, 6 / 30);
    // 내 위치: 꼬리 끝(아래 가운데)이 그 위치 → yAnchor 1
    const u = place('user', user, makeUserPin, 8, 1);
    if (u) {
      u.getContent().classList.toggle('stale', !!userStale); // 위치가 오래되면 회색
      setPinPhoto(u.getContent(), avatar);
    }
    applyHeading();
  }, [ready, start && start.lat, start && start.lng, dest && dest.lat, dest && dest.lng, pick && pick.lat, pick && pick.lng,
    user && user.lat, user && user.lng, userStale, avatar]);

  // 내 위치 방향 (파란 빛): 나침반 방향, 걷는 중이면 GPS 진행 방향
  //   방향이 자주 바뀌어서 화면(React)을 다시 그리지 않고 지도 위 표시의 회전 값만 바로 바꿈
  const headRef = useRef({ compass: null, rot: null }); // compass: 나침반 방향, rot: 지금 돌려 놓은 각도 (359→1도처럼 넘어갈 때 거꾸로 돌지 않게 이어서 셈)
  const courseRef = useRef(course);
  courseRef.current = course;
  const showHeadingRef = useRef(showHeading);
  showHeadingRef.current = showHeading;
  function applyHeading() {
    const o = pins.current.user;
    if (!o) return;
    const node = o.getContent();
    const c = courseRef.current;
    const walking = !!c && typeof c.heading === 'number' && !Number.isNaN(c.heading) && (c.speed || 0) >= COURSE_MIN_MPS;
    const deg = walking ? c.heading : headRef.current.compass;
    if (!showHeadingRef.current || deg === null || deg === undefined) { node.classList.remove('has-heading'); return; }
    const h = headRef.current;
    h.rot = h.rot === null ? deg : h.rot + ((((deg - h.rot) % 360) + 540) % 360) - 180; // 가장 가까운 쪽으로 돎
    node.classList.add('has-heading');
    node.querySelector('.pin-beam').style.transform = 'rotate(' + h.rot.toFixed(1) + 'deg)';
  }
  useEffect(() => {
    if (!ready || !showHeading) { applyHeading(); return; }
    const stop = subscribeHeading(d => { headRef.current.compass = d; applyHeading(); });
    return () => { stop(); headRef.current.compass = null; applyHeading(); };
  }, [ready, showHeading]);
  useEffect(() => { if (ready) applyHeading(); }, [ready, course && course.heading, course && course.speed]);

  // 5) 따라가기: 내 위치가 보이는 부분(위·아래 카드에 가려지지 않는 곳)의 가장자리로 가면 따라감
  //    따라가기를 다시 켜면("현재 위치로" 버튼) 그 자리에서 바로 내 위치로 이동
  const prevFollow = useRef(follow);
  const padTop = followPad ? followPad.top || 0 : 0, padBottom = followPad ? followPad.bottom || 0 : 0;
  useEffect(() => {
    const turnedOn = follow && !prevFollow.current;
    prevFollow.current = follow;
    if (!ready || !follow || !user) return;
    const kakao = kakaoRef.current, map = mapRef.current, proj = map.getProjection();
    const w = boxRef.current.clientWidth, h = boxRef.current.clientHeight;
    const top = Math.min(padTop, h * 0.45), bottom = Math.min(padBottom, h * 0.45); // 너무 크면 지도가 거의 안 보이므로 제한
    const visH = h - top - bottom;
    const pt = proj.containerPointFromCoords(new kakao.maps.LatLng(user.lat, user.lng)); // 내 위치의 화면 좌표(px)
    const inside = pt.x > w * 0.2 && pt.x < w * 0.8 && pt.y > top + visH * 0.25 && pt.y < h - bottom - visH * 0.25;
    if (!turnedOn && inside) return;
    // 내 위치가 보이는 부분의 가운데(세로 top + visH/2)에 오도록 지도 중심을 옮김
    const center = new kakao.maps.Point(w / 2 + (pt.x - w / 2), h / 2 + (pt.y - (top + visH / 2)));
    map.panTo(proj.coordsFromContainerPoint(center));
  }, [ready, follow, user && user.lat, user && user.lng, padTop, padBottom]);

  // 6) 안전시설 표시: 지금 화면 범위 안의 것만 그림
  //    확대 단계별로 종류를 늘림 (config.js 의 FAC_SHOW_LEVEL): 멀리 = 지구대·119, 중간 = + 편의점·비상벨, 가까이 = + CCTV·보안등
  //    한 화면에 너무 많으면(cap 초과) 숨기지 않고 칸별로 묶어 작은 동그라미에 개수만 보여줌
  const layerKey = layers ? Object.keys(layers).filter(k => layers[k] && k in FAC_SHOW_LEVEL).join(',') : ''; // 시설 종류만 (집·즐겨찾기 제외)
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    facOverlays.current.forEach(o => o.setMap(null));
    facOverlays.current = [];
    if (!layers) return;
    const b = map.getBounds();
    const sw = { lat: b.getSouthWest().getLat(), lng: b.getSouthWest().getLng() };
    const ne = { lat: b.getNorthEast().getLat(), lng: b.getNorthEast().getLng() };
    const level = map.getLevel();
    // 진짜 서버 모드: 이 범위의 시설을 아직 안 받았으면 서버에서 받음 → 받으면 facVersion 이 바뀌어 다시 그려짐
    if (layerKey && app && app.ensureFacilities) app.ensureFacilities(sw, ne);
    const add = (p, node, z) => {
      const o = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(p.lat, p.lng), content: node, xAnchor: 0.5, yAnchor: 0.5, zIndex: z });
      o.setMap(map);
      facOverlays.current.push(o);
    };
    // 종류별 그리는 규칙 (아래쪽에 그릴 것부터)
    //   cap: 한 화면에 이보다 많으면 칸별로 묶어서 개수만 표시 / unit: 묶음 개수 단위
    const RULES = [
      { type: 'lamp', cap: 1500, z: 1, unit: '개' },
      { type: 'cctv', cap: 400, z: 2, unit: '대' },
      { type: 'bell', cap: 300, z: 3, unit: '곳' },
      { type: 'store', cap: 300, z: 4, unit: '곳' },
      { type: 'police', cap: 300, z: 5, unit: '곳' },
      { type: 'fire', cap: 300, z: 5, unit: '곳' },
    ];
    const far = level >= 7; // 멀리 볼 때는 지구대·119 아이콘도 더 작게
    RULES.forEach(({ type, cap, z, unit }) => {
      if (!layers[type] || level > FAC_SHOW_LEVEL[type]) return; // 꺼 두었거나, 아직 이 종류를 보여줄 만큼 확대하지 않음
      const list = inBounds(type, sw, ne);
      if (list.length > cap) {
        const size = 0.0025 * Math.pow(2, level - 5); // 칸 크기: 멀리 볼수록 크게
        const cells = new Map();
        list.forEach(f => {
          const k = Math.floor(f.lat / size) + ':' + Math.floor(f.lng / size);
          const c = cells.get(k) || { n: 0, lat: 0, lng: 0, k: 0 };
          c.n += f.n || 1; c.lat += f.lat; c.lng += f.lng; c.k += 1;
          cells.set(k, c);
        });
        cells.forEach(c => {
          const node = el('fac-cluster cl-' + type);
          node.textContent = c.n >= 1000 ? (c.n / 1000).toFixed(1) + 'k' : String(c.n);
          const s = Math.round(Math.min(30, 16 + Math.log2(c.n + 1) * 2)); // 묶음 동그라미 16~30px
          node.style.width = s + 'px';
          node.style.height = s + 'px';
          node.title = FAC_NAME[type] + ' ' + c.n + unit;
          add({ lat: c.lat / c.k, lng: c.lng / c.k }, node, z);
        });
        return;
      }
      list.forEach(f => {
        // 보안등은 다른 표시를 가리지 않게 작은 점으로만
        const node = type === 'lamp' ? el('fac-lamp') : el('fac-dot fac-' + type + (far ? ' far' : ''), iconSvg(FAC_ICON[type], far ? 8 : 10, '#FFFFFF'));
        node.title = f.name || (type === 'cctv' ? 'CCTV ' + f.n + '대' : FAC_NAME[type]);
        add(f, node, z);
      });
    });
  }, [ready, idle, layerKey, facVersion]);

  // 7) 번호 표시 (SOS 대피 후보 등): marks = [{ lat, lng, label, kind, selected }]
  const markOverlays = useRef([]);
  const marksKey = marks ? marks.map(m => m.lat + ',' + m.lng + (m.selected ? '*' : '')).join('|') : '';
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    markOverlays.current.forEach(o => o.setMap(null));
    markOverlays.current = [];
    (marks || []).forEach((m, i) => {
      const node = el('mark-pin mk-' + (m.kind || 'store') + (m.selected ? ' sel' : ''));
      node.textContent = m.label || String(i + 1);
      node.title = m.title || '';
      node.addEventListener('click', e => { e.stopPropagation(); if (markClickRef.current) markClickRef.current(i); });
      const o = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(m.lat, m.lng), content: node, xAnchor: 0.5, yAnchor: 1, zIndex: m.selected ? 12 : 10, clickable: true });
      o.setMap(map);
      markOverlays.current.push(o);
    });
  }, [ready, marksKey]);

  // 8) 경로 위 말풍선 (경로 비교: 경로마다 걸리는 시간). 누르면 그 경로를 고름
  const bubbleClickRef = useRef(onBubbleClick);
  bubbleClickRef.current = onBubbleClick;
  const bubbleOverlays = useRef([]);
  const bubblesKey = bubbles ? bubbles.map(b => b.lat + ',' + b.lng + b.text + b.tone + (b.selected ? '*' : '')).join('|') : '';
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    bubbleOverlays.current.forEach(o => o.setMap(null));
    bubbleOverlays.current = [];
    (bubbles || []).forEach((b, i) => {
      const node = el('route-bubble rb-' + (b.tone || 'safe') + (b.selected ? ' sel' : ''));
      node.textContent = b.text;
      node.addEventListener('click', e => { e.stopPropagation(); if (bubbleClickRef.current) bubbleClickRef.current(i); });
      // 말풍선 아래 꼬리 끝이 경로 위 그 점 (yAnchor 1). 고른 경로의 말풍선을 위에
      const o = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(b.lat, b.lng), content: node, xAnchor: 0.5, yAnchor: 1, zIndex: b.selected ? 14 : 13, clickable: true });
      o.setMap(map);
      bubbleOverlays.current.push(o);
    });
  }, [ready, bubblesKey]);

  // 9) 저장한 장소 표시: 집(보라·집 모양), 즐겨찾기(분홍·별). 누르면 그 장소의 위치 시트
  //    크기는 시설 아이콘보다 조금만 크게, 멀리 볼 때(레벨 7 이상)는 시설처럼 작게 (styles.css .saved-pin.far)
  //    켜고 끄기는 화면에서 saved 목록을 걸러서 넘김 (MainScreen 의 [집]·[즐겨찾기] 칩)
  const savedClickRef = useRef(onSavedClick);
  savedClickRef.current = onSavedClick;
  const savedOverlays = useRef([]);
  const savedKey = saved ? saved.map(p => p.id + ':' + p.lat + ',' + p.lng + p.name).join('|') : '';
  useEffect(() => {
    if (!ready) return;
    const kakao = kakaoRef.current, map = mapRef.current;
    savedOverlays.current.forEach(o => o.setMap(null));
    savedOverlays.current = [];
    (saved || []).forEach(p => {
      const home = p.kind === 'home';
      const node = el('saved-pin ' + (home ? 'sp-home' : 'sp-fav'), iconSvg(home ? 'home' : 'star', 12, '#FFFFFF'));
      node.title = p.name;
      node.addEventListener('click', e => { e.stopPropagation(); if (savedClickRef.current) savedClickRef.current(p); });
      // 시설(1~5)보다 위에, 내 위치(8)보다 아래
      const o = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(p.lat, p.lng), content: node, xAnchor: 0.5, yAnchor: 0.5, zIndex: home ? 7 : 6, clickable: true });
      o.setMap(map);
      savedOverlays.current.push(o);
    });
  }, [ready, savedKey]);
  // 확대·축소할 때마다: 멀리 보면 작게
  useEffect(() => {
    if (!ready) return;
    const far = mapRef.current.getLevel() >= 7; // 시설 아이콘과 같은 기준
    savedOverlays.current.forEach(o => o.getContent().classList.toggle('far', far));
  }, [ready, idle, savedKey]);

  return (
    <div className="kmap" role="region" aria-label={label || '지도'}>
      <div ref={boxRef} className="kmap-box" />
      {!ready && !error && <div className="map-fallback"><span className="spinner" aria-hidden="true" />지도를 불러오는 중…</div>}
      {error && (
        <div className="map-fallback err" role="alert">
          <b>지도를 불러오지 못했어요</b>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setError(''); setAttempt(n => n + 1); }}>다시 시도</button>
        </div>
      )}
    </div>
  );
}
