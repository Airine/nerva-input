from pathlib import Path

import pytest

from best_input_method.baseline.factory import create_baseline_runtime
from best_input_method.baseline import MockBaselineAdapter
from best_input_method.baseline.rime import RimeBaselineAdapter, RimeUnavailable


def test_rime_adapter_reads_json_from_bridge(tmp_path: Path):
    bridge = tmp_path / "fake_rime_bridge.py"
    bridge.write_text(
        "#!/usr/bin/env python\n"
        "import json\n"
        "print(json.dumps({'candidates': ['我在写', '我在些']}))\n",
        encoding="utf-8",
    )
    bridge.chmod(0o755)
    adapter = RimeBaselineAdapter(command=str(bridge), timeout_seconds=10)

    result = adapter.decode_pinyin("wozaixie")

    assert result.candidates[0].text == "我在写"
    assert result.candidates[0].source == "baseline"


def test_rime_adapter_reports_unavailable_for_missing_bridge():
    adapter = RimeBaselineAdapter(command="/no/such/rime-bridge")

    with pytest.raises(RimeUnavailable):
        adapter.decode_pinyin("wozaixie")


def test_baseline_factory_defaults_to_rime_and_fails_fast_when_unavailable(monkeypatch):
    monkeypatch.delenv("BEST_INPUT_METHOD_BASELINE", raising=False)
    monkeypatch.setenv("BEST_INPUT_METHOD_RIME_COMMAND", "/no/such/rime-bridge")

    with pytest.raises(RimeUnavailable, match="Rime baseline unavailable"):
        create_baseline_runtime()


def test_baseline_factory_uses_mock_only_when_explicitly_requested(monkeypatch):
    monkeypatch.setenv("BEST_INPUT_METHOD_BASELINE", "mock")

    runtime = create_baseline_runtime()

    assert runtime.name == "mock"
    assert isinstance(runtime.adapter, MockBaselineAdapter)


def test_dead_stream_bridge_restarts_before_first_request_after_exit(monkeypatch, tmp_path):
    bridge = tmp_path / "best-input-rime-bridge"
    bridge.write_text("""#!/bin/sh
read -r line
echo '{"candidates":["我"]}'
""")
    bridge.chmod(0o700)
    monkeypatch.setenv("BEST_INPUT_METHOD_RIME_STREAM", "1")
    adapter = RimeBaselineAdapter(str(bridge))
    try:
        assert adapter.decode_pinyin("wo").candidates[0].text == "我"
        previous = adapter._child
        previous.wait(timeout=3)
        assert adapter.decode_pinyin("wo").candidates[0].text == "我"
        assert adapter._child is not previous and previous.stdout.closed
    finally:
        adapter.close()
