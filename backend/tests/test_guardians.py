"""보호자 관리 테스트 (FR-09, SR-02: 다른 사용자의 보호자예요 정보 접근 차단, 구현설계서 3.8.7)"""
from .conftest import add_guardian, join


def test_보호자_등록_수정_삭제(client):
    h = join(client)
    assert client.get("/guardians", headers=h).json() == []
    gid = add_guardian(client, h)
    r = client.put(f"/guardians/{gid}", json={"name": "엄마", "phone": "010-9876-5432"}, headers=h)
    assert r.json() == {"id": gid, "name": "엄마", "phone": "01098765432", "receive": True}  # 숫자만 저장, 위치 받기는 그대로
    assert client.get("/guardians", headers=h).json() == [{"id": gid, "name": "엄마", "phone": "01098765432", "receive": True}]
    assert client.delete(f"/guardians/{gid}", headers=h).status_code == 204
    assert client.get("/guardians", headers=h).json() == []


def test_번호_형식_검사(client):
    h = join(client)
    assert client.post("/guardians", json={"name": "친구", "phone": "01012345678"}, headers=h).status_code == 201  # 하이픈 없이도 됨
    for bad in ("0212345678", "010-123-45", "010-1234-56789"):
        r = client.post("/guardians", json={"name": "친구", "phone": bad}, headers=h)
        assert r.status_code == 422 and r.json()["message"] == "휴대전화 번호 형식이 아니에요 (예: 010-1234-5678)"


def test_같은_번호는_중복_등록_불가(client):
    h = join(client)
    gid = add_guardian(client, h, phone="010-1234-5678")
    r = client.post("/guardians", json={"name": "다른 이름", "phone": "01012345678"}, headers=h)
    assert r.status_code == 409 and r.json()["code"] == "GUARDIAN_DUPLICATED"
    other = add_guardian(client, h, name="엄마", phone="010-2222-3333")
    r = client.put(f"/guardians/{other}", json={"name": "엄마", "phone": "010-1234-5678"}, headers=h)
    assert r.status_code == 409
    assert client.put(f"/guardians/{gid}", json={"name": "친구2", "phone": "010-1234-5678"}, headers=h).status_code == 200
    # 다른 사용자는 같은 번호를 등록할 수 있음
    assert client.post("/guardians", json={"name": "친구", "phone": "010-1234-5678"}, headers=join(client, "user2")).status_code == 201


def test_다른_사용자의_보호자는_볼_수도_고칠_수도_없음(client):
    mine = join(client, "user1")
    other = join(client, "user2")
    gid = add_guardian(client, mine)
    assert client.get("/guardians", headers=other).json() == []
    r = client.put(f"/guardians/{gid}", json={"name": "해커", "phone": "010-0000-0000"}, headers=other)
    assert r.status_code == 403 and r.json()["code"] == "FORBIDDEN"
    assert client.delete(f"/guardians/{gid}", headers=other).status_code == 403
    assert client.delete("/guardians/99999", headers=other).json()["code"] == "NOT_FOUND"
    assert client.get("/guardians", headers=mine).json()[0]["name"] == "친구"  # 그대로 남아 있음


def test_로그인_없이는_접근_불가(client):
    assert client.get("/guardians").status_code == 401


def test_위치_받기_체크(client):
    # 새 보호자는 체크된 상태로 시작, 등록 창에서 풀 수 있음. 수정 API 로 체크를 바꾸고, 비우면 그대로 둠
    h = join(client)
    a = add_guardian(client, h)
    r = client.post("/guardians", json={"name": "엄마", "phone": "010-2222-3333", "receive": False}, headers=h)
    b = r.json()["id"]
    assert [g["receive"] for g in client.get("/guardians", headers=h).json()] == [True, False]
    assert client.put(f"/guardians/{a}", json={"name": "친구", "phone": "010-1234-5678", "receive": False}, headers=h).json()["receive"] is False
    assert client.put(f"/guardians/{b}", json={"name": "엄마", "phone": "010-2222-3333", "receive": True}, headers=h).json()["receive"] is True
    assert client.put(f"/guardians/{b}", json={"name": "엄마2", "phone": "010-2222-3333"}, headers=h).json()["receive"] is True


def test_예전_DB에_위치_받기_칸_붙이기(tmp_path):
    # 이미 운영 중인 DB(칸 없음)에 서버를 다시 켜면 칸이 붙고, 등록돼 있던 보호자는 체크된 상태
    from sqlalchemy import create_engine, inspect, text
    from app.core.db_schema import add_missing_columns
    eng = create_engine("sqlite:///" + str(tmp_path / "old.db"))
    with eng.begin() as c:
        c.execute(text("CREATE TABLE guardians (id INTEGER PRIMARY KEY, user_id VARCHAR(50), name VARCHAR(20), phone VARCHAR(11))"))
        c.execute(text("INSERT INTO guardians (user_id, name, phone) VALUES ('demo', '친구', '01012345678')"))
    assert add_missing_columns(eng) == ["guardians.receive"]
    assert "receive" in {c["name"] for c in inspect(eng).get_columns("guardians")}
    with eng.begin() as c:
        assert c.execute(text("SELECT receive FROM guardians")).scalar() == 1
    assert add_missing_columns(eng) == []  # 두 번째부터는 할 일 없음
