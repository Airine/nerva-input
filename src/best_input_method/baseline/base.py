from pydantic import BaseModel

from best_input_method.core.models import Candidate


class BaselineResult(BaseModel):
    raw: str
    candidates: list[Candidate]
    latency_ms: float


class BaselineAdapter:
    def decode_pinyin(self, raw: str) -> BaselineResult:
        raise NotImplementedError

    def probe_pinyin(self, raw: str, deadline: float) -> str | None:
        """Optional short lookup. Never start a subprocess for a speculative probe."""
        return None
