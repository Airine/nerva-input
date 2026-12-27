import json
import os
from urllib.parse import urlsplit
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, Field, field_validator


class DeepSeekSettings(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True, str_strip_whitespace=True)

    api_key: str | None = Field(default=None, exclude=True, repr=False)
    base_url: str = "https://api.deepseek.com"
    model: str = "deepseek-v4-flash"
    timeout_seconds: float = Field(default=10.0, gt=0, le=120, allow_inf_nan=False)

    @field_validator("base_url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        url = urlsplit(value)
        local_http = url.scheme == "http" and url.hostname in {"127.0.0.1", "::1", "localhost"}
        if (
            not url.hostname or url.username is not None or url.password is not None
            or url.query or url.fragment or (url.scheme != "https" and not local_http)
        ):
            raise ValueError("Use an HTTPS model URL without embedded credentials or queries.")
        return value.rstrip("/")

    @classmethod
    def from_env(cls) -> "DeepSeekSettings":
        return cls(
            api_key=os.environ.get("DEEPSEEK_API_KEY"),
            base_url=os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
            model=os.environ.get("DEEPSEEK_MODEL", "deepseek-v4-flash"),
            timeout_seconds=float(os.environ.get("DEEPSEEK_TIMEOUT_SECONDS", "10")),
        )


class DeepSeekClient:
    def __init__(
        self,
        settings: DeepSeekSettings | None = None,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.settings = settings or DeepSeekSettings.from_env()
        self._http_client = http_client

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.api_key)

    def chat_json(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        if not self.settings.api_key:
            raise RuntimeError("DEEPSEEK_API_KEY is not configured.")

        if self._http_client is not None:
            return self._post(self._http_client, system_prompt, user_prompt)
        with httpx.Client(timeout=self.settings.timeout_seconds) as client:
            return self._post(client, system_prompt, user_prompt)

    def _post(self, client: httpx.Client, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        response = client.post(
            f"{self.settings.base_url.rstrip('/')}/chat/completions",
            headers={
                "Authorization": f"Bearer {self.settings.api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": self.settings.model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "thinking": {"type": "disabled"},
                "response_format": {"type": "json_object"},
                "max_tokens": 700,
                "stream": False,
            },
        )
        response.raise_for_status()
        try:
            content = response.json()["choices"][0]["message"]["content"]
            payload = json.loads(content)
            if not isinstance(payload, dict):
                raise ValueError
            return payload
        except (ValueError, TypeError, KeyError, IndexError, RecursionError):
            raise ValueError("Invalid DeepSeek JSON response.") from None
