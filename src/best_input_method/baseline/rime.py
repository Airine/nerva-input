import json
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

        start = perf_counter()
        completed = subprocess.run(
            [self.command, raw],
            check=True,
            capture_output=True,
            text=True,
            timeout=self.timeout_seconds,
        )
        texts = self._parse_candidates(completed.stdout)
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
