from __future__ import annotations

import argparse
import os

from best_input_method.config import load_app_environment
from best_input_method.service.server import run_http_service


def main() -> int:
    load_app_environment()
    parser = argparse.ArgumentParser(prog="best-input-engine")
    parser.add_argument("--host", default=os.environ.get("BEST_INPUT_METHOD_SERVICE_HOST", "127.0.0.1"))
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("BEST_INPUT_METHOD_SERVICE_PORT", "8765")),
    )
    args = parser.parse_args()
    run_http_service(host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
