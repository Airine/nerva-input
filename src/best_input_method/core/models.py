from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field


class SpanKind(StrEnum):
    PINYIN = "pinyin"
    ENGLISH = "english"
    UNKNOWN = "unknown"


class Span(BaseModel):
    raw: str
    start: int
    end: int
    kind: SpanKind
    candidates: list[str] = Field(default_factory=list)
    protected: bool = False


class Candidate(BaseModel):
    text: str
    spans: list[Span] = Field(default_factory=list)
    score: float = 0.0
    score_parts: dict[str, float] = Field(default_factory=dict)
    source: Literal[
        "baseline",
        "local",
        "llm_rerank",
        "llm_generated",
        "rewrite",
    ] = "local"
