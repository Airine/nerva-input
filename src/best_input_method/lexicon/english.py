from best_input_method.core.models import Span, SpanKind
from best_input_method.lexicon.pinyin import analyze


SENTENCE_MARKS = ",.?!;:，。？！；：、…"


class EnglishLexicon:
    def __init__(self, phrases: set[str]) -> None:
        self.phrases = phrases

    @classmethod
    def default(cls) -> "EnglishLexicon":
        return cls(
            {
                "github",
                "openai",
                "python",
                "nerva input",
                "swift",
                "swiftui",
                "typescript",
                "javascript",
                "macos",
                "xcode",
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
                "typo",
                "hello",
                "world",
                "llama",
                "qwen",
                "kubernetes",
                "middleware",
                "architecture",
                "database",
                "mobile",
                "machine",
                "update",
                "failure",
                "performance",
                "code",
                "tui",
                "llm",
                "api",
            }
        )

    def contains_joined_phrase(self, token: str) -> bool:
        # Without a word boundary we cannot know where to split bilingual input.
        # Preserve the original string instead of feeding a technical phrase to Rime.
        return any(
            " " in phrase and phrase.replace(" ", "") in token.lower()
            for phrase in self.phrases
        )

    def find_matches(self, raw: str) -> list[Span]:
        tokens = self._tokens(raw)
        token_texts = [token[0].rstrip(SENTENCE_MARKS).lower() for token in tokens]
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
                original = " ".join(token[0] for token in tokens[index:index + len(phrase_tokens)])
                all_matches.append(
                    Span(
                        raw=original,
                        start=start,
                        end=end,
                        kind=SpanKind.ENGLISH,
                        candidates=[original],
                        protected=True,
                    )
                )

        all_matches.extend(self._unknown_english_token_matches(tokens))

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

    def _unknown_english_token_matches(
        self, tokens: list[tuple[str, int, int]]
    ) -> list[Span]:
        matches: list[Span] = []
        for token, start, end in tokens:
            word = token.rstrip(SENTENCE_MARKS)
            # A terminal period belongs to the sentence. Preserve internal dots
            # in URLs/filenames and treat brace-delimited input as literal text.
            literal = not word or any(mark in word for mark in "@/_.-+:{}")
            # Standalone initials/incomplete syllables belong to Rime. Named
            # English terms have already been matched above in either context.
            if not literal and ((len(tokens) == 1 and word == token)
                                or not self._looks_like_unknown_english(word)):
                continue
            matches.append(
                Span(
                    raw=token,
                    start=start,
                    end=end,
                    kind=SpanKind.ENGLISH,
                    candidates=[token],
                    protected=True,
                )
            )
        return matches

    def _looks_like_unknown_english(self, token: str) -> bool:
        normalized = token.lower()
        if len(normalized) < 2 or not normalized.isascii() or not normalized.isalpha():
            return False
        spelling = analyze(normalized)
        return not spelling.syllables or (spelling.edits > 0 and token != normalized)

    def _tokens(self, raw: str) -> list[tuple[str, int, int]]:
        tokens: list[tuple[str, int, int]] = []
        compact_cursor = 0
        for token in raw.split():
            start = compact_cursor
            end = start + len(token)
            tokens.append((token, start, end))
            compact_cursor = end
        return tokens
