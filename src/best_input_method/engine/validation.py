from best_input_method.core.models import Candidate, Span


def violates_protected_spans(candidate: Candidate, protected_spans: list[Span]) -> bool:
    normalized_text = candidate.text.lower()
    for span in protected_spans:
        if span.protected and span.raw.lower() not in normalized_text:
            return True
    return False
