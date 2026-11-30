"""Génération des explications ligne par ligne avec Claude, en streaming.

Claude écrit un objet JSON par ligne (NDJSON). On découpe le flux de texte au fil de l'eau
pour renvoyer chaque explication au navigateur dès qu'elle est complète.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass

import anthropic

from .analyzer import Analysis, numbered

LEVELS = {
    "debutant": (
        "La personne débute en programmation. Utilise des mots simples, une analogie "
        "quand elle aide, et explique chaque mot-clé la première fois qu'il apparaît."
    ),
    "intermediaire": (
        "La personne connaît les bases. Va droit au but, précise le rôle de la ligne "
        "dans le programme et signale les pièges courants."
    ),
    "expert": (
        "La personne est développeuse confirmée. Sois concis et technique : complexité, "
        "effets de bord, bonnes pratiques, cas limites."
    ),
}

SYSTEM_PROMPT = """Tu es un professeur de programmation qui explique du code en français, ligne par ligne.

Format de sortie, strictement : un objet JSON par ligne de texte, sans Markdown ni texte autour.
- Pour une ligne de code : {"line": N, "text": "explication"}
- Pour un bloc de lignes qui forment une seule idée (accolades fermantes, lignes vides, \
suite d'imports, commentaires) : {"line": N, "end": M, "text": "explication"}
- Une seule fois, à la toute fin : {"summary": "ce que fait le programme, en 2 ou 3 phrases"}

Règles :
- Couvre toutes les lignes non vides, dans l'ordre, sans en sauter ni en inventer.
- Les numéros N et M sont ceux indiqués avant le symbole « | ».
- Une explication tient en une à trois phrases. Le code cité va entre `accents graves`.
- Si une ligne contient une erreur ou un bug probable, dis-le dans son explication."""


@dataclass
class LineExplanation:
    line: int
    text: str
    end: int | None = None

    def to_dict(self) -> dict:
        data: dict = {"line": self.line, "text": self.text}
        if self.end is not None and self.end != self.line:
            data["end"] = self.end
        return data


class NDJSONParser:
    """Accumule des morceaux de texte et rend les objets JSON complets ligne par ligne."""

    def __init__(self, max_line: int) -> None:
        self.buffer = ""
        self.max_line = max_line

    def feed(self, chunk: str) -> list[LineExplanation | str]:
        self.buffer += chunk
        *complete, self.buffer = self.buffer.split("\n")
        return [item for raw in complete if (item := self._parse(raw)) is not None]

    def flush(self) -> list[LineExplanation | str]:
        rest, self.buffer = self.buffer, ""
        item = self._parse(rest)
        return [item] if item is not None else []

    def _parse(self, raw: str) -> LineExplanation | str | None:
        raw = raw.strip().strip("`")
        if not raw.startswith("{"):
            return None
        try:
            obj = json.loads(raw)
        except json.JSONDecodeError:
            return None
        if not isinstance(obj, dict):
            return None
        if isinstance(obj.get("summary"), str):
            return obj["summary"].strip()
        line, text = obj.get("line"), obj.get("text")
        if not isinstance(line, int) or not isinstance(text, str) or not text.strip():
            return None
        if not 1 <= line <= self.max_line:
            return None
        end = obj.get("end")
        if not isinstance(end, int) or not line <= end <= self.max_line:
            end = None
        return LineExplanation(line=line, text=text.strip(), end=end)


def build_user_prompt(analysis: Analysis, level: str) -> str:
    parts = [
        f"Langage : {analysis.language_label}",
        f"Niveau : {LEVELS.get(level, LEVELS['debutant'])}",
    ]
    if analysis.python and analysis.python.syntax_error:
        err = analysis.python.syntax_error
        parts.append(f"Attention : l'analyseur Python signale une erreur de syntaxe ligne {err['line']} ({err['message']}).")
    parts.append("Code à expliquer :\n" + numbered(analysis.lines))
    return "\n\n".join(parts)


class ExplainError(Exception):
    """Erreur présentable à l'utilisateur. « fatal » : inutile de réessayer (clé, modèle, crédit)."""

    def __init__(self, message: str = "", fatal: bool = False) -> None:
        super().__init__(message)
        self.fatal = fatal


async def stream_explanations(
    client: anthropic.AsyncAnthropic,
    analysis: Analysis,
    level: str,
    model: str,
    effort: str,
) -> AsyncIterator[LineExplanation | str]:
    """Produit des LineExplanation au fil de l'eau, puis le résumé (str)."""
    parser = NDJSONParser(max_line=analysis.line_count)
    request = dict(
        model=model,
        max_tokens=64_000,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": build_user_prompt(analysis, level)}],
        output_config={"effort": effort},
    )
    # Repli automatique sur un autre modèle si celui-ci décline la demande.
    if model in {"claude-opus-5-5", "claude-sonnet-5-5"}:
        request.update(betas=["server-side-fallback-2026-07-01"], fallbacks="default")

    try:
        async with client.beta.messages.stream(**request) as stream:
            async for chunk in stream.text_stream:
                for item in parser.feed(chunk):
                    yield item
            final = await stream.get_final_message()
    except anthropic.RateLimitError as exc:
        raise ExplainError("Claude est très sollicité, réessaie dans une minute.") from exc
    except anthropic.AuthenticationError as exc:
        raise ExplainError("La clé API Anthropic du moteur est invalide.") from exc
    except anthropic.APIStatusError as exc:
        raise ExplainError(f"Erreur de l'API Claude ({exc.status_code}).") from exc
    except anthropic.APIConnectionError as exc:
        raise ExplainError("Impossible de joindre l'API Claude.") from exc

    for item in parser.flush():
        yield item
    if final.stop_reason == "refusal":
        raise ExplainError("Claude a refusé d'expliquer ce code.")
    if final.stop_reason == "max_tokens":
        raise ExplainError("Le code est trop long : les explications ont été coupées.")
