from collections.abc import Callable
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

RerankCallable = Callable[[str, list[Candidate], list[Span]], tuple[list[Candidate], str]]
RewriteProvider = Callable[[str], list[str]]


class CopyModeInput(Input):
    def on_key(self, event) -> None:
        app = self.app
        if isinstance(app, BestInputApp) and app.handle_pending_copy_key(event):
            event.prevent_default()
            event.stop()


class BestInputApp(App):
    TITLE = "Best Input Method"
    BINDINGS = [
        ("ctrl+l", "rerank", "DeepSeek rerank"),
        ("ctrl+r", "rewrite", "Rewrite"),
        ("ctrl+g", "copy_candidate_mode", "Copy candidate"),
        ("ctrl+o", "copy_rewrite_mode", "Copy rewrite"),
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
    ) -> None:
        super().__init__()
        self.baseline_runtime = baseline_runtime or create_baseline_runtime()
        self.engine = CompositionEngine(self.baseline_runtime.adapter, EnglishLexicon.default())
        self.deepseek_client = deepseek_client or DeepSeekClient()
        self.deepseek_reranker = DeepSeekReranker(self.deepseek_client)
        self.reranker = reranker or self._deepseek_rerank
        self.rewrite_provider = rewrite_provider or DeepSeekRewriteProvider(self.deepseek_client)
        self.current_raw = ""
        self.current_candidates: list[Candidate] = []
        self.current_rewrites: list[str] = []
        self.pending_copy_target: str | None = None

    def compose(self) -> ComposeResult:
        yield Header()
        yield CopyModeInput(placeholder="Use boundary spaces, e.g. wozaixie code review", id="raw-input")
        with Horizontal(id="main"):
            yield Static("Candidates will appear here.", id="candidates", classes="panel")
            yield Static(
                "Rewrite candidates will appear here. Ctrl+R rewrites; "
                "Ctrl+G then 1..9 copies candidates; Ctrl+O then 1..9 copies rewrites.",
                id="rewrite",
                classes="panel",
            )
        with Horizontal(id="status-row"):
            yield Static("Baseline comparison will appear here.", id="baseline")
            yield Static(self._initial_model_status(), id="model")
        yield Footer()

    def on_mount(self) -> None:
        self.query_one("#raw-input", Input).focus()

    def on_input_changed(self, event: Input.Changed) -> None:
        if event.input.id != "raw-input":
            return
        self._render_candidates(event.value)

    def on_key(self, event) -> None:
        if self.handle_pending_copy_key(event):
            event.prevent_default()
            event.stop()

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
        self.current_raw = raw
        candidates_widget = self.query_one("#candidates", Static)
        baseline_widget = self.query_one("#baseline", Static)

        if not raw.strip():
            self.current_candidates = []
            self.current_rewrites = []
            candidates_widget.update("Candidates will appear here.")
            baseline_widget.update(self.baseline_runtime.status)
            return

        self.current_rewrites = []
        self.current_candidates = self.engine.decode(raw)
        candidates_widget.update(self._format_candidates(self.current_candidates))
        baseline_widget.update(self._format_baseline(raw))

    def action_rerank(self) -> None:
        model_widget = self.query_one("#model", Static)
        if not self.current_raw.strip() or not self.current_candidates:
            model_widget.update("DeepSeek rerank skipped: no current input.")
            return

        protected_spans = [
            span
            for candidate in self.current_candidates
            for span in candidate.spans
            if span.protected
        ]
        try:
            candidates, status = self.reranker(
                self.current_raw,
                self.current_candidates,
                protected_spans,
            )
        except Exception as exc:
            model_widget.update(f"DeepSeek rerank failed: {exc}")
            return

        self.current_candidates = candidates
        self.query_one("#candidates", Static).update(self._format_candidates(candidates))
        model_widget.update(status)

    def action_rewrite(self) -> None:
        rewrite_widget = self.query_one("#rewrite", Static)
        if not self.current_raw.strip() and not self.current_candidates:
            rewrite_widget.update("Rewrite skipped: no text.")
            return

        text = self.current_candidates[0].text if self.current_candidates else self.current_raw
        try:
            rewrites = self.rewrite_provider(text)
        except Exception as exc:
            rewrite_widget.update(f"Rewrite failed: {exc}")
            return

        if not rewrites:
            self.current_rewrites = []
            rewrite_widget.update("Rewrite disabled: DEEPSEEK_API_KEY is not configured.")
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
            self.current_candidates = [candidate]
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
            self.current_candidates = [candidate]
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

    def _copy_to_system_clipboard(self, text: str) -> str:
        self.copy_to_clipboard(text)
        if sys.platform != "darwin":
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
        baseline_candidates = self.engine.baseline.decode_pinyin(raw.replace(" ", "")).candidates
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
