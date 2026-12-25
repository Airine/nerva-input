from best_input_method.baseline import MockBaselineAdapter


def test_mock_baseline_decodes_known_pinyin():
    adapter = MockBaselineAdapter()

    result = adapter.decode_pinyin("wozaixie")

    assert result.candidates[0].text == "我在写"
    assert result.latency_ms >= 0


def test_mock_baseline_decodes_basic_pinyin_candidates():
    adapter = MockBaselineAdapter()

    assert adapter.decode_pinyin("nihao").candidates[0].text == "你好"
    assert adapter.decode_pinyin("nihaoa").candidates[0].text == "你好啊"
    assert adapter.decode_pinyin("buxiang").candidates[0].text == "不想"
    assert adapter.decode_pinyin("bu xiang").candidates[0].text == "不想"


def test_mock_baseline_decodes_demo_pinyin_segments():
    adapter = MockBaselineAdapter()

    assert (
        adapter.decode_pinyin("diyibanyouxianchangshi").candidates[0].text
        == "第一版优先尝试"
    )
    assert (
        adapter.decode_pinyin("jieruchengbenyingxiang").candidates[0].text
        == "接入成本影响"
    )
    assert adapter.decode_pinyin("keyixianzuo").candidates[0].text == "可以先做"
