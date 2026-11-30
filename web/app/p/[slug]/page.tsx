"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ExplanationView } from "@/components/ExplanationView";
import { StructureView } from "@/components/StructureView";
import { getShared } from "@/lib/history";
import type { Explanation } from "@/lib/types";

export default function SharedPage() {
  const { slug } = useParams<{ slug: string }>();
  const [item, setItem] = useState<Explanation | null | undefined>(undefined);

  useEffect(() => {
    getShared(slug).then(setItem).catch(() => setItem(null));
  }, [slug]);

  if (item === undefined) return <p className="muted">Chargement…</p>;
  if (item === null) return <p>Ce lien n'est plus partagé.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{item.title}</h1>
        <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-xs muted">Partagé en lecture seule</span>
        <Link href="/" className="ml-auto text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">Expliquer mon propre code →</Link>
      </div>
      {item.structure ? (
        <StructureView
          code={item.code}
          language={item.language}
          level={item.level}
          overview={item.summary}
          units={item.structure.units}
          parts={item.structure.parts}
          diagrams={item.structure.diagrams}
        />
      ) : (
        <ExplanationView code={item.code} language={item.language} level={item.level} lines={item.lines} summary={item.summary} />
      )}
    </div>
  );
}
