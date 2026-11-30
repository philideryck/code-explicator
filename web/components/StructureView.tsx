"use client";

import { useEffect, useMemo, useState } from "react";
import { LANGUAGES, LEVELS, MAX_LINE_MODE, type Level, type StructureDiagram, type StructurePart, type StructureUnit } from "@/lib/types";
import { RichText } from "./ExplanationView";
import { Mermaid } from "./Mermaid";

const KIND_STYLE: Record<string, string> = {
  fonction: "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200",
  méthode: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200",
  classe: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  objet: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  interface: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  section: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
  style: "bg-pink-100 text-pink-800 dark:bg-pink-900/50 dark:text-pink-200",
  requête: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
};
const kindClass = (k: string) => KIND_STYLE[k] ?? "bg-[var(--surface-2)] text-[var(--muted)]";

const DIAGRAM_ORDER = ["carte", "architecture", "appels", "classes", "ordinogramme", "decision"];
const DIAGRAM_ICON: Record<string, string> = {
  carte: "🧭",
  architecture: "🏗️",
  appels: "🔗",
  classes: "🧩",
  ordinogramme: "🔀",
  decision: "🌳",
};

export interface StructureProgress {
  step: "blocs" | "synthese";
  done: number;
  total: number;
}

interface Props {
  code: string;
  language: string;
  level: Level;
  overview: string | null;
  units: StructureUnit[];
  parts: StructurePart[];
  diagrams: StructureDiagram[];
  progress?: StructureProgress | null;
  streaming?: boolean;
  error?: string | null;
  warnings?: string[];
  actions?: React.ReactNode;
  /** Lance l'explication ligne par ligne d'une unité. */
  onExplainUnit?: (unit: StructureUnit, code: string) => void;
}

type Tab = "schemas" | "unites" | "plan" | "code";

export function StructureView(p: Props) {
  const raw = useMemo(() => p.code.split("\n"), [p.code]);
  const units = useMemo(() => [...p.units].sort((a, b) => a.start - b.start || b.end - a.end), [p.units]);
  const diagrams = useMemo(
    () => [...p.diagrams].sort((a, b) => (DIAGRAM_ORDER.indexOf(a.kind) + 99) % 99 - (DIAGRAM_ORDER.indexOf(b.kind) + 99) % 99),
    [p.diagrams],
  );
  const [tab, setTab] = useState<Tab>(p.streaming ? "unites" : "schemas");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("tout");
  const [selected, setSelected] = useState<number>(0);
  const [zoom, setZoom] = useState<StructureDiagram | null>(null);

  // Quand les schémas arrivent à la fin de l'analyse, on les montre.
  // Échap ferme le schéma agrandi.
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setZoom(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);

  const hasDiagrams = diagrams.length > 0;
  useEffect(() => {
    if (hasDiagrams && !p.streaming) setTab((t) => (t === "unites" ? "schemas" : t));
  }, [hasDiagrams, p.streaming]);

  const kinds = useMemo(() => Array.from(new Set(units.map((u) => u.kind))).sort(), [units]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return units
      .map((u, i) => ({ u, i }))
      .filter(({ u }) => (kind === "tout" || u.kind === kind) && (!q || `${u.name} ${u.role} ${u.parent ?? ""}`.toLowerCase().includes(q)));
  }, [units, query, kind]);

  const current = units[selected] ?? units[0];
  const calledBy = useMemo(() => {
    if (!current) return [];
    const base = current.name.split(".").pop()!;
    return units.filter((u) => u !== current && u.calls.some((c) => c === current.name || c.split(".").pop() === base));
  }, [units, current]);

  function goToName(name: string) {
    const base = name.replace(/\(.*$/, "").split(".").pop();
    const i = units.findIndex((u) => u.name === name || u.name.split(".").pop() === base);
    if (i >= 0) {
      setSelected(i);
      setTab("unites");
    }
  }

  function goToLine(line: number) {
    const i = units.findIndex((u) => line >= u.start && line <= u.end);
    if (i >= 0) setSelected(i);
    setTab("unites");
  }

  const slice = current ? raw.slice(current.start - 1, current.end).join("\n") : "";
  const pct = p.progress ? Math.round((p.progress.done / Math.max(1, p.progress.total)) * 100) : 0;
  const levelLabel = LEVELS.find((l) => l.value === p.level)?.label;

  const tabs: { id: Tab; label: string; n?: number }[] = [
    { id: "schemas", label: "Schémas", n: diagrams.length },
    { id: "unites", label: "Fonctions et objets", n: units.length },
    { id: "plan", label: "Plan", n: p.parts.length },
    { id: "code", label: "Code" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-medium text-brand-700 dark:bg-brand-900/50 dark:text-brand-200">{LANGUAGES[p.language] ?? p.language}</span>
        <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 muted">{levelLabel}</span>
        <span className="muted">{raw.length.toLocaleString("fr-FR")} lignes · {units.length} unités</span>
        <div className="ml-auto flex items-center gap-1">{p.actions}</div>
      </div>

      {p.streaming && p.progress && (
        <div className="card p-4" aria-live="polite">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">
              {p.progress.step === "blocs"
                ? `Claude lit le programme : bloc ${p.progress.done} sur ${p.progress.total}`
                : "Vue d'ensemble et schémas en cours de dessin…"}
            </span>
            <span className="muted">{p.progress.step === "blocs" ? `${pct} %` : ""}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div
              className={`h-full rounded-full bg-brand-500 transition-[width] ${p.progress.step === "synthese" ? "animate-pulse" : ""}`}
              style={{ width: `${p.progress.step === "synthese" ? 100 : Math.max(pct, 3)}%` }}
            />
          </div>
          <p className="mt-2 text-xs muted">Un gros fichier prend quelques minutes. Les fonctions s'affichent au fur et à mesure.</p>
        </div>
      )}

      {p.error && <div className="card border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{p.error}</div>}
      {p.warnings && p.warnings.length > 0 && (
        <details className="card p-3 text-sm text-amber-800 dark:text-amber-200">
          <summary className="cursor-pointer">{p.warnings.length} avertissement(s)</summary>
          <ul className="mt-2 list-disc pl-5">{p.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      )}

      <section className="card p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wide muted">Vue d'ensemble</h2>
        {p.overview ? (
          <p className="mt-2 leading-relaxed"><RichText text={p.overview} /></p>
        ) : (
          <p className="mt-2 text-sm muted">{p.streaming ? "Elle arrive à la fin de l'analyse, avec les schémas." : "Pas de vue d'ensemble."}</p>
        )}
      </section>

      <div role="tablist" aria-label="Affichage" className="flex flex-wrap gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-sm ${tab === t.id ? "bg-brand-600 text-white" : "muted hover:bg-[var(--surface-2)]"}`}
          >
            {t.label}
            {t.n !== undefined && <span className={`ml-1.5 text-xs ${tab === t.id ? "opacity-80" : ""}`}>{t.n}</span>}
          </button>
        ))}
      </div>

      {tab === "schemas" && (
        <div className="grid gap-4 xl:grid-cols-2">
          {diagrams.length === 0 && (
            <p className="card p-5 text-sm muted">{p.streaming ? "Les schémas sont dessinés une fois tout le programme lu." : "Aucun schéma."}</p>
          )}
          {diagrams.map((d, i) => (
            <figure key={i} className={`card min-w-0 p-4 ${d.kind === "carte" || d.kind === "architecture" ? "xl:col-span-2" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <figcaption>
                  <h3 className="font-semibold">
                    <span aria-hidden className="mr-1.5">{DIAGRAM_ICON[d.kind] ?? "📐"}</span>
                    {d.title}
                  </h3>
                  {d.caption && <p className="mt-0.5 text-sm muted">{d.caption}</p>}
                </figcaption>
                <button onClick={() => setZoom(d)} className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs hover:bg-[var(--surface-2)]">
                  Agrandir
                </button>
              </div>
              <Mermaid code={d.mermaid} title={d.title} className="mt-3 max-h-[560px]" />
            </figure>
          ))}
        </div>
      )}

      {tab === "unites" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <aside className="card flex max-h-[75vh] min-w-0 flex-col p-3">
            <div className="flex gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Chercher une fonction…"
                aria-label="Chercher une fonction ou un objet"
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-sm outline-none focus:border-brand-400"
              />
              <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm">
                <option value="tout">Tout</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>
            <ul className="mt-2 flex-1 space-y-0.5 overflow-auto">
              {filtered.map(({ u, i }) => (
                <li key={`${u.start}-${u.name}-${i}`}>
                  <button
                    onClick={() => setSelected(i)}
                    aria-current={current === u}
                    className={`w-full rounded-lg px-2 py-1.5 text-left ${current === u ? "bg-brand-50 dark:bg-brand-900/40" : "hover:bg-[var(--surface-2)]"}`}
                  >
                    <span className="flex items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${kindClass(u.kind)}`}>{u.kind}</span>
                      <span className={`truncate font-mono text-[13px] ${u.parent ? "pl-2" : ""}`}>{u.name}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs muted">L{u.start}–{u.end} · {u.role}</span>
                  </button>
                </li>
              ))}
              {filtered.length === 0 && <li className="p-3 text-sm muted">{p.streaming ? "Les fonctions arrivent…" : "Rien ne correspond."}</li>}
            </ul>
          </aside>

          {current ? (
            <article className="card min-w-0 space-y-4 p-5">
              <header>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold uppercase ${kindClass(current.kind)}`}>{current.kind}</span>
                  <h3 className="break-all font-mono text-lg font-semibold">{current.name}</h3>
                </div>
                <p className="mt-1 text-sm muted">
                  Lignes {current.start} à {current.end}
                  {current.parent && (
                    <>
                      {" "}· dans{" "}
                      <button onClick={() => goToName(current.parent!)} className="font-mono text-brand-600 hover:underline dark:text-brand-300">{current.parent}</button>
                    </>
                  )}
                </p>
                {current.role && <p className="mt-3 text-[15px] leading-relaxed"><RichText text={current.role} /></p>}
              </header>

              {(current.inputs || current.outputs) && (
                <dl className="grid gap-3 sm:grid-cols-2">
                  {current.inputs && (
                    <div className="rounded-lg bg-[var(--surface-2)] p-3">
                      <dt className="text-xs font-semibold uppercase tracking-wide muted">Entrées</dt>
                      <dd className="mt-1 text-sm"><RichText text={current.inputs} /></dd>
                    </div>
                  )}
                  {current.outputs && (
                    <div className="rounded-lg bg-[var(--surface-2)] p-3">
                      <dt className="text-xs font-semibold uppercase tracking-wide muted">Sorties</dt>
                      <dd className="mt-1 text-sm"><RichText text={current.outputs} /></dd>
                    </div>
                  )}
                </dl>
              )}

              {current.details && (
                <p className={`leading-relaxed ${current.details.includes("Attention") ? "rounded-lg border-l-4 border-amber-400 bg-amber-50 p-3 dark:bg-amber-950/30" : ""}`}>
                  <RichText text={current.details} />
                </p>
              )}

              {(current.calls.length > 0 || calledBy.length > 0) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {current.calls.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wide muted">Appelle</h4>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {current.calls.map((c) => (
                          <button key={c} onClick={() => goToName(c)} className="rounded-md bg-[var(--surface-2)] px-2 py-0.5 font-mono text-xs hover:bg-brand-100 dark:hover:bg-brand-900/50">{c}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {calledBy.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wide muted">Appelée par</h4>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {calledBy.slice(0, 30).map((u) => (
                          <button key={`${u.start}${u.name}`} onClick={() => setSelected(units.indexOf(u))} className="rounded-md bg-[var(--surface-2)] px-2 py-0.5 font-mono text-xs hover:bg-brand-100 dark:hover:bg-brand-900/50">{u.name}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {current.flow && (
                <div>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wide muted">🔀 Ordinogramme</h4>
                    <button
                      onClick={() => setZoom({ kind: "ordinogramme", title: `Ordinogramme de ${current.name}`, caption: current.role, mermaid: current.flow })}
                      className="rounded-lg border border-[var(--border)] px-2 py-0.5 text-xs hover:bg-[var(--surface-2)]"
                    >
                      Agrandir
                    </button>
                  </div>
                  <Mermaid key={`${current.start}${current.name}`} code={current.flow} title={`Ordinogramme de ${current.name}`} className="mt-2 max-h-[520px] rounded-lg bg-[var(--surface-2)] p-2" />
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide muted">Code</h4>
                  {p.onExplainUnit && (
                    <button
                      onClick={() => p.onExplainUnit!(current, slice)}
                      disabled={slice.length > MAX_LINE_MODE}
                      title={slice.length > MAX_LINE_MODE ? "Trop long pour le ligne par ligne : choisis une fonction plus petite" : ""}
                      className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      Expliquer ligne par ligne →
                    </button>
                  )}
                </div>
                <pre className="mt-2 max-h-[420px] overflow-auto rounded-lg bg-[var(--surface-2)] py-2 font-mono text-[12.5px] leading-5">
                  {raw.slice(current.start - 1, Math.min(current.end, current.start + 399)).map((l, k) => (
                    <div key={k} className="flex">
                      <span className="w-12 shrink-0 select-none pr-3 text-right muted">{current.start + k}</span>
                      <span className="whitespace-pre pr-4">{l || " "}</span>
                    </div>
                  ))}
                  {current.end - current.start >= 400 && <div className="px-3 pt-1 text-xs muted">… {current.end - current.start - 399} lignes de plus</div>}
                </pre>
              </div>
            </article>
          ) : (
            <p className="card p-5 text-sm muted">{p.streaming ? "Les premières fonctions arrivent dans un instant…" : "Aucune unité."}</p>
          )}
        </div>
      )}

      {tab === "plan" && (
        <ol className="space-y-2">
          {p.parts.length === 0 && <li className="card p-5 text-sm muted">{p.streaming ? "Le plan arrive à la fin de l'analyse." : "Pas de plan."}</li>}
          {p.parts.map((part, i) => (
            <li key={i}>
              <button onClick={() => goToLine(part.start)} className="card block w-full p-4 text-left hover:border-brand-300">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold">{i + 1}. {part.title}</span>
                  <span className="text-xs muted">lignes {part.start} à {part.end}</span>
                </span>
                {part.text && <span className="mt-1 block text-sm muted"><RichText text={part.text} /></span>}
              </button>
            </li>
          ))}
        </ol>
      )}

      {tab === "code" && (
        <pre className="card max-h-[75vh] overflow-auto py-3 font-mono text-[12.5px] leading-5">
          {raw.map((l, k) => (
            <div key={k} className="flex hover:bg-[var(--surface-2)]" onDoubleClick={() => goToLine(k + 1)} title="Double-clic : voir la fonction">
              <span className="w-14 shrink-0 select-none pr-3 text-right muted">{k + 1}</span>
              <span className="whitespace-pre pr-4">{l || " "}</span>
            </div>
          ))}
        </pre>
      )}

      {zoom && (
        <div role="dialog" aria-modal="true" aria-label={zoom.title} className="fixed inset-0 z-50 flex flex-col bg-black/60 p-3 sm:p-6" onClick={() => setZoom(null)}>
          <div className="card flex min-h-0 flex-1 flex-col p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{zoom.title}</h3>
                {zoom.caption && <p className="text-sm muted">{zoom.caption}</p>}
              </div>
              <button onClick={() => setZoom(null)} autoFocus className="rounded-lg border border-[var(--border)] px-3 py-1 text-sm hover:bg-[var(--surface-2)]">Fermer</button>
            </div>
            <Mermaid code={zoom.mermaid} title={zoom.title} className="mt-3 min-h-0 flex-1 [&_svg]:!max-w-none" />
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer muted">Texte du schéma (Mermaid)</summary>
              <pre className="mt-1 max-h-40 overflow-auto rounded bg-[var(--surface-2)] p-2 font-mono">{zoom.mermaid}</pre>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
