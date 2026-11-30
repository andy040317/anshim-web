"""위험도 반영 길 찾기 (구현설계서 6.5 위험도 반영 탐색)
프론트 src/lib/safepath.js 의 findSafePath 를 옮겼다. 같은 출발·도착·시각이면 같은 길이 나온다.

데이터: DATA_DIR/graph/ (scripts/step6_export_graph.py 가 만든 도로망 칸 파일)
방법
  1) 출발·도착을 감싸는 범위의 도로망 칸들을 불러옴
  2) 길마다 비용 = (길이 + 어두운 길 가산) × e^(k × (위험도 − 평균) / 10)  → 위험할수록 비용이 커서 피해 감
  3) 비용이 가장 작은 길(다익스트라)을 찾고, 최단 거리보다 30% 넘게 길면 k 를 줄여서 다시 찾음
"""
import json
import math
import threading
from collections import OrderedDict

from app.core import config
from . import route_config as C
from .geo import dist_m

_JS_INDEX_MAX = 2 ** 32 - 1


def _js_key_order(keys):
    """자바스크립트 Object.entries 의 키 순서 흉내:
    배열 번호처럼 생긴 키(2^32-1 미만 정수)는 작은 수부터, 나머지는 파일에 적힌 순서.
    교차점 순서가 같아야 거리가 같은 교차점이 있을 때 브라우저와 같은 쪽을 고름"""
    small, rest = [], []
    for k in keys:
        if k.isdigit() and (k == "0" or k[0] != "0") and int(k) < _JS_INDEX_MAX:
            small.append(k)
        else:
            rest.append(k)
    small.sort(key=int)
    return small + rest


class _MinHeap:
    """safepath.js 의 MinHeap 과 같은 방식의 최소 힙.
    파이썬 heapq 는 비용이 같을 때 꺼내는 순서가 달라서, 같은 길을 고르도록 똑같이 옮김"""

    def __init__(self):
        self.a = []

    def push(self, item):
        a = self.a
        a.append(item)
        i = len(a) - 1
        while i > 0:
            p = (i - 1) >> 1
            if a[p][0] <= a[i][0]:
                break
            a[p], a[i] = a[i], a[p]
            i = p

    def pop(self):
        a = self.a
        top = a[0]
        last = a.pop()
        if a:
            a[0] = last
            i, n = 0, len(a)
            while True:
                l = i * 2 + 1
                r = l + 1
                m = i
                if l < n and a[l][0] < a[m][0]:
                    m = l
                if r < n and a[r][0] < a[m][0]:
                    m = r
                if m == i:
                    break
                a[m], a[i] = a[i], a[m]
                i = m
        return top


def _dijkstra(adj, start, goal, cost_of):
    """start → goal 까지 비용 합이 가장 작은 길 (교차점 id 목록). 없으면 None"""
    dist = {start: 0}
    prev = {}
    heap = _MinHeap()
    heap.push((0, start))
    while heap.a:
        d, n = heap.pop()
        if n == goal:
            break
        if d > dist[n]:
            continue  # 이미 더 싼 길로 처리한 교차점
        for e in adj.get(n, ()):
            c = cost_of(e)
            if c == math.inf:
                continue
            nd = d + c
            if nd < dist.get(e[0], math.inf):
                dist[e[0]] = nd
                prev[e[0]] = n
                heap.push((nd, e[0]))
    if goal not in dist:
        return None
    path = [goal]
    while path[0] != start:
        path.insert(0, prev[path[0]])
    return path


class GraphData:
    """도로망 칸 파일 읽기 + 최근에 쓴 칸만 메모리에 남겨 두기(LRU)"""

    def __init__(self, data_dir, cache_size=120):
        self.dir = data_dir / "graph"
        self.cache_size = cache_size
        self._meta = None
        self._tiles = OrderedDict()
        self._lock = threading.Lock()

    def meta(self):
        if self._meta is None:
            path = self.dir / "meta.json"
            if not path.exists():
                return None  # 도로망 데이터가 없으면 위험도 반영 탐색만 생략
            m = json.loads(path.read_text(encoding="utf-8"))
            m["tileSet"] = set(m["tiles"])
            self._meta = m
        return self._meta

    def tile(self, key):
        """칸 하나 → (교차점 [(id, 좌표)], 간선 [(u, v, 길이, 24시간 위험도 bytes, 어두운 길이, 차도)])"""
        with self._lock:
            if key in self._tiles:
                self._tiles.move_to_end(key)
                return self._tiles[key]
            try:
                t = json.loads((self.dir / f"g_{key}.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return None
            nodes = t["nodes"]
            parsed = (
                [(k, {"lat": nodes[k][0] / 1e5, "lng": nodes[k][1] / 1e5}) for k in _js_key_order(list(nodes))],
                [(str(u), str(v), ln, bytes.fromhex(rh), dark, motor) for u, v, ln, rh, dark, motor in t["edges"]],
            )
            self._tiles[key] = parsed
            if len(self._tiles) > self.cache_size:
                self._tiles.popitem(last=False)
            return parsed


_default = None


def default_graph():
    global _default
    if _default is None:
        _default = GraphData(config.DATA_DIR)
    return _default


def find_safe_path(start, dest, hour, data=None):
    """출발·도착 → 위험도 반영 경로 {"pts", "len", "k", "tiles"} (못 찾으면 None)"""
    data = data or default_graph()
    m = data.meta()
    if m is None:
        return None
    direct = dist_m(start, dest)
    # 불러올 범위: 출발·도착을 감싸는 사각형 + 여유 (직선거리의 30%, 0.8~4km)
    pad_m = min(4000, max(800, direct * 0.3))
    pad_lat = pad_m / 111320
    pad_lng = pad_m / (111320 * math.cos((start["lat"] * math.pi) / 180))
    x0 = math.floor((min(start["lng"], dest["lng"]) - pad_lng - m["lng0"]) / m["tileLng"])
    x1 = math.floor((max(start["lng"], dest["lng"]) + pad_lng - m["lng0"]) / m["tileLng"])
    y0 = math.floor((min(start["lat"], dest["lat"]) - pad_lat - m["lat0"]) / m["tileLat"])
    y1 = math.floor((max(start["lat"], dest["lat"]) + pad_lat - m["lat0"]) / m["tileLat"])
    keys = [f"{x}_{y}" for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) if f"{x}_{y}" in m["tileSet"]]
    if not keys or len(keys) > C.SAFE_MAX_TILES:
        return None
    tiles = [t for t in (data.tile(k) for k in keys) if t is not None]

    # 교차점 좌표 + 연결 목록 (걷는 길은 양방향). 간선 = (도착 교차점, 길이, 위험도, 어두운 길이, 차도)
    pos, adj = {}, {}
    for nodes, edges in tiles:
        for nid, p in nodes:
            pos[nid] = p
        for u, v, ln, risk24, dark_len, motor in edges:
            r = risk24[hour]
            adj.setdefault(u, []).append((v, ln, r, dark_len, motor))
            adj.setdefault(v, []).append((u, ln, r, dark_len, motor))

    def nearest(p):
        """가장 가까운 교차점 (300m 넘게 떨어져 있으면 포기)"""
        best, bd = None, math.inf
        for nid, q in pos.items():
            if nid not in adj:
                continue
            d = dist_m(p, q)
            if d < bd:
                bd, best = d, nid
        return best if bd <= 300 else None

    a, b = nearest(start), nearest(dest)
    if not a or not b or a == b:
        return None

    def len_of(path):
        s = 0
        for i in range(1, len(path)):
            s += dist_m(pos[path[i - 1]], pos[path[i]])
        return s

    shortest = _dijkstra(adj, a, b, lambda e: math.inf if e[4] else e[1])
    if not shortest:
        return None
    L0 = len_of(shortest)

    dark = hour in C.DARK_HOURS
    base = m["hourMean"][hour]
    # k 를 큰 값(위험도 중시)부터 시도 → 우회 한도 안에 드는 첫 경로 사용
    for k in (4, 2, 1, 0.5):
        def cost(e, k=k):
            if e[4]:
                return math.inf  # 자동차전용도로는 걷지 않음
            ln = e[1] + (e[3] * (C.SAFE_DARK_MULT - 1) if dark else 0)  # 밤에는 어두운 길을 더 길게 친 셈
            return ln * math.exp((k * (min(e[2], 90) - base)) / 10)

        path = _dijkstra(adj, a, b, cost)
        if path:
            length = len_of(path)
            if length <= L0 * (1 + C.DETOUR_LIMIT):
                return {"pts": [pos[n] for n in path], "len": length, "k": k, "tiles": len(keys)}
    return None
