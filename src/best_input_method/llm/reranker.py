import json
from time import perf_counter

from pydantic import BaseModel

from best_input_method.core.models import Candidate, Span
from best_input_method.engine.validation import violates_protected_spans
from best_input_method.llm.deepseek import DeepSeekClient


class RerankResult(BaseModel):
    candidates: list[Candidate]
    status: str
    latency_ms: float = 0.0


def apply_llm_rerank_payload(
    local_candidates: list[Candidate],
    protected_spans: list[Span],
    payload: dict,
) -> list[Candidate]:
    by_text = {candidate.text: candidate for candidate in local_candidates}
    output: list[Candidate] = []

    for text in payload.get("ranked", []):
        candidate = by_text.get(text, Candidate(text=text, source="llm_generated"))
        if not violates_protected_spans(candidate, protected_spans):
            output.append(candidate.model_copy(update={"source": "llm_rerank"}))

    for text in payload.get("generated", []):
        candidate = Candidate(text=text, source="llm_generated")
        if not violates_protected_spans(candidate, protected_spans):
            output.append(candidate)

    seen: set[str] = {candidate.text for candidate in output}
    for candidate in local_candidates:
        if candidate.text not in seen:
            output.append(candidate)
            seen.add(candidate.text)

    return output


class DeepSeekReranker:
    def __init__(self, client: DeepSeekClient) -> None:
        self.client = client

    def rerank(
        self,
        raw: str,
        local_candidates: list[Candidate],
        protected_spans: list[Span],
        context: str = "",
    ) -> RerankResult:
        if not self.client.is_configured:
            return RerankResult(
                candidates=local_candidates,
                status="DeepSeek disabled: DEEPSEEK_API_KEY is not configured.",
            )

        start = perf_counter()
        payload = self.client.chat_json(
            system_prompt=self._system_prompt(),
            user_prompt=json.dumps(
                {
                    "raw": raw,
                    "context": context,
                    "candidates": [candidate.text for candidate in local_candidates],
                    "protected_english_spans": [span.raw for span in protected_spans if span.protected],
                    "required_json_shape": {
                        "ranked": ["candidate text"],
                        "generated": ["candidate text"],
                        "notes": "short reason",
                    },
                },
                ensure_ascii=False,
            ),
        )
        return RerankResult(
            candidates=apply_llm_rerank_payload(local_candidates, protected_spans, payload),
            status="DeepSeek rerank applied.",
            latency_ms=(perf_counter() - start) * 1000,
        )

    def _system_prompt(self) -> str:
        return (
            "You are a bilingual input-method reranker. Return strict json only. "
            "Composition Mode is input recovery, not translation. Preserve protected "
            "English spans exactly, except safe typo correction or spacing repair. "
            "Output JSON with keys ranked, generated, and notes."
        )
