import json
import os
from typing import Any

import httpx
from pydantic import BaseModel


class DeepSeekSettings(BaseModel):
    api_key: str | None = None
    base_url: str = "https://api.deepseek.com"
    model: str = "deepseek-v4-flash"
    timeout_seconds: float = 10.0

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

        client = self._http_client or httpx.Client(timeout=self.settings.timeout_seconds)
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
        content = response.json()["choices"][0]["message"]["content"]
        return json.loads(content)
