import type { Level, LineExplanation, StructureDiagram, StructurePart, StructureUnit } from "./types";

// Le site relaie lui-même les appels au moteur (app/moteur/[...chemin]/route.ts) : pas de CORS.
const ENGINE_URL = "/moteur";

export type EngineEvent =
  | { type: "meta"; language: string; language_label: string; line_count: number }
  | ({ type: "line" } & LineExplanation)
  | { type: "summary"; text: string }
  | { type: "done"; id: string | null; warning?: string }
  | { type: "error"; message: string };

export async function analyzeCode(code: string, language = "auto") {
  const res = await fetch(`${ENGINE_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, language }),
  });
  if (!res.ok) throw new Error("Analyse impossible");
  return (await res.json()) as { language: string; language_label: string; line_count: number };
}

export type StructureEvent =
  | { type: "meta"; language: string; language_label: string; line_count: number }
  | { type: "progress"; step: "blocs" | "synthese"; done: number; total: number }
  | ({ type: "unit" } & StructureUnit)
  | { type: "overview"; text: string }
  | ({ type: "part" } & StructurePart)
  | ({ type: "diagram" } & StructureDiagram)
  | { type: "warning"; message: string }
  | { type: "ping" }
  | { type: "done"; id: string | null; warning?: string }
  | { type: "error"; message: string };

async function postStream<E>(path: string, params: unknown, token: string, onEvent: (e: E) => void, signal?: AbortSignal) {
  const res = await fetch(`${ENGINE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(params),
    signal,
  });
  if (!res.ok || !res.body) {
    let message =
      res.status === 413
        ? "Code trop long pour ce mode."
        : `Le moteur ne répond pas (erreur ${res.status}). Réessaie dans une minute.`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") message = body.detail;
    } catch {}
    throw new Error(message);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) if (part.trim()) onEvent(JSON.parse(part) as E);
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as E);
}

/** Explications ligne par ligne (jusqu'à 20 000 caractères). */
export function streamExplain(
  params: { code: string; language: string; level: Level },
  token: string,
  onEvent: (e: EngineEvent) => void,
  signal?: AbortSignal,
) {
  return postStream<EngineEvent>("/explain", params, token, onEvent, signal);
}

/** Mode Structure : fonctions, objets, plan et schémas (gros programmes). */
export function streamStructure(
  params: { code: string; language: string; level: Level },
  token: string,
  onEvent: (e: StructureEvent) => void,
  signal?: AbortSignal,
) {
  return postStream<StructureEvent>("/structure", params, token, onEvent, signal);
}
