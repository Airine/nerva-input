import argparse
import os
import sys
from pathlib import Path

from best_input_method.baseline import RimeUnavailable, create_baseline_runtime
from best_input_method.config import config_path, env_path, init_app_home, load_app_environment
from best_input_method.eval import evaluate_cases, format_evaluation_result
from best_input_method.lexicon import EnglishLexicon
from best_input_method.llm import cli as local_cli


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="best-input-method")
    subparsers = parser.add_subparsers(dest="command")
    local_cli.add_parser(subparsers)
    eval_parser = subparsers.add_parser("eval", help="Evaluate composition fixtures")
    eval_parser.add_argument("fixture", type=Path)
    serve_parser = subparsers.add_parser("serve", help="Run the engine service")
    serve_parser.add_argument("--host")
    serve_parser.add_argument("--port", type=int)
    serve_parser.add_argument("--dry-run", action="store_true")
    config_parser = subparsers.add_parser("config", help="Manage ~/.bim config")
    config_subparsers = config_parser.add_subparsers(dest="config_command")
    init_parser = config_subparsers.add_parser("init", help="Create ~/.bim config files")
    init_parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)

    if args.command == "config":
        if args.config_command == "init":
            config, env = init_app_home(overwrite=args.force)
            print(f"Config: {config}")
            print(f"Env: {env}")
            return 0

        print(f"Config: {config_path()}")
        print(f"Env: {env_path()}")
        return 0

    load_app_environment()
    if args.command == "local-model":
        return local_cli.run(args)
    if args.command == "eval":
        runtime = create_baseline_runtime()
        result = evaluate_cases(args.fixture, runtime.adapter, EnglishLexicon.default())
        print(runtime.status)
        print(format_evaluation_result(result))
        return 0 if result.total and result.top1_correct == result.total else 1

    if args.command == "serve":
        host = args.host or os.environ.get("BEST_INPUT_METHOD_SERVICE_HOST", "127.0.0.1")
        from best_input_method.service.server import make_http_server, validate_address

        port = args.port if args.port is not None else int(
            os.environ.get("BEST_INPUT_METHOD_SERVICE_PORT", "8765")
        )
        validate_address(host, port)
        if args.dry_run:
            print(f"BestInput engine service configured for {host}:{port} (dry run)")
            return 0

        with make_http_server(host, port) as httpd:
            print(f"BestInput engine service listening on {host}:{httpd.server_port}", flush=True)
            httpd.serve_forever()
        return 0

    from best_input_method.tui import BestInputApp

    BestInputApp().run()
    return 0


def main(argv: list[str] | None = None) -> int:
    try:
        return run(argv)
    except KeyboardInterrupt:
        return 130
    except RimeUnavailable as error:
        print(f"bim: {error}", file=sys.stderr)
    except OSError as error:
        print(f"bim: {error.strerror or 'I/O error'}. Check paths, permissions and service port.", file=sys.stderr)
    except (ValueError, IndexError):
        # Configuration and model validation errors may include credentials.
        print("bim: invalid input or settings. Check the fixture, 'bim config', baseline, "
              "service host (127.0.0.1) and port (1-65535).", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
