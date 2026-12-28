import argparse
import asyncio
import json
import os
from pathlib import Path
import signal
import sys
from urllib.parse import urlsplit
from urllib.request import getproxies

import httpx

from best_input_method.llm.models import DEFAULT_MODEL, MODELS, download, executable, model_dir
from best_input_method.llm.runtime import LocalServer, healthy


def add_parser(subparsers) -> None:
    parser = subparsers.add_parser("local-model", help="Manage optional native GGUF models")
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("status", help="Verify downloaded models without networking")
    for name in ("download", "start", "benchmark"):
        action = actions.add_parser(name)
        action.add_argument("--model", choices=list(MODELS))
        if name == "benchmark":
            action.add_argument("--cases", type=Path, default=Path("fixtures/local_ai.jsonl"))
    actions.add_parser("health").add_argument("--port", required=True, type=int)


def download_client() -> httpx.Client:
    # Only HTTPS is needed. Avoid initializing an unrelated macOS SOCKS proxy
    # (and loading socksio) when an HTTPS proxy is already available.
    proxies = getproxies()
    proxy = proxies.get("https") or proxies.get("all")
    return httpx.Client(timeout=60, proxy=proxy, trust_env=False)


def run(args: argparse.Namespace) -> int:
    try:
        if args.action == "status":
            print(json.dumps({
                "mode": os.environ.get("BEST_INPUT_METHOD_AI", "local"),
                "model": os.environ.get("BEST_INPUT_METHOD_LOCAL_MODEL", DEFAULT_MODEL),
                "server": str(executable() or ""),
                "custom_gguf": os.environ.get("BEST_INPUT_METHOD_GGUF"),
                "directory": str(model_dir()),
                "models": {key: {
                    "bytes": model.size,
                    "verified": model.verified(model_dir() / model.filename),
                    "partial": (model_dir() / (model.filename + ".part")).exists(),
                } for key, model in MODELS.items()},
            }, indent=2))
            return 0
        if args.action == "download":
            name = args.model or os.environ.get("BEST_INPUT_METHOD_LOCAL_MODEL", DEFAULT_MODEL)
            if name not in MODELS:
                raise ValueError
            with download_client() as http:
                print(download(MODELS[name], model_dir(), http))
            return 0
        return asyncio.run(_live(args))
    except ImportError:
        print("Missing proxy support. Install httpx[socks] to use a SOCKS download proxy.", file=sys.stderr)
        return 2
    except (ValueError, RuntimeError, OSError, httpx.HTTPError):
        print("Local model operation failed. Check paths, free space, download integrity and llama-server.",
              file=sys.stderr)
        return 2


async def _live(args: argparse.Namespace) -> int:
    async with httpx.AsyncClient(trust_env=False) as http:
        if args.action == "health":
            ok = await healthy(http, args.port)
            print("ready" if ok else "unavailable")
            return 0 if ok else 1
        server = LocalServer.discover(args.model)
        if server is None:
            print("Missing llama-server or GGUF. Run bim local-model status.", file=sys.stderr)
            return 2
        current = asyncio.current_task()
        loop = asyncio.get_running_loop()
        loop.add_signal_handler(signal.SIGTERM, current.cancel)
        try:
            async with server.running(http) as (client, process):
                if args.action == "benchmark":
                    from best_input_method.eval.local_ai import benchmark
                    return await benchmark(http, client, args.cases, process.pid)
                print(f"Ready at 127.0.0.1:{urlsplit(client.url).port} (Ctrl-C to stop)", flush=True)
                while process.poll() is None:
                    await asyncio.sleep(1)
                return process.returncode
        except asyncio.CancelledError:
            return 130
        finally:
            loop.remove_signal_handler(signal.SIGTERM)
