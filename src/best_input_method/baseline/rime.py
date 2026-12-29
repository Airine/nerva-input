import json
import os
import re
import select
import shutil
import subprocess
import threading
from pathlib import Path
from time import perf_counter

from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import Candidate, Span, SpanKind


class RimeUnavailable(RuntimeError):
    pass


class RimeBaselineAdapter(BaselineAdapter):
    def __init__(self, command: str | None = None, timeout_seconds: float = 2.0) -> None:
        self.command = os.path.expanduser(command) if command else shutil.which("best-input-rime-bridge")
        self._bridge_lock = threading.Lock()
        self.timeout_seconds = timeout_seconds
        self._child: subprocess.Popen | None = None

    def close(self) -> None:
        with self._bridge_lock:
            self._stop_bridge()

    def _stop_bridge(self) -> None:
        child, self._child = self._child, None
        if child is not None:
            with child:
                child.stdin.close()
                try:
                    child.wait(timeout=0.15)
                except subprocess.TimeoutExpired:
                    child.kill()

    def probe_pinyin(self, raw: str, deadline: float) -> str | None:
        if not raw.isascii() or not raw.isalpha() or not self._bridge_lock.acquire(blocking=False):
            return None
        try:
            if self._child is None or self._child.poll() is not None or perf_counter() >= deadline:
                return None
            texts = self._exchange(raw, {}, deadline=deadline)
            return texts[0] if texts else None
        except (OSError, RimeUnavailable):
            return None
        finally:
            self._bridge_lock.release()

    def _exchange(self, raw: str, env: dict[str, str], *, deadline: float | None = None) -> list[str]:
        if self._child is not None and self._child.poll() is not None:
            self._stop_bridge()
        if self._child is None:
            if deadline is not None:
                return []
            self._child = subprocess.Popen(
                [self.command, "--stream"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, env=env, bufsize=0,
            )
        child = self._child
        deadline = deadline if deadline is not None else perf_counter() + self.timeout_seconds
        try:
            child.stdin.write(raw.encode() + b"\n")
            line = bytearray()
            while len(line) <= 256 * 1024:
                if not select.select([child.stdout], [], [], max(0, deadline - perf_counter()))[0]:
                    # Do not wait for a timed-out frame or consume it on the next request.
                    child.kill()
                    raise RimeUnavailable("Rime bridge timed out.")
                chunk = os.read(child.stdout.fileno(), 8192)
                if not chunk:
                    break
                line.extend(chunk)
                if line.endswith(b"\n"):
                    return self._parse_candidates(line.decode())
            raise RimeUnavailable("Rime bridge closed or sent an invalid frame.")
        except (OSError, UnicodeError, RimeUnavailable):
            self._stop_bridge()
            raise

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
            except RimeUnavailable:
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
        if not raw or "\x00" in raw or "\n" in raw or "\r" in raw:
            return []
        # Our bridge accepts stdin so typing never appears in the process list.
        # Third-party adapters retain the historical single-positional-argument ABI.
        via_stdin = Path(self.command).name == "best-input-rime-bridge"
        child_env = {
            key: value for key, value in os.environ.items()
            if key in {"PATH", "HOME", "TMPDIR", "LANG", "LC_ALL"}
            or key.startswith(("BEST_INPUT_METHOD_RIME_", "RIME_"))
        }
        try:
            # Rime opens a mutable user database. Serialize requests to one bridge.
            with self._bridge_lock:
                if via_stdin and os.environ.get("BEST_INPUT_METHOD_RIME_STREAM") == "1":
                    return self._exchange(raw, child_env)
                completed = subprocess.run(
                    [self.command, "--stdin" if via_stdin else raw],
                    input=raw if via_stdin else None,
                    check=True,
                    capture_output=True,
                    encoding="utf-8",
                    timeout=self.timeout_seconds,
                    env=child_env,
                )
        except (OSError, subprocess.SubprocessError, UnicodeError):
            raise RimeUnavailable("Rime decode failed or timed out.") from None
        return self._parse_candidates(completed.stdout)

    def _segments(self, raw: str) -> list[tuple[str, int, int]]:
        return [(match.group(0), match.start(), match.end()) for match in re.finditer(r"\S+", raw)]

    def _parse_candidates(self, output: str) -> list[str]:
        try:
            payload = json.loads(output)
        except (ValueError, RecursionError):
            raise RimeUnavailable("Rime bridge returned invalid JSON.") from None
        items = payload.get("candidates") if isinstance(payload, dict) else None
        if not isinstance(items, list) or any(not isinstance(item, str) for item in items):
            raise RimeUnavailable("Rime bridge returned an invalid candidates list.")
        return list(dict.fromkeys(item for item in items if item.strip() and len(item) <= 8192))[:9]
