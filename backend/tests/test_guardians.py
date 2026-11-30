"""보호자 관리 테스트 (FR-09, SR-02: 다른 사용자의 보호자 정보 접근 차단, 구현설계서 3.8.7)"""
from .conftest import add_guardian, join


def test_보호자_등록_수정_삭제(client):
    h = join(client)
    assert client.get("/guardians", headers=h).json() == []
    gid = add_guardian(client, h)
    r = client.put(f"/guardians/{gid}", json={"name": "엄마", "phone": "010-9876-5432"}, headers=h)
    assert r.json() == {"id": gid, "name": "엄마", "phone": "01098765432"}  # 숫자만 저장
    assert client.get("/guardians", headers=h).json() == [{"id": gid, "name": "엄마", "phone": "01098765432"}]
    assert client.delete(f"/guardians/{gid}", headers=h).status_code == 204
    assert client.get("/guardians", headers=h).json() == []


def test_번호_형식_검사(client):
    h = join(client)
    assert client.post("/guardians", json={"name": "친구", "phone": "01012345678"}, headers=h).status_code == 201  # 하이픈 없이도 됨
    for bad in ("0212345678", "010-123-45", "010-1234-56789"):
        r = client.post("/guardians", json={"name": "친구", "phone": bad}, headers=h)
        assert r.status_code == 422 and r.json()["message"] == "휴대전화 번호 형식이 아님 (예: 010-1234-5678)"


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
