"""Keep unit tests independent of developer settings and running services."""

import os

import pytest


@pytest.fixture(autouse=True)
def isolated_settings(tmp_path, monkeypatch):
    # load_app_environment mutates os.environ. Revert keys that didn't exist at entry too.
    for name in list(os.environ):
        if name.startswith(("BEST_INPUT_METHOD_", "DEEPSEEK_")) or name in {"TMUX", "TMUX_PANE"}:
            monkeypatch.delenv(name)
    monkeypatch.setenv("BIM_HOME", str(tmp_path / ".bim"))
    try:
        yield
    finally:
        for name in list(os.environ):
            if name.startswith(("BEST_INPUT_METHOD_", "DEEPSEEK_")):
                os.environ.pop(name)
