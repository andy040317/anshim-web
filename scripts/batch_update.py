"""
위험도·도로망 데이터 월 1회 갱신 배치 (구현설계서 3.9 D1·D2, 데이터 담당용)

GitHub Actions(.github/workflows/data-update.yml)가 매월 2일 03:00(한국 시간)에 실행하고,
결과가 달라졌으면 테스트를 거쳐 Pull Request 를 만든다. 내 PC에서도 같은 명령으로 실행할 수 있다.

하는 일
  0) 준비물 확인: data_sources/ 에 '필요한 파일'(REQUIRED)이 모두 있는지. 없으면 무엇이 없는지 알려주고 멈춤
  1) 새로 받을 수 있는 원천은 새로 받음 (키가 없거나 받기에 실패하면 data_sources 의 지난 파일을 그대로 씀)
     - 범죄주의 등급: SAFEMAP_KEY 가 있으면 생활안전지도에서 (crime_grade.py, 30분 이상)
     - 주소→좌표: KAKAO_REST_KEY 가 있으면 119·지구대·보안등 좌표를 다시 만듦 (geocode.py → step1 --lamps)
     - 도보 도로망: 항상 OpenStreetMap 에서 새로 받음 (step2, 10~30분. data/ 의 지난 도로망 파일은 지우고 받음)
  2) 버전 계산: 원천 파일 + 도로망 + 계산 스크립트·설정(config_risk.json)의 내용 요약값
     → backend/data_version.json 의 지난 버전과 같으면 여기서 멈춤 (같은 데이터로 다시 만들지 않음)
  3) step1(--population) → step3 → step4 → step5 → step6 → prepare_data → prepare_map_layers
     → public/data/risk, public/data/graph, public/data/*.json
  4) backend/data_version.json 저장 (버전·만든 시각·원천 파일 목록)
     backend 폴더가 바뀌므로 Render 가 서버를 다시 배포해 새 데이터를 읽음
  5) DATABASE_URL 이 있으면 batch_runs 에 실행 기록 (job = risk, graph / status = ok, failed)

실행 (프로젝트 최상위 폴더에서)
  python scripts/batch_update.py            → 버전이 같으면 건너뜀
  python scripts/batch_update.py --force    → 버전이 같아도 다시 만듦
  python scripts/batch_update.py --check    → 준비물 확인만
  ※ 중간에 실패하면 public/data 일부가 바뀐 채 남을 수 있음 → git checkout public/data 로 되돌림
     (GitHub Actions 에서는 실패하면 아무것도 올리지 않음)
필요한 라이브러리: pip install -r scripts/requirements.txt  (batch_runs 기록까지 하려면 backend/requirements.txt 도)
원천 파일 설명·바꾸는 방법: data_sources/README.md
"""
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
SRC = os.path.join(ROOT, "data_sources")      # 원천 파일 (저장소에 올림)
WORK = os.path.join(ROOT, "data")             # 단계별 중간 결과 (저장소에 안 올림, .gitignore)
VERSION_FILE = os.path.join(ROOT, "backend", "data_version.json")
GRAPH_FILE = os.path.join(WORK, "대구_도보도로망.graphml")  # step2 결과 (OpenStreetMap)

# 필요한 파일: (찾는 이름 규칙, 설명). 규칙에 맞는 파일이 여러 개면 이름순 마지막(보통 가장 최근 날짜)을 씀
REQUIRED = [
    ("CCTV정보_대구광역시*.csv", "CCTV"),
    ("안전비상벨위치정보_대구광역시*.csv", "안전비상벨"),
    ("소방청*119*.csv", "119안전센터 원본"),
    ("대구_편의점_정리*.csv", "편의점 (대피우선순위 포함)"),
    ("*서비스인구*.xlsx", "서비스인구 (시간대별 유동인구)"),
    ("대구_행정동_경계*.geojson", "행정동 경계"),
    ("대구_지구대파출소_좌표*.csv", "지구대·파출소 좌표"),
    ("대구_119안전센터_좌표*.csv", "119안전센터 좌표"),
    ("대구광역시_보안등_최종*.csv", "보안등 (좌표 변환 끝난 최종본)"),
    ("대구_유흥주점*.csv", "유흥주점 (상가정보에서 뽑은 것, step1 --nightlife)"),
    ("대구_범죄주의등급_격자*.csv", "범죄주의 등급 격자 (crime_grade.py)"),
]
# 주소→좌표 변환(KAKAO_REST_KEY 가 있을 때만)에 쓰는 원본. 없어도 됨
GEOCODE_RAW = ["경찰청*파출소*.csv", "대구광역시_보안등_통합*.csv", "geocode_cache.json"]
# 주소→좌표 변환 결과 → data_sources 에 다시 저장 (다음 달·키가 없을 때 그대로 씀)
GEOCODE_OUT = ["대구_119안전센터_좌표.csv", "대구_지구대파출소_좌표.csv", "대구광역시_보안등_최종.csv", "geocode_cache.json"]
CRIME_OUT = "대구_범죄주의등급_격자.csv"
# 계산 방법이 바뀌어도 다시 만들도록 버전에 넣는 스크립트·설정 (batch_update.py 자신은 뺌)
CODE_FILES = ["step*.py", "prepare_data.py", "prepare_map_layers.py", "geocode.py", "crime_grade.py", "config_risk.json"]


def log(msg):
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)


def find(pattern, folder=SRC):
    hits = sorted(glob.glob(os.path.join(folder, pattern)))
    return hits[-1] if hits else None


def check_inputs():
    """준비물 확인 → 없는 파일 설명 목록 (범죄주의 등급은 SAFEMAP_KEY 로 새로 받을 수 있으면 없어도 됨)"""
    can_fetch_crime = bool(os.environ.get("SAFEMAP_KEY"))
    return [f"{p}  ({d})" for p, d in REQUIRED
            if find(p) is None and not (can_fetch_crime and p.startswith("대구_범죄주의"))]


def run(*args):
    """스크립트 하나 실행. 실패하면 CalledProcessError (부른 쪽에서 처리)"""
    log("실행: " + " ".join(os.path.relpath(a, ROOT) if os.path.isabs(a) else a for a in args))
    t = time.time()
    subprocess.run([sys.executable, *args], cwd=ROOT, check=True)
    log(f"  끝 ({(time.time() - t) / 60:.1f}분)")


def script(name):
    return os.path.join(HERE, name)


# ── 내용 요약값(버전) ──────────────────────────────────
def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def graph_digest(path):
    """도로망 파일 요약값. osmnx 가 넣는 '받은 시각'(created_date) 줄은 빼고 계산 → 길이 그대로면 같은 값"""
    h, skip = hashlib.sha256(), None
    with open(path, encoding="utf-8") as f:
        for line in f:
            if skip is None and 'attr.name="created_date"' in line:
                m = re.search(r'id="([^"]+)"', line)
                skip = f'<data key="{m.group(1)}">' if m else ""
            if skip and skip in line:
                continue
            h.update(line.encode())
    return h.hexdigest()


def version_inputs():
    """버전 계산에 쓰는 파일: 필요한 원천 파일 + 도로망 + 계산 스크립트·설정"""
    files = [find(p) for p, _ in REQUIRED]
    for p in CODE_FILES:
        files += sorted(glob.glob(os.path.join(HERE, p)))
    return [f for f in files if f] + [GRAPH_FILE]


def digest(path):
    return graph_digest(path) if path == GRAPH_FILE else sha256(path)


def version_of(files):
    """파일 이름·내용 요약값을 모아 짧은 버전 문자열로 (batch_runs.version 은 30자까지)"""
    h = hashlib.sha256()
    for f in files:
        h.update(os.path.basename(f).encode())
        h.update(digest(f).encode())
    return h.hexdigest()[:16]


def last_version():
    try:
        with open(VERSION_FILE, encoding="utf-8") as f:
            return json.load(f).get("version")
    except (OSError, ValueError):
        return None


# ── 원천 준비·새로 받기 ────────────────────────────────
def copy_sources_to_work():
    """스크립트들은 data/ 폴더에서 파일을 찾으므로 원천 파일을 복사해 둠.
    내 PC 의 data/ 에 내용이 다른 같은 이름 파일이 있으면 data/_backup_날짜/ 로 옮겨 둔 뒤 복사 (지워지지 않게)"""
    os.makedirs(WORK, exist_ok=True)
    backup = os.path.join(WORK, "_backup_" + datetime.now().strftime("%Y%m%d_%H%M"))
    for p in [p for p, _ in REQUIRED] + GEOCODE_RAW:
        f = find(p)
        if not f:
            continue
        dst = os.path.join(WORK, os.path.basename(f))
        if os.path.exists(dst) and sha256(dst) != sha256(f):
            os.makedirs(backup, exist_ok=True)
            shutil.move(dst, os.path.join(backup, os.path.basename(f)))
            log(f"data/{os.path.basename(f)} 는 내용이 달라서 {os.path.relpath(backup, ROOT)} 로 옮겨 둠")
        shutil.copy2(f, dst)


def refresh_crime():
    """SAFEMAP_KEY 가 있으면 범죄주의 등급을 새로 받음 → True. 키가 없거나 실패하면 지난 파일 사용 → False"""
    if not os.environ.get("SAFEMAP_KEY"):
        log("SAFEMAP_KEY 없음 → 범죄주의 등급은 data_sources 의 지난 파일 사용")
        return False
    try:
        run(script("crime_grade.py"))  # 결과는 프로젝트 최상위 폴더에 저장됨
    except subprocess.CalledProcessError:
        if find(CRIME_OUT) is None:
            raise  # 지난 파일도 없으면 계속할 수 없음
        log("범죄주의 등급 받기 실패 → 지난 파일 사용")
        return False
    made = os.path.join(ROOT, CRIME_OUT)
    shutil.copy2(made, os.path.join(SRC, CRIME_OUT))
    shutil.move(made, os.path.join(WORK, CRIME_OUT))
    return True


def refresh_geocode():
    """KAKAO_REST_KEY 가 있으면 119·지구대·보안등 좌표를 다시 만듦 → True. 없거나 실패하면 지난 파일 사용 → False"""
    if not os.environ.get("KAKAO_REST_KEY"):
        log("KAKAO_REST_KEY 없음 → 좌표 파일은 data_sources 의 지난 파일 사용")
        return False
    missing = [p for p in GEOCODE_RAW[:2] if find(p) is None]
    if missing:
        log(f"주소→좌표 변환 원본 없음 ({', '.join(missing)}) → 지난 좌표 파일 사용")
        return False
    try:
        run(script("geocode.py"))                       # 119·지구대 좌표, 보안등 좌표보완
        run(script("step1_finish_data.py"), "--lamps")  # 보안등 재시도 → 최종본
    except subprocess.CalledProcessError:
        log("주소→좌표 변환 실패 → 지난 좌표 파일 사용")
        copy_sources_to_work()  # 중간까지 만든 파일을 지난 파일로 되돌림
        return False
    for name in GEOCODE_OUT:
        made = os.path.join(WORK, name)
        if os.path.exists(made):
            shutil.copy2(made, os.path.join(SRC, name))
    return True


# ── 기록 ──────────────────────────────────────────────
def record_batch_runs(version, started, status, message):
    """DB batch_runs 에 실행 기록 (DATABASE_URL 이 없으면 건너뜀). 실패해도 결과 파일에는 영향 없음"""
    if not os.environ.get("DATABASE_URL"):
        log("DATABASE_URL 없음 → batch_runs 기록 건너뜀")
        return
    try:
        sys.path.insert(0, os.path.join(ROOT, "backend"))
        from app.core.db import SessionLocal  # 서버 코드의 DB 연결을 그대로 씀
        from app.models import BatchRun
        ended = datetime.now(timezone.utc)
        with SessionLocal() as db:
            for job in ("risk", "graph"):
                db.add(BatchRun(job=job, started_at=started, ended_at=ended, status=status,
                                version=version, message=message[:2000]))
            db.commit()
        log(f"batch_runs 기록 완료 ({status})")
    except Exception as e:  # noqa: BLE001  (기록 실패로 배치 결과를 버리지 않음)
        log(f"batch_runs 기록 실패 (결과 파일은 그대로): {e}")


def source_list():
    """data_version.json·batch_runs.message 에 남길 원천 파일 목록"""
    out = [{"file": os.path.basename(f), "sha256": sha256(f)[:12], "bytes": os.path.getsize(f)}
           for f in (find(p) for p, _ in REQUIRED) if f]
    out.append({"file": "OpenStreetMap 도보 도로망", "sha256": graph_digest(GRAPH_FILE)[:12],
                "bytes": os.path.getsize(GRAPH_FILE)})
    return out


def write_version(version, refreshed):
    data = {"version": version, "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "refreshed": refreshed, "sources": source_list()}
    with open(VERSION_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    log(f"버전 저장: {os.path.relpath(VERSION_FILE, ROOT)} ({version})")


def set_output(key, value):
    """GitHub Actions 다음 단계에 값 넘기기 (내 PC 에서는 아무것도 안 함)"""
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"{key}={value}\n")


def build():
    """3) 위험도·도로망·지도 레이어 만들기"""
    run(script("step1_finish_data.py"), "--population")
    for step in ("step3_attach_features.py", "step4_risk_score.py", "step5_export_web.py", "step6_export_graph.py"):
        run(script(step))
    run(script("prepare_data.py"), find(REQUIRED[0][0]), find(REQUIRED[1][0]), find(REQUIRED[2][0]))
    run(script("prepare_map_layers.py"))  # fire119.json 은 여기서 좌표 있는 버전으로 덮어씀


def main():
    force, check_only = "--force" in sys.argv, "--check" in sys.argv
    started = datetime.now(timezone.utc)
    set_output("changed", "false")

    # 0) 준비물 확인
    missing = check_inputs()
    if missing:
        print("\ndata_sources 에 아래 파일이 없어서 멈춤 (data_sources/README.md 참고):")
        for m in missing:
            print("  -", m)
        sys.exit(2)
    log("준비물 확인 완료")
    if check_only:
        return

    version = "-"
    try:
        # 1) 새로 받기
        copy_sources_to_work()
        refreshed = {"crime": refresh_crime(), "geocode": refresh_geocode()}
        if os.path.exists(GRAPH_FILE):
            os.remove(GRAPH_FILE)  # step2 는 파일이 있으면 다시 받지 않으므로 지우고 새로 받음
        run(script("step2_road_network.py"))

        # 2) 버전 비교
        version = version_of(version_inputs())
        prev = last_version()
        log(f"이번 버전 {version} / 지난 버전 {prev}")
        if version == prev and not force:
            log("지난번과 같은 데이터 → 다시 만들지 않음")
            return

        # 3) 만들기
        build()
    except subprocess.CalledProcessError as e:
        step = " ".join([os.path.basename(str(e.cmd[1]))] + [os.path.basename(str(a)) for a in e.cmd[2:]])
        record_batch_runs(version, started, "failed", f"실패한 단계: {step}")
        log("배치 실패 → 결과를 저장하지 않음 (서비스는 지난 데이터를 그대로 씀)")
        sys.exit(1)

    # 4) 버전 저장, 5) 실행 기록
    write_version(version, refreshed)
    labels = {"crime": "범죄주의 등급", "geocode": "시설 좌표"}
    got = ", ".join(["도로망"] + [labels[k] for k, v in refreshed.items() if v])
    names = ", ".join(f"{s['file']}({s['sha256'][:8]})" for s in source_list())
    record_batch_runs(version, started, "ok", f"새로 받은 원천: {got} / 파일: {names}")
    set_output("changed", "true")
    set_output("version", version)
    log("배치 완료")


if __name__ == "__main__":
    main()
