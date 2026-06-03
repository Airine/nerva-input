import argparse
from pathlib import Path

from best_input_method.baseline import MockBaselineAdapter
from best_input_method.eval import evaluate_cases, format_evaluation_result
from best_input_method.lexicon import EnglishLexicon
from best_input_method.tui import BestInputApp


def main() -> None:
    parser = argparse.ArgumentParser(prog="best-input-method")
    subparsers = parser.add_subparsers(dest="command")
    eval_parser = subparsers.add_parser("eval", help="Evaluate composition fixtures")
    eval_parser.add_argument("fixture", type=Path)
    args = parser.parse_args()

    if args.command == "eval":
        result = evaluate_cases(args.fixture, MockBaselineAdapter(), EnglishLexicon.default())
        print(format_evaluation_result(result))
        return

    BestInputApp().run()


if __name__ == "__main__":
    main()
