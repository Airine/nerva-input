import json
import re
import shutil
import subprocess
from time import perf_counter

from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import Candidate, Span, SpanKind


class RimeUnavailable(RuntimeError):
    pass


class RimeBaselineAdapter(BaselineAdapter):
    def __init__(self, command: str | None = None, timeout_seconds: float = 2.0) -> None:
        self.command = command or shutil.which("best-input-rime-bridge")
        self.timeout_seconds = timeout_seconds

    def decode_pinyin(self, raw: str) -> BaselineResult:
        if not self.command or not shutil.which(self.command):
            raise RimeUnavailable("Rime bridge is not configured.")

        segments = self._segments(raw)
        if len(segments) > 1:
            return self._decode_space_delimited(raw, segments)

        start = perf_counter()
        texts = self._run_bridge(raw)
        candidates = [
            Candidate(
                text=text,
                spans=[
                    Span(
                        raw=raw,
                        start=0,
                        end=len(raw),
                        kind=SpanKind.PINYIN,
                        candidates=[text],
                    )
                ],
                score=max(0.0, 10.0 - index),
                score_parts={"baseline": max(0.0, 10.0 - index)},
                source="baseline",
            )
            for index, text in enumerate(texts)
        ]
        return BaselineResult(
            raw=raw,
            candidates=candidates,
            latency_ms=(perf_counter() - start) * 1000,
        )

    def _decode_space_delimited(
        self, raw: str, segments: list[tuple[str, int, int]]
    ) -> BaselineResult:
        start = perf_counter()
        parts: list[str] = []
        spans: list[Span] = []
        score = 0.0

        for segment, segment_start, segment_end in segments:
            segment_score = 10.0
            try:
                texts = self._run_bridge(segment)
                text = texts[0] if texts else segment
            except (OSError, subprocess.SubprocessError):
                text = segment
                segment_score = 0.0

            if text == segment:
                segment_score = 0.0

            parts.append(text)
            spans.append(
                Span(
                    raw=segment,
                    start=segment_start,
                    end=segment_end,
                    kind=SpanKind.PINYIN if segment_score > 0 else SpanKind.UNKNOWN,
                    candidates=[text],
                )
            )
            score += segment_score

        text = " ".join(parts)
        return BaselineResult(
            raw=raw,
            candidates=[
                Candidate(
                    text=text,
                    spans=spans,
                    score=score,
                    score_parts={"baseline": score},
                    source="baseline",
                )
            ],
            latency_ms=(perf_counter() - start) * 1000,
        )

    def _run_bridge(self, raw: str) -> list[str]:
        completed = subprocess.run(
            [self.command, raw],
            check=True,
            capture_output=True,
            text=True,
            timeout=self.timeout_seconds,
        )
        return self._parse_candidates(completed.stdout)

    def _segments(self, raw: str) -> list[tuple[str, int, int]]:
        return [(match.group(0), match.start(), match.end()) for match in re.finditer(r"\S+", raw)]

    def _parse_candidates(self, output: str) -> list[str]:
        output = output.strip()
        if not output:
            return []

        try:
            payload = json.loads(output)
        except json.JSONDecodeError:
            return [line.strip() for line in output.splitlines() if line.strip()]

        candidates = payload.get("candidates", [])
        return [str(candidate) for candidate in candidates if str(candidate).strip()]
