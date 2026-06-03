from pathlib import Path

import pytest

from best_input_method.baseline.factory import create_baseline_runtime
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
    adapter = RimeBaselineAdapter(command=str(bridge))

    result = adapter.decode_pinyin("wozaixie")

    assert result.candidates[0].text == "我在写"
    assert result.candidates[0].source == "baseline"


def test_rime_adapter_reports_unavailable_for_missing_bridge():
    adapter = RimeBaselineAdapter(command="/no/such/rime-bridge")

    with pytest.raises(RimeUnavailable):
        adapter.decode_pinyin("wozaixie")


def test_baseline_factory_falls_back_to_mock_when_rime_not_configured(monkeypatch):
    monkeypatch.setenv("BEST_INPUT_METHOD_BASELINE", "rime")
    monkeypatch.delenv("BEST_INPUT_METHOD_RIME_COMMAND", raising=False)

    runtime = create_baseline_runtime()

    assert runtime.name == "mock"
    assert "Rime" in runtime.status
