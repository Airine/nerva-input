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
    args = parser.parse_args(argv)

    if args.command == "eval":
        runtime = create_baseline_runtime()
        result = evaluate_cases(args.fixture, runtime.adapter, EnglishLexicon.default())
        print(runtime.status)
        print(format_evaluation_result(result))
        return 0

    BestInputApp().run()
    return 0


def main() -> None:
    raise SystemExit(run())


if __name__ == "__main__":
    main()
