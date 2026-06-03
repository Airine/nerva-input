from pathlib import Path

from best_input_method.baseline import MockBaselineAdapter
from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.eval.runner import evaluate_cases
from best_input_method.lexicon import EnglishLexicon


class EmptyBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        return BaselineResult(raw=raw, candidates=[], latency_ms=0.0)


def test_evaluate_cases_counts_top1(tmp_path: Path):
    fixture = tmp_path / "cases.jsonl"
    fixture.write_text(
        '{"raw":"wozaixie code review","expected":"我在写 code review"}\n',
        encoding="utf-8",
    )

    result = evaluate_cases(fixture, MockBaselineAdapter(), EnglishLexicon.default())

    assert result.total == 1
    assert result.top1_correct == 1
    assert result.rows[0].baseline_top1 == "wozaixiecodereview"


def test_evaluate_cases_handles_empty_baseline_candidates(tmp_path: Path):
    fixture = tmp_path / "cases.jsonl"
    fixture.write_text(
        '{"raw":"longinput1","expected":"longinput1"}\n',
        encoding="utf-8",
    )

    result = evaluate_cases(fixture, EmptyBaselineAdapter(), EnglishLexicon.default())

    assert result.total == 1
    assert result.rows[0].local_top1 == "longinput1"
    assert result.rows[0].baseline_top1 == "No baseline candidates."
