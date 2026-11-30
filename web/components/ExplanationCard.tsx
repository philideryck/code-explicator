"use client";

import Link from "next/link";
import { LANGUAGES, type Explanation } from "@/lib/types";

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function ExplanationCard({
  item,
  onToggleFavorite,
  onDelete,
  selected,
  onSelect,
}: {
  item: Explanation;
  onToggleFavorite?: (item: Explanation) => void;
  onDelete?: (item: Explanation) => void;
  selected?: boolean;
  onSelect?: (item: Explanation) => void;
}) {
  const preview = item.code.split("\n").slice(0, 4).join("\n");
  return (
    <div className={`card group relative flex flex-col p-4 transition hover:border-brand-300 dark:hover:border-brand-700 ${selected ? "ring-2 ring-red-400" : ""}`}>
      <div className="flex items-start gap-2">
        {onSelect && (
          <input
            type="checkbox"
            checked={!!selected}
            onChange={() => onSelect(item)}
            aria-label={`Sélectionner « ${item.title} »`}
            className="relative z-10 mt-1 size-4 accent-red-600"
          />
        )}
        <Link href={`/explication/${item.id}`} className="min-w-0 flex-1 after:absolute after:inset-0">
          <h3 className="truncate font-medium">{item.title}</h3>
        </Link>
        {onToggleFavorite && (
          <button
            onClick={() => onToggleFavorite(item)}
            aria-label={item.is_favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
            aria-pressed={item.is_favorite}
            className={`relative z-10 -m-1 rounded p-1 ${item.is_favorite ? "text-amber-500" : "muted hover:text-amber-500"}`}
          >
            <svg viewBox="0 0 24 24" className="size-5" fill={item.is_favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" /></svg>
          </button>
        )}
        {onDelete && (
          <button
            onClick={() => onDelete(item)}
            aria-label="Effacer cette explication"
            title="Effacer"
            className="relative z-10 -m-1 rounded p-1 muted hover:text-red-600"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
          </button>
        )}
      </div>
      <pre className="mt-3 h-[5.5rem] overflow-hidden rounded-lg bg-[var(--surface-2)] px-3 py-2 font-mono text-xs leading-5 muted">{preview}</pre>
      <div className="mt-3 flex items-center gap-2 text-xs muted">
        <span className="rounded-full bg-brand-100 px-2 py-0.5 font-medium text-brand-700 dark:bg-brand-900/50 dark:text-brand-200">{LANGUAGES[item.language] ?? item.language}</span>
        <span>{item.structure ? `🗺️ ${item.structure.units.length} fonctions et objets` : `${item.lines.length} explications`}</span>
        <span className="ml-auto">{dateFmt.format(new Date(item.created_at))}</span>
      </div>
    </div>
  );
}
