import json

import pytest
from fastapi.testclient import TestClient

from app import main
from app.explainer import ExplainError, LineExplanation


class FakeSupabase:
    def __init__(self, count=0):
        self.count = count
        self.saved = None

    async def get_user(self, token):
        return {"id": "u1"} if token == "good" else None

    async def count_today(self, token):
        return self.count

    async def save_explanation(self, token, row):
        self.saved = row
        return {"id": "abc", **row}


@pytest.fixture
def client(monkeypatch):
    fake = FakeSupabase()

    async def fake_stream(_client, analysis, level, model, effort):
        yield LineExplanation(1, "Importe le module os.")
        yield LineExplanation(2, "Affiche le dossier courant.")
        yield "Affiche le dossier courant."

    monkeypatch.setattr(main, "stream_explanations", fake_stream)
    main.app.dependency_overrides[main.supabase] = lambda: fake
    with TestClient(main.app) as c:
        c.fake = fake
        yield c
    main.app.dependency_overrides.clear()


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_analyze(client):
    r = client.post("/analyze", json={"code": "import os\nprint(os.getcwd())"})
    assert r.status_code == 200
    assert r.json()["language"] == "python"


def test_explain_requires_login(client):
    assert client.post("/explain", json={"code": "x = 1"}).status_code == 401
    r = client.post("/explain", json={"code": "x = 1"}, headers={"Authorization": "Bearer bad"})
    assert r.status_code == 401


def test_explain_streams_and_saves(client):
    r = client.post(
        "/explain",
        json={"code": "import os\nprint(os.getcwd())\n", "level": "expert"},
        headers={"Authorization": "Bearer good"},
    )
    events = [json.loads(l) for l in r.text.splitlines()]
    assert [e["type"] for e in events] == ["meta", "line", "line", "summary", "done"]
    assert events[-1]["id"] == "abc"
    assert client.fake.saved["level"] == "expert"
    assert client.fake.saved["title"] == "import os"
    assert len(client.fake.saved["lines"]) == 2


def test_explain_quota(client):
    client.fake.count = 50
    r = client.post("/explain", json={"code": "x = 1"}, headers={"Authorization": "Bearer good"})
    assert r.status_code == 429


def test_explain_error_event(client, monkeypatch):
    async def failing(*args):
        raise ExplainError("boom")
        yield  # pragma: no cover

    monkeypatch.setattr(main, "stream_explanations", failing)
    r = client.post("/explain", json={"code": "x = 1"}, headers={"Authorization": "Bearer good"})
    events = [json.loads(l) for l in r.text.splitlines()]
    assert events[-1] == {"type": "error", "message": "boom"}
    assert client.fake.saved is None


def test_cors_allows_render_site_with_suffix():
    from fastapi.testclient import TestClient
    from app.main import app

    c = TestClient(app)
    for origin, ok in [
        ("https://code-explicator-web.onrender.com", True),
        ("https://code-explicator-web-ab12.onrender.com", True),
        ("https://code-explicator-app.onrender.com", True),
        ("https://evil.example.com", False),
    ]:
        r = c.options("/analyze", headers={"Origin": origin, "Access-Control-Request-Method": "POST"})
        assert (r.headers.get("access-control-allow-origin") == origin) is ok
