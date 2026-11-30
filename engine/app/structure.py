"""Mode « Structure » : comprendre un gros programme (jusqu'à des dizaines de milliers de lignes).

1. Découpage local du fichier en blocs d'environ 300 lignes, coupés de préférence au début
   d'une fonction, d'une classe ou d'une section.
2. Pour chaque bloc, Claude décrit chaque fonction, méthode, classe, objet ou section
   (rôle, entrées, sorties, appels) et dessine l'ordinogramme des fonctions qui décident ou bouclent.
   Les blocs sont analysés en parallèle.
3. Une synthèse finale produit la vue d'ensemble, le plan du programme et les schémas
   (carte mentale, architecture, graphe d'appels, diagramme de classes, ordinogramme, arbre de décision).

Les schémas sont écrits en Mermaid, dessinés ensuite par le navigateur.
"""

from __future__ import annotations

import ast
import asyncio
import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass

import anthropic

from .analyzer import Analysis
from .explainer import LEVELS, ExplainError

CHUNK_TARGET = 300  # lignes visées par bloc
CHUNK_MAX = 450  # jamais plus de lignes que ça
CHUNK_MAX_CHARS = 30_000  # ni plus de caractères (lignes très longues, code minifié)

KINDS = {"fonction", "méthode", "classe", "objet", "section", "bloc", "variable", "requête", "style", "configuration", "interface", "module"}

MERMAID_RULES = """Règles Mermaid (le schéma doit être dessinable tel quel) :
- Identifiants de nœuds : lettres et chiffres seulement (A1, verifNote…), jamais « end », « graph » ni « style ».
- Chaque libellé entre guillemets droits : A1["Lire la note"], décision : D1{"note > 10 ?"}, début/fin : S(["Début"]).
- Pas de guillemets, de crochets ni d'accolades à l'intérieur d'un libellé ; libellés courts (6 mots maximum).
- Flèches : -->, étiquette de flèche : -->|oui|.
- Pas de « click », pas de style, pas de commentaire, pas de bloc ```."""

CHUNK_SYSTEM = f"""Tu es un professeur de programmation. Tu aides à comprendre la STRUCTURE d'un gros programme, en français.
On te donne un extrait numéroté d'un fichier plus grand, et le plan de tout le fichier.

Réponds uniquement par un objet JSON (pas de Markdown autour) :
{{"summary": "ce que fait cet extrait, 2 à 3 phrases",
  "units": [
    {{"name": "nom exact de la fonction, méthode, classe, objet ou section",
      "kind": "fonction | méthode | classe | objet | section | bloc | variable | requête | style | configuration | interface | module",
      "parent": "classe ou objet qui la contient, sinon null",
      "start": N, "end": M,
      "role": "à quoi elle sert, 1 phrase",
      "inputs": "paramètres ou données lues, ou chaîne vide",
      "outputs": "ce qu'elle renvoie ou modifie, ou chaîne vide",
      "calls": ["noms des fonctions ou méthodes qu'elle appelle"],
      "details": "comment elle s'y prend, 2 à 4 phrases ; signale les bugs probables par « Attention : »",
      "flow": "ordinogramme Mermaid (flowchart TD) si elle contient des conditions ou des boucles, sinon chaîne vide"}}
  ]}}

Règles :
- Une unité par fonction, méthode, classe, objet important, section HTML, bloc de style ou bloc de code de premier niveau.
  Les lignes N à M sont les numéros affichés avant « | » ; couvre tout l'extrait, dans l'ordre.
- Une fonction commencée avant l'extrait ou finie après : décris seulement la partie visible.
- « flow » : 25 nœuds au maximum, montre les vraies conditions et boucles du code.
{MERMAID_RULES}"""

SYNTH_SYSTEM = f"""Tu es un professeur de programmation. À partir de la description de toutes les unités d'un programme,
tu en donnes une vue d'ensemble claire en français et tu dessines ses schémas.

Réponds uniquement par un objet JSON (pas de Markdown autour) :
{{"overview": "ce que fait le programme et comment il est organisé, 5 à 8 phrases",
  "parts": [{{"title": "nom de la grande partie", "start": N, "end": M, "text": "rôle de cette partie, 1 à 2 phrases"}}],
  "diagrams": [{{"kind": "carte | architecture | appels | classes | ordinogramme | decision",
                 "title": "titre court", "caption": "ce que montre le schéma, 1 phrase", "mermaid": "code Mermaid"}}]}}

Schémas à fournir, dans cet ordre :
1. carte : carte mentale (mindmap) du programme, racine = le programme, branches = grandes parties, feuilles = principales fonctions ou objets.
   Syntaxe : la première ligne est « mindmap », puis « root((Nom)) », puis une ligne par nœud, indentée de deux espaces par niveau, texte simple sans parenthèses ni crochets.
2. architecture : flowchart LR des grandes parties et des données qui circulent entre elles (fichiers, stockage, interface, réseau).
3. appels : flowchart LR « qui appelle qui » entre les fonctions principales (30 nœuds au maximum).
4. classes : classDiagram des classes ou objets et de leurs liens, seulement s'il y en a ; sinon ne le mets pas.
5. ordinogramme : flowchart TD du déroulement principal, du lancement jusqu'à la fin ou à l'attente des actions de l'utilisateur.
6. decision : flowchart TD en arbre de décision de la logique de choix la plus importante du programme.
Pour classDiagram : « classDiagram », puis « class Nom », relations « A --> B » ou « A <|-- B », méthodes « Nom : +methode() ».
{MERMAID_RULES}"""


@dataclass
class Chunk:
    start: int  # 1-based, inclus
    end: int  # inclus


# Débuts probables d'une fonction, d'une classe ou d'une section, tous langages confondus.
_BOUNDARY = re.compile(
    r"""^(?:
      \s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b
    | \s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\b
    | \s*(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*=\s*(?:async\s*)?(?:\(|function\b|[\w$]+\s*=>)
    | \s*(?:public|private|protected|internal|static|final|override|async)\s[\w<>\[\],\s]*\(
    | \s*(?:pub\s+)?(?:async\s+)?fn\s
    | \s*func\s
    | \s*(?:async\s+)?def\s
    | \s*(?:interface|enum|struct|impl|trait|module|namespace|type)\s+\w
    | \s*(?:CREATE|ALTER)\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE|TRIGGER|INDEX)\b
    | \s*<(?:script|style|body|head|section|main|header|footer|nav|template|form|article|aside)\b
    | [.#@]?[A-Za-z][\w\-:.#\[\]=",\s>~+*()]*\{\s*$
    )""",
    re.VERBOSE | re.IGNORECASE,
)


def boundaries(lines: list[str], language: str) -> set[int]:
    """Numéros de ligne (1-based) où commence une unité de premier niveau."""
    found: set[int] = set()
    if language == "python":
        try:
            tree = ast.parse("\n".join(lines))
            for node in tree.body:
                line = node.lineno
                decos = getattr(node, "decorator_list", None)
                if decos:
                    line = min(d.lineno for d in decos)
                found.add(line)
            for node in ast.walk(tree):
                if isinstance(node, ast.ClassDef):
                    for sub in node.body:
                        found.add(sub.lineno)
            return found
        except SyntaxError:
            pass
    for i, line in enumerate(lines, start=1):
        if line.strip() and _BOUNDARY.match(line):
            found.add(i)
    return found


def make_chunks(lines: list[str], language: str) -> list[Chunk]:
    """Blocs consécutifs couvrant tout le fichier, coupés aux meilleurs endroits."""
    total = len(lines)
    if total == 0:
        return []
    marks = boundaries(lines, language)
    chunks: list[Chunk] = []
    start = 1
    while start <= total:
        # Limite dure : CHUNK_MAX lignes et CHUNK_MAX_CHARS caractères.
        hard = start
        size = 0
        while hard <= total and hard - start < CHUNK_MAX:
            size += len(lines[hard - 1]) + 1
            if size > CHUNK_MAX_CHARS and hard > start:
                break
            hard += 1
        hard -= 1  # dernière ligne autorisée
        if hard >= total:
            chunks.append(Chunk(start, total))
            break
        lo = start + max(1, (min(CHUNK_TARGET, hard - start + 1)) // 2)
        target = min(start + CHUNK_TARGET, hard + 1)
        cut = None
        # 1) début d'unité le plus proche de la cible, 2) ligne vide, 3) coupe nette.
        candidates = [m for m in marks if lo <= m <= hard + 1]
        if candidates:
            cut = min(candidates, key=lambda m: abs(m - target))
        else:
            blanks = [i for i in range(lo, hard + 2) if i <= total and not lines[i - 1].strip()]
            if blanks:
                cut = min(blanks, key=lambda m: abs(m - target))
        if cut is None or cut <= start:
            cut = hard + 1
        chunks.append(Chunk(start, cut - 1))
        start = cut
    return chunks


def outline(lines: list[str], language: str, limit: int = 250) -> str:
    """Plan du fichier : la première ligne de chaque unité de premier niveau."""
    marks = sorted(boundaries(lines, language))
    if len(marks) > limit:
        step = len(marks) / limit
        marks = [marks[int(i * step)] for i in range(limit)]
    return "\n".join(f"{m}: {lines[m - 1].strip()[:110]}" for m in marks)


def extract_json(text: str) -> dict:
    """Premier objet JSON complet du texte (tolère un bloc ``` autour)."""
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    start = text.find("{")
    if start < 0:
        raise ValueError("pas de JSON")
    obj, _ = json.JSONDecoder().raw_decode(text[start:])
    if not isinstance(obj, dict):
        raise ValueError("JSON inattendu")
    return obj


def _text(value, limit: int = 1200) -> str:
    return str(value).strip()[:limit] if isinstance(value, (str, int, float)) else ""


def clean_mermaid(src: str) -> str:
    src = _text(src, 8000)
    src = re.sub(r"^```(?:mermaid)?\s*|\s*```$", "", src).strip()
    return src


def clean_unit(raw: dict, chunk: Chunk) -> dict | None:
    name = _text(raw.get("name"), 160)
    if not name:
        return None
    try:
        start = int(raw.get("start"))
        end = int(raw.get("end", start))
    except (TypeError, ValueError):
        start, end = chunk.start, chunk.end
    start = min(max(start, chunk.start), chunk.end)
    end = min(max(end, start), chunk.end)
    kind = _text(raw.get("kind"), 30).lower() or "bloc"
    if kind not in KINDS:
        kind = "bloc"
    calls = raw.get("calls") if isinstance(raw.get("calls"), list) else []
    parent = raw.get("parent")
    return {
        "name": name,
        "kind": kind,
        "parent": _text(parent, 160) or None if parent not in (None, "null") else None,
        "start": start,
        "end": end,
        "role": _text(raw.get("role"), 400),
        "inputs": _text(raw.get("inputs"), 400),
        "outputs": _text(raw.get("outputs"), 400),
        "calls": [_text(c, 120) for c in calls if _text(c, 120)][:30],
        "details": _text(raw.get("details"), 1500),
        "flow": clean_mermaid(raw.get("flow") or ""),
    }


def clean_diagram(raw: dict) -> dict | None:
    src = clean_mermaid(raw.get("mermaid") or "")
    if not src:
        return None
    kind = _text(raw.get("kind"), 30).lower() or "schéma"
    return {
        "kind": kind,
        "title": _text(raw.get("title"), 120) or kind.capitalize(),
        "caption": _text(raw.get("caption"), 400),
        "mermaid": src,
    }


def numbered_slice(lines: list[str], chunk: Chunk) -> str:
    width = len(str(chunk.end))
    return "\n".join(f"{i:>{width}} | {lines[i - 1]}" for i in range(chunk.start, chunk.end + 1))


async def _ask(client, model: str, effort: str, system: str, prompt: str, max_tokens: int) -> dict:
    request = dict(
        model=model,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}],
        output_config={"effort": effort},
    )
    if model in {"claude-opus-5-5", "claude-sonnet-5-5"}:
        request.update(betas=["server-side-fallback-2026-07-01"], fallbacks="default")
    last: Exception | None = None
    for attempt in range(2):
        try:
            msg = await client.beta.messages.create(**request)
        except anthropic.RateLimitError as exc:
            last = exc
            await asyncio.sleep(20 * (attempt + 1))
            continue
        except anthropic.AuthenticationError as exc:
            raise ExplainError("La clé API Anthropic du moteur est invalide.") from exc
        except anthropic.APIStatusError as exc:
            last = exc
            continue
        except anthropic.APIConnectionError as exc:
            last = exc
            continue
        if msg.stop_reason == "refusal":
            raise ExplainError("Claude a refusé d'analyser ce code.")
        text = "".join(getattr(b, "text", "") for b in msg.content)
        try:
            return extract_json(text)
        except ValueError as exc:
            last = exc
    raise ExplainError(f"Analyse impossible ({type(last).__name__}).")


async def analyze_chunk(client, analysis: Analysis, chunk: Chunk, level: str, model: str, effort: str, plan: str) -> dict:
    prompt = "\n\n".join(
        [
            f"Langage : {analysis.language_label}. Fichier de {analysis.line_count} lignes.",
            f"Niveau du lecteur : {LEVELS.get(level, LEVELS['debutant'])}",
            "Plan de tout le fichier (ligne : début d'unité) :\n" + (plan or "(pas de plan)"),
            f"Extrait à décrire, lignes {chunk.start} à {chunk.end} :\n" + numbered_slice(analysis.lines, chunk),
        ]
    )
    data = await _ask(client, model, effort, CHUNK_SYSTEM, prompt, 24_000)
    units = [u for raw in data.get("units") or [] if isinstance(raw, dict) and (u := clean_unit(raw, chunk))]
    if not units:
        units = [
            {
                "name": f"Lignes {chunk.start} à {chunk.end}",
                "kind": "bloc",
                "parent": None,
                "start": chunk.start,
                "end": chunk.end,
                "role": _text(data.get("summary"), 400),
                "inputs": "",
                "outputs": "",
                "calls": [],
                "details": "",
                "flow": "",
            }
        ]
    return {"summary": _text(data.get("summary"), 800), "units": units}


async def synthesize(client, analysis: Analysis, units: list[dict], summaries: list[str], level: str, model: str, effort: str) -> dict:
    compact = [
        {k: u[k] for k in ("name", "kind", "parent", "start", "end", "role", "calls") if u.get(k)} for u in units
    ]
    payload = json.dumps(compact, ensure_ascii=False)
    if len(payload) > 150_000:  # très gros fichiers : on garde l'essentiel
        compact = [{k: u[k] for k in ("name", "kind", "start", "end") if u.get(k)} for u in units]
        payload = json.dumps(compact, ensure_ascii=False)[:150_000]
    prompt = "\n\n".join(
        [
            f"Langage : {analysis.language_label}. Fichier de {analysis.line_count} lignes.",
            f"Niveau du lecteur : {LEVELS.get(level, LEVELS['debutant'])}",
            "Résumé de chaque bloc, dans l'ordre :\n" + "\n".join(f"- {s}" for s in summaries if s),
            "Toutes les unités (JSON) :\n" + payload,
        ]
    )
    data = await _ask(client, model, effort, SYNTH_SYSTEM, prompt, 32_000)
    parts = []
    for raw in data.get("parts") or []:
        if not isinstance(raw, dict) or not _text(raw.get("title")):
            continue
        try:
            start, end = int(raw.get("start", 1)), int(raw.get("end", analysis.line_count))
        except (TypeError, ValueError):
            start, end = 1, analysis.line_count
        start = min(max(start, 1), analysis.line_count)
        parts.append({"title": _text(raw["title"], 120), "start": start, "end": min(max(end, start), analysis.line_count), "text": _text(raw.get("text"), 600)})
    diagrams = [d for raw in data.get("diagrams") or [] if isinstance(raw, dict) and (d := clean_diagram(raw))]
    return {"overview": _text(data.get("overview"), 3000), "parts": parts, "diagrams": diagrams}


async def stream_structure(
    client: anthropic.AsyncAnthropic,
    analysis: Analysis,
    level: str,
    chunk_model: str,
    synth_model: str,
    effort: str,
    concurrency: int = 4,
) -> AsyncIterator[dict]:
    """Évènements : progress, unit, warning, overview, part, diagram. Le dernier est {"type": "result", ...}."""
    chunks = make_chunks(analysis.lines, analysis.language)
    plan = outline(analysis.lines, analysis.language)
    yield {"type": "progress", "step": "blocs", "done": 0, "total": len(chunks)}

    sem = asyncio.Semaphore(max(1, concurrency))

    async def run(i: int, chunk: Chunk):
        async with sem:
            try:
                return i, await analyze_chunk(client, analysis, chunk, level, chunk_model, effort, plan), None
            except ExplainError as exc:
                return i, None, str(exc)

    tasks = [asyncio.create_task(run(i, c)) for i, c in enumerate(chunks)]
    results: dict[int, dict] = {}
    done = 0
    try:
        pending = set(tasks)
        while pending:
            finished, pending = await asyncio.wait(pending, timeout=15, return_when=asyncio.FIRST_COMPLETED)
            if not finished:
                yield {"type": "ping"}  # garde la connexion ouverte pendant les longues analyses
                continue
            for task in finished:
                i, data, error = task.result()
                done += 1
                if error and "clé API" in error:
                    raise ExplainError(error)
                if data is None:
                    c = chunks[i]
                    data = {
                        "summary": "",
                        "units": [{"name": f"Lignes {c.start} à {c.end}", "kind": "bloc", "parent": None, "start": c.start, "end": c.end,
                                   "role": "Bloc non analysé (erreur passagère).", "inputs": "", "outputs": "", "calls": [], "details": "", "flow": ""}],
                    }
                    yield {"type": "warning", "message": f"Lignes {c.start} à {c.end} : {error}"}
                results[i] = data
                for unit in data["units"]:
                    yield {"type": "unit", **unit}
                yield {"type": "progress", "step": "blocs", "done": done, "total": len(chunks)}
    finally:
        for t in tasks:
            t.cancel()

    units = [u for i in sorted(results) for u in results[i]["units"]]
    summaries = [results[i]["summary"] for i in sorted(results)]
    yield {"type": "progress", "step": "synthese", "done": len(chunks), "total": len(chunks)}

    synth_task = asyncio.create_task(synthesize(client, analysis, units, summaries, level, synth_model, effort))
    while True:
        finished, _ = await asyncio.wait({synth_task}, timeout=15)
        if finished:
            break
        yield {"type": "ping"}
    try:
        synth = synth_task.result()
    except ExplainError as exc:
        yield {"type": "warning", "message": f"Vue d'ensemble indisponible : {exc}"}
        synth = {"overview": " ".join(s for s in summaries if s)[:3000], "parts": [], "diagrams": []}

    yield {"type": "overview", "text": synth["overview"]}
    for part in synth["parts"]:
        yield {"type": "part", **part}
    for diagram in synth["diagrams"]:
        yield {"type": "diagram", **diagram}
    yield {"type": "result", "units": units, **synth, "chunks": len(chunks)}
