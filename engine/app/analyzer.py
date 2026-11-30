"""Analyse locale du code, sans appel à Claude.

- détection du langage (Pygments),
- découpage et numérotation des lignes,
- pour Python : structure (fonctions, classes, imports) et erreur de syntaxe éventuelle.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field

from pygments.lexers import get_lexer_by_name, guess_lexer
from pygments.util import ClassNotFound

# Identifiants de langage partagés avec l'interface (noms Shiki).
LANGUAGES: dict[str, str] = {
    "python": "Python",
    "javascript": "JavaScript",
    "typescript": "TypeScript",
    "java": "Java",
    "c": "C",
    "cpp": "C++",
    "csharp": "C#",
    "go": "Go",
    "rust": "Rust",
    "php": "PHP",
    "ruby": "Ruby",
    "kotlin": "Kotlin",
    "swift": "Swift",
    "sql": "SQL",
    "bash": "Bash",
    "html": "HTML",
    "css": "CSS",
    "json": "JSON",
    "yaml": "YAML",
}

# Alias Pygments -> identifiant de l'appli.
_PYGMENTS_ALIASES: dict[str, str] = {
    "python": "python", "python3": "python", "py": "python",
    "javascript": "javascript", "js": "javascript",
    "typescript": "typescript", "ts": "typescript",
    "java": "java",
    "c": "c",
    "cpp": "cpp", "c++": "cpp",
    "csharp": "csharp", "c#": "csharp",
    "go": "go", "golang": "go",
    "rust": "rust", "rs": "rust",
    "php": "php", "html+php": "php",
    "ruby": "ruby", "rb": "ruby",
    "kotlin": "kotlin",
    "swift": "swift",
    "sql": "sql", "mysql": "sql", "postgresql": "sql", "sqlite3": "sql", "tsql": "sql",
    "bash": "bash", "sh": "bash", "shell": "bash", "zsh": "bash",
    "html": "html",
    "css": "css",
    "json": "json",
    "yaml": "yaml",
}

# Indices forts, testés avant Pygments dont la devinette est parfois hasardeuse.
_HINTS: list[tuple[str, tuple[str, ...]]] = [
    ("python", ("def ", "import ", "elif ", "print(", "self.", "__name__")),
    ("typescript", (": string", ": number", "interface ", "export type ")),
    ("javascript", ("const ", "let ", "=> ", "console.log", "function ")),
    ("php", ("<?php",)),
    ("go", ("package main", "func ", ":= ")),
    ("rust", ("fn main", "let mut ", "println!")),
    ("java", ("public class ", "System.out.", "public static void main")),
    ("csharp", ("using System", "Console.WriteLine", "namespace ")),
    ("cpp", ("#include <iostream>", "std::", "cout <<")),
    ("c", ("#include <stdio.h>", "printf(", "int main(")),
    ("sql", ("SELECT ", "INSERT INTO ", "CREATE TABLE ", "select ", "from ")),
    ("bash", ("#!/bin/bash", "#!/bin/sh", "echo ", "fi\n")),
    ("html", ("<!DOCTYPE", "<html", "<div")),
]


@dataclass
class PythonInsights:
    functions: list[str] = field(default_factory=list)
    classes: list[str] = field(default_factory=list)
    imports: list[str] = field(default_factory=list)
    syntax_error: dict | None = None


@dataclass
class Analysis:
    language: str
    language_label: str
    detected: bool
    lines: list[str]
    line_count: int
    non_empty_count: int
    python: PythonInsights | None = None

    def to_dict(self) -> dict:
        data = {
            "language": self.language,
            "language_label": self.language_label,
            "detected": self.detected,
            "line_count": self.line_count,
            "non_empty_count": self.non_empty_count,
        }
        if self.python is not None:
            data["python"] = {
                "functions": self.python.functions,
                "classes": self.python.classes,
                "imports": self.python.imports,
                "syntax_error": self.python.syntax_error,
            }
        return data


def split_lines(code: str) -> list[str]:
    """Découpe en lignes en normalisant les fins de ligne ; retire les lignes vides finales."""
    lines = code.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    while lines and not lines[-1].strip():
        lines.pop()
    return lines


def detect_language(code: str, hint: str | None = None) -> tuple[str, bool]:
    """Renvoie (identifiant, détecté_automatiquement)."""
    if hint and hint != "auto":
        key = hint.lower()
        if key in LANGUAGES:
            return key, False
        try:
            lexer = get_lexer_by_name(key)
            for alias in lexer.aliases:
                if alias in _PYGMENTS_ALIASES:
                    return _PYGMENTS_ALIASES[alias], False
        except ClassNotFound:
            pass

    head = code.lstrip()[:300].lower()
    if head.startswith("<!doctype html") or head.startswith("<html"):
        return "html", True
    if head.startswith("<?php"):
        return "php", True

    scores = {lang: sum(code.count(tok) for tok in toks) for lang, toks in _HINTS}
    best = max(scores, key=scores.get)
    if scores[best] >= 2:
        return best, True

    try:
        lexer = guess_lexer(code)
        for alias in lexer.aliases:
            if alias in _PYGMENTS_ALIASES:
                return _PYGMENTS_ALIASES[alias], True
    except ClassNotFound:
        pass
    return ("python" if scores["python"] else "javascript"), True


def python_insights(code: str) -> PythonInsights:
    insights = PythonInsights()
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        insights.syntax_error = {"line": exc.lineno, "message": exc.msg}
        return insights
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            insights.functions.append(node.name)
        elif isinstance(node, ast.ClassDef):
            insights.classes.append(node.name)
        elif isinstance(node, ast.Import):
            insights.imports.extend(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            insights.imports.append(node.module)
    return insights


def analyze(code: str, hint: str | None = None) -> Analysis:
    lines = split_lines(code)
    language, detected = detect_language(code, hint)
    return Analysis(
        language=language,
        language_label=LANGUAGES[language],
        detected=detected,
        lines=lines,
        line_count=len(lines),
        non_empty_count=sum(1 for line in lines if line.strip()),
        python=python_insights("\n".join(lines)) if language == "python" else None,
    )


def numbered(lines: list[str]) -> str:
    width = len(str(len(lines)))
    return "\n".join(f"{i:>{width}} | {line}" for i, line in enumerate(lines, start=1))
