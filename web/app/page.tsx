"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { ExplanationCard } from "@/components/ExplanationCard";
import { ExplanationView } from "@/components/ExplanationView";
import { analyzeCode, streamExplain } from "@/lib/engine";
import { listExplanations, updateExplanation } from "@/lib/history";
import { LANGUAGES, LEVELS, type Explanation, type Level, type LineExplanation } from "@/lib/types";

const MAX_CHARS = 20_000;
// Adresse publique du moteur : le navigateur le réveille dès l'ouverture de la page (offre gratuite Render).
const ENGINE_PUBLIC_URL = "https://code-explicator-moteur.onrender.com";

const SAMPLE = `def moyenne(notes):
    if not notes:
        return 0
    total = sum(notes)
    return total / len(notes)

print(moyenne([12, 15, 9]))`;

export default function HomePage() {
  const { session, ready } = useAuth();
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("auto");
  const [detected, setDetected] = useState<string | null>(null);
  const [level, setLevel] = useState<Level>("debutant");
  const [recent, setRecent] = useState<Explanation[]>([]);

  const [run, setRun] = useState<null | { code: string; language: string; level: Level }>(null);
  const [lines, setLines] = useState<LineExplanation[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (session) listExplanations(6).then(setRecent).catch(() => {});
  }, [session, savedId]);

  // Réveille le moteur pendant que l'utilisateur colle son code (réponse ignorée).
  useEffect(() => {
    if (!session) return;
    const wake = () => fetch(`${ENGINE_PUBLIC_URL}/health`, { mode: "no-cors", cache: "no-store" }).catch(() => {});
    wake();
    const t = setInterval(wake, 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [session]);

  // Détection du langage par le moteur Python, après une courte pause de frappe.
  useEffect(() => {
    if (language !== "auto" || code.trim().length < 8 || code.length > MAX_CHARS) return setDetected(null);
    const t = setTimeout(() => {
      analyzeCode(code).then((a) => setDetected(a.language)).catch(() => setDetected(null));
    }, 500);
    return () => clearTimeout(t);
  }, [code, language]);

  const tooLong = code.length > MAX_CHARS;

  async function explain() {
    if (!session || !code.trim() || streaming) return;
    if (tooLong) {
      setError(`Ton code fait ${code.length.toLocaleString("fr-FR")} caractères : le maximum est ${MAX_CHARS.toLocaleString("fr-FR")} (environ 500 lignes). Colle seulement la partie à expliquer.`);
      return;
    }
    const lang = language === "auto" ? detected ?? "auto" : language;
    abortRef.current = new AbortController();
    setRun({ code: code.replace(/\s+$/, ""), language: lang === "auto" ? "text" : lang, level });
    setLines([]);
    setSummary(null);
    setError(null);
    setSavedId(null);
    setStreaming(true);
    try {
      await streamExplain(
        { code, language: lang, level },
        session.access_token,
        (e) => {
          if (e.type === "meta") setRun((r) => (r ? { ...r, language: e.language } : r));
          else if (e.type === "line") setLines((prev) => [...prev, { line: e.line, end: e.end, text: e.text }]);
          else if (e.type === "summary") setSummary(e.text);
          else if (e.type === "error") setError(e.message);
          else if (e.type === "done") {
            setSavedId(e.id);
            if (e.id) window.history.replaceState(null, "", `/explication/${e.id}`);
            if (e.warning) setError(e.warning);
          }
        },
        abortRef.current.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message || "Le moteur ne répond pas.");
    } finally {
      setStreaming(false);
    }
  }

  function reset() {
    abortRef.current?.abort();
    setRun(null);
    window.history.replaceState(null, "", "/");
  }

  async function toggleFavorite(item: Explanation) {
    setRecent((list) => list.map((x) => (x.id === item.id ? { ...x, is_favorite: !x.is_favorite } : x)));
    await updateExplanation(item.id, { is_favorite: !item.is_favorite }).catch(() => {});
  }

  if (!ready) return null;

  if (!session) {
    return (
      <section className="mx-auto max-w-2xl py-16 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-300">Explications ligne par ligne</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Colle ton code, comprends chaque ligne.</h1>
        <p className="mt-4 text-lg muted">Claude explique ton programme en français, à ton niveau, et garde tout dans ton historique.</p>
        <Link href="/connexion" className="mt-8 inline-block rounded-xl bg-brand-600 px-6 py-3 font-medium text-white hover:bg-brand-700">
          Commencer gratuitement
        </Link>
      </section>
    );
  }

  if (run) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button onClick={reset} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--surface-2)]">
            ← Nouveau code
          </button>
          {streaming && <span className="text-sm muted">Claude explique ton code… {lines.length} explications reçues</span>}
          {!streaming && savedId && <span className="text-sm text-emerald-600 dark:text-emerald-400">Enregistré dans l'historique</span>}
        </div>
        <ExplanationView code={run.code} language={run.language} level={run.level} lines={lines} summary={summary} streaming={streaming} error={error} />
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
            <p className="mt-1 text-sm muted">Colle-le ci-dessous, choisis ton niveau, et Claude l'explique ligne par ligne.</p>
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
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) explain();
          }}
          spellCheck={false}
          placeholder="// Colle ton code ici"
          aria-describedby="code-count"
          className="mt-4 h-72 w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 font-mono text-[13px] leading-6 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-200 dark:focus:ring-brand-900"
        />

        <p id="code-count" className={`mt-1 text-right text-xs ${tooLong ? "font-semibold text-red-600" : "muted"}`}>
          {code.length.toLocaleString("fr-FR")} / {MAX_CHARS.toLocaleString("fr-FR")} caractères
          {tooLong && " : trop long, colle seulement la partie à expliquer (environ 500 lignes maximum)"}
        </p>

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
            onClick={explain}
            disabled={!code.trim() || tooLong}
            className="rounded-xl bg-brand-600 px-6 py-2.5 font-medium text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto"
          >
            Expliquer{shownLang ? ` le ${LANGUAGES[shownLang]}` : ""}
            <span className="ml-2 hidden text-xs opacity-70 sm:inline">Ctrl+Entrée</span>
          </button>
        </div>
      </section>

      {recent.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Dernières explications</h2>
            <Link href="/historique" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">Tout l'historique →</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((item) => (
              <ExplanationCard key={item.id} item={item} onToggleFavorite={toggleFavorite} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
