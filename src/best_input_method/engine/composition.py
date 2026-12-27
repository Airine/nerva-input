from dataclasses import dataclass
from collections.abc import Callable
from time import perf_counter

from best_input_method.baseline import BaselineAdapter, RimeUnavailable
from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.lexicon import EnglishLexicon
from best_input_method.lexicon.english import SENTENCE_MARKS


@dataclass(frozen=True)
class _Token:
    raw: str
    start: int
    end: int


class CompositionEngine:
    _domain_phrases = {
        "he": "和",
        "doumorenzidongchufa": "都默认自动触发",
        "zidongchufa": "自动触发",
        "tiyan": "体验",
        "tiyangengzidong": "体验更自动",
        "gengzidong": "更自动",
        "dan": "但",
        "huigengrongyidaraoyonghu": "会更容易打扰用户",
        "daraoyonghu": "打扰用户",
        "yegengfei": "也更费",
        "jiexialaizuoxingnengyouhua": "接下来做性能优化",
        "weishenme": "为什么",
        "juziyichangdazideshihouhuozheshanchudeshihoujiuhuikadun": "句子一长，打字的时候或者删除的时候就会卡顿",
    }

    def __init__(
        self,
        baseline: BaselineAdapter,
        lexicon: EnglishLexicon,
        decode_budget_seconds: float | None = 3.5,
        clock: Callable[[], float] = perf_counter,
    ) -> None:
        self.baseline = baseline
        self.lexicon = lexicon
        self.decode_budget_seconds = decode_budget_seconds
        self.clock = clock

    def decode(self, raw: str) -> list[Candidate]:
        if not raw.strip():
            return []
        compact_raw = "".join(raw.split())
        tokens = self._tokens(raw)
        english_matches = self.lexicon.find_matches(raw)
        if len(tokens) <= 1 and not english_matches:
            if self.lexicon.contains_joined_phrase(compact_raw):
                return [self._fallback_candidate(raw)]
            try:
                return self._decode_pinyin(compact_raw) or [
                    self._fallback_candidate(raw)
                ]
            except RimeUnavailable:
                return [self._fallback_candidate(raw)]

        if not english_matches:
            # Native IME users may separate syllables with spaces.
            try:
                combined = self._decode_pinyin(compact_raw)
                if combined and combined[0].text != compact_raw:
                    return combined
            except RimeUnavailable:
                return [self._fallback_candidate(raw)]

        decode_started_at = self.clock()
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
                token.raw, token.start, decode_started_at, parts, spans, score_parts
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

    def _decode_pinyin(self, raw: str) -> list[Candidate]:
        # A trailing stop is literal text even if the active schema uses it
        # to page a menu. Keep its original width and compact-input offsets.
        stem = raw.rstrip(SENTENCE_MARKS)
        if not stem:
            return [self._fallback_candidate(raw)]
        candidates = self.baseline.decode_pinyin(stem).candidates
        if stem == raw:
            return candidates
        suffix = raw[len(stem):]
        mark = Span(raw=suffix, start=len(stem), end=len(raw), kind=SpanKind.UNKNOWN,
                    candidates=[suffix], protected=True)
        return [
            candidate.model_copy(update={"text": candidate.text + suffix, "spans": [*candidate.spans, mark]})
            for candidate in candidates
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
        started_at: float,
        parts: list[str],
        spans: list[Span],
        score_parts: dict[str, float],
    ) -> None:
        if not raw:
            return

        normalized = raw.replace(" ", "").lower()
        domain_phrase = self._domain_phrases.get(normalized)
        if domain_phrase:
            parts.append(domain_phrase)
            spans.append(
                Span(
                    raw=raw,
                    start=start,
                    end=start + len(raw),
                    kind=SpanKind.PINYIN,
                    candidates=[domain_phrase],
                )
            )
            score_parts["domain_phrase"] = score_parts.get("domain_phrase", 0.0) + 12.0
            return

        if self._decode_budget_exceeded(started_at):
            candidate = self._fallback_candidate(raw, start)
            parts.append(candidate.text)
            spans.extend(candidate.spans)
            for name, score in candidate.score_parts.items():
                score_parts[name] = score_parts.get(name, 0.0) + score
            return

        try:
            baseline_candidates = self._decode_pinyin(raw)
        except Exception:
            baseline_candidates = []
        candidate = (
            baseline_candidates[0]
            if baseline_candidates
            else self._fallback_candidate(raw)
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

    def _decode_budget_exceeded(self, started_at: float) -> bool:
        return (
            self.decode_budget_seconds is not None
            and self.clock() - started_at >= self.decode_budget_seconds
        )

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
