import type { ThemedToken } from "shiki";

let highlighterPromise: Promise<import("shiki").Highlighter> | null = null;

function getHighlighter() {
  highlighterPromise ??= import("shiki").then(({ createHighlighter }) =>
    createHighlighter({ themes: ["github-light", "github-dark"], langs: [] }),
  );
  return highlighterPromise;
}

/** Tokens colorés ligne par ligne, thèmes clair et sombre (variable --shiki-dark). */
export async function tokenize(code: string, lang: string): Promise<ThemedToken[][]> {
  const hl = await getHighlighter();
  let useLang = lang;
  try {
    if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(lang as never);
  } catch {
    useLang = "text";
  }
  return hl.codeToTokens(code, {
    lang: useLang as never,
    themes: { light: "github-light", dark: "github-dark" },
  }).tokens;
}
