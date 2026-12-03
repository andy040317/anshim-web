"""대구 바깥 경계선 만들기 (지도에 대구 경계선을 그릴 때 사용)

입력: data_sources/대구_행정동_경계_ver20251231.geojson  (행정동 150개 경계)
출력: public/data/daegu_outline.json                       (대구 전체 바깥선, 웹에서 바로 읽음)

하는 일
  1) 행정동 경계를 모두 합쳐(union) 대구 전체 모양 하나로 만듦 → 동과 동 사이 선은 사라지고 바깥선만 남음
  2) 점 개수를 줄임(simplify, 약 15m 오차) → 파일이 작아져 지도가 빨리 뜸
  3) 바깥선 좌표를 [[위도, 경도], ...] 목록으로 저장 (모양이 여러 조각이면 조각마다 목록 하나)

실행 (프로젝트 맨 위 폴더에서): python scripts/make_daegu_outline.py
행정동 경계 파일이 새로 나오면 파일 이름만 바꿔서 다시 실행
"""
import json
from pathlib import Path

from shapely.geometry import shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'data_sources' / '대구_행정동_경계_ver20251231.geojson'
OUT = ROOT / 'public' / 'data' / 'daegu_outline.json'
TOLERANCE = 0.00015  # 단순화 허용 오차(도). 위도 방향 약 15m — 시 전체를 볼 때 차이가 안 보이는 정도
MIN_AREA = 1e-6      # 이보다 작은 조각(합칠 때 생긴 아주 작은 틈 등)은 버림


def main():
    data = json.loads(SRC.read_text(encoding='utf-8'))
    # buffer(0): 경계가 살짝 겹치거나 꼬인 도형을 바로잡는 관용 방법
    shapes = [shape(f['geometry']).buffer(0) for f in data['features']]
    merged = unary_union(shapes).simplify(TOLERANCE, preserve_topology=True)
    parts = list(merged.geoms) if merged.geom_type == 'MultiPolygon' else [merged]
    rings = []
    for poly in parts:
        if poly.area < MIN_AREA:
            continue
        # GeoJSON 좌표는 (경도, 위도) 순서 → 카카오맵에 바로 쓰기 좋게 [위도, 경도] 로 바꿈, 소수 5자리(약 1m)
        rings.append([[round(y, 5), round(x, 5)] for x, y in poly.exterior.coords])
    OUT.write_text(json.dumps(rings, separators=(',', ':')), encoding='utf-8')
    print(f'조각 {len(rings)}개, 점 {sum(len(r) for r in rings)}개 → {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024}KB)')


if __name__ == '__main__':
    main()
