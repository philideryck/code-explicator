"""Moteur Python de Code Explicator (FastAPI).

Routes :
- GET  /health   : état du moteur
- POST /analyze  : analyse locale (langage, lignes, structure Python), sans Claude
- POST /explain  : explications ligne par ligne par Claude, en NDJSON streamé, puis enregistrement
- POST /structure: gros programmes — fonctions, objets, plan et schémas, en NDJSON streamé, puis enregistrement
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

import anthropic
import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .analyzer import LANGUAGES, analyze
from .config import Settings, get_settings
from .explainer import ExplainError, stream_explanations
from .structure import stream_structure
from .supabase import SupabaseClient, SupabaseError


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=15.0)
    app.state.claude = anthropic.AsyncAnthropic()
    yield
    await app.state.http.aclose()
    await app.state.claude.close()


settings = get_settings()
app = FastAPI(title="Code Explicator — moteur", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_origin_regex=settings.cors_origin_regex or None,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

Level = Literal["debutant", "intermediaire", "expert"]


class CodeIn(BaseModel):
    code: str = Field(min_length=1)
    language: str = "auto"


class ExplainIn(CodeIn):
    level: Level = "debutant"
    title: str | None = Field(default=None, max_length=120)


def supabase(request: Request, s: Settings = Depends(get_settings)) -> SupabaseClient:
    return SupabaseClient(s, request.app.state.http)


async def current_user(
    authorization: str = Header(default=""),
    sb: SupabaseClient = Depends(supabase),
) -> tuple[dict, str]:
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(401, "Connexion requise.")
    user = await sb.get_user(token)
    if not user:
        raise HTTPException(401, "Session expirée, reconnecte-toi.")
    return user, token


def check_size(code: str, s: Settings, limit: int | None = None) -> None:
    limit = limit or s.max_code_chars
    if len(code) > limit:
        raise HTTPException(413, f"Code trop long : {limit:_} caractères au maximum.".replace("_", " "))


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "languages": LANGUAGES}


@app.post("/analyze")
async def analyze_route(body: CodeIn, s: Settings = Depends(get_settings)) -> dict:
    check_size(body.code, s, s.max_structure_chars)
    return analyze(body.code, body.language).to_dict()


def _event(payload: dict) -> bytes:
    return (json.dumps(payload, ensure_ascii=False) + "\n").encode()


@app.post("/explain")
async def explain_route(
    body: ExplainIn,
    request: Request,
    auth: tuple[dict, str] = Depends(current_user),
    sb: SupabaseClient = Depends(supabase),
    s: Settings = Depends(get_settings),
) -> StreamingResponse:
    _, token = auth
    check_size(body.code, s)
    analysis = analyze(body.code, body.language)
    if analysis.non_empty_count == 0:
        raise HTTPException(422, "Le code est vide.")
    try:
        if await sb.count_today(token) >= s.daily_quota:
            raise HTTPException(429, f"Quota atteint : {s.daily_quota} explications par jour.")
    except SupabaseError as exc:
        raise HTTPException(502, str(exc)) from exc

    async def events() -> AsyncIterator[bytes]:
        yield _event({"type": "meta", **analysis.to_dict()})
        lines: list[dict] = []
        summary = ""
        try:
            async for item in stream_explanations(
                request.app.state.claude, analysis, body.level, s.anthropic_model, s.anthropic_effort
            ):
                if isinstance(item, str):
                    summary = item
                    yield _event({"type": "summary", "text": item})
                else:
                    lines.append(item.to_dict())
                    yield _event({"type": "line", **item.to_dict()})
        except ExplainError as exc:
            yield _event({"type": "error", "message": str(exc)})
            return
        except Exception as exc:  # filet de sécurité : le navigateur reçoit toujours une fin propre
            yield _event({"type": "error", "message": f"Erreur du moteur : {type(exc).__name__}. Réessaie."})
            return
        first = next((l for l in analysis.lines if l.strip()), "Sans titre").strip()
        row = {
            "title": (body.title or first)[:120],
            "language": analysis.language,
            "level": body.level,
            "code": "\n".join(analysis.lines),
            "summary": summary or None,
            "lines": lines,
        }
        try:
            saved = await sb.save_explanation(token, row)
            yield _event({"type": "done", "id": saved["id"]})
        except SupabaseError:
            yield _event({"type": "done", "id": None, "warning": "Explication non enregistrée dans l'historique."})

    return StreamingResponse(events(), media_type="application/x-ndjson")


@app.post("/structure")
async def structure_route(
    body: ExplainIn,
    request: Request,
    auth: tuple[dict, str] = Depends(current_user),
    sb: SupabaseClient = Depends(supabase),
    s: Settings = Depends(get_settings),
) -> StreamingResponse:
    _, token = auth
    check_size(body.code, s, s.max_structure_chars)
    analysis = analyze(body.code, body.language)
    if analysis.non_empty_count == 0:
        raise HTTPException(422, "Le code est vide.")
    try:
        if await sb.count_today(token) >= s.daily_quota:
            raise HTTPException(429, f"Quota atteint : {s.daily_quota} explications par jour.")
    except SupabaseError as exc:
        raise HTTPException(502, str(exc)) from exc

    async def events() -> AsyncIterator[bytes]:
        yield _event({"type": "meta", **analysis.to_dict()})
        result: dict | None = None
        try:
            async for ev in stream_structure(
                request.app.state.claude,
                analysis,
                body.level,
                s.anthropic_bulk_model,
                s.anthropic_model,
                s.anthropic_effort,
                s.structure_concurrency,
            ):
                if ev["type"] == "result":
                    result = ev
                else:
                    yield _event(ev)
        except ExplainError as exc:
            yield _event({"type": "error", "message": str(exc)})
            return
        except Exception as exc:  # filet de sécurité : le navigateur reçoit toujours une fin propre
            yield _event({"type": "error", "message": f"Erreur du moteur : {type(exc).__name__}. Réessaie."})
            return
        if result is None:
            yield _event({"type": "error", "message": "Analyse interrompue."})
            return
        first = next((l for l in analysis.lines if l.strip()), "Sans titre").strip()
        row = {
            "title": (body.title or first)[:120],
            "language": analysis.language,
            "level": body.level,
            "code": "\n".join(analysis.lines),
            "summary": result["overview"] or None,
            "lines": [],
            "structure": {k: result[k] for k in ("units", "parts", "diagrams", "chunks")},
        }
        try:
            saved = await sb.save_explanation(token, row)
            yield _event({"type": "done", "id": saved["id"]})
        except SupabaseError:
            yield _event({"type": "done", "id": None, "warning": "Analyse non enregistrée dans l'historique."})

    return StreamingResponse(events(), media_type="application/x-ndjson")
