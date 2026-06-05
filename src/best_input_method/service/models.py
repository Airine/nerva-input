from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class DecodeContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    before: str = ""
    app_bundle_id: str | None = None


class DecodeOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    max_candidates: int = Field(default=9, ge=1, le=9)
    mode: Literal["composition"] = "composition"


class DecodeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    raw: str
    context: DecodeContext = Field(default_factory=DecodeContext)
    options: DecodeOptions = Field(default_factory=DecodeOptions)


class DecodeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidates: list[dict]
    latency_ms: float
    status: str = "ok"


class RewriteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str


class RewriteResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidates: list[dict]
    latency_ms: float
    status: str = "ok"
