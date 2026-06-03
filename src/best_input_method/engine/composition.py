from dataclasses import dataclass

from best_input_method.baseline import BaselineAdapter
from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.lexicon import EnglishLexicon


@dataclass(frozen=True)
class _Token:
    raw: str
    start: int
    end: int


class CompositionEngine:
    def __init__(self, baseline: BaselineAdapter, lexicon: EnglishLexicon) -> None:
        self.baseline = baseline
        self.lexicon = lexicon

    def decode(self, raw: str) -> list[Candidate]:
        compact_raw = raw.replace(" ", "")
        tokens = self._tokens(raw)
        english_matches = self.lexicon.find_matches(raw)
        if len(tokens) <= 1 and not english_matches:
            return self.baseline.decode_pinyin(compact_raw).candidates or [
                self._fallback_candidate(raw)
            ]

        parts: list[str] = []
        spans: list[Span] = []
        score_parts: dict[str, float] = {}
        matches_by_start = {match.start: match for match in english_matches}
        token_index = 0

        while token_index < len(tokens):
            token = tokens[token_index]
            match = matches_by_start.get(token.start)
            if match:
                self._append_english_match(match, parts, spans, score_parts)
                while (
                    token_index < len(tokens) and tokens[token_index].end <= match.end
                ):
                    token_index += 1
                continue

            self._append_pinyin_segment(
                token.raw, token.start, parts, spans, score_parts
            )
            token_index += 1

        return [
            Candidate(
                text=" ".join(parts),
                spans=spans,
                score=sum(score_parts.values()),
                score_parts=score_parts,
                source="local",
            )
        ]

    def _append_english_match(
        self,
        match: Span,
        parts: list[str],
        spans: list[Span],
        score_parts: dict[str, float],
    ) -> None:
        parts.append(match.raw)
        spans.append(match)
        score_parts["english_lexicon"] = score_parts.get("english_lexicon", 0.0) + 8.0
        if match.protected:
            score_parts["protected_span"] = score_parts.get("protected_span", 0.0) + 5.0

    def _append_pinyin_segment(
        self,
        raw: str,
        start: int,
        parts: list[str],
        spans: list[Span],
        score_parts: dict[str, float],
    ) -> None:
        if not raw:
            return

        baseline_candidates = self.baseline.decode_pinyin(raw).candidates
        candidate = (
            baseline_candidates[0]
            if baseline_candidates
            else self._fallback_candidate(raw, start)
        )
        parts.append(candidate.text)
        spans.extend(self._offset_spans(candidate.spans, start))
        for name, score in candidate.score_parts.items():
            score_parts[name] = score_parts.get(name, 0.0) + score

    def _offset_spans(self, spans: list[Span], offset: int) -> list[Span]:
        return [
            Span(
                raw=span.raw,
                start=span.start + offset,
                end=span.end + offset,
                kind=span.kind,
                candidates=span.candidates,
                protected=span.protected,
            )
            for span in spans
        ]

    def _tokens(self, raw: str) -> list[_Token]:
        tokens: list[_Token] = []
        compact_cursor = 0
        for token in raw.split():
            start = compact_cursor
            end = start + len(token)
            tokens.append(_Token(raw=token, start=start, end=end))
            compact_cursor = end
        return tokens

    def _fallback_candidate(self, raw: str, start: int = 0) -> Candidate:
        return Candidate(
            text=raw,
            spans=[
                Span(
                    raw=raw,
                    start=start,
                    end=start + len(raw),
                    kind=SpanKind.UNKNOWN,
                    candidates=[raw],
                )
            ],
            score=0.0,
            score_parts={"fallback": 0.0},
            source="local",
        )
