import subprocess

from best_input_method.tui.tmux import TmuxGateway, TmuxPane


def test_tmux_gateway_lists_panes_and_current_pane():
    calls = []

    def run(args, **kwargs):
        calls.append(args)
        if args[:2] == ["tmux", "display-message"]:
            return subprocess.CompletedProcess(args, 0, stdout="%1\n", stderr="")
        return subprocess.CompletedProcess(
            args,
            0,
            stdout="%1\t0\t0\t80\t24\tbest-input-method\n%2\t80\t0\t80\t24\tclaude\n",
            stderr="",
        )

    gateway = TmuxGateway(run=run)

    assert gateway.current_pane_id() == "%1"
    assert gateway.list_panes() == [
        TmuxPane("%1", 0, 0, 80, 24, "best-input-method"),
        TmuxPane("%2", 80, 0, 80, 24, "claude"),
    ]
    assert calls[0][:3] == ["tmux", "display-message", "-p"]
    assert calls[1][:3] == ["tmux", "list-panes", "-F"]


def test_tmux_gateway_sends_literal_text_and_optional_enter():
    calls = []

    def run(args, **kwargs):
        calls.append(args)
        return subprocess.CompletedProcess(args, 0, stdout="", stderr="")

    gateway = TmuxGateway(run=run)

    gateway.send_text("%2", "你好 code", send_enter=True)

    assert calls == [
        ["tmux", "send-keys", "-t", "%2", "-l", "你好 code"],
        ["tmux", "send-keys", "-t", "%2", "Enter"],
    ]


def test_tmux_gateway_returns_other_panes():
    gateway = TmuxGateway()
    panes = [
        TmuxPane("%1", 0, 0, 80, 24, "best-input-method"),
        TmuxPane("%2", 80, 0, 80, 12, "claude"),
        TmuxPane("%3", 80, 12, 80, 12, "codex"),
    ]

    assert gateway.other_panes(panes, "%1") == panes[1:]
