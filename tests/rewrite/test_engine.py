from best_input_method.rewrite import RewriteEngine


def test_rewrite_engine_returns_candidates_from_provider():
    engine = RewriteEngine(provider=lambda text: [text.replace("weird", "奇怪")])

    candidates = engine.rewrite("我在写 code review，感觉这个实现有点 weird")

    assert candidates[0].text == "我在写 code review，感觉这个实现有点 奇怪"
    assert candidates[0].source == "rewrite"
