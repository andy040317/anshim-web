"""M3 위험도 조회 테스트
브라우저(src/lib/risk.js) 계산 결과(fixtures/route_risk.json)와 서버 계산 결과가 같은지 비교한다.
fixtures 파일은 node backend/tools/make_route_fixtures.mjs 로 만든다.
"""
import json
import math
from pathlib import Path

import pytest

from app.core import config
from app.modules import risk_eval
from app.modules.geo import dist_m, js_round, path_length, sample_path

FIX = json.loads((Path(__file__).parent / "fixtures" / "route_risk.json").read_text(encoding="utf-8"))
DATA = risk_eval.RiskData(config.DATA_DIR, 400)


def _pts(raw):
    return [{"lat": la, "lng": ln} for la, ln in raw]


def test_data_version_matches_fixture():
    # 위험도 칸을 다시 만들면 브라우저 결과도 다시 저장해야 비교가 의미 있음
    assert DATA.meta()["version"] == FIX["dataVersion"], \
        "public/data/risk 가 바뀜 → node backend/tools/make_route_fixtures.mjs 다시 실행"


@pytest.mark.parametrize("route", FIX["routes"], ids=[r["name"] for r in FIX["routes"]])
def test_same_as_browser(route):
    pts = _pts(route["pts"])
    for hour, want in route["hours"].items():
        got = risk_eval.route_risk(pts, int(hour), DATA)
        # 20m 간격 점: 개수·구간 번호는 똑같이, 좌표는 0.1mm 이내
        assert len(got["samples"]) == len(route["samples"])
        for g, (la, ln, seg) in zip(got["samples"], route["samples"]):
            assert g["seg"] == seg
            assert abs(g["lat"] - la) < 1e-9 and abs(g["lng"] - ln) < 1e-9
        no_lamp = None if got["noLamp"] is None else "".join("1" if v else "0" for v in got["noLamp"])
        assert no_lamp == want["noLamp"], f"{hour}시 어두운 길 점"
        for k in ("risk", "matchedPct", "lampPct", "alleyPct", "crimeHighM", "barZoneM", "motor"):
            assert got[k] == want[k], f"{hour}시 {k}"


def test_fixture_covers_special_cases():
    # 비교 자료에 자동차전용도로·심야 유흥주점·자료 없는 구간이 들어 있어야 해당 계산까지 확인됨
    hours = [h for r in FIX["routes"] for h in r["hours"].values()]
    assert any(h["motor"] for h in hours)
    assert any(h["barZoneM"] > 0 for h in hours)
    assert any(h["matchedPct"] < 50 for h in hours)


def test_js_round_rounds_half_up():
    # 자바스크립트 Math.round 와 같아야 함 (파이썬 round(2.5) 는 2)
    assert [js_round(v) for v in (2.5, 3.5, -2.5, 2.49, 0)] == [3, 4, -2, 2, 0]


def test_sample_path_step():
    a, b = {"lat": 35.87, "lng": 128.60}, {"lat": 35.871, "lng": 128.60}  # 약 111m
    s = sample_path([a, b], 20)
    assert len(s) == math.floor(path_length([a, b]) / 20) + 1
    assert dist_m(s[0], a) == 0 and abs(dist_m(s[1], a) - 20) < 1e-6


def test_time_info_and_level():
    assert risk_eval.time_info(23)["label"] == "심야 기준"
    assert risk_eval.time_info(19)["label"] == "야간 기준"
    assert risk_eval.time_info(14)["label"] == "주간 기준"
    assert [risk_eval.risk_level(v) for v in (44, 45, 54, 55)] == ["낮음", "보통", "보통", "높음"]


def test_tile_cache_keeps_recent_only():
    data = risk_eval.RiskData(config.DATA_DIR, 2)
    keys = sorted(data.meta()["tiles"])[:3]
    for k in keys:
        assert data.tile(k) is not None
    assert list(data._tiles) == keys[1:]  # 가장 오래된 칸은 버림
    assert data.tile("9999_9999") is None  # 도로 없는 칸


def test_missing_data_dir(tmp_path):
    with pytest.raises(risk_eval.RiskDataMissing):
        risk_eval.RiskData(tmp_path, 10).meta()
