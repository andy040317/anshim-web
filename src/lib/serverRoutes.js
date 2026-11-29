// 백엔드 POST /routes 응답(구현설계서 4.4.1 RouteOut) → 화면에서 쓰는 경로 모양
// 화면(RouteCompareScreen·GuideScreen)은 브라우저 계산(router.js findRoutes) 결과와 같은 모양을 쓰므로 여기서 맞춰 줌
import { fmtDist } from './geo';

// 후보를 만든 방법 → 화면·기록에 쓰는 이름
const SRC_NAME = { osrm: '바로 가는 길', cctv: 'CCTV 경유', risk: '위험도 반영 탐색', straight: '직선 (경로 서버 연결 실패)' };

// 서버 steps [{lat, lng, type, modifier, distM}] → 안내 화면 steps [{at, type, modifier, lastLeg}]
//   at = 출발점부터 이 안내 지점까지 거리 (앞 안내들의 distM 합)
//   경유지 도착(arrive)은 마지막 것만 진짜 도착 → lastLeg 로 구분 (router.js nextManeuver 가 씀)
export function toSteps(steps) {
  let at = 0;
  return steps.map((s, i) => {
    const out = { at, type: s.type, modifier: s.modifier || '', lastLeg: i === steps.length - 1 };
    at += s.distM;
    return out;
  });
}

// RouteItem 하나 → 화면 경로
function toRoute(it, id, name, fast) {
  return {
    id, name,
    pts: it.points,
    steps: toSteps(it.steps),
    engine: it.source === 'straight' ? 'straight' : 'osrm',
    src: SRC_NAME[it.source] || it.source,
    len: it.lengthM,
    risk: it.risk,
    ...it.stats,                                   // matchedPct, lampPct, alleyPct, crimeHighM, barZoneM, motor
    cameras: it.facilities.cctv,
    bell: it.facilities.bell,
    darkRunM: it.darkMaxM,
    darkRuns: it.darkSegments.map(d => ({ from: d.startM, to: d.endM })), // 안내 중 어두운 길 알림에 그대로 씀
    why: it.why || undefined,
    basis: it.basis || undefined,
    detour: fast ? it.lengthM - fast.lengthM : 0,
  };
}

// RouteOut → findRoutes 와 같은 모양 { engine, engineError, reason, routes }
export function fromRouteOut(out) {
  const base = { engine: out.fallback ? 'straight' : 'osrm', engineError: out.fallbackMessage || null, reason: out.reason };
  if (!out.safe) return { ...base, routes: [{ ...toRoute(out.shortest, 'one', '최단 경로'), single: true }] };
  return { ...base, routes: [toRoute(out.safe, 'safe', '안전 경로', out.shortest), toRoute(out.shortest, 'fast', '최단 경로')] };
}

// 이탈 후 다시 찾은 경로 고르기: 처음 고른 종류를 그대로 (구현설계서 6.6)
//   안전 경로를 골랐으면 새 안전 경로, 안전 경로가 없으면 최단 경로 / 최단 경로를 골랐으면 최단 경로
export function pickPreferred(res, prefer) {
  if (prefer === 'safe') return res.routes.find(r => r.id === 'safe') || res.routes[res.routes.length - 1];
  return res.routes.find(r => r.id !== 'safe');
}

// 서버가 비교한 후보와 판정 → API 기록 한 줄씩 (router.js 가 남기는 기록과 같은 문구)
export function candidateLines(out) {
  const num = ['①', '②', '③', '④', '⑤', '⑥'];
  return out.candidates.map((c, i) => ({
    name: '후보 경로 ' + (num[i] || i + 1),
    note: c.src + ' · ' + fmtDist(c.lengthM) + ' · 위험도 ' + c.risk + ' → ' + c.verdict,
  }));
}
