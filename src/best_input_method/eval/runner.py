from pathlib import Path

from pydantic import BaseModel

from best_input_method.baseline import BaselineAdapter
from best_input_method.engine import CompositionEngine
from best_input_method.eval.fixtures import load_composition_cases
from best_input_method.lexicon import EnglishLexicon


class EvaluationRow(BaseModel):
    raw: str
    expected: str
    local_top1: str
    baseline_top1: str
    passed: bool


class EvaluationResult(BaseModel):
    total: int
    top1_correct: int
    rows: list[EvaluationRow]

    @property
    def accuracy(self) -> float:
        return self.top1_correct / self.total if self.total else 0.0


def evaluate_cases(
    fixture_path: Path,
    baseline: BaselineAdapter,
    lexicon: EnglishLexicon,
) -> EvaluationResult:
    engine = CompositionEngine(baseline, lexicon)
    rows: list[EvaluationRow] = []

    for case in load_composition_cases(fixture_path):
        candidates = engine.decode(case.raw)
        local_top1 = candidates[0].text if candidates else ""
        baseline_candidates = baseline.decode_pinyin(case.raw.replace(" ", "")).candidates
        baseline_top1 = (
            baseline_candidates[0].text
            if baseline_candidates
            else "No baseline candidates."
        )
        rows.append(
            EvaluationRow(
                raw=case.raw,
                expected=case.expected,
                local_top1=local_top1,
                baseline_top1=baseline_top1,
                passed=local_top1 == case.expected,
            )
        )

    return EvaluationResult(
        total=len(rows),
        top1_correct=sum(1 for row in rows if row.passed),
        rows=rows,
    )


def format_evaluation_result(result: EvaluationResult) -> str:
    lines = [
        f"total={result.total} top1={result.top1_correct} accuracy={result.accuracy:.1%}",
        "",
    ]
    for row in result.rows:
        status = "PASS" if row.passed else "FAIL"
        lines.append(f"[{status}] {row.raw}")
        lines.append(f"  expected: {row.expected}")
        lines.append(f"  local:    {row.local_top1}")
        lines.append(f"  baseline: {row.baseline_top1}")
    return "\n".join(lines)
