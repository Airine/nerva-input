from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class DecodeContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    before: str = Field(default="", max_length=4096)
    app_bundle_id: str | None = Field(default=None, max_length=256)


class DecodeOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    max_candidates: int = Field(default=9, ge=1, le=9)
    mode: Literal["composition"] = "composition"


class DecodeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    raw: str = Field(max_length=2048)
    context: DecodeContext = Field(default_factory=DecodeContext)
    options: DecodeOptions = Field(default_factory=DecodeOptions)


class DecodeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidates: list[dict]
    latency_ms: float
    status: str = "ok"


class EnhancementRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    raw: str = Field(default="", max_length=2048)
    text: str = Field(default="", max_length=8192)
    candidates: list[str] = Field(default_factory=list, max_length=9)
    protected_english_spans: list[str] = Field(default_factory=list, max_length=256)
