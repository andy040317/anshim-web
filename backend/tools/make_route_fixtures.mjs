// 브라우저 경로 계산(src/lib) 결과를 파일로 저장 → backend/tests 가 서버(파이썬) 계산과 같은지 비교
//
// 실행 (저장소 맨 위 폴더에서, npm install 을 한 번 한 뒤):
//   node backend/tools/make_route_fixtures.mjs
// 결과: backend/tests/fixtures/route_risk.json
// public/data/risk 를 다시 만들었으면(데이터 버전이 바뀌면) 이 파일도 다시 만들어야 테스트가 통과함
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'backend/tests/fixtures/route_risk.json');

// 1) 브라우저의 fetch 흉내: '/data/...' 주소 → public/data/... 파일
globalThis.fetch = async url => {
  const f = path.join(PUB, decodeURIComponent(String(url)));
  if (!fs.existsSync(f)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + url); } };
  const text = fs.readFileSync(f, 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(text) };
};

// 2) src/lib 코드를 한 파일로 묶어서 불러오기 (Vite 전용 import.meta.env 는 빈 값으로)
const tmp = path.join(os.tmpdir(), 'anshim-route-lib.mjs');
await build({
  stdin: { contents: "export { routeRisk } from './src/lib/risk.js';", resolveDir: ROOT, loader: 'js' },
  bundle: true, format: 'esm', platform: 'node', outfile: tmp, logLevel: 'error',
  define: { 'import.meta.env': '{}' },
});
const { routeRisk } = await import(pathToFileURL(tmp).href + '?t=' + Date.now());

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
