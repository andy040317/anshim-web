"""OSRM(도보 경로 엔진) 호출 (구현설계서 4.3 외부 연동)
주소는 환경변수 OSRM_URL. 정해지기 전에는 공개 도보 서버(routing.openstreetmap.de)를 쓴다.
  - 공개 서버 이용 규칙: 1초에 1번 이하 → OSRM_MIN_GAP_MS(기본 1100) 간격을 지킴. 팀 서버로 바꾸면 0
  - 호출 하나당 최대 2초 (OSRM_TIMEOUT_S)
파이썬 기본 라이브러리(urllib)만 써서 따로 설치할 것이 없다.
"""
import json
import threading
import time
import urllib.error
import urllib.request

from app.core import config


class OsrmError(Exception):
    """경로 서버 실패 (응답 오류·시간 초과·경로 없음). 메시지는 화면·기록에 그대로 씀"""


def route_url(base, coords, alternatives):
    """요청 주소. 좌표는 경도,위도 순서. 프로필 이름(driving)은 서버가 전처리 때 쓴 프로필(도보)로 계산됨"""
    c = ";".join(f"{p['lng']:.6f},{p['lat']:.6f}" for p in coords)
    return (base + "/route/v1/driving/" + c +
            "?overview=full&geometries=geojson&steps=true&alternatives=" + ("3" if alternatives else "false"))


class OsrmClient:
    def __init__(self, base_url=None, min_gap_ms=None, timeout_s=None, token=None):
        self.base = (base_url or config.OSRM_URL).rstrip("/")
        self.min_gap = (config.OSRM_MIN_GAP_MS if min_gap_ms is None else min_gap_ms) / 1000
        self.timeout = config.OSRM_TIMEOUT_S if timeout_s is None else timeout_s
        self.token = config.OSRM_TOKEN if token is None else token
        self._next_at = 0.0               # 다음 호출을 보내도 되는 시각 (time.monotonic 기준)
        self._lock = threading.Lock()     # 여러 요청이 동시에 와도 호출 간격을 지키게 함

    def wait_s(self):
        """지금 호출하면 간격 규칙 때문에 기다려야 하는 시간(초)"""
        return max(0.0, self._next_at - time.monotonic())

    def route(self, coords, alternatives, timeout_s=None):
        """경로 목록 (OSRM 응답의 routes). 실패하면 OsrmError"""
        with self._lock:
            w = self.wait_s()
            if w > 0:
                time.sleep(w)
            self._next_at = time.monotonic() + self.min_gap
        timeout = min(self.timeout, timeout_s) if timeout_s else self.timeout
        req = urllib.request.Request(route_url(self.base, coords, alternatives), headers={
            "User-Agent": "anshim-web/0.1 (capstone demo; https://github.com/andy040317/anshim-web)",  # 공개 서버 이용 규칙
            **({"X-OSRM-Token": self.token} if self.token else {}),
        })
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                data = json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            raise OsrmError(f"경로 서버 응답 오류 ({e.code})") from None
        except (TimeoutError, urllib.error.URLError, OSError) as e:
            if isinstance(e, TimeoutError) or "timed out" in str(e):
                raise OsrmError(f"경로 서버가 {timeout:g}초 넘게 응답하지 않아요") from None
            raise OsrmError("경로 서버 연결 실패") from None
        except ValueError:
            raise OsrmError("경로 서버 응답 형식 오류") from None
        if data.get("code") != "Ok" or not data.get("routes"):
            raise OsrmError(f"경로 서버 경로 탐색 실패 ({data.get('code')})")
        return data["routes"]


_default = None


def default_client():
    global _default
    if _default is None:
        _default = OsrmClient()
    return _default
