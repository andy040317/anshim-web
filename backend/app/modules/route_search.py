"""M4 경로 탐색: 후보 경로 만들기 → 위험도 평가 → 최단 경로 / 안전 경로 고르기 (구현설계서 6.3~6.4)
프론트 src/lib/router.js 의 findRoutes 를 옮겼다. 같은 OSRM 응답이면 같은 경로를 고른다.

후보 3종
  ① 바로 가는 길: OSRM 대안 경로 최대 3개
  ② CCTV 밀집 지점 경유: 최대 2개
  ③ 위험도 반영 탐색: 도로망에서 위험한 길을 피해 찾은 길을 OSRM 으로 다시 따라감
서버 차이점: 응답 목표 시간(ROUTE_DEADLINE_S, 3초) 안에 부를 수 있는 만큼만 OSRM 을 부르고,
  그때까지 받은 후보로 고른다. 위험도 반영 탐색은 OSRM 응답을 기다리는 동안 다른 스레드에서 미리 계산한다.
"""
import math
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from decimal import ROUND_HALF_UP, Decimal

from . import route_config as C
from .facility_index import default_index
from .geo import dist_m, dist_to_path_m, js_round, path_length, sample_path
from .osrm_client import OsrmError
from .risk_eval import risk_level, route_risk
from .safe_path import find_safe_path

_POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="safe-path")
SCORE_RESERVE_S = 0.4   # 마지막 후보 평가·응답에 남겨 둘 시간
CALL_MIN_S = 0.5        # OSRM 호출 하나에 최소 이만큼 남아 있어야 부름


def fmt_dist(m):
    """거리 글자 (geo.js fmtDist 와 같음): 10m 단위, 1000m 이상은 km 소수 첫째 자리"""
    r = js_round(m / 10) * 10
    if r >= 1000:
        # 자바스크립트 toFixed(1) 처럼 딱 중간이면 올림 (파이썬 format 은 짝수 쪽으로 보냄)
        return str(Decimal(m / 1000).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)) + "km"
    return str(max(10, r)) + "m"


# ── OSRM 응답 → 경로 ──
def to_route(r, source, src):
    """OSRM 경로 하나 → {pts, steps, source, src}
    steps = 회전 안내 [{lat, lng, type, modifier, distM}] (구현설계서 4.4.1 RouteItem.steps)"""
    pts = [{"lat": lat, "lng": lng} for lng, lat in r["geometry"]["coordinates"]]
    steps = []
    for leg in r["legs"]:
        for st in leg["steps"]:
            lng, lat = st["maneuver"]["location"]
            steps.append({"lat": lat, "lng": lng, "type": st["maneuver"]["type"],
                          "modifier": st["maneuver"].get("modifier") or "", "distM": st["distance"]})
    return {"pts": pts, "steps": steps, "source": source, "src": src}


def pick_path_vias(pts, total):
    """위험도 반영으로 찾은 길에서 OSRM 에 넘길 경유점 (SAFE_VIA_STEP_M 간격, 양 끝 100m 제외)"""
    step = max(C.SAFE_VIA_STEP_M, total / (C.SAFE_MAX_VIAS + 1))
    vias, acc, nxt = [], 0, step
    for i in range(1, len(pts) - 1):
        acc += dist_m(pts[i - 1], pts[i])
        if acc >= nxt and total - acc > 100:
            vias.append(pts[i])
            nxt = acc + step
    return vias


def pick_via_points(start, dest, base, n, fac):
    """출발·도착 사이(타원 안)에서 CCTV 가 많이 모인 곳 n 곳 (서로 200m 이상 떨어지게)"""
    direct = dist_m(start, dest)
    if direct < 300:
        return []  # 너무 가까우면 경유 후보를 만들지 않음
    mid = {"lat": (start["lat"] + dest["lat"]) / 2, "lng": (start["lng"] + dest["lng"]) / 2}
    cells = {}
    for f in fac.nearby("cctv", mid, direct * 0.65):
        if dist_m(start, f) + dist_m(f, dest) > direct * (1 + C.DETOUR_LIMIT * 0.8):
            continue  # 너무 돌아가는 곳 제외
        if dist_to_path_m(f, base["pts"]) < 80:
            continue  # 이미 기본 경로 위에 있는 곳 제외
        k = f"{math.floor(f['lat'] / 0.0015)}:{math.floor(f['lng'] / 0.0015)}"
        c = cells.setdefault(k, {"n": 0, "lat": 0, "lng": 0, "k": 0})
        c["n"] += f["n"]
        c["lat"] += f["lat"]
        c["lng"] += f["lng"]
        c["k"] += 1
    ranked = [{"lat": c["lat"] / c["k"], "lng": c["lng"] / c["k"]}
              for c in sorted(cells.values(), key=lambda c: -c["n"])]
    picked = []
    for p in ranked:
        if all(dist_m(p, q) > 200 for q in picked):
            picked.append(p)
        if len(picked) >= n:
            break
    return picked


# ── 경로 평가 ──
def passed_facilities(samples, fac):
    """경로가 30m 안에 두고 지나가는 CCTV 카메라 수·비상벨 수 (경로 카드의 근거)"""
    cctv, bell = {}, set()
    for p in samples:
        for f in fac.nearby("cctv", p, C.PASS_FACILITY_M):
            cctv[f["i"]] = f["n"]
        for f in fac.nearby("bell", p, C.PASS_FACILITY_M):
            bell.add(f["i"])
    return {"cameras": sum(cctv.values()), "bell": len(bell)}


def dark_runs(samples, no_lamp, fac):
    """어두운 길이 이어지는 구간 [{from, to}] (출발점부터 경로를 따라간 거리 m, 점 간격 20m)
    보안등 없는 골목급 길(또는 자료 없음)인데 CCTV·비상벨도 50m 안에 없는 점이 이어지는 곳"""
    if no_lamp is None:
        return []  # 밝은 시간
    runs, start = [], -1
    for i, p in enumerate(samples):
        is_dark = no_lamp[i] and not fac.any_near("cctv", p, C.DARK_FAC_M) and not fac.any_near("bell", p, C.DARK_FAC_M)
        if is_dark and start < 0:
            start = i
        if not is_dark and start >= 0:
            runs.append({"from": start * 20, "to": i * 20})
            start = -1
    if start >= 0:
        runs.append({"from": start * 20, "to": len(samples) * 20})
    return runs


def score_route(pts, hour, fac, risk_data=None):
    """경로 하나 평가: 길이 + 출발 시각 위험도 + 근거"""
    r = route_risk(pts, hour, risk_data)
    samples, no_lamp = r.pop("samples"), r.pop("noLamp")
    runs = dark_runs(samples, no_lamp, fac)
    return {"len": path_length(pts), **passed_facilities(samples, fac), **r,
            "darkRunM": max((x["to"] - x["from"] for x in runs), default=0), "darkRuns": runs}


def is_same(a, b):
    """두 경로가 사실상 같은 길인지 (길이 차 3% 이하 + 40m 간격 점의 90% 넘게 20m 안)"""
    if abs(a["len"] - b["len"]) / max(a["len"], 1) > 0.03:
        return False
    s = sample_path(b["pts"], 40)
    return sum(1 for p in s if dist_to_path_m(p, a["pts"]) < 20) / len(s) > 0.9


def select_routes(scored):
    """평가한 후보(짧은 순) → (최단, 안전 또는 None, 사유). 후보마다 verdict(판정 문구)를 남김"""
    unique = []
    for r in scored:
        if any(is_same(u, r) for u in unique):
            r["verdict"] = "같은 길이라 제외"
        else:
            unique.append(r)
    fast = unique[0]
    fast["verdict"] = "최단 (기준)"
    in_limit = [r for r in unique if r is not fast and r["len"] <= fast["len"] * (1 + C.DETOUR_LIMIT)]
    for r in unique:
        if r is not fast and not any(r is x for x in in_limit):
            r["verdict"] = f"{js_round(C.DETOUR_LIMIT * 100)}% 넘게 돌아가서 제외"

    # 어두운 길(밤 산길 등)을 길게 지나는 후보는 제외 (최단 경로보다 어두운 길이 길 때만)
    def too_dark(r):
        return r["darkRunM"] >= C.DARK_RUN_MAX_M and r["darkRunM"] > fast["darkRunM"]

    usable = [r for r in in_limit if not too_dark(r)]
    for r in in_limit:
        d = fast["risk"] - r["risk"]  # 양수면 최단 경로보다 안전
        r["verdict"] = (f"어두운 길 {fmt_dist(r['darkRunM'])} 이어져서 제외" if too_dark(r)
                        else f"{d}점 낮음" if d > 0 else f"{-d}점 높음" if d < 0 else "위험도 같음")

    # 안전 경로 고르기 ① 평균 위험도가 가장 낮은 후보가 2점 이상 낮으면 그 후보
    #               ② 아니면 평균 1점 이상 낮고 범죄 잦은 구간이 200m·30% 이상 줄어든 후보 중 범죄 구간이 가장 짧은 것
    safe, pick = None, None
    lowest = min(usable, key=lambda r: r["risk"]) if usable else None
    if lowest and lowest["risk"] <= fast["risk"] - C.RISK_GAP:
        pick, safe = lowest, {**lowest, "basis": "risk", "why": f"평균 위험도 {fast['risk'] - lowest['risk']}점 낮음"}
    else:
        def cut(r):
            return fast["crimeHighM"] - r["crimeHighM"]  # 줄어든 범죄주의 구간 길이(m)
        by_crime = sorted((r for r in usable
                           if r["risk"] <= fast["risk"] - C.CRIME_RISK_GAP and cut(r) >= C.CRIME_CUT_MIN_M
                           and r["crimeHighM"] <= fast["crimeHighM"] * (1 - C.CRIME_CUT_RATIO)),
                          key=lambda r: (r["crimeHighM"], r["risk"]))
        if by_crime:
            pick = by_crime[0]
            safe = {**pick, "basis": "crime",
                    "why": f"범죄 잦은 구간 {fmt_dist(cut(pick))} 적음 · 평균 위험도 {fast['risk'] - pick['risk']}점 낮음"}

    # 하나만 보여주는 이유: noAlt 다른 후보 없음 / tooLong 너무 돌아감 / tooDark 어두운 길 / smallDiff 위험도 차이 작음
    reason = None
    if len(unique) == 1:
        reason = "noAlt"
    elif not in_limit:
        reason = "tooLong"
    elif not usable:
        reason = "tooDark"
    elif not safe:
        reason = "smallDiff"
    else:
        pick["verdict"] = f"안전 경로로 선택 ({safe['why']})"
    return fast, (None if reason else safe), reason


def recommend_routes(start, dest, hour, osrm, deadline_s=None, fac=None, risk_data=None, graph_data=None):
    """출발·도착·시각 → {engine, engineError, shortest, safe, reason, candidates, skipped}
    deadline_s: 응답 목표 시간(초). None 이면 시간 제한 없이 모든 후보를 만듦 (테스트용)"""
    fac = fac or default_index().load()
    t_end = None if deadline_s is None else time.monotonic() + deadline_s

    def left():
        return math.inf if t_end is None else t_end - time.monotonic()

    skipped = []  # 시간이 모자라서 만들지 못한 후보

    def call(coords, alternatives, note):
        """시간 안에 부를 수 있으면 OSRM 호출, 아니면 None"""
        if t_end is not None:
            budget = left() - SCORE_RESERVE_S - osrm.wait_s()
            if budget < CALL_MIN_S:
                skipped.append(note)
                return None
            return osrm.route(coords, alternatives, timeout_s=budget)
        return osrm.route(coords, alternatives)

    def scored(c):
        c.update(score_route(c["pts"], hour, fac, risk_data))
        return c

    # 위험도 반영 탐색은 계산만 하는 일이라 OSRM 을 기다리는 동안 다른 스레드에서 미리 시작
    safe_job = _POOL.submit(find_safe_path, start, dest, hour, graph_data)

    engine, engine_error = "osrm", None
    direct, vias_c, safe_c = [], [], None
    try:
        # 첫 호출은 시간이 모자라도 꼭 부름 (실패하면 직선 경로)
        timeout = None if t_end is None else max(0.5, min(osrm.timeout, left() - SCORE_RESERVE_S))
        routes = osrm.route([start, dest], True, timeout_s=timeout) if t_end is not None else osrm.route([start, dest], True)
        direct = [scored(to_route(r, "osrm", f"바로 가는 길 {i + 1}")) for i, r in enumerate(routes)]
    except OsrmError as e:
        engine, engine_error = "straight", str(e)
        direct = [scored({"pts": [start, dest], "steps": [], "source": "straight", "src": "직선 (경로 서버 연결 실패)"})]

    if engine == "osrm":
        # CCTV 경유 후보는 최대 2개 (공개 서버가 다른 길을 1개만 주는 경우가 많아서 비교 후보를 늘림)
        pending = list(enumerate(pick_via_points(start, dest, direct[0], 2, fac)))
        vias_c = [None] * len(pending)
        safe_pending = True
        while safe_pending or pending:
            # 위험도 반영 탐색이 끝났거나 더 할 일이 없으면 그 길을 OSRM 으로 따라가기, 아니면 CCTV 경유 후보 먼저
            if safe_pending and (safe_job.done() or not pending):
                safe_pending = False
                try:
                    wait = None if t_end is None else max(0, left() - SCORE_RESERVE_S)
                    sp = safe_job.result(timeout=wait)
                except FutureTimeout:
                    skipped.append("위험도 반영 탐색")
                    continue
                except Exception:  # noqa: BLE001  데이터 문제로 탐색이 실패해도 나머지 후보로 계속
                    sp = None
                if sp:
                    try:
                        r = call([start, *pick_path_vias(sp["pts"], sp["len"]), dest], False, "위험도 반영 경로 따라가기")
                    except OsrmError:
                        r = None
                    if r:
                        safe_c = scored(to_route(r[0], "risk", "위험도 반영 탐색"))
                    else:  # OSRM 이 실패하거나 시간이 없으면 찾은 길 모양을 그대로 사용 (회전 안내 없음)
                        safe_c = scored({"pts": [start, *sp["pts"], dest], "steps": [], "source": "risk",
                                         "src": "위험도 반영 탐색 (자체 경로)"})
                continue
            i, via = pending.pop(0)
            try:
                r = call([start, via, dest], False, f"CCTV 밀집 지점 경유 {i + 1}")
                if r:
                    vias_c[i] = scored(to_route(r[0], "cctv", f"CCTV 경유 {i + 1}"))
            except OsrmError:
                pass  # 경유 후보 하나가 실패해도 나머지로 계속

    # 브라우저와 같은 순서(바로 가는 길 → CCTV 경유 → 위험도 반영)로 모은 뒤 짧은 순 정렬
    cands = [c for c in (*direct, *vias_c, safe_c) if c is not None]
    cands.sort(key=lambda c: c["len"])
    fast, safe, reason = select_routes(cands)
    return {
        "engine": engine, "engineError": engine_error,
        "shortest": fast, "safe": safe, "reason": reason, "skipped": skipped,
        "candidates": [{"source": c["source"], "src": c["src"], "len": c["len"], "risk": c["risk"],
                        "verdict": c.get("verdict", "")} for c in cands],
    }


def route_item(r):
    """내부 경로 → API 응답 RouteItem (구현설계서 4.4.1)"""
    item = {
        "source": r["source"],
        "points": [{"lat": p["lat"], "lng": p["lng"]} for p in r["pts"]],
        "lengthM": js_round(r["len"]),
        "etaSec": js_round(r["len"] / C.WALK_MPS),
        "risk": r["risk"],
        "riskLevel": risk_level(r["risk"]),
        "stats": {k: r[k] for k in ("matchedPct", "lampPct", "alleyPct", "crimeHighM", "barZoneM", "motor")},
        "facilities": {"cctv": r["cameras"], "bell": r["bell"]},
        "darkMaxM": r["darkRunM"],
        "steps": r["steps"],
        "darkSegments": [{"startM": x["from"], "endM": x["to"]} for x in r["darkRuns"]],
    }
    if "why" in r:  # 안전 경로를 고른 근거 (화면의 근거 문구)
        item["basis"], item["why"] = r["basis"], r["why"]
    return item
