import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import main
from app.analyzer import analyze
from app.structure import CHUNK_MAX, clean_unit, extract_json, make_chunks, stream_structure, Chunk


def big_python(n_funcs: int = 600) -> str:
    out = ["import os", "", ""]
    for i in range(n_funcs):
        out += [
            f"def fonction_{i}(x):",
            f'    """Fonction numéro {i}."""',
            "    if x > 10:",
            f"        return fonction_{(i + 1) % n_funcs}(x - 1)",
            "    for k in range(3):",
            "        x += k",
            "    return x",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
        ]
    return "\n".join(out)


def big_html() -> str:
    lines = ["<!DOCTYPE html>", "<html lang=\"fr\">", "<head>", "<style>"]
    lines += [f".c{i} {{\n  color: red;\n}}" for i in range(800)]
    lines += ["</style>", "</head>", "<body>"]
    lines += [f"<section id=\"s{i}\">\n  <p>Texte {i}</p>\n</section>" for i in range(800)]
    lines += ["<script>"]
    lines += [f"function f{i}(a) {{\n  if (a) return {i};\n  return 0;\n}}" for i in range(800)]
    lines += ["</script>", "</body>", "</html>"]
    return "\n".join(lines)


def test_chunks_cover_everything_without_overlap():
    for code in (big_python(), big_html(), "x = 1\n" * 5000, ("a" * 200 + "\n") * 3000):
        a = analyze(code)
        chunks = make_chunks(a.lines, a.language)
        assert chunks[0].start == 1 and chunks[-1].end == a.line_count
        for prev, nxt in zip(chunks, chunks[1:]):
            assert nxt.start == prev.end + 1
        assert all(c.end - c.start + 1 <= CHUNK_MAX for c in chunks)
        assert all(sum(len(l) + 1 for l in a.lines[c.start - 1 : c.end]) <= 30_000 + 1000 for c in chunks)


def test_python_chunks_cut_at_function_starts():
    a = analyze(big_python())
    assert a.line_count > 10_000
    chunks = make_chunks(a.lines, a.language)
    starts_on_def = sum(1 for c in chunks[1:] if a.lines[c.start - 1].startswith("def "))
    assert starts_on_def == len(chunks) - 1


def test_html_detected_even_with_lots_of_javascript():
    a = analyze(big_html())
    assert a.language == "html"


def test_extract_json_tolerates_fences():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Voici : {"a": {"b": 2}} fin') == {"a": {"b": 2}}


def test_clean_unit_clamps_lines_and_kind():
    u = clean_unit({"name": "f", "kind": "Truc", "start": 1, "end": 9999, "calls": ["g", ""], "flow": "```mermaid\nflowchart TD\nA-->B\n```"}, Chunk(10, 20))
    assert (u["start"], u["end"], u["kind"], u["calls"]) == (10, 20, "bloc", ["g"])
    assert u["flow"] == "flowchart TD\nA-->B"
    assert clean_unit({"kind": "fonction"}, Chunk(1, 2)) is None


import re

import anthropic
import httpx2 as httpx  # le SDK anthropic utilise httpx2

from app import structure as structure_mod


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(structure_mod, "RETRY_BASE_SECONDS", 0)


def sse(text: str, stop: str = "end_turn") -> str:
    """Réponse streamée au format exact de l'API Claude (Server-Sent Events)."""
    events = [
        ("message_start", {"type": "message_start", "message": {"id": "msg_1", "type": "message", "role": "assistant", "content": [],
                                                                  "model": "m", "stop_reason": None, "stop_sequence": None,
                                                                  "usage": {"input_tokens": 10, "output_tokens": 1}}}),
        ("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}),
    ]
    for k in range(0, len(text), 50):
        events.append(("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text[k:k + 50]}}))
    events += [
        ("content_block_stop", {"type": "content_block_stop", "index": 0}),
        ("message_delta", {"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 5}}),
        ("message_stop", {"type": "message_stop"}),
    ]
    return "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in events)


class FakeAPI:
    """Faux serveur de l'API Claude, branché sous le vrai SDK anthropic (httpx.MockTransport)."""

    def __init__(self, fail_first_chunk=False, status=None, truncate_big=False, flaky=0):
        self.requests = []
        self.fail_first_chunk = fail_first_chunk
        self.status = status
        self.truncate_big = truncate_big
        self.flaky = flaky

    def __call__(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        self.requests.append(body)
        if self.status:
            return httpx.Response(self.status, json={"type": "error", "error": {"type": "x", "message": "refusé"}})
        if self.flaky:
            self.flaky -= 1
            return httpx.Response(529, json={"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}})
        assert body.get("stream") is True, "les appels doivent être streamés"
        prompt = body["messages"][0]["content"]
        if "Toutes les unités" in prompt:
            data = {
                "overview": "Un programme de test.",
                "parts": [{"title": "Fonctions", "start": 1, "end": 50, "text": "Les fonctions."}],
                "diagrams": [
                    {"kind": "carte", "title": "Carte", "caption": "c", "mermaid": "mindmap\n  root((Prog))\n    Fonctions"},
                    {"kind": "ordinogramme", "title": "Déroulé", "caption": "d", "mermaid": "```mermaid\nflowchart TD\n  S([\"Début\"]) --> F([\"Fin\"])\n```"},
                ],
            }
            return httpx.Response(200, text=sse(json.dumps(data)), headers={"content-type": "text/event-stream"})
        m = re.search(r"lignes (\d+) à (\d+)", prompt)
        start, end = int(m.group(1)), int(m.group(2))
        if self.fail_first_chunk and start == 1:
            return httpx.Response(200, text=sse("pas du JSON"), headers={"content-type": "text/event-stream"})
        if self.truncate_big and end - start > 100:
            return httpx.Response(200, text=sse('{"summary": "coupé', stop="max_tokens"), headers={"content-type": "text/event-stream"})
        data = {"summary": f"Bloc {start}-{end}.", "units": [{"name": f"u{start}", "kind": "fonction", "start": start, "end": end, "role": "r", "calls": []}]}
        return httpx.Response(200, text=sse(json.dumps(data)), headers={"content-type": "text/event-stream"})


def fake_client(**kw):
    api = FakeAPI(**kw)
    client = anthropic.AsyncAnthropic(api_key="test", max_retries=0, http_client=httpx.AsyncClient(transport=httpx.MockTransport(api)))
    client.api = api
    return client


async def collect(gen):
    return [ev async for ev in gen]


def test_stream_structure_on_big_file():
    a = analyze(big_python())
    client = fake_client()
    events = asyncio.run(collect(stream_structure(client, a, "debutant", "claude-sonnet-5-5", "claude-opus-5-5", "medium", 4)))
    kinds = [e["type"] for e in events]
    n_chunks = len(make_chunks(a.lines, a.language))
    assert kinds.count("unit") == n_chunks
    assert kinds[-1] == "result"
    result = events[-1]
    assert result["chunks"] == n_chunks and len(result["units"]) == n_chunks
    assert [u["start"] for u in result["units"]] == sorted(u["start"] for u in result["units"])
    assert result["diagrams"][1]["mermaid"].startswith("flowchart TD")
    models = {c["model"] for c in client.api.requests}
    assert models == {"claude-sonnet-5-5", "claude-opus-5-5"}
    assert sum(1 for c in client.api.requests if c["model"] == "claude-opus-5-5") == 1


def test_failed_chunk_becomes_warning_not_crash():
    a = analyze(big_python(50))
    events = asyncio.run(collect(stream_structure(fake_client(fail_first_chunk=True), a, "expert", "m", "m", "low", 2)))
    assert any(e["type"] == "warning" for e in events)
    assert events[-1]["type"] == "result"
    first = events[-1]["units"][0]
    assert first["role"].startswith("Repéré automatiquement") and first["name"] == "import os"  # repli local : premier bloc du fichier
    assert any(u["name"] == "fonction_0" for u in events[-1]["units"])


class FakeSupabase:
    def __init__(self):
        self.saved = None

    async def get_user(self, token):
        return {"id": "u1"} if token == "good" else None

    async def count_today(self, token):
        return 0

    async def save_explanation(self, token, row):
        self.saved = row
        return {"id": "s1", **row}


@pytest.fixture
def api(monkeypatch):
    fake = FakeSupabase()

    async def fake_structure(_client, analysis, level, chunk_model, synth_model, effort, concurrency):
        yield {"type": "progress", "step": "blocs", "done": 0, "total": 1}
        yield {"type": "unit", "name": "f", "kind": "fonction", "start": 1, "end": 2}
        yield {"type": "result", "units": [{"name": "f"}], "overview": "Vue.", "parts": [], "diagrams": [{"kind": "carte", "mermaid": "mindmap"}], "chunks": 1}

    monkeypatch.setattr(main, "stream_structure", fake_structure)
    main.app.dependency_overrides[main.supabase] = lambda: fake
    with TestClient(main.app) as c:
        c.fake = fake
        yield c
    main.app.dependency_overrides.clear()


def test_structure_route_accepts_big_code_and_saves(api):
    code = big_python()
    assert len(code) > 20_000
    r = api.post("/structure", json={"code": code}, headers={"Authorization": "Bearer good"})
    assert r.status_code == 200
    events = [json.loads(l) for l in r.text.splitlines() if l]
    assert events[0]["type"] == "meta" and events[0]["line_count"] > 10_000
    assert events[-1] == {"type": "done", "id": "s1"}
    assert api.fake.saved["structure"]["diagrams"][0]["kind"] == "carte"
    assert api.fake.saved["summary"] == "Vue."


def test_limits(api):
    h = {"Authorization": "Bearer good"}
    assert api.post("/explain", json={"code": "x = 1\n" * 5000}, headers=h).status_code == 413
    assert api.post("/structure", json={"code": "x" * 1_000_001}, headers=h).status_code == 413
    assert api.post("/structure", json={"code": "x = 1"}).status_code == 401
    assert api.post("/analyze", json={"code": big_python()}).status_code == 200


def test_bad_key_stops_immediately_with_clear_message():
    a = analyze(big_python(200))
    client = fake_client(status=401)
    with pytest.raises(Exception) as err:
        asyncio.run(collect(stream_structure(client, a, "debutant", "m", "m", "low", 4)))
    assert "clé API" in str(err.value)
    assert len(client.api.requests) <= 4  # pas une avalanche d'appels


def test_overloaded_api_is_retried():
    a = analyze(big_python(20))
    client = fake_client(flaky=2)
    events = asyncio.run(collect(stream_structure(client, a, "debutant", "m", "m", "low", 1)))
    assert events[-1]["type"] == "result" and not any(e["type"] == "warning" for e in events)


def test_truncated_answer_splits_the_block():
    a = analyze(big_python(60))
    client = fake_client(truncate_big=True)
    events = asyncio.run(collect(stream_structure(client, a, "debutant", "m", "m", "low", 2)))
    units = events[-1]["units"]
    assert all(u["end"] - u["start"] <= 100 for u in units)
    assert units[0]["start"] == 1 and units[-1]["end"] == a.line_count
    assert not any(e["type"] == "warning" for e in events)


def test_route_never_crashes_the_stream(api, monkeypatch):
    async def broken(*args, **kw):
        yield {"type": "progress", "step": "blocs", "done": 0, "total": 1}
        raise RuntimeError("panne")

    monkeypatch.setattr(main, "stream_structure", broken)
    r = api.post("/structure", json={"code": big_python(5)}, headers={"Authorization": "Bearer good"})
    events = [json.loads(l) for l in r.text.splitlines() if l]
    assert events[-1]["type"] == "error" and "RuntimeError" in events[-1]["message"]
