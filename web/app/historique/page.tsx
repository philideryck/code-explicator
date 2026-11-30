"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { ExplanationCard } from "@/components/ExplanationCard";
import { deleteExplanation, listExplanations, updateExplanation } from "@/lib/history";
import { LANGUAGES, type Explanation } from "@/lib/types";

export default function HistoryPage() {
  const { session, ready } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Explanation[] | null>(null);
  const [query, setQuery] = useState("");
  const [lang, setLang] = useState("all");
  const [onlyFav, setOnlyFav] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (ready && !session) router.replace("/connexion");
    if (session) listExplanations(500).then(setItems).catch(() => setItems([]));
  }, [session, ready, router]);

  const langs = useMemo(() => Array.from(new Set((items ?? []).map((i) => i.language))), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter(
      (i) =>
        (lang === "all" || i.language === lang) &&
        (!onlyFav || i.is_favorite) &&
        (!q || i.title.toLowerCase().includes(q) || i.code.toLowerCase().includes(q) || (i.summary ?? "").toLowerCase().includes(q)),
    );
  }, [items, query, lang, onlyFav]);

  async function toggleFavorite(item: Explanation) {
    setItems((list) => list?.map((x) => (x.id === item.id ? { ...x, is_favorite: !x.is_favorite } : x)) ?? null);
    await updateExplanation(item.id, { is_favorite: !item.is_favorite }).catch(() => {});
  }

  async function removeMany(ids: string[]) {
    if (ids.length === 0) return;
    const msg = ids.length === 1 ? "Effacer cette explication ? C'est définitif." : `Effacer ces ${ids.length} explications ? C'est définitif.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    const results = await Promise.allSettled(ids.map((id) => deleteExplanation(id)));
    const ok = new Set(ids.filter((_, i) => results[i].status === "fulfilled"));
    setItems((list) => list?.filter((x) => !ok.has(x.id)) ?? null);
    setSelected(new Set());
    setBusy(false);
    const failed = ids.length - ok.size;
    setNotice(failed ? `${ok.size} effacée(s), ${failed} impossible(s) à effacer. Réessaie.` : `${ok.size} explication(s) effacée(s).`);
    if (!failed) setSelecting(false);
  }

  function toggleSelect(item: Explanation) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(item.id)) n.delete(item.id);
      else n.add(item.id);
      return n;
    });
  }

  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm ${active ? "bg-brand-600 text-white" : "border border-[var(--border)] muted hover:text-[var(--text)]"}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Historique et favoris</h1>
          <p className="text-sm muted">{items ? `${items.length} explications` : "Chargement…"}</p>
        </div>
        <input
          type="search"
          aria-label="Rechercher"
          placeholder="Rechercher dans le titre, le code ou le résumé"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-brand-400 sm:ml-auto sm:w-80"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button className={chip(onlyFav)} onClick={() => setOnlyFav((v) => !v)} aria-pressed={onlyFav}>★ Favoris</button>
        <button className={chip(lang === "all")} onClick={() => setLang("all")}>Tous</button>
        {langs.map((l) => (
          <button key={l} className={chip(lang === l)} onClick={() => setLang(l)}>{LANGUAGES[l] ?? l}</button>
        ))}
        {items && items.length > 0 && (
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {!selecting ? (
              <button className="rounded-full border border-red-300 px-3 py-1 text-sm text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40" onClick={() => { setSelecting(true); setNotice(null); }}>
                🗑️ Effacer…
              </button>
            ) : (
              <>
                <button className={chip(false)} onClick={() => setSelected(new Set(shown.map((i) => i.id)))}>Tout cocher ({shown.length})</button>
                <button className={chip(false)} onClick={() => setSelected(new Set())}>Tout décocher</button>
                <button
                  disabled={busy || selected.size === 0}
                  onClick={() => removeMany([...selected])}
                  className="rounded-full bg-red-600 px-3 py-1 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busy ? "Effacement…" : `Effacer la sélection (${selected.size})`}
                </button>
                <button className={chip(false)} onClick={() => { setSelecting(false); setSelected(new Set()); }}>Annuler</button>
              </>
            )}
          </div>
        )}
      </div>

      {notice && <p role="status" className="text-sm muted">{notice}</p>}

      {items && shown.length === 0 && (
        <div className="card p-10 text-center">
          <p className="font-medium">{items.length === 0 ? "Aucune explication pour l'instant." : "Rien ne correspond à ces filtres."}</p>
          <p className="mt-1 text-sm muted">{items.length === 0 ? "Colle un premier bout de code sur l'accueil." : "Essaie un autre mot ou retire un filtre."}</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((item) => (
          <ExplanationCard
            key={item.id}
            item={item}
            onToggleFavorite={selecting ? undefined : toggleFavorite}
            onDelete={selecting ? undefined : (i) => removeMany([i.id])}
            selected={selected.has(item.id)}
            onSelect={selecting ? toggleSelect : undefined}
          />
        ))}
      </div>
    </div>
  );
}
