from pathlib import Path

from best_input_method.eval.fixtures import load_composition_cases


def test_load_composition_cases(tmp_path: Path):
    fixture = tmp_path / "cases.jsonl"
    fixture.write_text(
        '{"raw":"wozaixie code review","expected":"我在写 code review","notes":"mixed"}\n',
        encoding="utf-8",
    )

    cases = load_composition_cases(fixture)

    assert len(cases) == 1
    assert cases[0].raw == "wozaixie code review"
    assert cases[0].expected == "我在写 code review"
