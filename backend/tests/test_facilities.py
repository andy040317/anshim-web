"""안전시설 테스트 (GET /facilities, GET /facilities/shelters, 시설 데이터 넣기)"""
import json
import random

from sqlalchemy import func, select

from app.core import config
from app.core.db import SessionLocal, engine
from app.models import BatchRun, Facility
from app.modules.facility_index import FacilityIndex
from app.modules.facility_seed import seed_facilities

from .conftest import join


def write_small_data(d):
    """작은 시험용 시설 파일"""
    files = {
        "cctv": [[35.8700, 128.6000, 3], [35.9000, 128.7000, 1]],
        "bells": [[35.8705, 128.6005, 1]],
        "lamps": [[35.8701, 128.6001, 2]],
        "police": [{"name": "중앙지구대", "kind": "지구대", "addr": "", "lat": 35.8720, "lng": 128.6010}],
        "fire119": [{"name": "중부119안전센터", "station": "", "addr": "", "tel": "", "lat": 35.8690, "lng": 128.5990}],
        "stores": [[35.8702, 128.6002, "CU 중앙점", "CU"], [35.8703, 128.6003, "GS25 중앙점", "GS25"],
                   [35.8704, 128.6004, "세븐일레븐 중앙점", "세븐일레븐"]],
    }
    for name, rows in files.items():
        (d / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")


def count_rows():
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(Facility))


def test_seed_skips_same_version(client, tmp_path):
    write_small_data(tmp_path)
    assert seed_facilities(engine, tmp_path)[0] == "loaded" and count_rows() == 9
    assert seed_facilities(engine, tmp_path)[0] == "skipped"  # 내용이 같으면 다시 넣지 않음
    (tmp_path / "bells.json").write_text("[[35.87, 128.60, 1], [35.88, 128.61, 1]]", encoding="utf-8")
    assert seed_facilities(engine, tmp_path)[0] == "loaded" and count_rows() == 10  # 바뀌면 통째로 다시
    with SessionLocal() as db:
        assert [r.status for r in db.scalars(select(BatchRun))] == ["ok", "ok"]


def test_list_in_bounds(client, tmp_path):
    write_small_data(tmp_path)
    seed_facilities(engine, tmp_path)
    h = join(client)
    q = {"minLat": 35.86, "maxLat": 35.88, "minLng": 128.59, "maxLng": 128.61}
    assert client.get("/facilities", params=q).status_code == 401
    items = client.get("/facilities", params=q, headers=h).json()["items"]
    assert len(items) == 8  # 범위 밖 CCTV 1곳 제외
    cctv = next(i for i in items if i["type"] == "cctv")
    assert cctv == {"type": "cctv", "lat": 35.87, "lng": 128.6, "count": 3}
    store = next(i for i in items if i["type"] == "store")
    assert store["name"] == "CU 중앙점" and store["brand"] == "CU" and "count" not in store
    only = client.get("/facilities", params={**q, "types": "police,fire"}, headers=h).json()["items"]
    assert sorted(i["type"] for i in only) == ["fire", "police"]
    assert client.get("/facilities", params={**q, "types": "cafe"}, headers=h).status_code == 422
    assert client.get("/facilities", params={**q, "minLat": 35.9}, headers=h).status_code == 422  # 최소 > 최대


def test_shelters_per_type_limit(client, tmp_path):
    write_small_data(tmp_path)
    seed_facilities(engine, tmp_path)
    h = join(client)
    items = client.get("/facilities/shelters", params={"lat": 35.8700, "lng": 128.6000}, headers=h).json()["items"]
    # 가장 가까운 3곳은 편의점 3곳이지만, 종류별 최대 2곳이라 편의점 2 + 비상벨 1
    assert [i["type"] for i in items] == ["store", "store", "bell"]
    assert items[2]["name"] == "안전비상벨" and items[0]["distM"] < items[1]["distM"] <= items[2]["distM"]
    far = client.get("/facilities/shelters", params={"lat": 36.3, "lng": 128.95}, headers=h).json()["items"]
    assert far == []  # 3km 안 후보 없음
    r = client.get("/facilities/shelters", params={"lat": 37.56, "lng": 126.97}, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "OUT_OF_AREA"


def test_shelters_same_as_browser_method(client):
    # 실제 시설 데이터로: DB 조회 결과 = 브라우저 shelterCandidates 를 옮긴 계산(FacilityIndex) 결과
    seed_facilities(engine, config.DATA_DIR)
    h = join(client)
    idx = FacilityIndex(config.DATA_DIR)
    rnd = random.Random(5)
    for _ in range(25):
        p = {"lat": rnd.uniform(35.80, 35.95), "lng": rnd.uniform(128.50, 128.70)}
        got = client.get("/facilities/shelters", params=p, headers=h).json()["items"]
        want = idx.shelter_candidates(p)
        assert [(g["type"], g["lat"], g["lng"]) for g in got] == [(w["type"], w["lat"], w["lng"]) for w in want]
