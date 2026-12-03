"""비밀번호 바꾸기 테스트 (PUT /users/me/password)
지금 비밀번호 확인, 새 비밀번호 규칙, 다른 기기 로그인 끊김(지금 기기는 유지)
"""
from .conftest import join, login_cookie


def change(client, headers, current, new):
    return client.put("/users/me/password", json={"currentPw": current, "newPw": new}, headers=headers)


def test_바꾸면_새_비밀번호로만_로그인(client):
    h = join(client, "pwuser1", "night2026")
    assert change(client, h, "night2026", "morning2027").status_code == 204
    assert client.post("/auth/login", json={"id": "pwuser1", "pw": "night2026"}).status_code == 401
    assert client.post("/auth/login", json={"id": "pwuser1", "pw": "morning2027"}).status_code == 200


def test_지금_기기는_유지하고_다른_기기는_로그아웃(client):
    h1 = join(client, "pwuser2", "night2026")                       # 기기 1
    h2 = {"Cookie": "session=" + login_cookie(client, "pwuser2", "night2026")}  # 기기 2
    assert change(client, h1, "night2026", "morning2027").status_code == 204
    assert client.get("/users/me", headers=h1).status_code == 200
    assert client.get("/users/me", headers=h2).status_code == 401


def test_지금_비밀번호가_틀리면_403(client):
    h = join(client, "pwuser3", "night2026")
    r = change(client, h, "wrong-pass1", "morning2027")
    assert r.status_code == 403 and r.json()["message"] == "현재 비밀번호가 맞지 않아요"
    assert client.post("/auth/login", json={"id": "pwuser3", "pw": "night2026"}).status_code == 200


def test_새_비밀번호_규칙과_같은_비밀번호(client):
    h = join(client, "pwuser4", "night2026")
    r = change(client, h, "night2026", "short1")
    assert r.status_code == 422 and r.json()["message"] == "비밀번호는 8자 이상, 영문과 숫자를 넣어 주세요"
    r = change(client, h, "night2026", "night2026")
    assert r.status_code == 422 and r.json()["message"] == "현재 비밀번호와 다른 비밀번호를 입력해 주세요"


def test_로그인_안_하면_401(client):
    assert client.put("/users/me/password", json={"currentPw": "a", "newPw": "morning2027"}).status_code == 401
