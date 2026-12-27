from best_input_method.baseline import BaselineResult, MockBaselineAdapter, RimeUnavailable
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon


def test_original_technical_case_paths_and_unspaced_phrases_survive():
    class AggressiveBaseline(MockBaselineAdapter):
        def decode_pinyin(self, raw):
            assert raw in {"wozaixie", "nihao"}
            return super().decode_pinyin(raw)

    engine = CompositionEngine(AggressiveBaseline(), EnglishLexicon.default())
    text = engine.decode("wozaixie Code Review API HTTPServer src/core.ts")[0].text
    assert text == "我在写 Code Review API HTTPServer src/core.ts"
    assert engine.decode("nihaopullrequest")[0].text == "nihaopullrequest"
    assert engine.decode("wozaixiecodereview")[0].text == "wozaixiecodereview"
    assert engine.decode("  ") == []


def test_mixed_fallback_span_is_offset_once():
    class Empty(MockBaselineAdapter):
        def decode_pinyin(self, raw):
            return BaselineResult(raw=raw, candidates=[], latency_ms=0)

    candidate = CompositionEngine(Empty(), EnglishLexicon.default()).decode("API nihao")[0]
    assert [(s.start, s.end) for s in candidate.spans] == [(0, 3), (3, 8)]


def test_transient_rime_failure_keeps_raw_then_recovers():
    class Flaky(MockBaselineAdapter):
        def decode_pinyin(self, raw):
            if raw == "ni":
                raise RimeUnavailable()
            return super().decode_pinyin(raw)

    engine = CompositionEngine(Flaky(), EnglishLexicon.default())
    assert engine.decode("ni")[0].text == "ni"
    assert engine.decode("nihao")[0].text == "你好"
    assert engine.decode("ni API wozaixie")[0].text == "ni API 我在写"


def test_terminal_marks_keep_candidates_offsets_and_english_literals():
    class PlainSyllables(MockBaselineAdapter):
        def decode_pinyin(self, raw):
            assert raw == "nihao"
            return super().decode_pinyin(raw)

    engine = CompositionEngine(PlainSyllables(), EnglishLexicon.default())
    for mark in (",", ".", "?", "!", ";", "。", "？！", "..."):
        first = engine.decode("nihao" + mark)[0]
        assert first.text == "你好" + mark
        suffix = first.spans[-1]
        assert (suffix.raw, suffix.start, suffix.end) == (mark, 5, 5 + len(mark))
        assert suffix.protected
    assert engine.decode("nihao. code review")[0].text == "你好. code review"
    assert engine.decode("nihao Code Review!")[0].text == "你好 Code Review!"
    for literal in ("example.org", "README.md", "https://example.org/a.b", "wo{BackSpace}", "wo{Return}", "."):
        assert engine.decode(literal)[0].text == literal
