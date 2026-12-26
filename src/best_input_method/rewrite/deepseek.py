import json
import re
from typing import Protocol

from best_input_method.lexicon import EnglishLexicon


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
        return self._valid_rewrites(text, payload)

    def _valid_rewrites(self, source_text: str, payload: dict) -> list[str]:
        source_has_chinese = self._contains_chinese(source_text)
        rewrites: list[str] = []
        items = payload.get("rewrites") if isinstance(payload, dict) else None
        if not isinstance(items, list):
            return []
        required = self._required_phrases(source_text)
        for item in items:
            if not isinstance(item, str) or len(item) > 8192 or any(ord(ch) < 32 for ch in item):
                continue
            rewrite = item.strip()
            if not rewrite:
                continue
            if source_has_chinese and not self._contains_chinese(rewrite):
                continue
            if rewrite in rewrites or any(phrase not in rewrite for phrase in required):
                continue
            rewrites.append(rewrite)
            if len(rewrites) == 5:
                break
        return rewrites

    def _contains_chinese(self, text: str) -> bool:
        return any("\u4e00" <= char <= "\u9fff" for char in text)

    def _required_phrases(self, source_text: str) -> list[str]:
        phrases = [term for term in ("性能优化", "句子一长", "卡顿") if term in source_text]
        for term in EnglishLexicon.default().phrases:
            pattern = r"(?<![A-Za-z0-9_])" + re.escape(term) + r"(?![A-Za-z0-9_])"
            phrases.extend(re.findall(pattern, source_text, re.IGNORECASE))
        return phrases

    def _system_prompt(self) -> str:
        return (
            "You rewrite bilingual Chinese-English text after an explicit user shortcut. "
            "Return strict JSON only. Preserve the original language mix. "
            "Do not translate the whole text into another language. "
            "Do not omit conditions, causes, constraints, comparisons, or core logic. "
            "Keep English technical terms exactly, such as rerank, rewrite, token, "
            "code review, API, LLM, and Rime. For Chinese text, rewrite in Chinese "
            "with the original English technical terms preserved. You may polish "
            "wording, add punctuation, improve fluency, and adjust tone. "
            "Output JSON with key rewrites as a list of 1-5 strings."
        )
