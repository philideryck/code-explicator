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
  /** Présent pour les analyses en mode Structure (gros programmes). */
  structure?: Structure | null;
}

export interface StructureUnit {
  name: string;
  kind: string;
  parent: string | null;
  start: number;
  end: number;
  role: string;
  inputs: string;
  outputs: string;
  calls: string[];
  details: string;
  flow: string;
}

export interface StructurePart {
  title: string;
  start: number;
  end: number;
  text: string;
}

export interface StructureDiagram {
  kind: string;
  title: string;
  caption: string;
  mermaid: string;
}

export interface Structure {
  units: StructureUnit[];
  parts: StructurePart[];
  diagrams: StructureDiagram[];
  chunks?: number;
}

/** Limites : ligne par ligne jusqu'à 20 000 caractères, mode Structure jusqu'à 1 000 000. */
export const MAX_LINE_MODE = 20_000;
export const MAX_STRUCTURE_MODE = 1_000_000;
/** Clé sessionStorage : code à expliquer ligne par ligne, envoyé depuis une analyse enregistrée. */
export const PREFILL_KEY = "ce:prefill";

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
