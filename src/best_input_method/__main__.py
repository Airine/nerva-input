import argparse
from pathlib import Path

from best_input_method.baseline import create_baseline_runtime
from best_input_method.eval import evaluate_cases, format_evaluation_result
from best_input_method.lexicon import EnglishLexicon
from best_input_method.tui import BestInputApp


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="best-input-method")
    subparsers = parser.add_subparsers(dest="command")
    eval_parser = subparsers.add_parser("eval", help="Evaluate composition fixtures")
    eval_parser.add_argument("fixture", type=Path)
    serve_parser = subparsers.add_parser("serve", help="Run the engine service")
    serve_parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    if args.command == "eval":
        runtime = create_baseline_runtime()
        result = evaluate_cases(args.fixture, runtime.adapter, EnglishLexicon.default())
        print(runtime.status)
        print(format_evaluation_result(result))
        return 0

    if args.command == "serve":
        host = "127.0.0.1"
        port = 8765
        print(f"BestInput engine service listening on {host}:{port}")
        if args.dry_run:
            return 0

        from best_input_method.service.server import run_http_service

        run_http_service(host=host, port=port)
        return 0

    BestInputApp().run()
    return 0


def main(argv: list[str] | None = None) -> int:
    return run(argv)


if __name__ == "__main__":
    raise SystemExit(main())
