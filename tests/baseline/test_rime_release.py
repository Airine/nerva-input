from pathlib import Path

import pytest

from best_input_method.baseline import RimeBaselineAdapter, RimeUnavailable, create_baseline_runtime


@pytest.mark.parametrize("malformed", ["", "bridge crashed", "[]", "null", "{}", '{"candidates":"a"}', '{"candidates":[null]}'])
def test_malformed_output_never_becomes_a_candidate(malformed):
    with pytest.raises(RimeUnavailable):
        RimeBaselineAdapter()._parse_candidates(malformed)


def test_builtin_bridge_receives_text_on_stdin_and_no_model_credentials(tmp_path, monkeypatch):
    bridge = tmp_path / "best-input-rime-bridge"
    bridge.write_text(
        "#!/usr/bin/env python\n"
        "import os, sys, json\n"
        "assert sys.argv[1:] == ['--stdin']\n"
        "assert 'DEEPSEEK_API_KEY' not in os.environ\n"
        "assert 'BEST_INPUT_ENGINE_TOKEN' not in os.environ\n"
        "assert sys.stdin.read() == 'nihao'\n"
        "print(json.dumps({'candidates': ['你好', '你好', '']}))\n",
        encoding="utf-8",
    )
    bridge.chmod(0o700)
    monkeypatch.setenv("DEEPSEEK_API_KEY", "test-only")
    monkeypatch.setenv("BEST_INPUT_ENGINE_TOKEN", "test-only")
    result = RimeBaselineAdapter(command=str(bridge), timeout_seconds=10).decode_pinyin("nihao")
    assert [candidate.text for candidate in result.candidates] == ["你好"]


def test_bridge_timeout_is_redacted(tmp_path: Path):
    bridge = tmp_path / "fake-bridge"
    bridge.write_text("#!/usr/bin/env python\nimport time\ntime.sleep(3)\n")
    bridge.chmod(0o700)
    adapter = RimeBaselineAdapter(command=str(bridge), timeout_seconds=0.05)
    with pytest.raises(RimeUnavailable) as error:
        adapter.decode_pinyin("private-test-input")
    assert "private-test-input" not in str(error.value)


def test_unknown_baseline_is_not_silently_accepted(monkeypatch):
    monkeypatch.setenv("BEST_INPUT_METHOD_BASELINE", "rime-typo")
    with pytest.raises(ValueError):
        create_baseline_runtime()
