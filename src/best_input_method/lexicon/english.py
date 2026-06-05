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
                "claude code",
                "lm studio",
                "companion",
                "deepseek",
                "baseline",
                "builtin",
                "cursor",
                "commit",
                "branch",
                "mock",
                "prompt",
                "rerank",
                "rewrite",
                "ollama",
                "token",
                "flow",
                "rime",
                "code",
                "tui",
                "llm",
                "api",
            }
        )

    def find_matches(self, raw: str) -> list[Span]:
        tokens = self._tokens(raw)
        token_texts = [token[0].lower() for token in tokens]
        all_matches: list[Span] = []
        for phrase in self.phrases:
            phrase_tokens = phrase.lower().split()
            if not phrase_tokens:
                continue
            for index in range(0, len(tokens) - len(phrase_tokens) + 1):
                if token_texts[index : index + len(phrase_tokens)] != phrase_tokens:
                    continue
                start = tokens[index][1]
                end = tokens[index + len(phrase_tokens) - 1][2]
                all_matches.append(
                    Span(
                        raw=phrase,
                        start=start,
                        end=end,
                        kind=SpanKind.ENGLISH,
                        candidates=[phrase],
                        protected=True,
                    )
                )

        selected: list[Span] = []
        cursor = 0
        for match in sorted(
            all_matches, key=lambda span: (span.start, -(span.end - span.start))
        ):
            if match.start < cursor:
                continue
            selected.append(match)
            cursor = match.end

        return selected

    def _tokens(self, raw: str) -> list[tuple[str, int, int]]:
        tokens: list[tuple[str, int, int]] = []
        compact_cursor = 0
        for token in raw.split():
            start = compact_cursor
            end = start + len(token)
            tokens.append((token, start, end))
            compact_cursor = end
        return tokens
