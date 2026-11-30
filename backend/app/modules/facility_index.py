"""안전시설 위치 + 주변 검색 (경로 계산용, 메모리에 올려 둠)
프론트 src/lib/facilities.js 의 nearby·nearest·shelterCandidates 를 옮겼다.
경로 근처 CCTV·비상벨 세기, 어두운 길 판단, CCTV 밀집 경유지 고르기, 대피 후보 찾기에 쓴다.

데이터: DATA_DIR/*.json (scripts/prepare_data.py, prepare_map_layers.py 결과)
종류(type): cctv(n=대수) · bell · lamp(n=개수) · police · fire · store
"""
import json
import math
import threading

from app.core import config
from .geo import dist_m

CELL = 0.002  # 격자 한 칸 크기(도). 위도 방향 약 220m — facilities.js 와 같음
TYPES = ("cctv", "bell", "lamp", "police", "fire", "store")
NAMES = {"cctv": "CCTV", "bell": "안전비상벨", "lamp": "보안등", "police": "지구대·파출소", "fire": "119안전센터", "store": "편의점"}


def _cell(v):
    return math.floor(v / CELL)


class FacilityIndex:
    """시설 목록 + 격자 색인. 시설 하나 = dict (type, lat, lng, 그 밖의 값), 'i' 는 종류 안 순번"""

    def __init__(self, data_dir):
        self.dir = data_dir
        self.items = {}     # 종류 → [시설 dict, ...]
        self.index = {}     # 종류 → {(i, j): [시설, ...]}
        self._lock = threading.Lock()

    def _read(self, name, required=True):
        path = self.dir / f"{name}.json"
        if not path.exists():
            if required:
                raise FileNotFoundError(f"{path} 없음")
            return []
        return json.loads(path.read_text(encoding="utf-8"))

    def _convert(self, t):
        """종류별 파일 → 시설 목록 (facilities.js loadFacilities 와 같은 변환)"""
        if t == "cctv":
            return [{"type": "cctv", "lat": a, "lng": b, "n": n} for a, b, n in self._read("cctv")]
        if t == "bell":
            return [{"type": "bell", "lat": a, "lng": b, "n": n} for a, b, n in self._read("bells")]
        if t == "lamp":
            return [{"type": "lamp", "lat": a, "lng": b, "n": n} for a, b, n in self._read("lamps", False)]
        if t == "police":
            return [{"type": "police", **p} for p in self._read("police", False)]
        if t == "fire":  # 좌표가 없는 119안전센터(예전 자료)는 위치 검색에서 빠짐
            return [{"type": "fire", **f, "lat": f.get("lat"), "lng": f.get("lng")} for f in self._read("fire119")]
        return [{"type": "store", "lat": a, "lng": b, "name": nm, "brand": br} for a, b, nm, br in self._read("stores", False)]

    def _ensure(self, t):
        """종류별로 처음 쓸 때 한 번만 읽고 격자 색인을 만듦 (보안등 6만 개는 지도 표시에만 써서 필요할 때만)"""
        if t in self.items:
            return
        with self._lock:
            if t in self.items:
                return
            lst = self._convert(t)
            m = {}
            for i, f in enumerate(lst):
                f["i"] = i  # 같은 좌표의 시설도 따로 세기 위한 번호
                if f["lat"] is None:
                    continue
                m.setdefault((_cell(f["lat"]), _cell(f["lng"])), []).append(f)
            self.index[t] = m
            self.items[t] = lst

    def load(self, types=("cctv", "bell")):
        """미리 읽어 둘 종류 (기본: 경로 계산에 쓰는 CCTV·비상벨)"""
        for t in types:
            self._ensure(t)
        return self

    def nearby(self, type_, p, radius):
        """점 p 주변 radius(m) 안의 시설 (facilities.js nearby 와 같은 순서로 돌려줌)"""
        self._ensure(type_)
        idx = self.index[type_]
        d_lat = radius / 111320
        d_lng = radius / (111320 * math.cos((p["lat"] * math.pi) / 180))
        out = []
        for i in range(_cell(p["lat"] - d_lat), _cell(p["lat"] + d_lat) + 1):
            for j in range(_cell(p["lng"] - d_lng), _cell(p["lng"] + d_lng) + 1):
                for f in idx.get((i, j), ()):
                    if dist_m(p, f) <= radius:
                        out.append(f)
        return out

    def any_near(self, type_, p, radius):
        """반경 안에 하나라도 있는지 (nearby(...).length > 0 과 같음, 찾으면 바로 멈춰서 빠름)"""
        self._ensure(type_)
        idx = self.index[type_]
        d_lat = radius / 111320
        d_lng = radius / (111320 * math.cos((p["lat"] * math.pi) / 180))
        for i in range(_cell(p["lat"] - d_lat), _cell(p["lat"] + d_lat) + 1):
            for j in range(_cell(p["lng"] - d_lng), _cell(p["lng"] + d_lng) + 1):
                for f in idx.get((i, j), ()):
                    if dist_m(p, f) <= radius:
                        return True
        return False

    def shelter_candidates(self, p, count=3, radius=3000, per_type=2):
        """SOS 대피 후보: 편의점·지구대/파출소·119안전센터·비상벨 중 가까운 순 count 곳 (종류별 최대 per_type 곳)"""
        found = []
        for t in ("store", "police", "fire", "bell"):
            near = sorted(({**f, "d": dist_m(p, f)} for f in self.nearby(t, p, radius)), key=lambda f: f["d"])
            found.extend(near[:per_type])
        found.sort(key=lambda f: f["d"])
        return found[:count]

    def in_bounds(self, type_, sw, ne):
        """지도 화면 범위 안의 시설"""
        self._ensure(type_)
        return [f for f in self.items[type_]
                if f["lat"] is not None and sw["lat"] <= f["lat"] <= ne["lat"] and sw["lng"] <= f["lng"] <= ne["lng"]]


_default = None


def default_index():
    global _default
    if _default is None:
        _default = FacilityIndex(config.DATA_DIR)
    return _default
