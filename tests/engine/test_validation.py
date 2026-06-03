from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.engine.validation import violates_protected_spans


def test_rejects_translation_of_protected_english_span():
    protected = [
        Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)
    ]
    candidate = Candidate(text="我在写 代码 review", source="llm_generated")

    assert violates_protected_spans(candidate, protected) is True


def test_allows_original_protected_english_span():
    protected = [
        Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)
    ]
    candidate = Candidate(text="我在写 code review", source="llm_rerank")

    assert violates_protected_spans(candidate, protected) is False
