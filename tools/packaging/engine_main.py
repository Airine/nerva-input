"""Headless entry point. The signed engine uses only its sibling Rime runtime."""

import argparse
import json
import os
from pathlib import Path
import sys
import tempfile

from best_input_method.baseline import create_baseline_runtime
from best_input_method.lexicon import EnglishLexicon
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
    # One request and one response per line. Only the companion inherits these pipes.
    while line := source.readline(MAX_REQUEST_BYTES + 1):
        if len(line) > MAX_REQUEST_BYTES or not line.endswith(b"\n"):
            return
        status, response = service.handle("POST", "/decode", line)
        if status != 200:
            response = {"status": "error", "candidates": []}
        sink.write(encode_json(response) + b"\n")
        sink.flush()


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

    configure_runtime(Path.home() / "Library/Application Support/Nerva Input Native/rime-1")
    serve_pipe(engine_service(), sys.stdin.buffer, sys.stdout.buffer)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, RuntimeError, ValueError):
        print("Nerva engine could not start. Check the local port, schema and configuration.", file=sys.stderr)
        raise SystemExit(2)
