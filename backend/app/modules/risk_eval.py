"""M3 위험도 조회: 경로(점 목록) + 출발 시각 → 경로 위험도와 근거
프론트 src/lib/risk.js 의 routeRisk 를 그대로 옮겼다. 같은 경로·같은 시각이면 같은 결과가 나온다
(backend/tests/test_risk_eval.py 가 브라우저 계산 결과와 비교해서 확인).

데이터: DATA_DIR/risk/ (scripts/step5_export_web.py 가 만든 1km 칸 파일들)
  meta.json   칸 크기, 칸 목록, 시간대별 대구 평균 위험도(hourMean)
  t_x_y.json  칸 안 도로 구간들의 중점 좌표 + 24시간 위험도 + 보안등·골목·범죄주의·유흥주점 값
"""
import json
import math
import threading
from collections import OrderedDict

from app.core import config
from . import route_config as C
from .geo import js_round, sample_path

# 칸 안에서 가까운 구간을 빨리 찾기 위한 작은 격자 (도 단위, 약 55m × 54m)
_CELL_LAT = 0.0005
_CELL_LNG = 0.0006


class RiskDataMissing(Exception):
    """위험도 데이터 폴더가 없음 (DATA_DIR 확인)"""


class _Tile:
    """위험도 칸 하나. 메모리를 아끼려고 숫자 목록은 bytes 로 저장"""
    __slots__ = ("n", "lat", "lng", "risk", "lamp", "alley", "crime", "bar", "cells")

    def __init__(self, d):
        self.n = len(d["lat"])
        self.lat = [v / 1e5 for v in d["lat"]]   # 저장할 때 10만 배 한 정수 → 다시 도 단위
        self.lng = [v / 1e5 for v in d["lng"]]
        self.risk = bytes.fromhex(d["risk"])     # 16진수 2글자씩 = 구간 i 의 h 시 위험도 → risk[i*24 + h]
        self.lamp = bytes(d["lamp"])             # 보안등 있음 1 / 없음 0
        self.alley = bytes(d["alley"])           # 골목 점수 0~10 (클수록 좁은 길)
        self.crime = bytes(d["crime"])           # 범죄주의 등급 0~10
        self.bar = bytes(d.get("bar") or [0] * self.n)  # 100m 안 유흥주점 수 (예전 칸 파일엔 없을 수 있음)
        # 작은 격자 칸 → 그 안에 중점이 있는 구간 번호들 (번호 순서대로)
        self.cells = {}
        for i in range(self.n):
            k = (math.floor(self.lat[i] / _CELL_LAT), math.floor(self.lng[i] / _CELL_LNG))
            self.cells.setdefault(k, []).append(i)


class RiskData:
    """위험도 칸 파일 읽기 + 최근에 쓴 칸만 메모리에 남겨 두기(LRU)"""

    def __init__(self, data_dir, cache_size):
        self.dir = data_dir / "risk"
        self.cache_size = cache_size
        self._meta = None
        self._tiles = OrderedDict()   # 칸 번호 → _Tile (없는 칸은 None)
        self._lock = threading.Lock()  # 요청 여러 개가 동시에 칸을 읽을 때 꼬이지 않게

    def meta(self):
        if self._meta is None:
            path = self.dir / "meta.json"
            if not path.exists():
                raise RiskDataMissing(f"위험도 데이터가 없어요: {path}")
            m = json.loads(path.read_text(encoding="utf-8"))
            m["tileSet"] = set(m["tiles"])
            self._meta = m
        return self._meta

    def tile_key(self, lat, lng):
        m = self.meta()
        return f"{math.floor((lng - m['lng0']) / m['tileLng'])}_{math.floor((lat - m['lat0']) / m['tileLat'])}"

    def tile(self, key):
        """칸 하나 (도로가 없는 칸·읽기 실패는 None)"""
        if key not in self.meta()["tileSet"]:
            return None
        with self._lock:
            if key in self._tiles:
                self._tiles.move_to_end(key)  # 최근에 씀 → 맨 뒤로
                return self._tiles[key]
            try:
                t = _Tile(json.loads((self.dir / f"t_{key}.json").read_text(encoding="utf-8")))
            except (OSError, ValueError, KeyError):
                return None  # risk.js 처럼 읽기 실패한 칸은 저장하지 않고 다음에 다시 시도
            self._tiles[key] = t
            if len(self._tiles) > self.cache_size:
                self._tiles.popitem(last=False)  # 가장 오래 안 쓴 칸 버림
            return t


_default = None


def default_data():
    """서버 전체에서 함께 쓰는 위험도 데이터 (처음 쓸 때 만듦)"""
    global _default
    if _default is None:
        _default = RiskData(config.DATA_DIR, config.RISK_TILE_CACHE)
    return _default


def time_info(hour):
    """시간 구분 (화면 표시용). risk.js timeInfo 와 같은 문구"""
    night = hour in C.NIGHT_HOURS
    dark = hour in C.DARK_HOURS
    if night:
        label, desc = "심야 기준", "심야(22~04시): 골목·보안등에 더해 유흥주점 밀집 구간을 더 위험하게 계산"
    elif dark:
        label, desc = "야간 기준", "어두운 시간(18~06시): 골목과 보안등 유무를 위험도에 반영"
    else:
        label, desc = "주간 기준", "낮: 범죄주의구간·유동인구·CCTV·대피 거점 기준으로 계산"
    return {"night": night, "dark": dark, "label": label, "desc": desc}


def risk_level(r):
    """경로 평균 위험도 → 낮음·보통·높음"""
    if r < C.RISK_LEVELS["low"]:
        return "낮음"
    if r < C.RISK_LEVELS["mid"]:
        return "보통"
    return "높음"


def route_risk(pts, hour, data=None):
    """경로 위험도와 근거 (risk.js routeRisk 와 같은 결과)
    pts: [{"lat", "lng"}, ...], hour: 출발 시각(0~23, 한국 시간)
    """
    data = data or default_data()
    m = data.meta()
    samples = sample_path(pts, C.SAMPLE_M)

    # 점 주변 칸 (칸 경계 근처 구간도 찾을 수 있게 위아래·좌우로 35m 씩 넓혀서 네 모서리의 칸)
    d_lat = C.RISK_MATCH_M / 111320
    d_lng = C.RISK_MATCH_M / (111320 * math.cos((samples[0]["lat"] * math.pi) / 180))

    def keys_of(p):
        keys = []  # 순서를 지키며 중복 제거 (risk.js 의 [...new Set()] 과 같음)
        for la, ln in ((p["lat"] - d_lat, p["lng"] - d_lng), (p["lat"] - d_lat, p["lng"] + d_lng),
                       (p["lat"] + d_lat, p["lng"] - d_lng), (p["lat"] + d_lat, p["lng"] + d_lng)):
            k = data.tile_key(la, ln)
            if k not in keys:
                keys.append(k)
        return keys

    # 거리는 짧은 거리라 평면으로 계산 (위도 1도 = 111,320m, 경도는 출발점 위도로 줄임)
    kx = 111320 * math.cos((samples[0]["lat"] * math.pi) / 180)
    ky = 111320
    r2 = C.RISK_MATCH_M * C.RISK_MATCH_M
    # 35m 안의 구간이 들어 있을 수 있는 작은 격자 칸 범위
    di = math.ceil(C.RISK_MATCH_M / ky / _CELL_LAT)
    dj = math.ceil(C.RISK_MATCH_M / kx / _CELL_LNG)

    night = hour in C.NIGHT_HOURS
    dark = hour in C.DARK_HOURS
    risk_sum, matched, lamp, alley, crime_high, bar_zone, motor = 0, 0, 0, 0, 0, 0, False
    no_lamp = []  # 점마다 '보안등 없는 골목급 길(또는 자료 없음)'인지 → router 에서 CCTV·비상벨과 합쳐 어두운 길 판단

    for p in samples:
        # 가장 가까운 구간 찾기. 거리가 같으면 risk.js 와 같은 순서(칸 순서 → 구간 번호)에서 앞의 것
        best_t, best_i, best_d, best_pos = None, -1, r2, None
        ci, cj = math.floor(p["lat"] / _CELL_LAT), math.floor(p["lng"] / _CELL_LNG)
        for kpos, k in enumerate(keys_of(p)):
            t = data.tile(k)
            if t is None:
                continue
            for a in range(ci - di, ci + di + 1):
                for b in range(cj - dj, cj + dj + 1):
                    for i in t.cells.get((a, b), ()):
                        dx = (t.lng[i] - p["lng"]) * kx
                        dy = (t.lat[i] - p["lat"]) * ky
                        d = dx * dx + dy * dy
                        if d < best_d or (d == best_d and best_t is not None and (kpos, i) < best_pos):
                            best_t, best_i, best_d, best_pos = t, i, d, (kpos, i)
        if best_t is None:
            # 근처에 구간이 없으면 대구 평균 위험도 (어두운 길로 봄)
            risk_sum += m["hourMean"][hour]
            no_lamp.append(True)
            continue
        t, i = best_t, best_i
        r = t.risk[i * 24 + hour]
        risk_sum += r
        matched += 1
        if r >= 100:
            motor = True                      # 자동차전용도로
        if t.lamp[i]:
            lamp += 1
        no_lamp.append(not t.lamp[i] and t.alley[i] >= 8)  # 골목 점수 8 이상(골목·샛길·산길)이면서 보안등 없음
        if t.alley[i] >= 10:
            alley += 1
        if t.crime[i] >= 7:
            crime_high += 1
        if night and t.bar[i] >= 2:
            bar_zone += 1                     # 심야에 100m 안 유흥주점 2곳 이상 = 밀집 구간

    n = len(samples)

    def pct(v):
        return js_round((100 * v) / matched) if matched else 0

    return {
        "risk": js_round(risk_sum / n),               # 경로 평균 위험도 (0~100)
        "matchedPct": js_round((100 * matched) / n),  # 위험도 자료와 맞춘 점 비율
        "lampPct": pct(lamp),                         # 보안등 설치 구간 비율
        "alleyPct": pct(alley),                       # 골목 비율
        "crimeHighM": crime_high * C.SAMPLE_M,        # 범죄주의 7등급 이상 구간 길이(m)
        "barZoneM": bar_zone * C.SAMPLE_M,            # 심야 유흥업소 밀집 구간 길이(m), 낮에는 0
        "motor": motor,
        "samples": samples,                           # 20m 간격 점 (어두운 길 계산용)
        "noLamp": no_lamp if dark else None,          # 어두운 시간에만
    }
