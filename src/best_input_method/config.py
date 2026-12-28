from __future__ import annotations

import os
import tempfile
from pathlib import Path
import tomllib


APP_HOME_ENV = "BIM_HOME"
DEFAULT_APP_HOME = Path.home() / ".bim"
CONFIG_FILE_NAME = "config.toml"
ENV_FILE_NAME = "env"


CONFIG_ENV_MAP = {
    ("ai", "mode"): "BEST_INPUT_METHOD_AI",
    ("ai", "model"): "BEST_INPUT_METHOD_LOCAL_MODEL",
    ("ai", "gguf"): "BEST_INPUT_METHOD_GGUF",
    ("ai", "server"): "BEST_INPUT_METHOD_LLAMA_SERVER",
    ("ai", "idle_seconds"): "BEST_INPUT_METHOD_IDLE_SECONDS",
    ("deepseek", "api_key"): "DEEPSEEK_API_KEY",
    ("deepseek", "base_url"): "DEEPSEEK_BASE_URL",
    ("deepseek", "model"): "DEEPSEEK_MODEL",
    ("deepseek", "timeout_seconds"): "DEEPSEEK_TIMEOUT_SECONDS",
    ("baseline", "type"): "BEST_INPUT_METHOD_BASELINE",
    ("baseline", "rime_command"): "BEST_INPUT_METHOD_RIME_COMMAND",
    ("baseline", "rime_schema"): "BEST_INPUT_METHOD_RIME_SCHEMA",
    ("baseline", "rime_shared_data_dir"): "BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR",
    ("baseline", "rime_user_data_dir"): "BEST_INPUT_METHOD_RIME_USER_DATA_DIR",
    ("tmux", "send"): "BEST_INPUT_METHOD_TMUX_SEND",
    ("tmux", "enter"): "BEST_INPUT_METHOD_TMUX_ENTER",
    ("service", "host"): "BEST_INPUT_METHOD_SERVICE_HOST",
    ("service", "port"): "BEST_INPUT_METHOD_SERVICE_PORT",
}


DEFAULT_LOCAL_MODEL = "qwen3-4b-instruct-2507"

DEFAULT_CONFIG = f"""# Best Input Method config

[ai]
mode = "local"  # local, offline, or deepseek (explicitly sends composition to the cloud)
model = "{DEFAULT_LOCAL_MODEL}"
idle_seconds = 900
# server = "/absolute/path/to/llama-server"
# gguf = "/absolute/path/to/a/trusted.gguf"

[deepseek]
# api_key can also live in ~/.bim/env.
base_url = "https://api.deepseek.com"
model = "deepseek-v4-flash"
timeout_seconds = 10

[baseline]
type = "rime"
# type = "mock"
# rime_command = "/absolute/path/to/best-input-rime-bridge"
# rime_schema = "luna_pinyin_simp"
# rime_shared_data_dir = "/absolute/path/to/rime-data"
# rime_user_data_dir = "/absolute/path/to/user-data"

[tmux]
send = true
enter = false

[service]
host = "127.0.0.1"
port = 8765
"""


DEFAULT_ENV = """# Secrets and local overrides for Best Input Method.
# Values here are loaded before ~/.bim/config.toml and after real shell env.

# DEEPSEEK_API_KEY=
# DEEPSEEK_BASE_URL=https://api.deepseek.com
# DEEPSEEK_MODEL=deepseek-v4-flash

# BEST_INPUT_METHOD_BASELINE=rime
# BEST_INPUT_METHOD_RIME_COMMAND=/absolute/path/to/best-input-rime-bridge
# BEST_INPUT_METHOD_RIME_SCHEMA=luna_pinyin_simp
"""


def app_home() -> Path:
    return Path(os.environ.get(APP_HOME_ENV, DEFAULT_APP_HOME)).expanduser()


def config_path() -> Path:
    return app_home() / CONFIG_FILE_NAME


def env_path() -> Path:
    return app_home() / ENV_FILE_NAME


def load_app_environment() -> None:
    try:
        _load_env_file(env_path())
        _load_toml_config(config_path())
    except (tomllib.TOMLDecodeError, UnicodeError, ValueError) as error:
        raise ValueError(
            "Invalid BIM configuration. Check config.toml and env with 'bim config'."
        ) from error


def init_app_home(overwrite: bool = False) -> tuple[Path, Path]:
    home = app_home()
    if home.is_symlink():
        raise ValueError("Refusing to initialize a symlinked configuration directory.")
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    # mkdir(exist_ok=True) leaves legacy directory permissions unchanged.
    # Change the opened directory itself, never a symlink target.
    if os.name == "posix":
        directory = os.open(home, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY)
        try:
            os.fchmod(directory, 0o700)
        finally:
            os.close(directory)
    config = home / CONFIG_FILE_NAME
    env = home / ENV_FILE_NAME

    for path, template in ((config, DEFAULT_CONFIG), (env, DEFAULT_ENV)):
        if path.is_symlink():
            raise ValueError(f"Refusing to initialize a symlink: {path.name}")
        if not overwrite and path.exists():
            continue
        # mkstemp creates mode 0600 before any content is written. Replace a
        # file only with --force, never truncate a file the user just created.
        fd, name = tempfile.mkstemp(dir=home, prefix=f".{path.name}.")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                stream.write(template)
            if overwrite:
                os.replace(name, path)
            else:
                os.link(name, path)
        finally:
            Path(name).unlink(missing_ok=True)

    return config, env


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return

    for line in path.read_text(encoding="utf-8").splitlines():
        key_value = _parse_env_line(line)
        if key_value is None:
            continue
        key, value = key_value
        if key in CONFIG_ENV_MAP.values() or key.startswith("BEST_INPUT_METHOD_RIME_"):
            os.environ.setdefault(key, value)


def _parse_env_line(line: str) -> tuple[str, str] | None:
    stripped = line.strip()
    if not stripped or stripped.startswith("#") or "=" not in stripped:
        return None

    key, value = stripped.split("=", 1)
    key = key.strip()
    value = value.strip()
    if not key:
        return None

    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        value = value[1:-1]

    return key, value


def _load_toml_config(path: Path) -> None:
    if not path.exists():
        return

    payload = tomllib.loads(path.read_text(encoding="utf-8"))
    for config_key, env_key in CONFIG_ENV_MAP.items():
        value = _nested_value(payload, config_key)
        if value is None:
            continue
        if not isinstance(value, (str, int, float, bool)):
            raise ValueError("Invalid config field " + ".".join(config_key))
        os.environ.setdefault(env_key, _env_value(value))


def _nested_value(payload: dict, path: tuple[str, str]) -> object | None:
    section = payload.get(path[0])
    if not isinstance(section, dict):
        return None
    return section.get(path[1])


def _env_value(value: object) -> str:
    if isinstance(value, bool):
        return "1" if value else "0"
    return str(value)
