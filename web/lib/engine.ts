import type { Level, LineExplanation } from "./types";

const RAW_ENGINE_URL = process.env.NEXT_PUBLIC_ENGINE_URL || "http://localhost:8000";
// Render peut fournir l'hôte seul (sans https://).
const ENGINE_URL = (RAW_ENGINE_URL.includes("://") ? RAW_ENGINE_URL : `https://${RAW_ENGINE_URL}`).replace(/\/$/, "");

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

/** Appelle le moteur Python et rend chaque évènement NDJSON dès qu'il arrive. */
export async function streamExplain(
  params: { code: string; language: string; level: Level },
  token: string,
  onEvent: (e: EngineEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(`${ENGINE_URL}/explain`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(params),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = `Le moteur a répondu ${res.status}.`;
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
    for (const part of parts) if (part.trim()) onEvent(JSON.parse(part) as EngineEvent);
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as EngineEvent);
}
