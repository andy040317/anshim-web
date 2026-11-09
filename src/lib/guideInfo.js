// 안내 중 화면(GuideScreen)에 보여 줄 정보 계산
//   1) 앞쪽 도움 장소: 경로를 따라가며 지나는 비상벨·편의점·지구대/파출소·119안전센터 (+ CCTV)
//   2) 어두운 길: 경로 비교 화면의 '어두운 길'과 같은 기준으로, 어디서부터 어디까지인지
import { samplePath, projectOnPath } from './geo';
import { nearby } from './facilities';
import { routeRisk } from './risk';
import { darkRuns } from './router';
import { HELP_STORE_BRANDS, DARK_ALERT_MIN_M } from '../config';

// 도움 받을 수 있는 곳 (한 줄 안내에 쓰는 종류). CCTV 는 대구에 1만 곳이 넘어서 목록에만 넣음
const HELP_TYPES = ['bell', 'store', 'police', 'fire'];
// 경로에서 이 거리(m) 안에 있으면 '지나가는 곳'으로 봄 (건물은 길에서 조금 떨어져 있어서 더 넉넉하게)
const NEAR_M = { cctv: 25, bell: 30, store: 40, police: 50, fire: 50 };
const LABEL = { cctv: 'CCTV', bell: '비상벨', store: '편의점', police: '지구대·파출소', fire: '119안전센터' };

// 경로를 따라 지나는 시설 전부: [{ type, label, name, at, lat, lng }]
//   at = 출발점부터 경로를 따라간 거리(m). at 이 작은 순서로 정렬
//   경로가 바뀔 때만 한 번 계산 (GuideScreen 의 useMemo)
export function placesAlong(pts) {
  const seen = new Set();
  const out = [];
  const samples = samplePath(pts, 20);
  ['cctv', ...HELP_TYPES].forEach(type => {
    samples.forEach(s => nearby(type, s, NEAR_M[type]).forEach(f => {
      if (seen.has(f)) return;
      seen.add(f);
      if (type === 'store' && !HELP_STORE_BRANDS.includes(f.brand)) return; // 큰 브랜드 편의점만
      const pr = projectOnPath(pts, f); // 경로 위에서 가장 가까운 지점까지 따라간 거리
      if (pr.off > NEAR_M[type]) return;
      out.push({
        type,
        label: type === 'police' && f.kind ? f.kind : LABEL[type], // 지구대 / 파출소 구분
        name: type === 'store' || type === 'police' || type === 'fire' ? f.name : '',
        at: pr.along, lat: f.lat, lng: f.lng,
      });
    }));
  });
  return out.sort((a, b) => a.at - b.at);
}

// 지금 위치(경로를 따라 d m 온 곳)보다 앞에 있는 시설: 종류별로 가장 가까운 1곳씩
//   앞쪽 도움 장소를 가까운 순으로 먼저, CCTV 는 맨 뒤 (left = 남은 거리 m)
//   10m 안으로 들어온 곳은 지나간 것으로 보고 뺌
export function aheadList(places, d) {
  const first = {};
  places.forEach(p => {
    const left = p.at - d;
    if (left >= 10 && !first[p.type]) first[p.type] = { ...p, left };
  });
  const help = HELP_TYPES.map(t => first[t]).filter(Boolean).sort((a, b) => a.left - b.left);
  return first.cctv ? [...help, first.cctv] : help;
}

// 어두운 길 구간: [{ from, to }] (m). 어두운 시간(18~06시)이 아니면 빈 목록
//   DARK_ALERT_MIN_M 보다 짧은 곳은 알리지 않음. 위험도 파일을 못 읽으면 빈 목록
export async function darkRunsAlong(pts, hour) {
  try {
    const { samples, noLamp } = await routeRisk(pts, hour);
    return darkRuns(samples, noLamp).filter(r => r.to - r.from >= DARK_ALERT_MIN_M);
  } catch (e) {
    return [];
  }
}
