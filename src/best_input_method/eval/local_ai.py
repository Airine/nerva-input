"""Measure actual streamed tokens on the two prewarmed native prompts."""
import asyncio
from collections import Counter
import json
import math
from pathlib import Path
import statistics
import subprocess
from time import perf_counter

import httpx

from best_input_method.llm.deepseek import OpenAICompatClient
from best_input_method.llm.operations import checked_candidates, completion, valid_shape
from best_input_method.service.models import EnhancementRequest


def latency(samples: list[float]) -> dict:
    if not samples:
        return {}
    return {"n": len(samples), "max": round(max(samples), 2), "p50": round(statistics.median(samples), 2),
            "p95": round(sorted(samples)[math.ceil(len(samples) * 0.95) - 1], 2)}


async def benchmark(http: httpx.AsyncClient, client: OpenAICompatClient, cases: Path, pid: int) -> int:
    rows = [json.loads(line) for line in cases.read_text().splitlines() if line.strip()]
    report = {}
    peak = 0
    failed = 0
    for path in ("/rerank", "/rewrite"):
        ttft, e2e = [], []
        counts = Counter()
        for case in rows:
            if case["path"] != path:
                continue
            counts["attempted"] += 1
            request = EnhancementRequest.model_validate(case["body"])
            expected = case.get("expected_pick")
            if path == "/rerank" and expected is not None:
                if type(expected) is not int or not 1 <= expected <= len(request.candidates):
                    raise ValueError("Invalid fixture pick")
                counts["promotion_needed" if expected > 1 else "keep_needed"] += 1
            if request.protected_english_spans:
                counts["with_terms"] += 1
            payload = completion(client, path, request, stream=True)
            start = perf_counter()
            chunks = []
            thinking = False
            try:
                async with asyncio.timeout(20), http.stream(
                    "POST", client.url, headers=client.headers, json=payload, timeout=15
                ) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        value = line[5:].strip()
                        if value == "[DONE]":
                            break
                        delta = json.loads(value)["choices"][0]["delta"]
                        thinking |= bool(delta.get("reasoning_content"))
                        if text := delta.get("content"):
                            if not chunks:
                                ttft.append((perf_counter() - start) * 1000)
                            chunks.append(text)
                raw = "".join(chunks)
                counts["thinking"] += int(thinking or "<think>" in raw)
                result = json.loads(raw)
                if not valid_shape(path, result, len(request.candidates)):
                    raise ValueError
                counts["schema"] += 1
                accepted = checked_candidates(path, request, result)
                e2e.append((perf_counter() - start) * 1000)
                if accepted:
                    top = accepted[0].text
                    counts["accepted"] += 1
                    counts["chinese"] += int(any("\u4e00" <= c <= "\u9fff" for c in top))
                    if request.protected_english_spans:
                        counts["terms"] += int(all(t in top for t in request.protected_english_spans))
                    if path == "/rerank" and expected is not None:
                        hit = result["pick"] == expected and top == request.candidates[expected - 1]
                        counts["promotion_hits" if expected > 1 else "keep_hits"] += int(hit)
                        counts["top1_hits"] += int(hit)
                    counts["required"] += int(all(t in top for t in case["required"]))
            except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError, IndexError):
                counts["errors"] += 1
                failed += 1
            rss = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True)
            peak = max(peak, int(rss.stdout.strip() or 0))
        report[path] = {"ttft_ms": latency(ttft), "total_ms": latency(e2e), **counts}
    print(json.dumps({"results": report, "sampled_peak_rss_kib": peak}, indent=2))
    return int(bool(failed) or not rows)
