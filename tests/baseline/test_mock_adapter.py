from best_input_method.baseline import MockBaselineAdapter


def test_mock_baseline_decodes_known_pinyin():
    adapter = MockBaselineAdapter()

    result = adapter.decode_pinyin("wozaixie")

    assert result.candidates[0].text == "我在写"
    assert result.latency_ms >= 0
