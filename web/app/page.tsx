"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { ExplanationCard } from "@/components/ExplanationCard";
import { ExplanationView } from "@/components/ExplanationView";
import { StructureView, type StructureProgress } from "@/components/StructureView";
import { analyzeCode, streamExplain, streamStructure } from "@/lib/engine";
import { deleteExplanation, listExplanations, updateExplanation } from "@/lib/history";
import {
  LANGUAGES,
  LEVELS,
  MAX_LINE_MODE,
  MAX_STRUCTURE_MODE,
  PREFILL_KEY,
  type Explanation,
  type Level,
  type LineExplanation,
  type StructureDiagram,
  type StructurePart,
  type StructureUnit,
} from "@/lib/types";

// Adresse publique du moteur : le navigateur le réveille dès l'ouverture de la page (offre gratuite Render).
const ENGINE_PUBLIC_URL = "https://code-explicator-moteur.onrender.com";

type Mode = "lignes" | "structure";

const SAMPLE = `def moyenne(notes):
    if not notes:
        return 0
    total = sum(notes)
    return total / len(notes)

print(moyenne([12, 15, 9]))`;

const fmt = (n: number) => n.toLocaleString("fr-FR");

interface StructRun {
  code: string;
  language: string;
  level: Level;
  units: StructureUnit[];
  parts: StructurePart[];
  diagrams: StructureDiagram[];
  overview: string | null;
  progress: StructureProgress | null;
  warnings: string[];
  error: string | null;
  streaming: boolean;
  savedId: string | null;
}

export default function HomePage() {
  const { session, ready } = useAuth();
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("auto");
  const [detected, setDetected] = useState<string | null>(null);
  const [level, setLevel] = useState<Level>("debutant");
  const [mode, setMode] = useState<Mode>("lignes");
  const [recent, setRecent] = useState<Explanation[]>([]);
  const [hint, setHint] = useState<string | null>(null);

  // Ligne par ligne
  const [run, setRun] = useState<null | { code: string; language: string; level: Level; title?: string }>(null);
  const [lines, setLines] = useState<LineExplanation[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Structure
  const [struct, setStruct] = useState<StructRun | null>(null);
  const structAbort = useRef<AbortController | null>(null);

  const tooLongForLines = code.length > MAX_LINE_MODE;
  const tooLong = code.length > MAX_STRUCTURE_MODE;
  const effectiveMode: Mode = tooLongForLines ? "structure" : mode;
  const lineCount = code ? code.split("\n").length : 0;

  useEffect(() => {
    if (session) listExplanations(6).then(setRecent).catch(() => {});
  }, [session, savedId, struct?.savedId]);

  // Réveille le moteur pendant que l'utilisateur colle son code (réponse ignorée).
  useEffect(() => {
    if (!session) return;
    const wake = () => fetch(`${ENGINE_PUBLIC_URL}/health`, { mode: "no-cors", cache: "no-store" }).catch(() => {});
    wake();
    const t = setInterval(wake, 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [session]);

  // Code envoyé depuis une analyse enregistrée (« Expliquer ligne par ligne »).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(PREFILL_KEY);
      if (!raw) return;
      sessionStorage.removeItem(PREFILL_KEY);
      const data = JSON.parse(raw) as { code: string; language?: string; level?: Level };
      setCode(data.code);
      if (data.language) setLanguage(data.language);
      if (data.level) setLevel(data.level);
      setMode("lignes");
    } catch {}
  }, []);

  // Détection du langage par le moteur Python, après une courte pause de frappe.
  useEffect(() => {
    if (language !== "auto" || code.trim().length < 8 || tooLong) return setDetected(null);
    const t = setTimeout(() => {
      analyzeCode(code).then((a) => setDetected(a.language)).catch(() => setDetected(null));
    }, 600);
    return () => clearTimeout(t);
  }, [code, language, tooLong]);

  async function explainLines(src: string, lang: string, lvl: Level, title?: string) {
    if (!session || !src.trim() || streaming) return;
    abortRef.current = new AbortController();
    setRun({ code: src.replace(/\s+$/, ""), language: lang === "auto" ? "text" : lang, level: lvl, title });
    setLines([]);
    setSummary(null);
    setError(null);
    setSavedId(null);
    setStreaming(true);
    let ended = false;
    try {
      await streamExplain(
        { code: src, language: lang, level: lvl },
        session.access_token,
        (e) => {
          if (e.type === "meta") setRun((r) => (r ? { ...r, language: e.language } : r));
          else if (e.type === "line") setLines((prev) => [...prev, { line: e.line, end: e.end, text: e.text }]);
          else if (e.type === "summary") setSummary(e.text);
          else if (e.type === "error") {
            ended = true;
            setError(e.message);
          } else if (e.type === "done") {
            ended = true;
            setSavedId(e.id);
            if (e.id && !title) window.history.replaceState(null, "", `/explication/${e.id}`);
            if (e.warning) setError(e.warning);
          }
        },
        abortRef.current.signal,
      );
      if (!ended && !abortRef.current.signal.aborted) setError("La connexion avec le moteur a été coupée avant la fin. Réessaie.");
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message || "Le moteur ne répond pas.");
    } finally {
      setStreaming(false);
    }
  }

  async function explainStructure() {
    if (!session || !code.trim() || struct?.streaming) return;
    const lang = language === "auto" ? detected ?? "auto" : language;
    structAbort.current = new AbortController();
    setStruct({
      code: code.replace(/\s+$/, ""),
      language: lang === "auto" ? "text" : lang,
      level,
      units: [],
      parts: [],
      diagrams: [],
      overview: null,
      progress: { step: "blocs", done: 0, total: 1 },
      warnings: [],
      error: null,
      streaming: true,
      savedId: null,
    });
    const up = (f: (s: StructRun) => StructRun) => setStruct((s) => (s ? f(s) : s));
    let ended = false;
    try {
      await streamStructure(
        { code, language: lang, level },
        session.access_token,
        (e) => {
          switch (e.type) {
            case "meta":
              return up((s) => ({ ...s, language: e.language }));
            case "progress":
              return up((s) => ({ ...s, progress: { step: e.step, done: e.done, total: e.total } }));
            case "unit": {
              const { type: _t, ...unit } = e;
              return up((s) => ({ ...s, units: [...s.units, unit] }));
            }
            case "overview":
              return up((s) => ({ ...s, overview: e.text }));
            case "part": {
              const { type: _t, ...part } = e;
              return up((s) => ({ ...s, parts: [...s.parts, part] }));
            }
            case "diagram": {
              const { type: _t, ...d } = e;
              return up((s) => ({ ...s, diagrams: [...s.diagrams, d] }));
            }
            case "warning":
              return up((s) => ({ ...s, warnings: [...s.warnings, e.message] }));
            case "error":
              ended = true;
              return up((s) => ({ ...s, error: e.message }));
            case "done":
              ended = true;
              if (e.id) window.history.replaceState(null, "", `/explication/${e.id}`);
              return up((s) => ({ ...s, savedId: e.id, warnings: e.warning ? [...s.warnings, e.warning] : s.warnings }));
          }
        },
        structAbort.current.signal,
      );
      if (!ended && !structAbort.current.signal.aborted)
        up((s) => ({ ...s, error: s.error ?? "La connexion avec le moteur a été coupée avant la fin. Réessaie : les blocs déjà lus s'affichent quand même." }));
    } catch (err) {
      if ((err as Error).name !== "AbortError") up((s) => ({ ...s, error: (err as Error).message || "Le moteur ne répond pas." }));
    } finally {
      up((s) => ({ ...s, streaming: false, progress: null }));
    }
  }

  function start() {
    if (!code.trim()) {
      setHint("Colle d'abord ton code dans le grand cadre ci-dessus, ou clique sur « Essayer avec un exemple ».");
      document.getElementById("code")?.focus();
      return;
    }
    if (tooLong) {
      setHint(`Ce code est trop long : ${fmt(MAX_STRUCTURE_MODE)} caractères au maximum.`);
      return;
    }
    if (!session) {
      setHint("Ta session a expiré : reconnecte-toi puis recommence.");
      return;
    }
    setHint(null);
    if (effectiveMode === "structure") return explainStructure();
    const lang = language === "auto" ? detected ?? "auto" : language;
    return explainLines(code, lang, level);
  }

  // « Expliquer » dans le menu : revient au formulaire même si une explication est affichée.
  useEffect(() => {
    const onNew = () => reset();
    window.addEventListener("ce:nouveau", onNew);
    return () => window.removeEventListener("ce:nouveau", onNew);
  });

  async function removeRecent(item: Explanation) {
    if (!window.confirm(`Effacer « ${item.title} » ? C'est définitif.`)) return;
    setRecent((list) => list.filter((x) => x.id !== item.id));
    await deleteExplanation(item.id).catch(() => {
      setHint("Impossible d'effacer cette explication. Réessaie.");
      listExplanations(6).then(setRecent).catch(() => {});
    });
  }

  function reset() {
    abortRef.current?.abort();
    structAbort.current?.abort();
    setRun(null);
    setStruct(null);
    window.history.replaceState(null, "", "/");
  }

  function backToStructure() {
    abortRef.current?.abort();
    setRun(null);
    if (struct?.savedId) window.history.replaceState(null, "", `/explication/${struct.savedId}`);
  }

  async function toggleFavorite(item: Explanation) {
    setRecent((list) => list.map((x) => (x.id === item.id ? { ...x, is_favorite: !x.is_favorite } : x)));
    await updateExplanation(item.id, { is_favorite: !item.is_favorite }).catch(() => {});
  }

  if (!ready) return null;

  if (!session) {
    return (
      <section className="mx-auto max-w-2xl py-16 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-300">Ligne par ligne · Structure et schémas</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Colle ton code, comprends chaque ligne.</h1>
        <p className="mt-4 text-lg muted">
          Claude explique ton programme en français, à ton niveau : ligne par ligne pour un extrait ; fonctions, objets et schémas pour un
          programme entier de plusieurs milliers de lignes.
        </p>
        <Link href="/connexion" className="mt-8 inline-block rounded-xl bg-brand-600 px-6 py-3 font-medium text-white hover:bg-brand-700">
          Commencer gratuitement
        </Link>
      </section>
    );
  }

  const topBtn = "rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--surface-2)]";

  if (run) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {struct ? (
            <button onClick={backToStructure} className={topBtn}>← Retour à la structure</button>
          ) : (
            <button onClick={reset} className={topBtn}>← Nouveau code</button>
          )}
          {run.title && <span className="font-mono text-sm font-semibold">{run.title}</span>}
          {streaming && <span className="text-sm muted">Claude explique ton code… {lines.length} explications reçues</span>}
          {!streaming && savedId && <span className="text-sm text-emerald-600 dark:text-emerald-400">Enregistré dans l'historique</span>}
        </div>
        <ExplanationView code={run.code} language={run.language} level={run.level} lines={lines} summary={summary} streaming={streaming} error={error} />
      </div>
    );
  }

  if (struct) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={reset} className={topBtn}>← Nouveau code</button>
          {struct.streaming && (
            <button onClick={() => structAbort.current?.abort()} className={`${topBtn} text-red-600 dark:text-red-400`}>Arrêter</button>
          )}
          {!struct.streaming && struct.savedId && <span className="text-sm text-emerald-600 dark:text-emerald-400">Enregistré dans l'historique</span>}
        </div>
        <StructureView
          code={struct.code}
          language={struct.language}
          level={struct.level}
          overview={struct.overview}
          units={struct.units}
          parts={struct.parts}
          diagrams={struct.diagrams}
          progress={struct.progress}
          streaming={struct.streaming}
          error={struct.error}
          warnings={struct.warnings}
          onExplainUnit={(u, src) => explainLines(src, struct.language, struct.level, `${u.name} (lignes ${u.start} à ${u.end})`)}
        />
      </div>
    );
  }

  const shownLang = language === "auto" ? detected : language;

  return (
    <div className="space-y-10">
      <section className="card p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Quel code veux-tu comprendre ?</h1>
            <p className="mt-1 text-sm muted">Colle un extrait ou un programme entier : plus de 10 000 lignes acceptées.</p>
          </div>
          {!code && (
            <button onClick={() => setCode(SAMPLE)} className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">
              Essayer avec un exemple
            </button>
          )}
        </div>

        <label htmlFor="code" className="sr-only">Code à expliquer</label>
        <textarea
          id="code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            if (hint) setHint(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start();
          }}
          spellCheck={false}
          placeholder="// Colle ton code ici"
          aria-describedby="code-count"
          className="mt-4 h-72 w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 font-mono text-[13px] leading-6 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-200 dark:focus:ring-brand-900"
        />

        <p id="code-count" className={`mt-1 text-right text-xs ${tooLong ? "font-semibold text-red-600" : "muted"}`}>
          {fmt(lineCount)} lignes · {fmt(code.length)} caractères
          {tooLong && ` : trop long, ${fmt(MAX_STRUCTURE_MODE)} caractères au maximum`}
        </p>

        <fieldset className="mt-4">
          <legend className="mb-1 block text-xs font-semibold uppercase tracking-wide muted">Ce que tu veux</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label
              className={`flex gap-3 rounded-xl border p-3 ${effectiveMode === "lignes" ? "border-brand-500 bg-brand-50 dark:bg-brand-900/30" : "border-[var(--border)]"} ${tooLongForLines ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
            >
              <input type="radio" name="mode" checked={effectiveMode === "lignes"} disabled={tooLongForLines} onChange={() => setMode("lignes")} className="mt-1 accent-brand-600" />
              <span>
                <span className="block font-medium">📖 Ligne par ligne</span>
                <span className="block text-sm muted">
                  {tooLongForLines ? `Jusqu'à ${fmt(MAX_LINE_MODE)} caractères (environ 500 lignes).` : "Chaque ligne expliquée, pour un extrait."}
                </span>
              </span>
            </label>
            <label className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${effectiveMode === "structure" ? "border-brand-500 bg-brand-50 dark:bg-brand-900/30" : "border-[var(--border)]"}`}>
              <input type="radio" name="mode" checked={effectiveMode === "structure"} onChange={() => setMode("structure")} className="mt-1 accent-brand-600" />
              <span>
                <span className="block font-medium">🗺️ Structure et schémas</span>
                <span className="block text-sm muted">Fonctions, objets, plan, carte mentale, ordinogrammes, arbres de décision.</span>
              </span>
            </label>
          </div>
        </fieldset>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end">
          <div>
            <label htmlFor="lang" className="mb-1 block text-xs font-semibold uppercase tracking-wide muted">Langage</label>
            <select
              id="lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm sm:w-56"
            >
              <option value="auto">Détection auto{language === "auto" && detected ? ` : ${LANGUAGES[detected]}` : ""}</option>
              {Object.entries(LANGUAGES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>

          <fieldset>
            <legend className="mb-1 block text-xs font-semibold uppercase tracking-wide muted">Niveau</legend>
            <div className="flex rounded-lg border border-[var(--border)] p-0.5">
              {LEVELS.map((l) => (
                <label key={l.value} title={l.hint} className={`cursor-pointer rounded-md px-3 py-1.5 text-sm ${level === l.value ? "bg-brand-600 text-white" : "muted hover:text-[var(--text)]"}`}>
                  <input type="radio" name="level" value={l.value} checked={level === l.value} onChange={() => setLevel(l.value)} className="sr-only" />
                  {l.label}
                </label>
              ))}
            </div>
          </fieldset>

          <button
            onClick={start}
            disabled={streaming}
            className="rounded-xl bg-brand-600 px-6 py-2.5 font-medium text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto"
          >
            {effectiveMode === "structure" ? "Analyser la structure" : "Expliquer"}
            {shownLang ? ` · ${LANGUAGES[shownLang]}` : ""}
            <span className="ml-2 hidden text-xs opacity-70 sm:inline">Ctrl+Entrée</span>
          </button>
        </div>
        {hint && (
          <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{hint}</p>
        )}
        {effectiveMode === "structure" && code.length > 100_000 && (
          <p className="mt-3 text-xs muted">Gros programme : compte quelques minutes. Les fonctions s'affichent au fur et à mesure de la lecture.</p>
        )}
      </section>

      {recent.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Dernières explications</h2>
            <Link href="/historique" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">Tout l'historique →</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((item) => (
              <ExplanationCard key={item.id} item={item} onToggleFavorite={toggleFavorite} onDelete={removeRecent} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
