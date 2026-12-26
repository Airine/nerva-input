import asyncio
from collections.abc import Callable
import os
import subprocess
import sys

from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal
from textual.widgets import Footer, Header, Input, Static

from best_input_method.baseline import BaselineRuntime, create_baseline_runtime
from best_input_method.core.models import Candidate, Span
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.llm import DeepSeekClient, DeepSeekReranker
from best_input_method.rewrite import DeepSeekRewriteProvider
from best_input_method.tui.tmux import TmuxGateway, TmuxPane

RerankCallable = Callable[[str, list[Candidate], list[Span]], tuple[list[Candidate], str]]
RewriteProvider = Callable[[str], list[str]]
TmuxGatewayLike = TmuxGateway


class CopyModeInput(Input):
    def on_key(self, event) -> None:
        app = self.app
        if not isinstance(app, BestInputApp):
            return

        if app.handle_tmux_target_key(event):
            event.prevent_default()
            event.stop()
            return

        if event.key == "enter":
            app.action_send_current()
            event.prevent_default()
            event.stop()
            return

        if app.handle_pending_copy_key(event):
            event.prevent_default()
            event.stop()


class BestInputApp(App):
    TITLE = "Best Input Method"
    BINDINGS = [
        ("ctrl+l", "rerank", "DeepSeek rerank"),
        ("ctrl+r", "rewrite", "Rewrite"),
        ("ctrl+g", "copy_candidate_mode", "Copy candidate"),
        ("ctrl+o", "copy_rewrite_mode", "Copy rewrite"),
        ("enter", "send_current", "Send"),
        *[
            Binding(
                f"ctrl+{index}",
                f"accept_candidate({index})",
                f"Accept candidate {index}",
                show=False,
            )
            for index in range(1, 10)
        ],
        *[
            Binding(
                f"ctrl+shift+{index}",
                f"accept_rewrite({index})",
                f"Accept rewrite {index}",
                show=False,
            )
            for index in range(1, 10)
        ],
    ]
    CSS = """
    Screen {
        layout: vertical;
    }

    #raw-input {
        margin: 1 2;
    }

    #main {
        height: 1fr;
        margin: 0 2 1 2;
    }

    .panel {
        border: solid $accent;
        padding: 1 2;
        margin: 0 1 0 0;
    }

    #candidates {
        width: 1fr;
    }

    #rewrite {
        width: 1fr;
    }

    #status-row {
        height: 5;
        margin: 0 2 1 2;
    }

    #baseline {
        width: 1fr;
        border: solid $secondary;
        padding: 1 2;
        margin: 0 1 0 0;
    }

    #model {
        width: 1fr;
        border: solid $secondary;
        padding: 1 2;
        margin: 0;
    }
    """

    def __init__(
        self,
        baseline_runtime: BaselineRuntime | None = None,
        deepseek_client: DeepSeekClient | None = None,
        reranker: RerankCallable | None = None,
        rewrite_provider: RewriteProvider | None = None,
        tmux_gateway: TmuxGatewayLike | None = None,
        tmux_send_enabled: bool | None = None,
        tmux_send_enter: bool | None = None,
    ) -> None:
        super().__init__()
        self.baseline_runtime = baseline_runtime or create_baseline_runtime()
        self.engine = CompositionEngine(self.baseline_runtime.adapter, EnglishLexicon.default())
        self.deepseek_client = deepseek_client or DeepSeekClient()
        self.deepseek_reranker = DeepSeekReranker(self.deepseek_client)
        self.reranker = reranker or self._deepseek_rerank
        self.rewrite_provider = rewrite_provider or DeepSeekRewriteProvider(self.deepseek_client)
        self.tmux_gateway = tmux_gateway or TmuxGateway()
        self.tmux_send_enabled = (
            tmux_send_enabled
            if tmux_send_enabled is not None
            else os.environ.get("BEST_INPUT_METHOD_TMUX_SEND", "auto").lower()
            not in {"0", "false", "no", "off"}
        )
        self.tmux_send_enter = (
            tmux_send_enter
            if tmux_send_enter is not None
            else os.environ.get("BEST_INPUT_METHOD_TMUX_ENTER", "0").lower()
            in {"1", "true", "yes", "on"}
        )
        self._revision = 0
        self.current_raw = ""
        self.current_candidates: list[Candidate] = []
        self.current_rewrites: list[str] = []
        self.pending_copy_target: str | None = None
        self.pending_send_text: str | None = None
        self.pending_send_label: str | None = None
        self.tmux_target_panes: list[TmuxPane] = []
        self.tmux_target_index = 0

    def compose(self) -> ComposeResult:
        yield Header()
        yield CopyModeInput(placeholder="Use boundary spaces, e.g. wozaixie code review", id="raw-input")
        with Horizontal(id="main"):
            yield Static("Candidates will appear here.", id="candidates", classes="panel", markup=False)
            yield Static(
                "Rewrite candidates will appear here. Ctrl+R rewrites; "
                "Ctrl+G then 1..9 copies candidates; Ctrl+O then 1..9 copies rewrites.",
                id="rewrite",
                classes="panel",
                markup=False,
            )
        with Horizontal(id="status-row"):
            yield Static("Baseline comparison will appear here.", id="baseline", markup=False)
            yield Static(self._initial_model_status(), id="model", markup=False)
        yield Footer()

    def on_mount(self) -> None:
        self.query_one("#raw-input", Input).focus()

    def on_input_changed(self, event: Input.Changed) -> None:
        if event.input.id != "raw-input":
            return
        self._render_candidates(event.value)

    def on_key(self, event) -> None:
        if self.handle_tmux_target_key(event):
            event.prevent_default()
            event.stop()
            return
        if self.handle_pending_copy_key(event):
            event.prevent_default()
            event.stop()

    def handle_tmux_target_key(self, event) -> bool:
        if not self.pending_send_text or not self.tmux_target_panes:
            return False

        if event.key == "escape":
            self._clear_pending_tmux_send()
            self.query_one("#model", Static).update("tmux send cancelled.")
            return True

        if event.key in {"up", "left"}:
            self.tmux_target_index = (self.tmux_target_index - 1) % len(
                self.tmux_target_panes
            )
            self._render_tmux_target_picker()
            return True

        if event.key in {"down", "right"}:
            self.tmux_target_index = (self.tmux_target_index + 1) % len(
                self.tmux_target_panes
            )
            self._render_tmux_target_picker()
            return True

        if event.key == "enter":
            pane = self.tmux_target_panes[self.tmux_target_index]
            text = self.pending_send_text
            label = self.pending_send_label or "text"
            self._clear_pending_tmux_send()
            self._send_text_to_tmux_pane(pane, text, label)
            return True

        return True

    def handle_pending_copy_key(self, event) -> bool:
        if event.key == "escape" and self.pending_copy_target:
            self.pending_copy_target = None
            self.query_one("#model", Static).update("Copy mode cancelled.")
            return True

        if not self.pending_copy_target or event.character not in {
            str(i) for i in range(1, 10)
        }:
            return False

        index = int(event.character)
        target = self.pending_copy_target
        self.pending_copy_target = None
        if target == "candidate":
            self.action_accept_candidate(index)
        else:
            self.action_accept_rewrite(index)
        return True

    def _render_candidates(self, raw: str) -> None:
        self._revision += 1
        self.pending_copy_target = None
        self._clear_pending_tmux_send()
        self.current_raw = raw
        self.current_rewrites = []
        self.query_one("#rewrite", Static).update("Ctrl+R to rewrite the current candidate.")
        self.query_one("#model", Static).update(self._initial_model_status())
        candidates_widget = self.query_one("#candidates", Static)
        baseline_widget = self.query_one("#baseline", Static)

        if not raw.strip():
            self.current_candidates = []
            self.current_rewrites = []
            candidates_widget.update("Candidates will appear here.")
            baseline_widget.update(self.baseline_runtime.status)
            return

        self.current_candidates = []
        candidates_widget.update("Decoding…")
        baseline_widget.update(self.baseline_runtime.status)
        if self.baseline_runtime.name == "rime":
            self.run_worker(self._decode_async(raw, self._revision), group="decode", exclusive=True)
        else:
            self._apply_decode(self.engine.decode(raw), self._format_baseline(raw))

    async def _decode_async(self, raw: str, revision: int) -> None:
        await asyncio.sleep(0.04)
        try:
            candidates = await asyncio.to_thread(self.engine.decode, raw)
        except Exception:
            candidates = [Candidate(text=raw)]
        if revision == self._revision:
            self._apply_decode(candidates, self.baseline_runtime.status)

    def _apply_decode(self, candidates: list[Candidate], status: str) -> None:
        self.current_candidates = candidates
        self.query_one("#candidates", Static).update(self._format_candidates(candidates))
        self.query_one("#baseline", Static).update(status)

    def action_rerank(self) -> None:
        model_widget = self.query_one("#model", Static)
        if not self.current_raw.strip() or not self.current_candidates:
            model_widget.update("DeepSeek rerank skipped: no current input.")
            return

        self._revision += 1
        self.current_rewrites = []
        self.query_one("#rewrite", Static).update("Ctrl+R to rewrite the current candidate.")
        model_widget.update("Reranking…")
        self.run_worker(self._rerank_async(self._revision), group="model", exclusive=True)

    async def _rerank_async(self, revision: int) -> None:
        if revision != self._revision:
            return
        model_widget = self.query_one("#model", Static)
        protected_spans = [
            span
            for candidate in self.current_candidates
            for span in candidate.spans
            if span.protected
        ]
        try:
            candidates, status = await asyncio.to_thread(
                self.reranker,
                self.current_raw,
                self.current_candidates,
                protected_spans,
            )
        except Exception:
            if revision == self._revision:
                model_widget.update("DeepSeek rerank failed. Local candidates are available.")
            return
        if revision != self._revision:
            return
        self.current_candidates = candidates
        self.query_one("#candidates", Static).update(self._format_candidates(candidates))
        model_widget.update(status)

    def action_rewrite(self) -> None:
        rewrite_widget = self.query_one("#rewrite", Static)
        if not self.current_candidates:
            rewrite_widget.update("Rewrite skipped: no text.")
            return

        text = self.current_candidates[0].text
        self._revision += 1
        self.current_rewrites = []
        rewrite_widget.update("Rewriting…")
        self.run_worker(self._rewrite_async(text, self._revision), group="model", exclusive=True)

    async def _rewrite_async(self, text: str, revision: int) -> None:
        if revision != self._revision:
            return
        rewrite_widget = self.query_one("#rewrite", Static)
        try:
            rewrites = await asyncio.to_thread(self.rewrite_provider, text)
        except Exception:
            if revision == self._revision:
                rewrite_widget.update("Rewrite failed. Check model settings and retry.")
            return
        if revision != self._revision:
            return
        if not rewrites:
            rewrite_widget.update(
                "No usable rewrites. Local candidates are available."
                if self.deepseek_client.is_configured
                else "Rewrite disabled: DEEPSEEK_API_KEY is not configured."
            )
            return

        self.current_rewrites = rewrites
        rewrite_widget.update(self._format_rewrites(rewrites))

    def action_copy_candidate_mode(self) -> None:
        self.pending_copy_target = "candidate"
        self.query_one("#model", Static).update(
            "Copy candidate mode: press 1..9, Esc cancels."
        )

    def action_copy_rewrite_mode(self) -> None:
        self.pending_copy_target = "rewrite"
        self.query_one("#model", Static).update(
            "Copy rewrite mode: press 1..9, Esc cancels."
        )

    def action_accept_candidate(self, index: int) -> None:
        rewrite_widget = self.query_one("#rewrite", Static)
        candidate_index = index - 1

        if 0 <= candidate_index < len(self.current_candidates):
            candidate = self.current_candidates[candidate_index]
            self._revision += 1
            self.current_candidates = [candidate]
            self.current_rewrites = []
            copy_status = self._copy_to_system_clipboard(candidate.text)
            self.query_one("#candidates", Static).update(
                self._format_candidates(self.current_candidates)
            )
            self._show_copy_status(f"candidate {index}", candidate.text, copy_status)
            return

        rewrite_widget.update(f"Accept skipped: no candidate {index}.")

    def action_accept_rewrite(self, index: int) -> None:
        rewrite_widget = self.query_one("#rewrite", Static)
        candidate_index = index - 1

        if 0 <= candidate_index < len(self.current_rewrites):
            candidate = Candidate(text=self.current_rewrites[candidate_index], source="rewrite")
            self._revision += 1
            self.current_candidates = [candidate]
            self.current_rewrites = []
            copy_status = self._copy_to_system_clipboard(candidate.text)
            self.query_one("#candidates", Static).update(
                self._format_candidates(self.current_candidates)
            )
            self._show_copy_status(
                f"rewrite {index}",
                candidate.text,
                copy_status,
            )
            return

        rewrite_widget.update(f"Accept skipped: no rewrite {index}.")

    def action_send_current(self) -> None:
        item = self._current_send_item()
        if not item:
            self.query_one("#model", Static).update("Send skipped: no candidate.")
            return
        label, text = item

        if not self.tmux_send_enabled:
            copy_status = self._copy_to_system_clipboard(text)
            self.query_one("#model", Static).update(
                f"tmux send disabled; copied {label} -> {copy_status}\n{text}"
            )
            return

        try:
            current_pane_id = self.tmux_gateway.current_pane_id()
            panes = self.tmux_gateway.list_panes()
            other_panes = self.tmux_gateway.other_panes(panes, current_pane_id)
        except Exception:
            copy_status = self._copy_to_system_clipboard(text)
            self.query_one("#model", Static).update(
                f"tmux unavailable; copied {label} -> {copy_status}"
            )
            return

        if not other_panes:
            copy_status = self._copy_to_system_clipboard(text)
            self.query_one("#model", Static).update(
                f"No other tmux pane; copied {label} -> {copy_status}\n{text}"
            )
            return

        if len(other_panes) == 1:
            self._send_text_to_tmux_pane(other_panes[0], text, label)
            return

        self.pending_send_text = text
        self.pending_send_label = label
        self.tmux_target_panes = other_panes
        self.tmux_target_index = 0
        self._render_tmux_target_picker()

    def _copy_to_system_clipboard(self, text: str) -> str:
        self.copy_to_clipboard(text)
        if self.is_headless or sys.platform != "darwin":
            return "terminal clipboard"
        try:
            subprocess.run(["pbcopy"], input=text, text=True, check=True, timeout=1.0)
            return "macOS clipboard"
        except (OSError, subprocess.SubprocessError):
            return "terminal clipboard only; pbcopy failed"

    def _show_copy_status(
        self,
        label: str,
        text: str,
        copy_status: str,
    ) -> None:
        self.query_one("#model", Static).update(
            f"Copy triggered: {label} -> {copy_status}\n{text}"
        )

    def _current_send_item(self) -> tuple[str, str] | None:
        if self.current_rewrites:
            return ("rewrite", self.current_rewrites[0])
        if self.current_candidates:
            return ("candidate", self.current_candidates[0].text)
        return None

    def _send_text_to_tmux_pane(self, pane: TmuxPane, text: str, label: str) -> None:
        try:
            self.tmux_gateway.send_text(
                pane.pane_id,
                text,
                send_enter=self.tmux_send_enter,
            )
        except Exception:
            copy_status = self._copy_to_system_clipboard(text)
            self.query_one("#model", Static).update(
                f"tmux send failed; copied {label} -> {copy_status}"
            )
            return

        enter_status = " + Enter" if self.tmux_send_enter else ""
        self.query_one("#model", Static).update(
            f"Sent {label} to {pane.pane_id} {pane.command}{enter_status}\n{text}"
        )

    def _render_tmux_target_picker(self) -> None:
        lines = ["Select tmux target pane. Arrows move; Enter sends; Esc cancels."]
        for index, pane in enumerate(self.tmux_target_panes):
            marker = ">" if index == self.tmux_target_index else " "
            lines.append(f"{marker} {pane.label}")
        self.query_one("#model", Static).update("\n".join(lines))

    def _clear_pending_tmux_send(self) -> None:
        self.pending_send_text = None
        self.pending_send_label = None
        self.tmux_target_panes = []
        self.tmux_target_index = 0

    def _deepseek_rerank(
        self,
        raw: str,
        candidates: list[Candidate],
        protected_spans: list[Span],
    ) -> tuple[list[Candidate], str]:
        result = self.deepseek_reranker.rerank(raw, candidates, protected_spans)
        status = result.status
        if result.latency_ms:
            status = f"{status} ({result.latency_ms:.0f}ms)"
        return result.candidates, status

    def _initial_model_status(self) -> str:
        configured = "configured" if self.deepseek_client.is_configured else "missing DEEPSEEK_API_KEY"
        return (
            f"DeepSeek: {self.deepseek_client.settings.model} | "
            f"{self.deepseek_client.settings.base_url} | "
            f"{configured}"
        )

    def _format_candidates(self, candidates: list[Candidate]) -> str:
        lines = ["Candidates"]
        for index, candidate in enumerate(candidates[:9], start=1):
            lines.append(f"{index}. {candidate.text}  [{candidate.source}] score={candidate.score:.1f}")
        return "\n".join(lines)

    def _format_baseline(self, raw: str) -> str:
        try:
            baseline_candidates = self.engine.baseline.decode_pinyin(raw).candidates
        except Exception as error:
            return (
                f"Baseline ({self.baseline_runtime.name}): unavailable ({type(error).__name__}).\n"
                f"{self.baseline_runtime.status}"
            )
        if not baseline_candidates:
            return (
                f"Baseline ({self.baseline_runtime.name}): No baseline candidates.\n"
                f"{self.baseline_runtime.status}"
            )

        baseline = baseline_candidates[0]
        return (
            f"Baseline ({self.baseline_runtime.name}): {baseline.text}  score={baseline.score:.1f}\n"
            f"{self.baseline_runtime.status}"
        )

    def _format_rewrites(self, rewrites: list[str]) -> str:
        lines = ["Rewrite candidates"]
        for index, rewrite in enumerate(rewrites[:5], start=1):
            lines.append(f"{index}. {rewrite}")
        return "\n".join(lines)
