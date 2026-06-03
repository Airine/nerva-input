from collections.abc import Callable

from best_input_method.core.models import Candidate


class RewriteEngine:
    def __init__(self, provider: Callable[[str], list[str]]) -> None:
        self.provider = provider

    def rewrite(self, text: str) -> list[Candidate]:
        return [Candidate(text=item, source="rewrite") for item in self.provider(text)]
