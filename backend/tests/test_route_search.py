"""M4 경로 탐색 테스트
브라우저(src/lib/router.js · safepath.js) 계산 결과(fixtures/route_search.json)와 서버 계산 결과가 같은지 비교한다.
OSRM 은 비교 자료를 만들 때 저장해 둔 응답을 그대로 돌려주는 가짜로 바꿔서 부른다.
fixtures 파일은 node backend/tools/make_route_fixtures.mjs 로 만든다.
"""
import json
import time
from pathlib import Path

import pytest

from app.core import config
from app.modules import route_search as rs
from app.modules.facility_index import FacilityIndex
from app.modules.osrm_client import OsrmError, route_url
from app.modules.risk_eval import RiskData
from app.modules.safe_path import GraphData, find_safe_path

FIX = json.loads((Path(__file__).parent / "fixtures" / "route_search.json").read_text(encoding="utf-8"))
BROWSER_OSRM = "https://routing.openstreetmap.de/routed-foot"  # 비교 자료를 만들 때 src/config.js 의 ROUTER_URL
RISK = RiskData(config.DATA_DIR, 400)
GRAPH = GraphData(config.DATA_DIR)
FAC = FacilityIndex(config.DATA_DIR).load()


class RecordedOsrm:
    """저장된 응답을 돌려주는 가짜 OSRM. 브라우저가 부르지 않은 주소를 부르면 테스트 실패"""
    timeout = 2

    def __init__(self, recorded, delay=0.0):
        self.recorded, self.delay, self.calls = recorded, delay, []

    def wait_s(self):
        return 0.0

    def route(self, coords, alternatives, timeout_s=None):
        url = route_url(BROWSER_OSRM, coords, alternatives)
        self.calls.append(url)
        if self.delay:
            time.sleep(self.delay)
        assert url in self.recorded, f"브라우저와 다른 OSRM 요청: {url}"
        rec = self.recorded[url]
        if rec["status"] != 200:
            raise OsrmError(f"경로 서버 응답 오류 ({rec['status']})")
        if rec["body"]["code"] != "Ok":
            raise OsrmError(f"경로 서버 경로 탐색 실패 ({rec['body']['code']})")
        return rec["body"]["routes"]


def _summary(r):
    return {k: r[k] for k in ("len", "risk", "matchedPct", "lampPct", "alleyPct", "crimeHighM", "barZoneM",
                              "motor", "cameras", "bell", "darkRunM")}


def test_data_version_matches_fixture():
    assert RISK.meta()["version"] == FIX["dataVersion"] and GRAPH.meta()["version"] == FIX["graphVersion"], \
        "public/data 가 바뀜 → node backend/tools/make_route_fixtures.mjs 다시 실행"


@pytest.mark.parametrize("case", FIX["cases"], ids=[c["name"] for c in FIX["cases"]])
def test_same_as_browser(case):
    for hour, want in case["hours"].items():
        h = int(hour)
        # 위험도 반영 탐색 결과
        sp = find_safe_path(case["start"], case["dest"], h, GRAPH)
        if want["safePath"] is None:
            assert sp is None, f"{h}시 위험도 반영 탐색"
        else:
            w = want["safePath"]
            assert sp is not None and (sp["k"], sp["tiles"], len(sp["pts"])) == (w["k"], w["tiles"], w["nPts"]), f"{h}시 위험도 반영 탐색"
            assert abs(sp["len"] - w["len"]) < 1e-6 and abs(sum(p["lat"] + p["lng"] for p in sp["pts"]) - w["ptsSum"]) < 1e-6

        # 경로 추천 전체 (시간 제한 없이 → 브라우저처럼 후보를 모두 만듦)
        got = rs.recommend_routes(case["start"], case["dest"], h, RecordedOsrm(FIX["osrm"]),
                                  fac=FAC, risk_data=RISK, graph_data=GRAPH)
        assert got["engine"] == want["engine"] and got["engineError"] == want["engineError"]
        assert got["reason"] == want["reason"], f"{h}시 사유"
        routes = [got["safe"], got["shortest"]] if got["safe"] else [got["shortest"]]
        assert len(routes) == len(want["routes"])
        for g, w in zip(routes, want["routes"]):
            gs, ws = _summary(g), {k: w[k] for k in _summary(g)}
            assert abs(gs.pop("len") - ws.pop("len")) < 1e-6
            assert gs == ws, f"{h}시 {w['name']}"
            assert g["src"] == w.get("src") or (g["source"] == "straight" and w.get("src") is None)  # 브라우저 직선 경로는 src 없음
            assert g.get("why") == w["why"] and g.get("basis") == w["basis"]
            assert len(g["pts"]) == w["nPts"] and abs(sum(p["lat"] + p["lng"] for p in g["pts"]) - w["ptsSum"]) < 1e-6
            assert len(g["steps"]) == w["nSteps"]
            assert g["darkRuns"] == w["dark"]
        # 후보별 판정 (브라우저 API 기록과 같은 문구)
        lines = [f"{c['src']} · {rs.fmt_dist(c['len'])} · 위험도 {c['risk']} → {c['verdict']}" for c in got["candidates"]]
        want_lines = [s.replace("undefined", got["candidates"][0]["src"], 1) if s.startswith("undefined") else s
                      for s in want["candidates"]]
        assert lines == want_lines, f"{h}시 후보 판정"


def test_fixture_covers_reasons():
    reasons = {v["reason"] for c in FIX["cases"] for v in c["hours"].values()}
    assert {None, "noAlt", "smallDiff", "tooDark"} <= reasons


def test_deadline_keeps_answer_within_time():
    # OSRM 이 한 번에 0.8초 걸려도 3초 목표 안에 응답하고, 못 만든 후보는 skipped 에 남김
    # (OSRM 을 4번 부르는 경우 = 바로 가는 길 + CCTV 경유 2 + 위험도 반영 → 0.8 × 4 = 3.2초라 다 못 부름)
    def calls(c):
        o = RecordedOsrm(FIX["osrm"])
        rs.recommend_routes(c["start"], c["dest"], 21, o, fac=FAC, risk_data=RISK, graph_data=GRAPH)
        return len(o.calls)
    case = next(c for c in FIX["cases"] if calls(c) >= 4)
    t0 = time.monotonic()
    got = rs.recommend_routes(case["start"], case["dest"], 21, RecordedOsrm(FIX["osrm"], delay=0.8),
                              deadline_s=3, fac=FAC, risk_data=RISK, graph_data=GRAPH)
    assert time.monotonic() - t0 < 3.3
    assert got["shortest"] is not None
    assert got["skipped"]


def test_fmt_dist_matches_js():
    # toFixed(1) 은 딱 중간(1.25)이면 올림
    assert [rs.fmt_dist(v) for v in (3, 994, 995, 1250, 1349)] == ["10m", "990m", "1.0km", "1.3km", "1.3km"]
