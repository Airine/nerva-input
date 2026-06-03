from best_input_method.core.models import Span, SpanKind


class EnglishLexicon:
    def __init__(self, phrases: set[str]) -> None:
        self.phrases = phrases

    @classmethod
    def default(cls) -> "EnglishLexicon":
        return cls(
            {
                "code review",
                "pull request",
                "commit",
                "branch",
                "cursor",
                "claude code",
                "prompt",
            }
        )

    def find_matches(self, raw: str) -> list[Span]:
        compact = raw.replace(" ", "").lower()
        matches: list[Span] = []
        for phrase in sorted(self.phrases, key=len, reverse=True):
            compact_phrase = phrase.replace(" ", "").lower()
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
