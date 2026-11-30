"use client";

import { useEffect, useId, useState } from "react";

// Mermaid est chargé à la demande depuis un CDN (aucune dépendance npm de plus).
const MERMAID_SRC = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";

type MermaidApi = {
  initialize: (cfg: Record<string, unknown>) => void;
  parse: (src: string, opts?: { suppressErrors?: boolean }) => Promise<unknown>;
  render: (id: string, src: string) => Promise<{ svg: string }>;
};

let loading: Promise<MermaidApi> | null = null;
let currentTheme = "";

function loadMermaid(): Promise<MermaidApi> {
  loading ??= new Promise((resolve, reject) => {
    const w = window as unknown as { mermaid?: MermaidApi };
    if (w.mermaid) return resolve(w.mermaid);
    const s = document.createElement("script");
    s.src = MERMAID_SRC;
    s.async = true;
    s.onload = () => (w.mermaid ? resolve(w.mermaid) : reject(new Error("Mermaid absent")));
    s.onerror = () => {
      loading = null;
      reject(new Error("Impossible de charger l'outil de dessin des schémas."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

function isDark() {
  return document.documentElement.dataset.theme === "dark";
}

// Les rendus Mermaid doivent se faire un par un.
let queue: Promise<unknown> = Promise.resolve();

async function renderSvg(id: string, src: string): Promise<string> {
  const run = async () => {
    const m = await loadMermaid();
    const theme = isDark() ? "dark" : "default";
    if (theme !== currentTheme) {
      m.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme,
        fontFamily: "inherit",
        flowchart: { htmlLabels: true, curve: "basis" },
        mindmap: { padding: 12 },
      });
      currentTheme = theme;
    }
    // Vérifie d'abord : un schéma invalide ne doit rien laisser traîner dans la page.
    if ((await m.parse(src, { suppressErrors: true })) === false) throw new Error("Schéma invalide");
    try {
      const { svg } = await m.render(id, src);
      return svg;
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

/** Retouches sûres sur les erreurs Mermaid les plus fréquentes dans un texte généré. */
function repair(src: string): string {
  return src
    .replace(/\r/g, "")
    .replace(/^```(?:mermaid)?\s*|\s*```$/g, "")
    .replace(/[“”«»]/g, '"')
    .trim();
}

interface Props {
  code: string;
  title?: string;
  className?: string;
}

/** Schéma Mermaid ; en cas d'échec, affiche le texte du schéma au lieu de casser la page. */
export function Mermaid({ code, title, className }: Props) {
  const rid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<string>("");

  // Redessine si l'utilisateur change de thème clair / sombre.
  useEffect(() => {
    setTheme(isDark() ? "dark" : "light");
    const obs = new MutationObserver(() => setTheme(isDark() ? "dark" : "light"));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!theme) return;
    let alive = true;
    const src = repair(code);
    renderSvg(`m${rid}${Date.now().toString(36)}`, src)
      .then((s) => {
        if (!alive) return;
        setSvg(s);
        setError(null);
      })
      .catch((e: Error) => {
        if (!alive) return;
        setSvg(null);
        setError(e?.message?.includes("charger") ? e.message : "Ce schéma n'a pas pu être dessiné.");
      });
    return () => {
      alive = false;
    };
  }, [code, rid, theme]);

  if (error)
    return (
      <div className={className}>
        <p className="text-sm text-amber-700 dark:text-amber-300">{error} Voici sa description :</p>
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-[var(--surface-2)] p-3 font-mono text-xs">{code}</pre>
      </div>
    );
  if (!svg) return <div className={`${className ?? ""} grid min-h-32 place-items-center text-sm muted`}>Dessin du schéma…</div>;
  return (
    <div
      role="img"
      aria-label={title ?? "Schéma"}
      className={`mermaid-box overflow-auto ${className ?? ""}`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
