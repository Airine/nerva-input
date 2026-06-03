from best_input_method.core.models import Candidate, Span, SpanKind


def test_candidate_preserves_text_and_score_parts():
    candidate = Candidate(
        text="我在写 code review",
        spans=[
            Span(raw="wozaixie", start=0, end=8, kind=SpanKind.PINYIN),
            Span(
                raw="code review",
                start=8,
                end=18,
                kind=SpanKind.ENGLISH,
                protected=True,
            ),
        ],
        score=12.5,
        score_parts={"english_lexicon": 4.0},
        source="local",
    )

    assert candidate.text == "我在写 code review"
    assert candidate.spans[1].protected is True
    assert candidate.score_parts["english_lexicon"] == 4.0
