# Best Input Method Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a Python TUI experiment bench that validates bilingual pinyin/English composition, baseline comparison, optional LLM reranking, and explicit rewrite mode.

**Architecture:** The first implementation separates the TUI from the engine. The engine exposes deterministic local candidate generation, a replaceable baseline adapter, protected English span validation, optional LLM reranking, and a separate rewrite pipeline.

**Tech Stack:** Python 3.12, Textual, Pydantic, httpx, pytest. Rime integration is isolated behind an adapter and may start as a mock before native/subprocess integration.

---

## Task 1: Project Scaffold

**Files:**
- Create: `pyproject.toml`
- Create: `src/best_input_method/__init__.py`
- Create: `src/best_input_method/__main__.py`
- Create: `tests/test_smoke.py`

**Step 1: Write the failing smoke test**

Create `tests/test_smoke.py`:

```python
from best_input_method import __version__


def test_package_imports():
    assert isinstance(__version__, str)
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/test_smoke.py -v
```

Expected: FAIL because the package does not exist yet.

**Step 3: Add minimal project files**

Create `pyproject.toml`:

```toml
[build-system]
requires = ["setuptools>=69", "wheel"]
build-backend = "setuptools.build_meta"

[project]
name = "best-input-method"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = [
  "httpx>=0.27",
  "pydantic>=2.7",
  "textual>=0.58",
]

[project.optional-dependencies]
dev = [
  "pytest>=8.0",
]

[project.scripts]
best-input-method = "best_input_method.__main__:main"

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["src"]
```

Create `src/best_input_method/__init__.py`:

```python
__version__ = "0.1.0"
```

Create `src/best_input_method/__main__.py`:

```python
def main() -> None:
    print("Best Input Method TUI coming soon.")


if __name__ == "__main__":
    main()
```

**Step 4: Run the test to verify it passes**

Run:

```bash
python -m pip install -e ".[dev]"
python -m pytest tests/test_smoke.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add pyproject.toml src tests
git commit -m "chore: scaffold python project"
```

## Task 2: Core Domain Models

**Files:**
- Create: `src/best_input_method/core/models.py`
- Create: `src/best_input_method/core/__init__.py`
- Create: `tests/core/test_models.py`

**Step 1: Write model tests**

Create `tests/core/test_models.py`:

```python
from best_input_method.core.models import Candidate, Span, SpanKind


def test_candidate_preserves_text_and_score_parts():
    candidate = Candidate(
        text="我在写 code review",
        spans=[
            Span(raw="wozaixie", start=0, end=8, kind=SpanKind.PINYIN),
            Span(raw="code review", start=9, end=20, kind=SpanKind.ENGLISH, protected=True),
        ],
        score=12.5,
        score_parts={"english_lexicon": 4.0},
        source="local",
    )

    assert candidate.text == "我在写 code review"
    assert candidate.spans[1].protected is True
    assert candidate.score_parts["english_lexicon"] == 4.0
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/core/test_models.py -v
```

Expected: FAIL because models do not exist.

**Step 3: Implement models**

Create `src/best_input_method/core/models.py`:

```python
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field


class SpanKind(StrEnum):
    PINYIN = "pinyin"
    ENGLISH = "english"
    UNKNOWN = "unknown"


class Span(BaseModel):
    raw: str
    start: int
    end: int
    kind: SpanKind
    candidates: list[str] = Field(default_factory=list)
    protected: bool = False


class Candidate(BaseModel):
    text: str
    spans: list[Span] = Field(default_factory=list)
    score: float = 0.0
    score_parts: dict[str, float] = Field(default_factory=dict)
    source: Literal["baseline", "local", "llm_rerank", "llm_generated", "rewrite"] = "local"
```

Create `src/best_input_method/core/__init__.py`:

```python
from best_input_method.core.models import Candidate, Span, SpanKind

__all__ = ["Candidate", "Span", "SpanKind"]
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/core/test_models.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/core tests/core
git commit -m "feat: add core candidate models"
```

## Task 3: Fixture-Based Evaluation Harness

**Files:**
- Create: `fixtures/composition_cases.jsonl`
- Create: `src/best_input_method/eval/fixtures.py`
- Create: `src/best_input_method/eval/__init__.py`
- Create: `tests/eval/test_fixtures.py`

**Step 1: Write fixture loader test**

Create `tests/eval/test_fixtures.py`:

```python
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
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/eval/test_fixtures.py -v
```

Expected: FAIL because loader does not exist.

**Step 3: Implement fixture loader**

Create `src/best_input_method/eval/fixtures.py`:

```python
import json
from pathlib import Path

from pydantic import BaseModel


class CompositionCase(BaseModel):
    raw: str
    expected: str
    notes: str = ""


def load_composition_cases(path: Path) -> list[CompositionCase]:
    cases: list[CompositionCase] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            cases.append(CompositionCase.model_validate(json.loads(line)))
    return cases
```

Create `src/best_input_method/eval/__init__.py`:

```python
from best_input_method.eval.fixtures import CompositionCase, load_composition_cases

__all__ = ["CompositionCase", "load_composition_cases"]
```

Create `fixtures/composition_cases.jsonl`:

```jsonl
{"raw":"wozaixie code review","expected":"我在写 code review","notes":"mixed with spaces"}
{"raw":"wozaixiecodereview","expected":"我在写 code review","notes":"mixed without spaces"}
{"raw":"wozaixie pull request","expected":"我在写 pull request","notes":"protected technical phrase"}
{"raw":"wozaixie","expected":"我在写","notes":"Chinese-only baseline guard"}
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/eval/test_fixtures.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add fixtures src/best_input_method/eval tests/eval
git commit -m "test: add composition fixtures"
```

## Task 4: Baseline Adapter Interface and Mock Adapter

**Files:**
- Create: `src/best_input_method/baseline/base.py`
- Create: `src/best_input_method/baseline/mock.py`
- Create: `src/best_input_method/baseline/__init__.py`
- Create: `tests/baseline/test_mock_adapter.py`

**Step 1: Write failing adapter tests**

Create `tests/baseline/test_mock_adapter.py`:

```python
from best_input_method.baseline import MockBaselineAdapter


def test_mock_baseline_decodes_known_pinyin():
    adapter = MockBaselineAdapter()

    result = adapter.decode_pinyin("wozaixie")

    assert result.candidates[0].text == "我在写"
    assert result.latency_ms >= 0
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/baseline/test_mock_adapter.py -v
```

Expected: FAIL because adapter does not exist.

**Step 3: Implement baseline interface and mock**

Create `src/best_input_method/baseline/base.py`:

```python
from pydantic import BaseModel

from best_input_method.core.models import Candidate


class BaselineResult(BaseModel):
    raw: str
    candidates: list[Candidate]
    latency_ms: float


class BaselineAdapter:
    def decode_pinyin(self, raw: str) -> BaselineResult:
        raise NotImplementedError
```

Create `src/best_input_method/baseline/mock.py`:

```python
from time import perf_counter

from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import Candidate, Span, SpanKind


class MockBaselineAdapter(BaselineAdapter):
    _dictionary = {
        "wo": ["我"],
        "zai": ["在"],
        "xie": ["写", "些", "谢"],
        "wozaixie": ["我在写"],
    }

    def decode_pinyin(self, raw: str) -> BaselineResult:
        start = perf_counter()
        text = self._dictionary.get(raw, [raw])[0]
        candidate = Candidate(
            text=text,
            spans=[Span(raw=raw, start=0, end=len(raw), kind=SpanKind.PINYIN, candidates=[text])],
            score=10.0 if text != raw else 0.0,
            score_parts={"baseline": 10.0 if text != raw else 0.0},
            source="baseline",
        )
        return BaselineResult(raw=raw, candidates=[candidate], latency_ms=(perf_counter() - start) * 1000)
```

Create `src/best_input_method/baseline/__init__.py`:

```python
from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.baseline.mock import MockBaselineAdapter

__all__ = ["BaselineAdapter", "BaselineResult", "MockBaselineAdapter"]
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/baseline/test_mock_adapter.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/baseline tests/baseline
git commit -m "feat: add baseline adapter interface"
```

## Task 5: English Lexicon and Protected Span Detection

**Files:**
- Create: `src/best_input_method/lexicon/english.py`
- Create: `src/best_input_method/lexicon/__init__.py`
- Create: `tests/lexicon/test_english.py`

**Step 1: Write failing tests**

Create `tests/lexicon/test_english.py`:

```python
from best_input_method.lexicon import EnglishLexicon


def test_detects_protected_technical_phrase():
    lexicon = EnglishLexicon.default()

    matches = lexicon.find_matches("wozaixiecodereview")

    assert any(match.raw == "code review" for match in matches)
    assert all(match.protected for match in matches)
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/lexicon/test_english.py -v
```

Expected: FAIL.

**Step 3: Implement lexicon**

Create `src/best_input_method/lexicon/english.py`:

```python
from best_input_method.core.models import Span, SpanKind


class EnglishLexicon:
    def __init__(self, phrases: set[str]) -> None:
        self.phrases = phrases

    @classmethod
    def default(cls) -> "EnglishLexicon":
        return cls({"code review", "pull request", "commit", "branch", "cursor", "claude code", "prompt"})

    def find_matches(self, raw: str) -> list[Span]:
        compact = raw.replace(" ", "").lower()
        matches: list[Span] = []
        for phrase in sorted(self.phrases, key=len, reverse=True):
            compact_phrase = phrase.replace(" ", "")
            index = compact.find(compact_phrase)
            if index >= 0:
                matches.append(
                    Span(
                        raw=phrase,
                        start=index,
                        end=index + len(compact_phrase),
                        kind=SpanKind.ENGLISH,
                        candidates=[phrase],
                        protected=True,
                    )
                )
        return matches
```

Create `src/best_input_method/lexicon/__init__.py`:

```python
from best_input_method.lexicon.english import EnglishLexicon

__all__ = ["EnglishLexicon"]
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/lexicon/test_english.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/lexicon tests/lexicon
git commit -m "feat: detect protected english spans"
```

## Task 6: Minimal Bilingual Engine

**Files:**
- Create: `src/best_input_method/engine/composition.py`
- Create: `src/best_input_method/engine/__init__.py`
- Create: `tests/engine/test_composition.py`

**Step 1: Write failing tests**

Create `tests/engine/test_composition.py`:

```python
from best_input_method.baseline import MockBaselineAdapter
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon


def test_decodes_mixed_input_with_space():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixie code review")

    assert candidates[0].text == "我在写 code review"


def test_decodes_mixed_input_without_space():
    engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    candidates = engine.decode("wozaixiecodereview")

    assert candidates[0].text == "我在写 code review"
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/engine/test_composition.py -v
```

Expected: FAIL.

**Step 3: Implement minimal engine**

Create `src/best_input_method/engine/composition.py`:

```python
from best_input_method.baseline import BaselineAdapter
from best_input_method.core.models import Candidate, SpanKind
from best_input_method.lexicon import EnglishLexicon


class CompositionEngine:
    def __init__(self, baseline: BaselineAdapter, lexicon: EnglishLexicon) -> None:
        self.baseline = baseline
        self.lexicon = lexicon

    def decode(self, raw: str) -> list[Candidate]:
        english_matches = self.lexicon.find_matches(raw)
        if not english_matches:
            return self.baseline.decode_pinyin(raw.replace(" ", "")).candidates

        match = english_matches[0]
        compact_raw = raw.replace(" ", "")
        pinyin_raw = compact_raw[: match.start]
        baseline_candidate = self.baseline.decode_pinyin(pinyin_raw).candidates[0]
        text = f"{baseline_candidate.text} {match.raw}".strip()
        spans = baseline_candidate.spans + [match]
        score_parts = {
            "baseline": baseline_candidate.score,
            "english_lexicon": 8.0,
            "protected_span": 5.0,
        }
        return [
            Candidate(
                text=text,
                spans=spans,
                score=sum(score_parts.values()),
                score_parts=score_parts,
                source="local",
            )
        ]
```

Create `src/best_input_method/engine/__init__.py`:

```python
from best_input_method.engine.composition import CompositionEngine

__all__ = ["CompositionEngine"]
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/engine/test_composition.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/engine tests/engine
git commit -m "feat: add minimal bilingual composition engine"
```

## Task 7: Protected Span Validator

**Files:**
- Create: `src/best_input_method/engine/validation.py`
- Create: `tests/engine/test_validation.py`

**Step 1: Write failing tests**

Create `tests/engine/test_validation.py`:

```python
from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.engine.validation import violates_protected_spans


def test_rejects_translation_of_protected_english_span():
    protected = [Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)]
    candidate = Candidate(text="我在写 代码 review", source="llm_generated")

    assert violates_protected_spans(candidate, protected) is True


def test_allows_original_protected_english_span():
    protected = [Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)]
    candidate = Candidate(text="我在写 code review", source="llm_rerank")

    assert violates_protected_spans(candidate, protected) is False
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/engine/test_validation.py -v
```

Expected: FAIL.

**Step 3: Implement validator**

Create `src/best_input_method/engine/validation.py`:

```python
from best_input_method.core.models import Candidate, Span


def violates_protected_spans(candidate: Candidate, protected_spans: list[Span]) -> bool:
    normalized_text = candidate.text.lower()
    for span in protected_spans:
        if span.protected and span.raw.lower() not in normalized_text:
            return True
    return False
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/engine/test_validation.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/engine/validation.py tests/engine/test_validation.py
git commit -m "feat: protect english spans"
```

## Task 8: LLM Reranker Interface

**Files:**
- Create: `src/best_input_method/llm/reranker.py`
- Create: `src/best_input_method/llm/__init__.py`
- Create: `tests/llm/test_reranker.py`

**Step 1: Write failing tests**

Create `tests/llm/test_reranker.py`:

```python
from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.llm import apply_llm_rerank_payload


def test_llm_rerank_rejects_protected_span_violation():
    local = [Candidate(text="我在写 code review", source="local")]
    protected = [Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)]
    payload = {
        "ranked": ["我在写 代码 review", "我在写 code review"],
        "generated": [],
        "notes": "bad first suggestion",
    }

    reranked = apply_llm_rerank_payload(local, protected, payload)

    assert reranked[0].text == "我在写 code review"
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/llm/test_reranker.py -v
```

Expected: FAIL.

**Step 3: Implement payload application**

Create `src/best_input_method/llm/reranker.py`:

```python
from best_input_method.core.models import Candidate, Span
from best_input_method.engine.validation import violates_protected_spans


def apply_llm_rerank_payload(
    local_candidates: list[Candidate],
    protected_spans: list[Span],
    payload: dict,
) -> list[Candidate]:
    by_text = {candidate.text: candidate for candidate in local_candidates}
    output: list[Candidate] = []

    for text in payload.get("ranked", []):
        candidate = by_text.get(text, Candidate(text=text, source="llm_generated"))
        if not violates_protected_spans(candidate, protected_spans):
            output.append(candidate.model_copy(update={"source": "llm_rerank"}))

    for candidate in local_candidates:
        if candidate.text not in {item.text for item in output}:
            output.append(candidate)

    return output
```

Create `src/best_input_method/llm/__init__.py`:

```python
from best_input_method.llm.reranker import apply_llm_rerank_payload

__all__ = ["apply_llm_rerank_payload"]
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/llm/test_reranker.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/llm tests/llm
git commit -m "feat: add llm rerank validation"
```

## Task 9: Rewrite Mode Engine

**Files:**
- Create: `src/best_input_method/rewrite/engine.py`
- Create: `src/best_input_method/rewrite/__init__.py`
- Create: `tests/rewrite/test_engine.py`

**Step 1: Write failing tests**

Create `tests/rewrite/test_engine.py`:

```python
from best_input_method.rewrite import RewriteEngine


def test_rewrite_engine_returns_candidates_from_provider():
    engine = RewriteEngine(provider=lambda text: [text.replace("weird", "奇怪")])

    candidates = engine.rewrite("我在写 code review，感觉这个实现有点 weird")

    assert candidates[0].text == "我在写 code review，感觉这个实现有点 奇怪"
    assert candidates[0].source == "rewrite"
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/rewrite/test_engine.py -v
```

Expected: FAIL.

**Step 3: Implement rewrite engine**

Create `src/best_input_method/rewrite/engine.py`:

```python
from collections.abc import Callable

from best_input_method.core.models import Candidate


class RewriteEngine:
    def __init__(self, provider: Callable[[str], list[str]]) -> None:
        self.provider = provider

    def rewrite(self, text: str) -> list[Candidate]:
        return [Candidate(text=item, source="rewrite") for item in self.provider(text)]
```

Create `src/best_input_method/rewrite/__init__.py`:

```python
from best_input_method.rewrite.engine import RewriteEngine

__all__ = ["RewriteEngine"]
```

**Step 4: Run the test**

Run:

```bash
python -m pytest tests/rewrite/test_engine.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/rewrite tests/rewrite
git commit -m "feat: add explicit rewrite mode"
```

## Task 10: Textual TUI Shell

**Files:**
- Create: `src/best_input_method/tui/app.py`
- Create: `src/best_input_method/tui/__init__.py`
- Modify: `src/best_input_method/__main__.py`
- Create: `tests/tui/test_app_smoke.py`

**Step 1: Write smoke test**

Create `tests/tui/test_app_smoke.py`:

```python
from best_input_method.tui import BestInputApp


def test_tui_app_constructs():
    app = BestInputApp()

    assert app.title == "Best Input Method"
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/tui/test_app_smoke.py -v
```

Expected: FAIL.

**Step 3: Implement minimal TUI app**

Create `src/best_input_method/tui/app.py`:

```python
from textual.app import App, ComposeResult
from textual.widgets import Footer, Header, Input, Static


class BestInputApp(App):
    TITLE = "Best Input Method"

    def compose(self) -> ComposeResult:
        yield Header()
        yield Input(placeholder="Type raw letters, e.g. wozaixie code review", id="raw-input")
        yield Static("Candidates will appear here.", id="candidates")
        yield Static("Analysis will appear here.", id="analysis")
        yield Footer()
```

Create `src/best_input_method/tui/__init__.py`:

```python
from best_input_method.tui.app import BestInputApp

__all__ = ["BestInputApp"]
```

Modify `src/best_input_method/__main__.py`:

```python
from best_input_method.tui import BestInputApp


def main() -> None:
    BestInputApp().run()


if __name__ == "__main__":
    main()
```

**Step 4: Run the test and launch manually**

Run:

```bash
python -m pytest tests/tui/test_app_smoke.py -v
python -m best_input_method
```

Expected: test PASS; TUI launches.

**Step 5: Commit**

```bash
git add src/best_input_method/tui src/best_input_method/__main__.py tests/tui
git commit -m "feat: add tui shell"
```

## Task 11: Wire Engine Into TUI

**Files:**
- Modify: `src/best_input_method/tui/app.py`
- Create: `tests/tui/test_app_engine.py`

**Step 1: Write interaction test**

Create `tests/tui/test_app_engine.py`:

```python
import pytest

from best_input_method.tui import BestInputApp


@pytest.mark.asyncio
async def test_tui_updates_candidates_on_input():
    app = BestInputApp()
    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        candidates = app.query_one("#candidates")
        assert "我在写 code review" in candidates.renderable
```

**Step 2: Add async test dependency if needed**

If pytest reports missing async support, add `pytest-asyncio>=0.23` to `pyproject.toml` dev dependencies.

**Step 3: Implement live update**

Modify `BestInputApp` to instantiate:

```python
CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())
```

Handle `Input.Changed`, call `engine.decode(event.value)`, and update:

- `#candidates` with Top-N candidate text.
- `#analysis` with spans and score parts.

**Step 4: Run tests**

Run:

```bash
python -m pytest tests/tui -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add pyproject.toml src/best_input_method/tui tests/tui
git commit -m "feat: wire composition engine into tui"
```

## Task 12: CLI Evaluation Command

**Files:**
- Create: `src/best_input_method/eval/runner.py`
- Modify: `src/best_input_method/__main__.py`
- Create: `tests/eval/test_runner.py`

**Step 1: Write runner test**

Create `tests/eval/test_runner.py`:

```python
from pathlib import Path

from best_input_method.baseline import MockBaselineAdapter
from best_input_method.eval.runner import evaluate_cases
from best_input_method.lexicon import EnglishLexicon


def test_evaluate_cases_counts_top1(tmp_path: Path):
    fixture = tmp_path / "cases.jsonl"
    fixture.write_text(
        '{"raw":"wozaixie code review","expected":"我在写 code review"}\n',
        encoding="utf-8",
    )

    result = evaluate_cases(fixture, MockBaselineAdapter(), EnglishLexicon.default())

    assert result.total == 1
    assert result.top1_correct == 1
```

**Step 2: Run the test to verify it fails**

Run:

```bash
python -m pytest tests/eval/test_runner.py -v
```

Expected: FAIL.

**Step 3: Implement runner**

Create `src/best_input_method/eval/runner.py` with:

- `EvaluationResult(total: int, top1_correct: int)`.
- `evaluate_cases(path, baseline, lexicon)`.
- A simple stdout report for raw, expected, top1, pass/fail.

**Step 4: Add CLI mode**

Modify `__main__.py` so:

```bash
python -m best_input_method eval fixtures/composition_cases.jsonl
```

runs evaluation, while no args starts the TUI.

**Step 5: Run tests and manual eval**

Run:

```bash
python -m pytest tests/eval -v
python -m best_input_method eval fixtures/composition_cases.jsonl
```

Expected: tests PASS and printed evaluation report.

**Step 6: Commit**

```bash
git add src/best_input_method/eval src/best_input_method/__main__.py tests/eval
git commit -m "feat: add fixture evaluation command"
```

## Task 13: Rime Adapter Spike

**Files:**
- Create: `docs/spikes/rime-adapter.md`
- Create: `src/best_input_method/baseline/rime.py`
- Create: `tests/baseline/test_rime_adapter.py`

**Step 1: Document integration choices**

Create `docs/spikes/rime-adapter.md` with:

- Native librime binding option.
- Subprocess option through an existing command-line/frontend bridge.
- Fallback option using exported dictionaries for early evaluation.
- Installation notes for macOS.
- Decision criteria: latency, reliability, packaging, implementation time.

**Step 2: Add skipped test**

Create `tests/baseline/test_rime_adapter.py`:

```python
import os

import pytest

from best_input_method.baseline.rime import RimeBaselineAdapter


@pytest.mark.skipif(os.environ.get("BEST_INPUT_METHOD_RIME") != "1", reason="Rime integration is optional")
def test_rime_adapter_decodes_pinyin():
    adapter = RimeBaselineAdapter()
    result = adapter.decode_pinyin("wozaixie")
    assert result.candidates
```

**Step 3: Add placeholder adapter**

Create `src/best_input_method/baseline/rime.py`:

```python
from best_input_method.baseline.base import BaselineAdapter, BaselineResult


class RimeBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        raise RuntimeError("Rime adapter is not configured yet.")
```

**Step 4: Run tests**

Run:

```bash
python -m pytest tests/baseline -v
```

Expected: mock tests PASS; Rime test SKIPPED unless env var is set.

**Step 5: Commit**

```bash
git add docs/spikes src/best_input_method/baseline/rime.py tests/baseline/test_rime_adapter.py
git commit -m "docs: plan rime baseline adapter"
```

## Task 14: Documentation Update

**Files:**
- Create: `README.md`
- Modify: `docs/plans/2026-06-03-best-input-method-technical-design.md`

**Step 1: Write README**

Create `README.md` with:

- Product summary.
- How to install dev dependencies.
- How to run tests.
- How to launch TUI.
- How to run fixture evaluation.
- Current limitations.

**Step 2: Update technical design with implementation decisions**

Add an "Implementation Decisions" section:

- Python + Textual selected for v1.
- Mock baseline first; Rime adapter isolated.
- Composition Mode and Rewrite Mode remain separate.

**Step 3: Run verification**

Run:

```bash
python -m pytest -v
python -m best_input_method eval fixtures/composition_cases.jsonl
```

Expected: tests PASS and evaluation report prints.

**Step 4: Commit**

```bash
git add README.md docs/plans/2026-06-03-best-input-method-technical-design.md
git commit -m "docs: add development runbook"
```

## Execution Notes

Use @superpowers:executing-plans to implement this plan task by task.

Keep commits small. After each task:

```bash
git status --short
python -m pytest -v
```

Before claiming completion, use @superpowers:verification-before-completion and include the exact verification output in the final handoff.
