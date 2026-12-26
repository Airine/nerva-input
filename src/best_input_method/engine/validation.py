from best_input_method.core.models import Candidate, Span


def violates_protected_spans(candidate: Candidate, protected_spans: list[Span]) -> bool:
    for span in protected_spans:
        if span.protected and span.raw not in candidate.text:
            return True
    return False
