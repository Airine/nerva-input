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
    requested = os.environ.get("BEST_INPUT_METHOD_BASELINE", "rime").lower()
    if requested == "rime":
        command = os.environ.get("BEST_INPUT_METHOD_RIME_COMMAND")
        adapter = RimeBaselineAdapter(command=command)
        try:
            adapter.decode_pinyin("wo")
        except (RimeUnavailable, OSError, subprocess.SubprocessError):
            raise RimeUnavailable(
                "Rime baseline unavailable. Configure BEST_INPUT_METHOD_RIME_COMMAND "
                "or set BEST_INPUT_METHOD_BASELINE=mock explicitly for tests."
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
