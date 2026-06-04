import json
from time import perf_counter

from pydantic import ValidationError

from best_input_method.baseline import BaselineAdapter, MockBaselineAdapter
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.service.models import DecodeRequest, DecodeResponse


class EngineService:
    def __init__(
        self,
        baseline: BaselineAdapter,
        lexicon: EnglishLexicon,
        baseline_name: str = "mock",
    ) -> None:
        self.baseline_name = baseline_name
        self.engine = CompositionEngine(baseline, lexicon)

    @classmethod
    def for_test(
        cls,
        baseline: BaselineAdapter | None = None,
        lexicon: EnglishLexicon | None = None,
    ) -> "EngineService":
        return cls(
            baseline=baseline or MockBaselineAdapter(),
            lexicon=lexicon or EnglishLexicon.default(),
            baseline_name="mock",
        )

    def handle(self, method: str, path: str, body: bytes) -> tuple[int, dict]:
        if method == "GET" and path == "/health":
            return 200, {"status": "ok", "baseline": self.baseline_name}

        if method == "POST" and path == "/decode":
            return self._handle_decode(body)

        return 404, {"status": "not_found"}

    def _handle_decode(self, body: bytes) -> tuple[int, dict]:
        try:
            request = DecodeRequest.model_validate_json(body)
        except ValidationError:
            return 400, {"status": "bad_request"}

        start = perf_counter()
        try:
            candidates = self.engine.decode(request.raw)
            candidate_payloads = [
                candidate.model_dump(mode="json")
                for candidate in candidates[: request.options.max_candidates]
            ]
        except Exception:
            latency_ms = (perf_counter() - start) * 1000
            response = DecodeResponse(
                candidates=[],
                latency_ms=latency_ms,
                status="error",
            )
            return 500, response.model_dump(mode="json")

        latency_ms = (perf_counter() - start) * 1000
        response = DecodeResponse(
            candidates=candidate_payloads,
            latency_ms=latency_ms,
            status="ok",
        )

        return 200, response.model_dump(mode="json")


def encode_json(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")
