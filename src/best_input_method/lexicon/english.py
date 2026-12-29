import re

from best_input_method.core.models import Span, SpanKind
from best_input_method.lexicon.pinyin import analyze, has_anchor


SENTENCE_MARKS = ",.?!;:，。？！；：、…"
_ENGLISH_SHAPE = re.compile(r"ck|th|(?:cate|late|pate|tion|ment|able|ing)$")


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
                "localhost",
                "docker",
                "redis",
                "postgres",
                "postgresql",
                "linux",
                "chrome",
                "safari",
                "window",
                "server",
                "config",
                "engine",
                "review",
                "library",
                "terminal",
                "keyboard",
                "processor",
                "connector",
                "package",
                "browser",
                "developer",
                "test",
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
            if not literal and not self._looks_like_unknown_english(
                word, standalone=len(tokens) == 1 and word == token
            ):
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

    def _looks_like_unknown_english(self, token: str, *, standalone: bool = False) -> bool:
        normalized = token.lower()
        if len(normalized) < 2 or not normalized.isascii() or not normalized.isalpha():
            return False
        # Short standalone fragments can still be under composition. A
        # boundary or a longer stem makes English morphology more reliable.
        shape = _ENGLISH_SHAPE.search(normalized)
        if standalone and (len(token) < 7 or not shape):
            return False
        spelling = analyze(normalized, recovery=True)
        # -ing also occurs in valid pinyin (yiding), while some English
        # suffixes split into unrelated syllables (si mu la te).
        if shape and not has_anchor(normalized) and (
            not spelling.syllables or (len(token) >= 7 and not normalized.endswith("ing"))
        ):
            return True
        if spelling.edits:
            return token != normalized
        return not standalone and not spelling.syllables

    def _tokens(self, raw: str) -> list[tuple[str, int, int]]:
        tokens: list[tuple[str, int, int]] = []
        compact_cursor = 0
        for token in raw.split():
            start = compact_cursor
            end = start + len(token)
            tokens.append((token, start, end))
            compact_cursor = end
        return tokens
