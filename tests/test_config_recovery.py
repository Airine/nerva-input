import os
from pathlib import Path

import pytest

from best_input_method.__main__ import main
from best_input_method.config import init_app_home, load_app_environment


def test_init_is_private_idempotent_and_can_repair_invalid_toml(capsys):
    config, env = init_app_home()
    assert config.stat().st_mode & 0o777 == 0o600
    assert env.stat().st_mode & 0o777 == 0o600
    assert config.parent.stat().st_mode & 0o777 == 0o700
    config.write_text("[deepseek\nprivate-test-canary", encoding="utf-8")
    env.write_text("DEEPSEEK_API_KEY=private-test-canary\n", encoding="utf-8")
    assert main(["config", "init"]) == 0
    assert main(["serve", "--dry-run"]) == 2
    assert "private-test-canary" in env.read_text()
    out, err = capsys.readouterr()
    assert "private-test-canary" not in out + err
    assert "Traceback" not in err
    assert main(["config", "init", "--force"]) == 0
    assert main(["serve", "--dry-run"]) == 0


def test_env_only_sets_application_settings(monkeypatch):
    _, env = init_app_home()
    monkeypatch.delenv("BIM_TEST_UNRELATED", raising=False)
    env.write_text("BIM_TEST_UNRELATED=unexpected\nBEST_INPUT_METHOD_BASELINE=mock\n")
    load_app_environment()
    assert "BIM_TEST_UNRELATED" not in os.environ
    assert os.environ["BEST_INPUT_METHOD_BASELINE"] == "mock"


def test_init_will_not_write_through_symlink(tmp_path: Path):
    _, env = init_app_home()
    original = tmp_path / "unrelated"
    original.write_text("unchanged")
    env.unlink()
    env.symlink_to(original)
    with pytest.raises(ValueError):
        init_app_home(overwrite=True)
    assert original.read_text() == "unchanged"


@pytest.mark.parametrize("option", [["--port", "-1"], ["--port", "65536"], ["--host", "0.0.0.0"]])
def test_bad_serve_config_fails_before_binding(option, capsys):
    assert main(["serve", "--dry-run", *option]) == 2
    output = capsys.readouterr()
    assert "listening" not in output.out
    assert "127.0.0.1" in output.err
