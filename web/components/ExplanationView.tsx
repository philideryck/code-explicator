"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { explanationFor, LANGUAGES, LEVELS, type Level, type LineExplanation } from "@/lib/types";
import { CodeView } from "./CodeView";

/** Met en forme le `code` cité entre accents graves. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("`") && p.endsWith("`") && p.length > 2 ? (
          <code key={i} className="rounded bg-[var(--surface-2)] px-1 py-0.5 font-mono text-[0.85em] text-brand-700 dark:text-brand-200">
            {p.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

interface Props {
  code: string;
  language: string;
  level: Level;
  lines: LineExplanation[];
  summary: string | null;
  streaming?: boolean;
  error?: string | null;
  actions?: React.ReactNode;
}

export function ExplanationView({ code, language, level, lines, summary, streaming, error, actions }: Props) {
  const raw = useMemo(() => code.split("\n"), [code]);
  const ordered = useMemo(() => [...lines].sort((a, b) => a.line - b.line), [lines]);
  const [selected, setSelected] = useState(1);
  const current = explanationFor(lines, selected);

  // Pendant le streaming, on suit la dernière explication reçue.
  useEffect(() => {
    if (streaming && ordered.length) setSelected(ordered[ordered.length - 1].line);
  }, [streaming, ordered]);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (!ordered.length) return;
      const idx = ordered.findIndex((l) => l === current);
      const next = idx === -1 ? (dir === 1 ? ordered.find((l) => l.line > selected) : [...ordered].reverse().find((l) => l.line < selected)) : ordered[idx + dir];
      if (next) setSelected(next.line);
    },
    [ordered, current, selected],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.key === "ArrowDown" || e.key === "j") (e.preventDefault(), step(1));
      if (e.key === "ArrowUp" || e.key === "k") (e.preventDefault(), step(-1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const nonEmpty = raw.filter((l) => l.trim()).length;
  const covered = raw.reduce((acc, l, i) => acc + (l.trim() && explanationFor(lines, i + 1) ? 1 : 0), 0);
  const pct = nonEmpty ? Math.round((covered / nonEmpty) * 100) : 0;
  const lineRange = current ? (current.end && current.end !== current.line ? `Lignes ${current.line} à ${current.end}` : `Ligne ${current.line}`) : `Ligne ${selected}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <section className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-medium text-brand-700 dark:bg-brand-900/50 dark:text-brand-200">{LANGUAGES[language] ?? language}</span>
          <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 muted">{LEVELS.find((l) => l.value === level)?.label}</span>
          <span className="muted">{raw.length} lignes</span>
          <div className="ml-auto flex items-center gap-1">{actions}</div>
        </div>
        <CodeView code={code} language={language} lines={lines} selected={selected} onSelect={setSelected} />
        {streaming && (
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progression des explications">
            <div className="h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${Math.max(pct, 4)}%` }} />
          </div>
        )}
      </section>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        {error && <div className="card border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</div>}

        <div className="card p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide muted">Résumé du programme</h2>
          {summary ? (
            <p className="mt-2 leading-relaxed"><RichText text={summary} /></p>
          ) : (
            <p className="mt-2 text-sm muted">{streaming ? "Le résumé arrive à la fin de l'analyse…" : "Pas de résumé."}</p>
          )}
        </div>

        <div className="card p-5" aria-live="polite">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-300">{lineRange}</h2>
            <span className="text-xs muted">↑ ↓ pour naviguer</span>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-[var(--surface-2)] px-3 py-2 font-mono text-[13px]">
            {raw.slice((current?.line ?? selected) - 1, current?.end ?? current?.line ?? selected).join("\n") || " "}
          </pre>
          <p className="mt-3 min-h-12 leading-relaxed">
            {current ? <RichText text={current.text} /> : <span className="muted">{streaming ? "Explication en cours…" : "Aucune explication pour cette ligne (ligne vide)."}</span>}
          </p>
          <div className="mt-4 flex gap-2">
            <button onClick={() => step(-1)} className="flex-1 rounded-lg border border-[var(--border)] py-2 text-sm hover:bg-[var(--surface-2)]">← Ligne précédente</button>
            <button onClick={() => step(1)} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700">Ligne suivante →</button>
          </div>
        </div>
      </aside>
    </div>
  );
}
