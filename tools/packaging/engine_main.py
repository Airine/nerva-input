"""Headless engine with a pinned Rime runtime and optional Companion-owned inference."""

import argparse
import asyncio
import json
import os
from pathlib import Path
import signal
import stat
import sys
import tempfile

import httpx

from best_input_method.baseline import create_baseline_runtime, RimeBaselineAdapter
from best_input_method.config import load_app_environment
from best_input_method.llm import recovery
from best_input_method.llm.operations import PROMPTS, protected
from best_input_method.llm.runtime import ModelHost
from best_input_method.lexicon import EnglishLexicon
from best_input_method.service.models import EnhancementRequest
from best_input_method.service.server import EngineService, MAX_REQUEST_BYTES, encode_json


def configure_runtime(user_data: Path) -> None:
    bin_dir = Path(sys.executable).resolve().parent
    os.environ.update(
        BEST_INPUT_METHOD_BASELINE="rime",
        BEST_INPUT_METHOD_REQUIRE_RIME="1",
        BEST_INPUT_METHOD_RIME_COMMAND=str(bin_dir / "best-input-rime-bridge"),
        BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR=str(bin_dir.parent / "rime-data"),
        BEST_INPUT_METHOD_RIME_SCHEMA="luna_pinyin_simp",
        BEST_INPUT_METHOD_RIME_USER_DATA_DIR=str(user_data),
    )
    if not (bin_dir.parent / "rime-data/build/luna_pinyin_simp.schema.yaml").is_file():
        raise RuntimeError("Missing precompiled data")
    os.environ["BEST_INPUT_METHOD_RIME_DEPLOY"] = "0"


def serve_pipe(service: EngineService, source, sink) -> None:
    asyncio.run(_serve_pipe(service, source, sink))


async def _serve_pipe(service: EngineService, source, sink) -> None:
    # Only this loop writes stdout. Legacy untagged decode keeps its original response;
    # tagged requests can finish out of order. At most one active task per model slot.
    active: dict[str, tuple[str, asyncio.Task]] = {}

    def reply(ident: str | None, payload: dict) -> None:
        if ident:
            payload["id"] = ident
        sink.write(encode_json(payload) + b"\n")
        sink.flush()

    async with httpx.AsyncClient(trust_env=False) as http:
        host = ModelHost(http)

        async def enhance(path: str, ident: str, body: bytes) -> None:
            try:
                _, result = await service.enhance(path, body, service.client or host.client, http, host=host)
            except asyncio.CancelledError:
                return
            except Exception:
                result = {"status": "unavailable", "candidates": []}
            if active.get(path, (None,))[0] == ident:
                active.pop(path)
                reply(ident, result)

        def cancel(path: str) -> None:
            ident, task = active.pop(path)
            task.cancel()
            reply(ident, {"status": "cancelled", "candidates": []})

        transport = None
        try:
            # Register the actual pipe with kqueue. This read can be cancelled on
            # SIGTERM, unlike an executor thread blocked in stdin.readline().
            if source is sys.stdin.buffer and stat.S_ISFIFO(os.fstat(source.fileno()).st_mode):
                reader = asyncio.StreamReader(limit=MAX_REQUEST_BYTES)
                transport, _ = await asyncio.get_running_loop().connect_read_pipe(
                    lambda: asyncio.StreamReaderProtocol(reader), source
                )
                async def read_line():
                    try:
                        return await reader.readline()
                    except ValueError:  # Oversized frame
                        return b""
            else:
                async def read_line():
                    return await asyncio.to_thread(source.readline, MAX_REQUEST_BYTES + 1)

            while line := await read_line():
                if len(line) > MAX_REQUEST_BYTES or not line.endswith(b"\n"):
                    break
                ident = None
                try:
                    frame = json.loads(line)
                    if not isinstance(frame, dict):
                        raise ValueError
                    if "path" in frame:
                        if not isinstance(frame.get("id"), str) or not 0 < len(frame["id"]) <= 64:
                            raise ValueError
                        ident = frame["id"]
                        path = frame["path"]
                        body = frame["body"]
                        if not isinstance(path, str) or not isinstance(body, dict):
                            raise ValueError
                        if path == "/cancel":
                            for slot, (target, _) in list(active.items()):
                                if target == body.get("target"):
                                    cancel(slot)
                            reply(ident, {"status": "ok", "candidates": []})
                            continue
                        if path in PROMPTS:
                            if path in active:
                                cancel(path)
                            task = asyncio.create_task(enhance(path, ident, encode_json(body)))
                            active[path] = (ident, task)
                            continue
                        if path != "/decode":
                            raise ValueError
                        frame = body
                        line = encode_json(body)
                    status, response = await asyncio.to_thread(service.handle, "POST", "/decode", line)
                    if status != 200:
                        raise ValueError
                    # A single complete candidate cannot be reranked. Avoid
                    # even starting an idle local model for that composition.
                    candidates = response["candidates"]
                    if len(candidates) > 1:
                        host.touch()
                    elif host.server and candidates and any("a" <= c <= "z" for c in candidates[0]["text"]):
                        request = EnhancementRequest(raw=frame["raw"], candidates=[candidates[0]["text"]])
                        if recovery.plan(request, protected(request)):
                            host.touch()
                    if ident:
                        response["ai"] = host.status if not host.client else (
                            "local" if host.client.local else "deepseek"
                        )
                    reply(ident, response)
                except (ValueError, KeyError, RecursionError):
                    reply(ident, {"status": "error", "candidates": []})
        finally:
            if transport:
                transport.close()
            tasks = [pair[1] for pair in active.values()]
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await host.close()
            if isinstance(service.engine.baseline, RimeBaselineAdapter):
                service.engine.baseline.close()


def engine_service() -> EngineService:
    runtime = create_baseline_runtime()
    return EngineService(runtime.adapter, EnglishLexicon.default(), runtime.name)


def main() -> int:
    parser = argparse.ArgumentParser(prog="best-input-engine")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--stdio", action="store_true")
    mode.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        with tempfile.TemporaryDirectory(prefix="nerva-engine-test-") as user_data:
            configure_runtime(Path(user_data))
            service = engine_service()
            status, response = service.handle("POST", "/decode", b'{"raw":"wozaixie code review"}')
            passed = (
                status == 200 and service.baseline_name == "rime"
                and response["candidates"][0]["text"] == "我在写 code review"
            )
            print(json.dumps({"baseline": service.baseline_name, "passed": passed}))
            return 0 if passed else 1

    try:
        load_app_environment()
    except (OSError, ValueError):
        os.environ["BEST_INPUT_METHOD_AI"] = "offline"
    os.environ["BEST_INPUT_METHOD_RIME_STREAM"] = "1"
    configure_runtime(Path.home() / "Library/Application Support/Nerva Input Native/rime-1")
    # Companion closes stdin on shutdown. A process-group SIGTERM must also
    # unwind the model context, including when the bridge is still decoding.
    async def run() -> None:
        loop = asyncio.get_running_loop()
        loop.add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)
        try:
            await _serve_pipe(engine_service(), sys.stdin.buffer, sys.stdout.buffer)
        except asyncio.CancelledError:
            pass

    asyncio.run(run())
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, RuntimeError, ValueError):
        print("Nerva engine could not start. Check the local port, schema and configuration.", file=sys.stderr)
        raise SystemExit(2)
