import json
from pathlib import Path

from pydantic import BaseModel


class CompositionCase(BaseModel):
    raw: str
    expected: str
    notes: str = ""


def load_composition_cases(path: Path) -> list[CompositionCase]:
    cases: list[CompositionCase] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            cases.append(CompositionCase.model_validate(json.loads(line)))
    return cases
