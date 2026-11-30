from app.explainer import LineExplanation, NDJSONParser


def test_parser_streams_across_chunks():
    p = NDJSONParser(max_line=3)
    out = p.feed('{"line": 1, "te')
    assert out == []
    out = p.feed('xt": "Importe os"}\n{"line": 2, "end": 3, "text": "Bloc"}\n{"summ')
    assert out == [LineExplanation(1, "Importe os"), LineExplanation(2, "Bloc", 3)]
    out = p.feed('ary": "Affiche le dossier."}')
    assert out == []
    assert p.flush() == ["Affiche le dossier."]


def test_parser_rejects_out_of_range_and_garbage():
    p = NDJSONParser(max_line=2)
    out = p.feed('Voici :\n```json\n{"line": 9, "text": "x"}\n{"line": 2, "end": 7, "text": "ok"}\n[1]\n')
    assert out == [LineExplanation(2, "ok", None)]
