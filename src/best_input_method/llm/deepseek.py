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


class OpenAICompatClient:
    """A fixed loopback port or explicit BYOK settings. Never infer cloud consent from a key."""

    def __init__(
        self,
        settings: DeepSeekSettings | None = None,
        http_client: httpx.Client | None = None,
        *,
        local_port: int | None = None,
        session_token: str | None = None,
    ) -> None:
        self.local = local_port is not None
        if self.local:
            if settings or type(local_port) is not int or not 1 <= local_port <= 65535:
                raise ValueError("Expected a loopback port")
            self.settings = DeepSeekSettings(
                base_url=f"http://127.0.0.1:{local_port}/v1", model="local", api_key=session_token,
            )
        else:
            self.settings = settings or DeepSeekSettings.from_env()
        self._http_client = http_client

    @property
    def is_configured(self) -> bool:
        return self.local or bool(self.settings.api_key)

    def chat_json(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        if not self.is_configured:
            raise RuntimeError("DEEPSEEK_API_KEY is not configured.")

        if self._http_client is not None:
            return self._post(self._http_client, system_prompt, user_prompt)
        with httpx.Client(timeout=self.settings.timeout_seconds, trust_env=False) as client:
            return self._post(client, system_prompt, user_prompt)

    @property
    def url(self) -> str:
        return f"{self.settings.base_url.rstrip('/')}/chat/completions"

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.settings.api_key}"} if self.settings.api_key else {}

    def body(self, system_prompt: str, user_prompt: str, *, slot: int = 0,
             schema: dict | None = None, max_tokens: int = 700, stream: bool = False) -> dict:
        payload = {
            "model": self.settings.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": max_tokens,
            "stream": stream,
        }
        if self.local:
            payload.update(cache_prompt=True, id_slot=slot, temperature=0.1,
                           chat_template_kwargs={"enable_thinking": False})
            if schema:
                payload["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {"name": ("rewrite", "rerank")[slot], "strict": True, "schema": schema},
                }
        else:
            payload["thinking"] = {"type": "disabled"}
        return payload

    def _post(self, client: httpx.Client, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        response = client.post(self.url, headers=self.headers, json=self.body(system_prompt, user_prompt))
        return self.parse(response)

    async def request(self, client: httpx.AsyncClient, body: dict) -> dict:
        # Task.cancel() unwinds httpx's async response stream, disconnecting the slot.
        if not self.is_configured:
            raise ValueError("Missing model settings")
        response = await client.post(self.url, headers=self.headers, json=body)
        return self.parse(response)

    @staticmethod
    def parse(response: httpx.Response) -> dict:
        response.raise_for_status()
        try:
            content = response.json()["choices"][0]["message"]["content"]
            payload = json.loads(content)
            if not isinstance(payload, dict):
                raise ValueError
            return payload
        except (ValueError, TypeError, KeyError, IndexError, RecursionError):
            raise ValueError("Invalid DeepSeek JSON response.") from None


# Historical import used by the TUI.
DeepSeekClient = OpenAICompatClient
