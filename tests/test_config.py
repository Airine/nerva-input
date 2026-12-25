import os
import tomllib
from pathlib import Path

from best_input_method.config import (
    DEFAULT_CONFIG,
    config_path,
    env_path,
    init_app_home,
    load_app_environment,
)


def test_load_app_environment_reads_bim_env_and_config(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("BIM_HOME", str(tmp_path / ".bim"))
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_MODEL", raising=False)
    monkeypatch.delenv("BEST_INPUT_METHOD_TMUX_ENTER", raising=False)

    home = tmp_path / ".bim"
    home.mkdir()
    (home / "env").write_text('DEEPSEEK_API_KEY="test-key"\n', encoding="utf-8")
    (home / "config.toml").write_text(
        """
        [deepseek]
        model = "deepseek-v4-flash"

        [tmux]
        enter = true
        """,
        encoding="utf-8",
    )

    load_app_environment()

    assert config_path() == home / "config.toml"
    assert env_path() == home / "env"
    assert os.environ["DEEPSEEK_API_KEY"] == "test-key"
    assert os.environ["DEEPSEEK_MODEL"] == "deepseek-v4-flash"
    assert os.environ["BEST_INPUT_METHOD_TMUX_ENTER"] == "1"


def test_load_app_environment_does_not_override_real_environment(
    tmp_path: Path,
    monkeypatch,
):
    monkeypatch.setenv("BIM_HOME", str(tmp_path / ".bim"))
    monkeypatch.setenv("DEEPSEEK_API_KEY", "shell-key")

    home = tmp_path / ".bim"
    home.mkdir()
    (home / "env").write_text("DEEPSEEK_API_KEY=file-key\n", encoding="utf-8")

    load_app_environment()

    assert os.environ["DEEPSEEK_API_KEY"] == "shell-key"


def test_init_app_home_creates_config_and_private_env(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("BIM_HOME", str(tmp_path / ".bim"))

    config, env = init_app_home()

    assert config.exists()
    assert env.exists()
    assert "[deepseek]" in config.read_text(encoding="utf-8")
    assert "DEEPSEEK_API_KEY" in env.read_text(encoding="utf-8")
    assert env.stat().st_mode & 0o777 == 0o600


def test_default_config_prefers_rime_and_deepseek_v4_flash():
    payload = tomllib.loads(DEFAULT_CONFIG)

    assert payload["deepseek"]["model"] == "deepseek-v4-flash"
    assert payload["baseline"]["type"] == "rime"
