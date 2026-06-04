from typing import Literal

from pydantic import BaseModel, Field


class DecodeContext(BaseModel):
    before: str = ""
    app_bundle_id: str | None = None


class DecodeOptions(BaseModel):
    max_candidates: int = 9
    mode: Literal["composition"] = "composition"


class DecodeRequest(BaseModel):
    raw: str
    context: DecodeContext = Field(default_factory=DecodeContext)
    options: DecodeOptions = Field(default_factory=DecodeOptions)


class DecodeResponse(BaseModel):
    candidates: list[dict]
    latency_ms: float
    status: str = "ok"
