export type Level = "debutant" | "intermediaire" | "expert";

export interface LineExplanation {
  line: number;
  end?: number;
  text: string;
}

export interface Explanation {
  id: string;
  title: string;
  language: string;
  level: Level;
  code: string;
  summary: string | null;
  lines: LineExplanation[];
  tags: string[];
  is_favorite: boolean;
  share_slug: string | null;
  created_at: string;
}

export const LEVELS: { value: Level; label: string; hint: string }[] = [
  { value: "debutant", label: "Débutant", hint: "Mots simples et analogies" },
  { value: "intermediaire", label: "Intermédiaire", hint: "Rôle de chaque ligne et pièges" },
  { value: "expert", label: "Expert", hint: "Concis et technique" },
];

export const LANGUAGES: Record<string, string> = {
  python: "Python",
  javascript: "JavaScript",
  typescript: "TypeScript",
  java: "Java",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  go: "Go",
  rust: "Rust",
  php: "PHP",
  ruby: "Ruby",
  kotlin: "Kotlin",
  swift: "Swift",
  sql: "SQL",
  bash: "Bash",
  html: "HTML",
  css: "CSS",
  json: "JSON",
  yaml: "YAML",
};

/** Explication qui couvre une ligne donnée (bloc compris). */
export function explanationFor(lines: LineExplanation[], n: number): LineExplanation | undefined {
  return lines.find((l) => n >= l.line && n <= (l.end ?? l.line));
}
