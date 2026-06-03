import json
from typing import Protocol


class JsonChatClient(Protocol):
    is_configured: bool

    def chat_json(self, system_prompt: str, user_prompt: str) -> dict:
        ...


class DeepSeekRewriteProvider:
    def __init__(self, client: JsonChatClient) -> None:
        self.client = client

    def __call__(self, text: str) -> list[str]:
        if not self.client.is_configured:
            return []

        payload = self.client.chat_json(
            system_prompt=self._system_prompt(),
            user_prompt=json.dumps(
                {
                    "text": text,
                    "required_json_shape": {
                        "rewrites": ["candidate rewrite"],
                    },
                },
                ensure_ascii=False,
            ),
        )
        return [str(item) for item in payload.get("rewrites", []) if str(item).strip()]

    def _system_prompt(self) -> str:
        return (
            "You rewrite bilingual Chinese-English text after an explicit user shortcut. "
            "Return strict json only. You may translate, polish, add punctuation, and "
            "adjust tone. Output JSON with key rewrites as a list of 1-5 strings."
        )
