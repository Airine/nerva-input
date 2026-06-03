from best_input_method.baseline import MockBaselineAdapter
from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import SpanKind
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon


class EmptyBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        return BaselineResult(raw=raw, candidates=[], latency_ms=0.0)


def test_decodes_mixed_input_with_space():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixie code review")

    assert candidates[0].text == "我在写 code review"
    assert candidates[0].source == "local"


def test_decodes_mixed_input_without_space():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixiecodereview")

    assert candidates[0].text == "我在写 code review"


def test_decodes_chinese_only_through_baseline():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixie")

    assert candidates[0].text == "我在写"
    assert candidates[0].source == "baseline"


def test_returns_fallback_candidate_when_baseline_has_no_candidates():
    engine = CompositionEngine(EmptyBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode(
        "diyibanyouxianchangshi rime ruguorimejieruchengbenyingxiangtuisudu1"
    )

    assert candidates[0].text == "diyibanyouxianchangshi rime ruguorimejieruchengbenyingxiangtuisudu1"
    assert candidates[0].spans[0].kind == SpanKind.UNKNOWN
