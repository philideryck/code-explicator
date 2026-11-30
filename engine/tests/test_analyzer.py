from app.analyzer import analyze, detect_language, numbered, split_lines


def test_detect_python():
    code = "import os\n\ndef main():\n    print(os.getcwd())\n"
    assert detect_language(code) == ("python", True)


def test_detect_javascript():
    code = "const total = items.map((x) => x * 2);\nconsole.log(total);\n"
    assert detect_language(code)[0] == "javascript"


def test_hint_wins():
    assert detect_language("x = 1", "rust") == ("rust", False)
    assert detect_language("x = 1", "py") == ("python", False)


def test_split_lines_normalises_and_trims():
    assert split_lines("a\r\nb\r\n\n\n") == ["a", "b"]


def test_python_insights_and_syntax_error():
    ok = analyze("import math\nclass A:\n    def f(self):\n        return math.pi\n", "python")
    assert ok.python.classes == ["A"]
    assert ok.python.functions == ["f"]
    assert ok.python.imports == ["math"]
    broken = analyze("def f(:\n    pass\n", "python")
    assert broken.python.syntax_error["line"] == 1


def test_numbered_aligns():
    out = numbered([f"l{i}" for i in range(1, 11)])
    assert out.splitlines()[0] == " 1 | l1"
    assert out.splitlines()[-1] == "10 | l10"


def test_cors_origins_accept_bare_host():
    from app.config import Settings
    s = Settings(cors_origins="code-explicator-web.onrender.com, http://localhost:3000/")
    assert s.cors_list == ["https://code-explicator-web.onrender.com", "http://localhost:3000"]
