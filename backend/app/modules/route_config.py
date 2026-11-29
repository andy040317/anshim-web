"""경로 계산 기준값
프론트 src/config.js 와 같은 값을 쓴다 (바꿀 때는 두 곳을 함께 바꿀 것).
구간 위험도 자체의 가중치·기준값은 scripts/config_risk.json 에 있고, 여기 값은 '경로'를 평가할 때 쓰는 값이다.
"""

# 위험도 타일·도로망 타일 (public/data/risk, public/data/graph)
NIGHT_HOURS = (22, 23, 0, 1, 2, 3)                      # 심야: 유흥주점 밀집 구간 집계
DARK_HOURS = (18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6)  # 어두운 시간: 보안등·어두운 길 반영
RISK_MATCH_M = 35          # 경로 위 점에서 이 거리 안의 가장 가까운 도로 구간 위험도를 씀
SAMPLE_M = 20              # 경로를 20m 간격 점으로 나눠서 검사
RISK_LEVELS = {"low": 45, "mid": 55}  # 45 미만 낮음, 55 미만 보통, 이상 높음

# 경로 근거·어두운 길
PASS_FACILITY_M = 30       # 이 거리 안의 CCTV·비상벨은 '경유'한 것으로 셈
DARK_FAC_M = 50            # 이 거리 안에 CCTV·비상벨이 있으면 어두운 길에서 뺌
DARK_RUN_MAX_M = 500       # 어두운 길이 이만큼 이어지는 후보는 안전 경로에서 뺌

# 안전 경로 고르기
DETOUR_LIMIT = 0.3         # 최단 경로보다 30% 넘게 길면 제외 (1.3배)
RISK_GAP = 2               # ① 평균 위험도가 2점 이상 낮으면 안전 경로
CRIME_RISK_GAP = 1         # ② 평균 1점 이상 낮고
CRIME_CUT_MIN_M = 200      #    범죄 잦은 구간이 200m 이상
CRIME_CUT_RATIO = 0.3      #    30% 이상 줄어들면 안전 경로

# 위험도 반영 탐색 (safepath)
SAFE_DARK_MULT = 4         # 어두운 시간에 어두운 길은 실제 길이의 4배로 계산
SAFE_MAX_TILES = 300       # 도로망 칸이 이보다 많으면 계산하지 않음
SAFE_VIA_STEP_M = 600      # 찾은 길을 OSRM 에 넘길 때 경유점 간격
SAFE_MAX_VIAS = 20         # 경유점 최대 개수

WALK_MPS = 1.25            # 보행 속도 m/s

# 서비스 지역: 대구 전체(군위군 포함)
DAEGU_BOUNDS = {"latMin": 35.55, "latMax": 36.35, "lngMin": 128.3, "lngMax": 129.0}
