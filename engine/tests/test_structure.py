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


class FakeMessages:
    """Répond comme Claude : un JSON par bloc, puis la synthèse."""

    def __init__(self, fail_first_chunk: bool = False):
        self.calls = []
        self.fail_first_chunk = fail_first_chunk

    async def create(self, **kw):
        self.calls.append(kw)
        prompt = kw["messages"][0]["content"]
        if "Toutes les unités" in prompt:
            data = {
                "overview": "Un programme de test.",
                "parts": [{"title": "Fonctions", "start": 1, "end": 50, "text": "Les fonctions."}],
                "diagrams": [
                    {"kind": "carte", "title": "Carte", "caption": "c", "mermaid": "mindmap\n  root((Prog))\n    Fonctions"},
                    {"kind": "ordinogramme", "title": "Déroulé", "caption": "d", "mermaid": "```mermaid\nflowchart TD\n  S([\"Début\"]) --> F([\"Fin\"])\n```"},
                ],
            }
        else:
            import re

            m = re.search(r"lignes (\d+) à (\d+)", prompt)
            start, end = int(m.group(1)), int(m.group(2))
            if self.fail_first_chunk and start == 1:
                return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(text="pas du JSON")])
            data = {"summary": f"Bloc {start}-{end}.", "units": [{"name": f"u{start}", "kind": "fonction", "start": start, "end": end, "role": "r", "calls": []}]}
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(text=json.dumps(data))])


def fake_client(**kw):
    return SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages(**kw)))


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
    models = {c["model"] for c in client.beta.messages.calls}
    assert models == {"claude-sonnet-5-5", "claude-opus-5-5"}
    assert sum(1 for c in client.beta.messages.calls if c["model"] == "claude-opus-5-5") == 1


def test_failed_chunk_becomes_warning_not_crash():
    a = analyze(big_python(50))
    events = asyncio.run(collect(stream_structure(fake_client(fail_first_chunk=True), a, "expert", "m", "m", "low", 2)))
    assert any(e["type"] == "warning" for e in events)
    assert events[-1]["type"] == "result"
    assert events[-1]["units"][0]["role"].startswith("Bloc non analysé")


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
