import pytest

from best_input_method.baseline import MockBaselineAdapter
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.lexicon.pinyin import analyze

RAW = "huizenmeyangbiruwoguyidocuoyigezi"
CORRECT = "huizenmeyangbiruwoguyidacuoyigezi"
TEXT = "会怎么样比如我故意打错一个字"


class RecordingBaseline(MockBaselineAdapter):
    # Only canonical readings are available. The repair must happen upstream.
    _dictionary = {
        **MockBaselineAdapter._dictionary,
        CORRECT: [TEXT], "woshishi": ["我试试"], "you": ["有"], "dacuo": ["打错"],
        "zhongwen": ["中文"], "pinyin": ["拼音"], "zenmeyang": ["怎么样"],
        "yigezi": ["一个字"], "woguyidacuoyigezi": ["我故意打错一个字"],
        "dacuoyidiandiandoubuxingma": ["打错一点点都不行吗"],
        "yuebuzuzenmeyang": ["余额不足怎么样"], "yao": ["要"],
    }

    def __init__(self):
        self.calls = []

    def decode_pinyin(self, raw):
        self.calls.append(raw)
        return super().decode_pinyin(raw)


@pytest.mark.parametrize(("raw", "expected"), [
    (RAW, TEXT), (RAW.replace("zenme", "zenm"), TEXT), (RAW.replace("docuo", "dpcuo"), TEXT),
    ("woguyi docuo yigezi", "我故意打错一个字"),
    ("docuo", "打错"), ("nihso", "你好"), ("zhongwne", "中文"),
    ("zhognwen", "中文"), ("zhomgwen", "中文"),
    ("pinyni", "拼音"), ("zenmyang", "怎么样"), ("yigeiz", "一个字"),
    ("nihao", "你好"), ("pinyin", "拼音"),
    ("yuebuzuzenmyang", "余额不足怎么样"),
])
def test_bounded_repair_before_abbreviation_keeps_original_offsets(raw, expected):
    baseline = RecordingBaseline()
    top = CompositionEngine(baseline, EnglishLexicon.default()).decode(raw)[0]
    assert top.text == expected
    assert len(baseline.calls) == 1
    assert (top.spans[0].raw, top.spans[0].end) == (raw.replace(" ", ""), len(raw.replace(" ", "")))


def test_english_boundaries_and_punctuation_survive_repairs():
    engine = CompositionEngine(RecordingBaseline(), EnglishLexicon.default())
    top = engine.decode("woshishi ruguo you typo " + RAW + "。")[0]
    assert top.text == "我试试 如果 有 typo " + TEXT + "。"
    assert [s.raw for s in top.spans if s.protected] == ["typo", "。"]
    assert top.spans[-2].start == len("woshishiruguoyoutypo")
    assert engine.decode("wozaixie code review")[0].text == "我在写 code review"
    assert engine.decode("dacuoyidiandiandoubuxingma rime")[0].text == "打错一点点都不行吗 rime"
    assert engine.decode("typo zenmyang!")[0].spans[-1].start == len("typozenmyang")


@pytest.mark.parametrize("term", [
    "rime", "typo", "kubernetes", "architecture", "performance", "middleware", "typescript",
    "rerank", "rewrite", "llama", "qwen", "Code Review", "pull request", "GitHub",
    "localhost", "docker", "redis", "postgres", "linux", "chrome", "safari", "window",
    "server", "config", "engine", "review",
])
def test_protected_terms_never_reach_the_baseline(term):
    baseline = RecordingBaseline()
    engine = CompositionEngine(baseline, EnglishLexicon.default())
    assert engine.decode(term)[0].text == term
    assert engine.decode("nihso " + term)[0].text == "你好 " + term
    assert baseline.calls == ["nihao"]


@pytest.mark.parametrize("word", [
    "authenticate", "concatenate", "accumulate", "encapsulate", "recalculate",
    "abecedarian", "acupuncture", "adenomalacia", "documentation", "background", "simulate",
])
def test_english_words_cannot_be_repaired_or_reassembled_as_chinese(word):
    assert not analyze(word, recovery=True).edits
    baseline = RecordingBaseline()
    top = CompositionEngine(baseline, EnglishLexicon.default()).decode("wo yao " + word)[0]
    assert top.text == "我 要 " + word
    assert [s.raw for s in top.spans if s.protected] == [word]
    assert CompositionEngine(baseline, EnglishLexicon.default()).decode(word)[0].text == word
    assert baseline.calls == ["wo", "yao"]


@pytest.mark.parametrize(("raw", "minimum", "maximum"), [
    ("yue", 1, 2), ("xian", 1, 2), ("tian", 1, 2), ("yuan", 1, 2), ("kuai", 1, 2),
    ("quxian", 2, 3), ("yuebuzuzenmyang", 6, 7), ("yuexian", 2, 4), ("nihao", 2, 3),
])
def test_ambiguous_syllable_boundaries(raw, minimum, maximum):
    spelling = analyze(raw)
    assert (spelling.min_syllables, spelling.max_syllables) == (minimum, maximum)


def test_large_pastes_and_unconsumed_unknown_runs_keep_all_raw_keys():
    baseline = RecordingBaseline()
    engine = CompositionEngine(baseline, EnglishLexicon.default())
    for raw in ("z" * 129, "zh" * 1024, "nihao" * 200):
        assert engine.decode(raw)[0].text == raw
    assert baseline.calls == []
    baseline._dictionary = {"qahftrxw": ["亲爱回复trxw"]}
    raw = "qahftrxw"
    assert engine.decode(raw)[0].text == raw
    assert baseline.calls == [raw]


def test_unfinished_and_pathological_words_do_not_trigger_edit_search():
    for word in ("zhongw", "zhongwe", "shur", "piny", "x" * 2048, RAW * 10):
        assert not analyze(word).edits


def test_failed_full_read_uses_a_single_deadline_and_no_recursive_probes():
    class FragmentBaseline(MockBaselineAdapter):
        probes = []

        def probe_pinyin(self, raw, deadline):
            self.probes.append((raw, deadline))
            return {"huizenmeyangbi": "会怎么样比", "ruwoguyida": "如我故意打", "cuoyigezi": "错一个字"}[raw]

    baseline = FragmentBaseline()
    result = CompositionEngine(baseline, EnglishLexicon.default()).decode(RAW)[0]
    assert result.text == TEXT and result.spans[0].raw == RAW
    assert len(baseline.probes) == 3
    assert len({deadline for _, deadline in baseline.probes}) == 1
