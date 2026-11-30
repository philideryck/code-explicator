"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { ExplanationView } from "@/components/ExplanationView";
import { StructureView } from "@/components/StructureView";
import { deleteExplanation, getExplanation, newSlug, updateExplanation } from "@/lib/history";
import { PREFILL_KEY, type Explanation } from "@/lib/types";

export default function ExplanationPage() {
  const { id } = useParams<{ id: string }>();
  const { session, ready } = useAuth();
  const router = useRouter();
  const [item, setItem] = useState<Explanation | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (ready && !session) router.replace("/connexion");
    if (session) getExplanation(id).then(setItem).catch(() => setItem(null));
  }, [id, session, ready, router]);

  if (item === undefined) return <p className="muted">Chargement…</p>;
  if (item === null)
    return (
      <p>
        Explication introuvable. <Link href="/historique" className="text-brand-600 underline">Retour à l'historique</Link>
      </p>
    );

  async function patch(p: Partial<Explanation>) {
    setItem((x) => (x ? { ...x, ...p } : x));
    await updateExplanation(id, p).catch(() => {});
  }

  async function share() {
    const slug = item!.share_slug ?? newSlug();
    if (!item!.share_slug) await patch({ share_slug: slug });
    await navigator.clipboard.writeText(`${window.location.origin}/p/${slug}`).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const btn = "rounded-lg px-2.5 py-1.5 text-sm hover:bg-[var(--surface-2)]";

  const actions = (
          <>
            <button onClick={() => patch({ is_favorite: !item.is_favorite })} aria-pressed={item.is_favorite} className={`${btn} ${item.is_favorite ? "text-amber-500" : "muted"}`}>
              {item.is_favorite ? "★ Favori" : "☆ Favori"}
            </button>
            <button onClick={share} className={`${btn} muted`}>{copied ? "Lien copié ✓" : "Partager"}</button>
            {item.share_slug && (
              <button onClick={() => patch({ share_slug: null })} className={`${btn} muted`} title="Le lien public ne fonctionnera plus">
                Rendre privé
              </button>
            )}
            <button
              onClick={async () => {
                if (!confirm("Supprimer cette explication ?")) return;
                await deleteExplanation(id);
                router.push("/historique");
              }}
              className={`${btn} text-red-600 dark:text-red-400`}
            >
              Supprimer
            </button>
          </>
  );

  return (
    <div className="space-y-4">
      <input
        aria-label="Titre de l'explication"
        defaultValue={item.title}
        onBlur={(e) => e.target.value.trim() && e.target.value !== item.title && patch({ title: e.target.value.trim() })}
        className="w-full bg-transparent text-2xl font-bold tracking-tight outline-none focus:underline decoration-brand-300"
      />
      {item.structure ? (
        <StructureView
          code={item.code}
          language={item.language}
          level={item.level}
          overview={item.summary}
          units={item.structure.units}
          parts={item.structure.parts}
          diagrams={item.structure.diagrams}
          onExplainUnit={(_u, src) => {
            sessionStorage.setItem(PREFILL_KEY, JSON.stringify({ code: src, language: item.language, level: item.level }));
            router.push("/");
          }}
          actions={actions}
        />
      ) : (
        <ExplanationView
          code={item.code}
          language={item.language}
          level={item.level}
          lines={item.lines}
          summary={item.summary}
          actions={actions}
        />
      )}
    </div>
  );
}
