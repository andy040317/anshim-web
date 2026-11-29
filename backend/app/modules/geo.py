"""위도·경도 계산 도우미 (거리 단위: m). 점은 {"lat": .., "lng": ..} dict
프론트 src/lib/geo.js 와 계산 순서까지 같게 옮겼다 → 같은 입력이면 같은 숫자가 나온다.
"""
import math

R = 6371000  # 지구 반지름 (m)


def to_rad(d):
    return (d * math.pi) / 180


def js_round(x):
    """자바스크립트 Math.round 와 같은 반올림 (0.5 는 올림).
    파이썬 round() 는 0.5 를 짝수 쪽으로 보내서(2.5 → 2) 결과가 달라지므로 쓰지 않음"""
    f = math.floor(x)
    return f + 1 if x - f >= 0.5 else f


def dist_m(a, b):
    """두 점 사이 거리 (하버사인 공식)"""
    d_lat = to_rad(b["lat"] - a["lat"])
    d_lng = to_rad(b["lng"] - a["lng"])
    s = math.sin(d_lat / 2) ** 2 + math.cos(to_rad(a["lat"])) * math.cos(to_rad(b["lat"])) * math.sin(d_lng / 2) ** 2
    return 2 * R * math.asin(math.sqrt(s))


def path_length(pts):
    """경로(점 목록) 전체 길이"""
    s = 0
    for i in range(1, len(pts)):
        s += dist_m(pts[i - 1], pts[i])
    return s


def _lerp(a, b, t, seg):
    return {"lat": a["lat"] + (b["lat"] - a["lat"]) * t, "lng": a["lng"] + (b["lng"] - a["lng"]) * t, "seg": seg}


def point_along(pts, d):
    """경로 위에서 출발점부터 d(m) 간 지점. seg = 지나는 구간 번호"""
    acc = 0
    n = len(pts)
    for i in range(1, n):
        L = dist_m(pts[i - 1], pts[i])
        if acc + L >= d or i == n - 1:
            t = 0 if L == 0 else min(1, max(0, (d - acc) / L))
            return _lerp(pts[i - 1], pts[i], t, i - 1)
        acc += L
    return {"lat": pts[0]["lat"], "lng": pts[0]["lng"], "seg": 0}


def sample_path(pts, step):
    """경로를 step(m) 간격의 점들로 나누기.
    geo.js 처럼 거리마다 point_along 을 부른 것과 같은 결과를, 처음부터 다시 더하지 않고 한 번에 구함"""
    n = len(pts)
    if n < 2:  # 점이 하나뿐이면 그 점 하나
        return [{"lat": pts[0]["lat"], "lng": pts[0]["lng"], "seg": 0}]
    lens = [dist_m(pts[i - 1], pts[i]) for i in range(1, n)]
    total = 0
    for L in lens:  # path_length 와 같은 순서로 더해야 소수점까지 같음
        total += L
    out = []
    i, acc = 1, 0  # i = 지금 보는 구간(pts[i-1]→pts[i]), acc = 그 앞까지 길이
    d = 0
    while d <= total:
        # point_along 과 같은 조건으로 구간을 찾음: acc + L >= d 이거나 마지막 구간
        while not (acc + lens[i - 1] >= d or i == n - 1):
            acc += lens[i - 1]
            i += 1
        L = lens[i - 1]
        t = 0 if L == 0 else min(1, max(0, (d - acc) / L))
        out.append(_lerp(pts[i - 1], pts[i], t, i - 1))
        d += step
    if not out:
        out.append(pts[0])
    return out


def _dist_to_seg_m(p, a, b):
    """점과 선분 사이 거리 (가까운 거리라 평면으로 계산)"""
    kx, ky = 111320 * math.cos(to_rad(p["lat"])), 111320
    ax, ay = (a["lng"] - p["lng"]) * kx, (a["lat"] - p["lat"]) * ky
    bx, by = (b["lng"] - p["lng"]) * kx, (b["lat"] - p["lat"]) * ky
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = -(ax * dx + ay * dy) / L2 if L2 else 0
    t = max(0, min(1, t))
    return math.hypot(ax + dx * t, ay + dy * t)


def dist_to_path_m(p, pts):
    """점과 경로 사이 가장 가까운 거리"""
    m = math.inf
    for i in range(1, len(pts)):
        m = min(m, _dist_to_seg_m(p, pts[i - 1], pts[i]))
    return m


def project_on_path(pts, p):
    """점 p 를 경로 위에 맞추기 → {"along": 출발점부터 경로 거리, "off": 경로까지 거리}"""
    kx, ky = 111320 * math.cos(to_rad(p["lat"])), 111320
    best_along, best_off, acc = 0, math.inf, 0
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        ax, ay = (a["lng"] - p["lng"]) * kx, (a["lat"] - p["lat"]) * ky
        dx, dy = (b["lng"] - a["lng"]) * kx, (b["lat"] - a["lat"]) * ky
        L2 = dx * dx + dy * dy
        L = math.sqrt(L2)
        t = -(ax * dx + ay * dy) / L2 if L2 else 0
        t = max(0, min(1, t))
        off = math.hypot(ax + dx * t, ay + dy * t)
        if off < best_off:
            best_along, best_off = acc + L * t, off
        acc += L
    return {"along": best_along, "off": best_off}


def in_daegu(p, bounds):
    return bounds["latMin"] <= p["lat"] <= bounds["latMax"] and bounds["lngMin"] <= p["lng"] <= bounds["lngMax"]
