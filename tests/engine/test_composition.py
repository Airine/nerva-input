from best_input_method.baseline import MockBaselineAdapter
from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import SpanKind
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon


class EmptyBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        return BaselineResult(raw=raw, candidates=[], latency_ms=0.0)


class MappingBaselineAdapter(BaselineAdapter):
    def __init__(self, mapping: dict[str, str]) -> None:
        self.mapping = mapping

    def decode_pinyin(self, raw: str) -> BaselineResult:
        candidate = EmptyBaselineAdapter().decode_pinyin(raw)
        if raw not in self.mapping:
            return candidate

        from best_input_method.core.models import Candidate, Span

        return BaselineResult(
            raw=raw,
            candidates=[
                Candidate(
                    text=self.mapping[raw],
                    spans=[
                        Span(
                            raw=raw,
                            start=0,
                            end=len(raw),
                            kind=SpanKind.PINYIN,
                            candidates=[self.mapping[raw]],
                        )
                    ],
                    score=10.0,
                    score_parts={"baseline": 10.0},
                    source="baseline",
                )
            ],
            latency_ms=0.0,
        )


def test_decodes_mixed_input_with_space():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixie code review")

    assert candidates[0].text == "我在写 code review"
    assert candidates[0].source == "local"


def test_treats_unspaced_mixed_input_as_single_pinyin_segment():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixiecodereview")

    assert candidates[0].text == "wozaixiecodereview"


def test_decodes_chinese_only_through_baseline():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixie")

    assert candidates[0].text == "我在写"
    assert candidates[0].source == "baseline"


def test_decodes_adjacent_english_tokens_with_spaces():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaikan cursor code")

    assert candidates[0].text == "我在看 cursor code"


def test_decodes_space_delimited_demo_case():
    engine = CompositionEngine(
        MappingBaselineAdapter(
            {
                "diyibanyouxianchangshi": "第一版优先尝试",
                "ruguo": "如果",
                "jieruchengbenyingxiang": "接入成本影响",
                "sudu": "速度",
                "keyixianzuo": "可以先做",
            }
        ),
        EnglishLexicon.default(),
    )

    candidates = engine.decode(
        "diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang "
        "tui sudu keyixianzuo mock builtin baseline"
    )

    assert (
        candidates[0].text
        == "第一版优先尝试 rime 如果 rime 接入成本影响 tui 速度 可以先做 mock builtin baseline"
    )


def test_returns_fallback_candidate_when_baseline_has_no_candidates():
    engine = CompositionEngine(EmptyBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode(
        "diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu1"
    )

    assert (
        candidates[0].text
        == "diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu1"
    )
    assert candidates[0].spans[0].kind == SpanKind.UNKNOWN
    assert any(span.raw == "rime" and span.protected for span in candidates[0].spans)


def test_protects_technical_english_and_domain_phrases_in_sentence():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode(
        "rerank he rewrite doumorenzidongchufa tiyan gengzidong dan rewrite "
        "huigengrongyidaraoyonghu yegengfei token"
    )

    assert (
        candidates[0].text
        == "rerank 和 rewrite 都默认自动触发 体验 更自动 但 rewrite 会更容易打扰用户 也更费 token"
    )
    assert any(span.raw == "rerank" and span.protected for span in candidates[0].spans)
    assert any(span.raw == "rewrite" and span.protected for span in candidates[0].spans)
    assert any(span.raw == "token" and span.protected for span in candidates[0].spans)


def test_decodes_screenshot_sentence_with_compact_domain_phrase():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode(
        "rerank he rewrite doumorenzidongchufa tiyangengzidong dan rewrite "
        "huigengrongyidaraoyonghu yegengfei token"
    )

    assert (
        candidates[0].text
        == "rerank 和 rewrite 都默认自动触发 体验更自动 但 rewrite 会更容易打扰用户 也更费 token"
    )


def test_decodes_long_sentence_condition_without_wrong_yichang_candidate():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode(
        "jiexialaizuoxingnengyouhua weishenme "
        "juziyichangdazideshihouhuozheshanchudeshihoujiuhuikadun"
    )

    assert (
        candidates[0].text
        == "接下来做性能优化 为什么 句子一长，打字的时候或者删除的时候就会卡顿"
    )


def test_decodes_rime_backed_flow_sentence_with_companion_protected():
    engine = CompositionEngine(
        MappingBaselineAdapter(
            {
                "yuanyinshi": "原因是",
                "xianzaishihoutaichangzhu": "现在是后台常驻",
            }
        ),
        EnglishLexicon.default(),
    )

    candidates = engine.decode("yuanyinshi companion xianzaishihoutaichangzhu")

    assert candidates[0].text == "原因是 companion 现在是后台常驻"


def test_protects_unknown_english_tokens_that_are_not_pinyin_like():
    engine = CompositionEngine(
        MappingBaselineAdapter(
            {
                "nihao": "你好",
                "nizhedoushibiebuliao": "你这都识别不了",
            }
        ),
        EnglishLexicon.default(),
    )

    candidates = engine.decode("nihao hello world nizhedoushibiebuliao")

    assert candidates[0].text == "你好 hello world 你这都识别不了"
    assert any(span.raw == "hello" and span.protected for span in candidates[0].spans)
    assert any(span.raw == "world" and span.protected for span in candidates[0].spans)
