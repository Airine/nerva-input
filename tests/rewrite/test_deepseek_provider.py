from best_input_method.rewrite.deepseek import DeepSeekRewriteProvider


def test_deepseek_rewrite_provider_returns_rewrites():
    class FakeClient:
        is_configured = True

        def chat_json(self, system_prompt: str, user_prompt: str) -> dict:
            assert "json" in system_prompt.lower()
            assert "code review" in user_prompt
            return {
                "rewrites": [
                    "我在写 code review，感觉这个实现有点奇怪。",
                    "我在做 code review，感觉这个实现不太合理。",
                ]
            }

    provider = DeepSeekRewriteProvider(FakeClient())

    rewrites = provider("我在写 code review，感觉这个实现有点 weird")

    assert rewrites[0] == "我在写 code review，感觉这个实现有点奇怪。"


def test_deepseek_rewrite_provider_disabled_without_key():
    class FakeClient:
        is_configured = False

    provider = DeepSeekRewriteProvider(FakeClient())

    assert provider("hello") == []


def test_deepseek_rewrite_provider_filters_full_english_translation_for_chinese_text():
    class FakeClient:
        is_configured = True

        def chat_json(self, system_prompt: str, user_prompt: str) -> dict:
            assert "Do not translate the whole text into another language" in system_prompt
            assert "Preserve the original language mix" in system_prompt
            return {
                "rewrites": [
                    "Both rerank and rewrite are automatically triggered by default.",
                    "rerank 和 rewrite 默认自动触发。",
                ]
            }

    provider = DeepSeekRewriteProvider(FakeClient())

    rewrites = provider("rerank 和 rewrite 都默认自动触发")

    assert rewrites == ["rerank 和 rewrite 默认自动触发。"]


def test_deepseek_rewrite_provider_filters_rewrites_that_drop_core_condition():
    class FakeClient:
        is_configured = True

        def chat_json(self, system_prompt: str, user_prompt: str) -> dict:
            assert "Do not omit conditions" in system_prompt
            return {
                "rewrites": [
                    "接下来做性能优化。为什么打字或删除的时候会卡顿？",
                    "接下来做性能优化。为什么句子一长，打字或删除的时候就会卡顿？",
                ]
            }

    provider = DeepSeekRewriteProvider(FakeClient())

    rewrites = provider("接下来做性能优化 为什么 句子一长，打字的时候或者删除的时候就会卡顿")

    assert rewrites == ["接下来做性能优化。为什么句子一长，打字或删除的时候就会卡顿？"]
