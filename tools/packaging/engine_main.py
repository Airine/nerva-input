"""Headless entry point. The signed engine uses only its sibling Rime runtime."""

import argparse
import json
import os
from pathlib import Path
import sys
import tempfile

from best_input_method.config import load_app_environment
from best_input_method.service.server import make_http_server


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


def main() -> int:
    parser = argparse.ArgumentParser(prog="best-input-engine")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        with tempfile.TemporaryDirectory(prefix="nerva-engine-test-") as user_data:
            configure_runtime(Path(user_data))
            with make_http_server(port=0) as server:
                service = server.RequestHandlerClass.service
                status, response = service.handle("POST", "/decode", b'{"raw":"wozaixie code review"}')
                passed = (
                    status == 200 and service.baseline_name == "rime"
                    and response["candidates"][0]["text"] == "我在写 code review"
                )
                print(json.dumps({"baseline": service.baseline_name, "passed": passed}))
                return 0 if passed else 1

    token = os.environ.pop("BEST_INPUT_ENGINE_TOKEN", None)
    if not token or len(token) != 64 or args.port != 0 or args.host != "127.0.0.1":
        raise ValueError("This engine must be started by the desktop app.")
    load_app_environment()
    configure_runtime(Path.home() / "Library/Application Support/Nerva Input/rime-1")
    with make_http_server(host=args.host, port=args.port, token=token) as server:
        print(json.dumps({"ready": True, "port": server.server_port}), flush=True)
        server.serve_forever()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, RuntimeError, ValueError):
        print("Nerva engine could not start. Check the local port, schema and configuration.", file=sys.stderr)
        raise SystemExit(2)
