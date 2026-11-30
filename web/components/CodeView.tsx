"use client";

import type { ThemedToken } from "shiki";
import { useEffect, useState } from "react";
import { tokenize } from "@/lib/highlight";
import { explanationFor, type LineExplanation } from "@/lib/types";

interface Props {
  code: string;
  language: string;
  lines: LineExplanation[];
  selected: number;
  onSelect: (line: number) => void;
}

/** Code coloré ligne par ligne ; la ligne (ou le bloc) choisie est surlignée. */
export function CodeView({ code, language, lines, selected, onSelect }: Props) {
  const raw = code.split("\n");
  const [tokens, setTokens] = useState<ThemedToken[][] | null>(null);

  useEffect(() => {
    let alive = true;
    tokenize(code, language).then((t) => alive && setTokens(t)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [code, language]);

  const active = explanationFor(lines, selected);
  const width = String(raw.length).length;

  return (
    <div className="card overflow-hidden">
      <div className="max-h-[70vh] overflow-auto py-3 font-mono text-[13px] leading-6">
        {raw.map((text, i) => {
          const n = i + 1;
          const explained = Boolean(explanationFor(lines, n));
          const isActive = active ? n >= active.line && n <= (active.end ?? active.line) : n === selected;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onSelect(n)}
              aria-current={isActive ? "true" : undefined}
              className={`code-line flex w-full min-w-max items-start pr-4 text-left ${
                isActive ? "bg-[var(--line-active)]" : "hover:bg-[var(--surface-2)]"
              }`}
            >
              <span
                className={`sticky left-0 select-none border-r border-[var(--border)] bg-inherit px-3 text-right tabular-nums ${
                  isActive ? "font-semibold text-brand-600 dark:text-brand-300" : "muted"
                }`}
                style={{ minWidth: `${width + 2.5}ch` }}
              >
                {n}
              </span>
              <span className={`mx-2 mt-2.5 size-1.5 shrink-0 rounded-full ${explained ? "bg-brand-400" : "bg-transparent"}`} />
              <span className="whitespace-pre">
                {tokens?.[i]
                  ? tokens[i].map((t, k) => (
                      <span key={k} className="tok" style={t.htmlStyle as React.CSSProperties}>
                        {t.content}
                      </span>
                    ))
                  : text || " "}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
