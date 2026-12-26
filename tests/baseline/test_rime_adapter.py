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
    adapter = RimeBaselineAdapter(command=str(bridge), timeout_seconds=10)

    result = adapter.decode_pinyin("wozaixie")

    assert result.candidates[0].text == "我在写"
    assert result.candidates[0].source == "baseline"


def test_rime_adapter_decodes_space_delimited_input_per_segment(tmp_path: Path):
    calls = tmp_path / "calls.txt"
    bridge = tmp_path / "fake_rime_bridge.py"
    bridge.write_text(
        "#!/usr/bin/env python\n"
        "import json\n"
        "import pathlib\n"
        "import sys\n"
        f"calls = pathlib.Path({str(calls)!r})\n"
        "raw = sys.argv[1]\n"
        "prior = calls.read_text(encoding='utf-8') if calls.exists() else ''\n"
        "calls.write_text(prior + raw + '\\n', encoding='utf-8')\n"
        "mapping = {'nihao': '你好', 'shijie': '世界'}\n"
        "print(json.dumps({'candidates': [mapping.get(raw, raw)]}))\n",
        encoding="utf-8",
    )
    bridge.chmod(0o755)
    adapter = RimeBaselineAdapter(command=str(bridge), timeout_seconds=10)

    result = adapter.decode_pinyin("nihao shijie")

    assert calls.read_text(encoding="utf-8").splitlines() == ["nihao", "shijie"]
    assert result.candidates[0].text == "你好 世界"


def test_rime_adapter_keeps_space_delimited_input_when_one_segment_fails(tmp_path: Path):
    calls = tmp_path / "calls.txt"
    bridge = tmp_path / "fake_rime_bridge.py"
    bridge.write_text(
        "#!/usr/bin/env python\n"
        "import json\n"
        "import pathlib\n"
        "import sys\n"
        f"calls = pathlib.Path({str(calls)!r})\n"
        "raw = sys.argv[1]\n"
        "prior = calls.read_text(encoding='utf-8') if calls.exists() else ''\n"
        "calls.write_text(prior + raw + '\\n', encoding='utf-8')\n"
        "if raw == 'huichao':\n"
        "    raise SystemExit(1)\n"
        "mapping = {'wozaixie': '我在写', 'shijie': '世界'}\n"
        "print(json.dumps({'candidates': [mapping.get(raw, raw)]}))\n",
        encoding="utf-8",
    )
    bridge.chmod(0o755)
    adapter = RimeBaselineAdapter(command=str(bridge), timeout_seconds=10)

    result = adapter.decode_pinyin("wozaixie huichao shijie")

    assert calls.read_text(encoding="utf-8").splitlines() == [
        "wozaixie",
        "huichao",
        "shijie",
    ]
    assert result.candidates[0].text == "我在写 huichao 世界"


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
