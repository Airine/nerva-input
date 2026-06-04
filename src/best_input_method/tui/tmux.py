from collections.abc import Callable, Sequence
from dataclasses import dataclass
import subprocess


RunCommand = Callable[..., subprocess.CompletedProcess[str]]


@dataclass(frozen=True)
class TmuxPane:
    pane_id: str
    left: int
    top: int
    width: int
    height: int
    command: str

    @property
    def label(self) -> str:
        return f"{self.pane_id} {self.command} ({self.width}x{self.height}+{self.left}+{self.top})"


class TmuxError(RuntimeError):
    pass


class TmuxGateway:
    def __init__(self, run: RunCommand | None = None) -> None:
        self._run = run or subprocess.run

    def current_pane_id(self) -> str:
        result = self._run(
            ["tmux", "display-message", "-p", "#{pane_id}"],
            capture_output=True,
            check=True,
            text=True,
            timeout=1.0,
        )
        pane_id = result.stdout.strip()
        if not pane_id:
            raise TmuxError("tmux did not return current pane id")
        return pane_id

    def list_panes(self) -> list[TmuxPane]:
        result = self._run(
            [
                "tmux",
                "list-panes",
                "-F",
                "#{pane_id}\t#{pane_left}\t#{pane_top}\t#{pane_width}\t#{pane_height}\t#{pane_current_command}",
            ],
            capture_output=True,
            check=True,
            text=True,
            timeout=1.0,
        )
        return [self._parse_pane(line) for line in result.stdout.splitlines() if line]

    def other_panes(self, panes: Sequence[TmuxPane], current_pane_id: str) -> list[TmuxPane]:
        return [pane for pane in panes if pane.pane_id != current_pane_id]

    def send_text(self, pane_id: str, text: str, send_enter: bool = False) -> None:
        self._run(
            ["tmux", "send-keys", "-t", pane_id, "-l", text],
            check=True,
            text=True,
            timeout=1.0,
        )
        if send_enter:
            self._run(
                ["tmux", "send-keys", "-t", pane_id, "Enter"],
                check=True,
                text=True,
                timeout=1.0,
            )

    def _parse_pane(self, line: str) -> TmuxPane:
        parts = line.split("\t", 5)
        if len(parts) != 6:
            raise TmuxError(f"invalid tmux pane line: {line}")
        pane_id, left, top, width, height, command = parts
        return TmuxPane(
            pane_id=pane_id,
            left=int(left),
            top=int(top),
            width=int(width),
            height=int(height),
            command=command,
        )
