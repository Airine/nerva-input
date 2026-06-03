from best_input_method.baseline import BaselineAdapter
from best_input_method.core.models import Candidate
from best_input_method.lexicon import EnglishLexicon


class CompositionEngine:
    def __init__(self, baseline: BaselineAdapter, lexicon: EnglishLexicon) -> None:
        self.baseline = baseline
        self.lexicon = lexicon

    def decode(self, raw: str) -> list[Candidate]:
        compact_raw = raw.replace(" ", "")
        english_matches = self.lexicon.find_matches(raw)
        if not english_matches:
            return self.baseline.decode_pinyin(compact_raw).candidates

        match = english_matches[0]
        pinyin_raw = compact_raw[: match.start]
        baseline_candidate = self.baseline.decode_pinyin(pinyin_raw).candidates[0]
        score_parts = {
            "baseline": baseline_candidate.score,
            "english_lexicon": 8.0,
            "protected_span": 5.0,
        }
        return [
            Candidate(
                text=f"{baseline_candidate.text} {match.raw}".strip(),
                spans=baseline_candidate.spans + [match],
                score=sum(score_parts.values()),
                score_parts=score_parts,
                source="local",
            )
        ]
