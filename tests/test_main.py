from pathlib import Path

from best_input_method.__main__ import run


def test_eval_command_reports_selected_baseline(
    tmp_path: Path,
    monkeypatch,
    capsys,
):
    fixture = tmp_path / "cases.jsonl"
    fixture.write_text(
        '{"raw":"wozaixie","expected":"我在写"}\n',
        encoding="utf-8",
    )
    monkeypatch.setenv("BEST_INPUT_METHOD_BASELINE", "rime")
    monkeypatch.setenv("BIM_HOME", str(tmp_path / ".bim"))
    monkeypatch.delenv("BEST_INPUT_METHOD_RIME_COMMAND", raising=False)

    exit_code = run(["eval", str(fixture)])

    output = capsys.readouterr().out
    assert exit_code == 0
    assert "Rime baseline unavailable; using mock baseline." in output
    assert "accuracy=100.0%" in output


def test_serve_command_prints_startup_message(capsys):
    from best_input_method.__main__ import main

    exit_code = main(["serve", "--dry-run"])

    output = capsys.readouterr().out
    assert exit_code == 0
    assert "BestInput engine service" in output
    assert "127.0.0.1" in output


def test_config_init_command_creates_bim_home(tmp_path, monkeypatch, capsys):
    from best_input_method.__main__ import main

    monkeypatch.setenv("BIM_HOME", str(tmp_path / ".bim"))

    exit_code = main(["config", "init"])

    output = capsys.readouterr().out
    assert exit_code == 0
    assert (tmp_path / ".bim" / "config.toml").exists()
    assert (tmp_path / ".bim" / "env").exists()
    assert "Config:" in output
    assert "Env:" in output


def test_serve_command_reads_host_and_port_from_bim_config(
    tmp_path,
    monkeypatch,
    capsys,
):
    from best_input_method.__main__ import main

    home = tmp_path / ".bim"
    home.mkdir()
    (home / "config.toml").write_text(
        """
        [service]
        host = "localhost"
        port = 9999
        """,
        encoding="utf-8",
    )
    monkeypatch.setenv("BIM_HOME", str(home))
    monkeypatch.delenv("BEST_INPUT_METHOD_SERVICE_HOST", raising=False)
    monkeypatch.delenv("BEST_INPUT_METHOD_SERVICE_PORT", raising=False)

    exit_code = main(["serve", "--dry-run"])

    output = capsys.readouterr().out
    assert exit_code == 0
    assert "localhost:9999" in output
