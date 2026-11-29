// 브라우저 경로 계산(src/lib) 결과를 파일로 저장 → backend/tests 가 서버(파이썬) 계산과 같은지 비교
//
// 실행 (저장소 맨 위 폴더에서, npm install 을 한 번 한 뒤):
//   node backend/tools/make_route_fixtures.mjs
// 결과: backend/tests/fixtures/route_risk.json   (경로 위험도: src/lib/risk.js)
//       backend/tests/fixtures/route_search.json (경로 추천: src/lib/router.js · safepath.js, 가짜 OSRM 응답 포함)
// public/data 를 다시 만들었거나 src/lib 계산을 바꿨으면 이 파일들도 다시 만들어야 테스트가 통과함
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'backend/tests/fixtures/route_risk.json');

// 1) 브라우저의 fetch 흉내: '/data/...' 주소 → public/data/... 파일, 'https://...' 경로 서버 주소 → 가짜 OSRM (아래 5)
let fakeOsrm = null;
globalThis.fetch = async url => {
  if (String(url).startsWith('http')) return fakeOsrm(String(url));
  const f = path.join(PUB, decodeURIComponent(String(url)));
  if (!fs.existsSync(f)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + url); } };
  const text = fs.readFileSync(f, 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(text) };
};

// 2) src/lib 코드를 한 파일로 묶어서 불러오기 (Vite 전용 import.meta.env 는 빈 값으로)
const tmp = path.join(os.tmpdir(), 'anshim-route-lib.mjs');
await build({
  stdin: {
    contents: ["export { routeRisk } from './src/lib/risk.js';",
      "export { findRoutes, darkRuns } from './src/lib/router.js';",
      "export { findSafePath } from './src/lib/safepath.js';",
      "export { loadFacilities } from './src/lib/facilities.js';"].join('\n'),
    resolveDir: ROOT, loader: 'js',
  },
  bundle: true, format: 'esm', platform: 'node', outfile: tmp, logLevel: 'error',
  define: { 'import.meta.env': '{}' },
});
const { routeRisk, findRoutes, darkRuns, findSafePath, loadFacilities } = await import(pathToFileURL(tmp).href + '?t=' + Date.now());

// 3) 시험용 경로 만들기: 도로망 칸(public/data/graph)에서 길을 따라 무작위로 걷기 (항상 같은 결과가 나오게 씨앗값 고정)
function rng(seed) { // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261130);
const pick = a => a[Math.floor(rand() * a.length)];
const G = path.join(PUB, 'data/graph');
const gmeta = JSON.parse(fs.readFileSync(path.join(G, 'meta.json'), 'utf8'));
const gset = new Set(gmeta.tiles);
const toRad = d => (d * Math.PI) / 180;
const dist = (a, b) => {
  const s = Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(s));
};

function walk(targetM) {
  // 가운데 칸 + 주변 8칸의 도로망을 이어 붙임
  const [cx, cy] = pick(gmeta.tiles).split('_').map(Number);
  const pos = new Map(), adj = new Map();
  for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
    if (!gset.has(x + '_' + y)) continue;
    const t = JSON.parse(fs.readFileSync(path.join(G, `g_${x}_${y}.json`), 'utf8'));
    Object.entries(t.nodes).forEach(([id, [la, ln]]) => pos.set(id, { lat: la / 1e5, lng: ln / 1e5 }));
    t.edges.forEach(([u, v]) => {
      [[u, v], [v, u]].forEach(([a, b]) => { a = String(a); if (!adj.has(a)) adj.set(a, []); adj.get(a).push(String(b)); });
    });
  }
  let cur = pick([...adj.keys()].filter(id => pos.has(id)));
  const pts = [pos.get(cur)], seen = new Set([cur]);
  let len = 0;
  while (len < targetM) {
    const next = (adj.get(cur) || []).filter(id => pos.has(id) && !seen.has(id));
    if (!next.length) break; // 막다른 길이면 여기까지
    cur = pick(next); seen.add(cur);
    len += dist(pts[pts.length - 1], pos.get(cur));
    pts.push(pos.get(cur));
  }
  return pts;
}

const routes = [];
for (let i = 0; i < 36; i++) {
  const pts = walk(300 + rand() * 2700);
  if (pts.length >= 2) routes.push({ name: '도로망 무작위 ' + (i + 1), pts });
}
// 특별한 경우
routes.push({ name: '점 하나', pts: [{ lat: 35.871, lng: 128.5941 }] });
routes.push({ name: '같은 점 반복', pts: [{ lat: 35.871, lng: 128.5941 }, { lat: 35.871, lng: 128.5941 }, { lat: 35.8716, lng: 128.5952 }] });
routes.push({ name: '산 속 직선 (자료 없는 구간)', pts: [{ lat: 36.005, lng: 128.69 }, { lat: 36.02, lng: 128.705 }] });
routes.push({ name: '칸 경계를 지나는 직선', pts: [{ lat: 35.8595, lng: 128.5995 }, { lat: 35.8605, lng: 128.6005 }, { lat: 35.8695, lng: 128.6255 }] });
// 자동차전용도로(위험도 100) 구간과 유흥주점 밀집 구간을 지나는 짧은 길
const R = path.join(PUB, 'data/risk');
function throughSegment(test) {
  for (const f of fs.readdirSync(R).filter(n => n.startsWith('t_')).sort()) {
    const t = JSON.parse(fs.readFileSync(path.join(R, f), 'utf8'));
    for (let i = 0; i < t.lat.length; i++) {
      if (!test(t, i)) continue;
      const p = { lat: t.lat[i] / 1e5, lng: t.lng[i] / 1e5 };
      return [{ lat: p.lat - 0.0003, lng: p.lng - 0.0003 }, p, { lat: p.lat + 0.0003, lng: p.lng + 0.0003 }];
    }
  }
  return null;
}
const motorPts = throughSegment((t, i) => parseInt(t.risk.substr(i * 48, 2), 16) >= 100);
if (motorPts) routes.push({ name: '자동차전용도로', pts: motorPts });
const barPts = throughSegment((t, i) => (t.bar || [])[i] >= 3);
if (barPts) routes.push({ name: '유흥주점 밀집', pts: barPts });

// 4) 시간대별 계산 (심야·주간·저녁·밤·새벽)
const HOURS = [2, 8, 14, 19, 23, 5];
const out = [];
for (const r of routes) {
  const hours = {};
  let samples = null;
  for (const h of HOURS) {
    const { samples: s, noLamp, ...rest } = await routeRisk(r.pts, h);
    samples = s;
    hours[h] = { ...rest, noLamp: noLamp ? noLamp.map(v => (v ? 1 : 0)).join('') : null };
  }
  out.push({ name: r.name, pts: r.pts.map(p => [p.lat, p.lng]), samples: samples.map(p => [p.lat, p.lng, p.seg]), hours });
}
const rmeta = JSON.parse(fs.readFileSync(path.join(PUB, 'data/risk/meta.json'), 'utf8'));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ dataVersion: rmeta.version, routes: out }));
console.log('저장:', path.relative(ROOT, OUT), '· 경로', out.length, '개 · 시간대', HOURS.join(','));

// ───────────────────────────────────────────────────────────────
// 5) 경로 추천 비교 자료 (route_search.json)
//    공개 OSRM 을 부를 수 없으니, 도로망 칸으로 길을 찾는 '가짜 OSRM' 을 쓰고 그 응답을 함께 저장함
//    → 파이썬 테스트는 저장된 응답을 그대로 돌려주는 가짜 OSRM 으로 같은 계산을 해서 결과를 비교
const OUT2 = path.join(ROOT, 'backend/tests/fixtures/route_search.json');
const rand2 = rng(777);

// 대구 전체 도로망 (가짜 OSRM 용)
const FG = { pos: new Map(), adj: new Map(), grid: new Map() };
for (const key of gmeta.tiles) {
  const t = JSON.parse(fs.readFileSync(path.join(G, `g_${key}.json`), 'utf8'));
  Object.entries(t.nodes).forEach(([id, [la, ln]]) => FG.pos.set(id, { lat: la / 1e5, lng: ln / 1e5 }));
  t.edges.forEach(([u, v, len, , , motor]) => {
    if (motor) return; // 자동차전용도로는 걷지 않음
    [[String(u), String(v)], [String(v), String(u)]].forEach(([a, b]) => {
      if (!FG.adj.has(a)) FG.adj.set(a, []);
      FG.adj.get(a).push({ to: b, len });
    });
  });
}
const GCELL = 0.003;
FG.pos.forEach((p, id) => {
  if (!FG.adj.has(id)) return;
  const k = Math.floor(p.lat / GCELL) + ':' + Math.floor(p.lng / GCELL);
  if (!FG.grid.has(k)) FG.grid.set(k, []);
  FG.grid.get(k).push(id);
});
function snap(p) { // 400m 안 가장 가까운 교차점
  let best = null, bd = 400;
  const i0 = Math.floor(p.lat / GCELL), j0 = Math.floor(p.lng / GCELL);
  for (let i = i0 - 2; i <= i0 + 2; i++) for (let j = j0 - 2; j <= j0 + 2; j++) {
    (FG.grid.get(i + ':' + j) || []).forEach(id => { const d = dist(p, FG.pos.get(id)); if (d < bd) { bd = d; best = id; } });
  }
  return best;
}
function shortest(a, b, penalty) { // 길이 기준 다익스트라 (penalty: 이미 쓴 길을 더 길게 쳐서 다른 길 만들기)
  const D = new Map([[a, 0]]), P = new Map(), H = [[0, a]];
  const pop = () => { let m = 0; for (let i = 1; i < H.length; i++) if (H[i][0] < H[m][0]) m = i; return H.splice(m, 1)[0]; };
  while (H.length) {
    const [d, n] = pop();
    if (n === b) break;
    if (d > D.get(n)) continue;
    for (const e of FG.adj.get(n) || []) {
      const nd = d + e.len * (penalty.get(n + '|' + e.to) || 1);
      if (nd < (D.get(e.to) ?? Infinity)) { D.set(e.to, nd); P.set(e.to, n); H.push([nd, e.to]); }
    }
    if (H.length > 4000) H.sort((x, y) => x[0] - y[0]).splice(2000); // 메모리 보호 (가짜 서버라 정확도보다 속도)
  }
  if (!D.has(b)) return null;
  const path_ = [b];
  while (path_[0] !== a) path_.unshift(P.get(path_[0]));
  return path_;
}
const r5 = v => Math.round(v * 1e5) / 1e5;
const bearing = (a, b) => (Math.atan2((b.lng - a.lng) * Math.cos(toRad(a.lat)), b.lat - a.lat) * 180) / Math.PI;
function legSteps(pts) { // 회전 안내: 출발 · 35도 넘게 꺾이는 곳 · 도착
  const idx = [0];
  for (let i = 1; i < pts.length - 1; i++) {
    let t = bearing(pts[i], pts[i + 1]) - bearing(pts[i - 1], pts[i]);
    t = ((t + 540) % 360) - 180;
    if (Math.abs(t) > 35) idx.push(i);
  }
  idx.push(pts.length - 1);
  return idx.map((k, n) => {
    let d = 0;
    if (n < idx.length - 1) for (let i = k + 1; i <= idx[n + 1]; i++) d += dist(pts[i - 1], pts[i]);
    let type = 'turn', modifier = '';
    if (n === 0) type = 'depart';
    else if (n === idx.length - 1) type = 'arrive';
    else {
      let t = bearing(pts[k], pts[k + 1]) - bearing(pts[k - 1], pts[k]);
      t = ((t + 540) % 360) - 180;
      const side = t < 0 ? 'left' : 'right', a = Math.abs(t);
      modifier = a > 150 ? 'uturn' : a > 100 ? 'sharp ' + side : a > 55 ? side : 'slight ' + side;
    }
    return { maneuver: { type, modifier: modifier || undefined, location: [r5(pts[k].lng), r5(pts[k].lat)] }, distance: Math.round(d * 10) / 10 };
  });
}
function makeRoute(coords, penalty) {
  const legs = [], geom = [];
  for (let i = 1; i < coords.length; i++) {
    const a = snap(coords[i - 1]), b = snap(coords[i]);
    if (!a || !b) return null;
    const ids = a === b ? [a] : shortest(a, b, penalty);
    if (!ids) return null;
    const pts = ids.map(id => FG.pos.get(id));
    if (pts.length === 1) pts.push(pts[0]);
    legs.push({ ids, steps: legSteps(pts) });
    pts.forEach((p, k) => { if (!(geom.length && k === 0)) geom.push([r5(p.lng), r5(p.lat)]); });
  }
  return { geometry: { coordinates: geom }, legs: legs.map(l => ({ steps: l.steps })), ids: legs.flatMap(l => l.ids) };
}
const recorded = {};
let osrmDown = false;
fakeOsrm = async url => {
  let rec;
  if (osrmDown) rec = { status: 500 };
  else {
    const q = url.split('/driving/')[1];
    const coords = q.split('?')[0].split(';').map(s => { const [lng, lat] = s.split(',').map(Number); return { lat, lng }; });
    const alt = q.includes('alternatives=3');
    const routes = [], penalty = new Map();
    for (let n = 0; n < (alt ? 3 : 1); n++) {
      const r = makeRoute(coords, penalty);
      if (!r) break;
      const key = r.ids.join(',');
      if (!routes.some(x => x.key === key)) routes.push({ key, r });
      for (let i = 1; i < r.ids.length; i++) { penalty.set(r.ids[i - 1] + '|' + r.ids[i], 1.8); penalty.set(r.ids[i] + '|' + r.ids[i - 1], 1.8); }
    }
    rec = routes.length
      ? { status: 200, body: { code: 'Ok', routes: routes.map(({ r }) => ({ geometry: r.geometry, legs: r.legs })) } }
      : { status: 200, body: { code: 'NoRoute', routes: [] } };
  }
  recorded[url] = rec;
  return { ok: rec.status === 200, status: rec.status, json: async () => rec.body };
};
// router.js 는 공개 서버 규칙(1초에 1번) 때문에 호출 사이를 기다림 → 시계를 빨리 돌려서 기다리지 않게
let fakeClock = 0;
Date.now = () => (fakeClock += 100000);

await loadFacilities();
const nodeIds = [...FG.grid.values()].flat();
const pickNode = () => FG.pos.get(nodeIds[Math.floor(rand2() * nodeIds.length)]);
const cases = [];
while (cases.length < 18) { // 출발·도착 500m~3km
  const a = pickNode(), b = pickNode();
  const d = dist(a, b);
  if (d < 500 || d > 3000) {
    // 먼 쌍이 대부분이라, 출발점 근처에서 도착점을 다시 고름
    const near = nodeIds.map(id => FG.pos.get(id)).filter(p => { const x = dist(a, p); return x >= 500 && x <= 3000; });
    if (!near.length) continue;
    cases.push({ name: '도로망 ' + (cases.length + 1), start: a, dest: near[Math.floor(rand2() * near.length)] });
  } else cases.push({ name: '도로망 ' + (cases.length + 1), start: a, dest: b });
}
cases.push({ name: '300m 미만 (CCTV 경유 없음)', start: { lat: 35.871, lng: 128.5941 }, dest: { lat: 35.8725, lng: 128.5955 } });
cases.push({ name: '경로 서버 실패 (직선)', start: { lat: 35.8595, lng: 128.5995 }, dest: { lat: 35.8695, lng: 128.6155 }, down: true });

const RHOURS = [1, 14, 21];
const out2 = [];
const sumPts = pts => pts.reduce((s, p) => s + p.lat + p.lng, 0);
for (const c of cases) {
  const hours = {};
  for (const h of RHOURS) {
    osrmDown = !!c.down;
    const log = [];
    const res = await findRoutes(c.start, c.dest, h, (kind, name, status, detail) => { if (name.startsWith('후보 경로')) log.push(detail); });
    const sp = await findSafePath(c.start, c.dest, h);
    const routes = [];
    for (const r of res.routes) {
      const { samples, noLamp } = await routeRisk(r.pts, h);
      routes.push({
        id: r.id, name: r.name, src: r.src, engine: r.engine, why: r.why ?? null, basis: r.basis ?? null,
        len: r.len, risk: r.risk, matchedPct: r.matchedPct, lampPct: r.lampPct, alleyPct: r.alleyPct,
        crimeHighM: r.crimeHighM, barZoneM: r.barZoneM, motor: r.motor, cameras: r.cameras, bell: r.bell, darkRunM: r.darkRunM,
        nPts: r.pts.length, ptsSum: sumPts(r.pts), nSteps: r.steps.length, dark: darkRuns(samples, noLamp),
      });
    }
    hours[h] = {
      engine: res.engine, engineError: res.engineError, reason: res.reason ?? null, routes,
      candidates: log.reverse(), // 기록은 최신이 위 → 원래 순서로
      safePath: sp ? { len: sp.len, k: sp.k, tiles: sp.tiles, nPts: sp.pts.length, ptsSum: sumPts(sp.pts) } : null,
    };
  }
  out2.push({ name: c.name, start: c.start, dest: c.dest, hours });
}
osrmDown = false;
const gm = JSON.parse(fs.readFileSync(path.join(G, 'meta.json'), 'utf8'));
fs.writeFileSync(OUT2, JSON.stringify({ dataVersion: rmeta.version, graphVersion: gm.version, osrm: recorded, cases: out2 }));
console.log('저장:', path.relative(ROOT, OUT2), '· 경우', out2.length, '개 × 시간대', RHOURS.join(','), '· OSRM 응답', Object.keys(recorded).length, '개');
