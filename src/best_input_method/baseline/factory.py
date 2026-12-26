import os
import subprocess
from dataclasses import dataclass

from best_input_method.baseline.base import BaselineAdapter
from best_input_method.baseline.mock import MockBaselineAdapter
from best_input_method.baseline.rime import RimeBaselineAdapter, RimeUnavailable


@dataclass(frozen=True)
class BaselineRuntime:
    adapter: BaselineAdapter
    name: str
    status: str


def create_baseline_runtime() -> BaselineRuntime:
    requested = os.environ.get("BEST_INPUT_METHOD_BASELINE", "mock").lower()
    if requested not in {"rime", "mock"}:
        raise ValueError("Choose a baseline of rime or mock.")
    if requested == "rime":
        command = os.environ.get("BEST_INPUT_METHOD_RIME_COMMAND")
        adapter = RimeBaselineAdapter(command=command)
        try:
            adapter.timeout_seconds = 45.0  # First launch may compile the schema.
            if not adapter.decode_pinyin("wo").candidates:
                raise RimeUnavailable("Rime returned no candidates during startup.")
            adapter.timeout_seconds = 2.0
        except (RimeUnavailable, OSError, subprocess.SubprocessError):
            if os.environ.get("BEST_INPUT_METHOD_REQUIRE_RIME") == "1":
                raise RimeUnavailable("Rime could not load its bundled schema.") from None
            return BaselineRuntime(
                adapter=MockBaselineAdapter(),
                name="mock",
                status="Rime baseline unavailable; using mock baseline.",
            )
        return BaselineRuntime(
            adapter=adapter,
            name="rime",
            status="Rime baseline connected.",
        )

    return BaselineRuntime(
        adapter=MockBaselineAdapter(),
        name="mock",
        status="Mock baseline active.",
    )
