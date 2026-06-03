from textual.app import App, ComposeResult
from textual.containers import Horizontal, Vertical
from textual.widgets import Footer, Header, Input, Static

from best_input_method.baseline import MockBaselineAdapter
from best_input_method.core.models import Candidate
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon


class BestInputApp(App):
    TITLE = "Best Input Method"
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
        width: 2fr;
    }

    #analysis {
        width: 3fr;
    }

    #baseline {
        height: 5;
        margin: 0 2 1 2;
        border: solid $secondary;
        padding: 1 2;
    }
    """

    def __init__(self) -> None:
        super().__init__()
        self.engine = CompositionEngine(MockBaselineAdapter(), EnglishLexicon.default())

    def compose(self) -> ComposeResult:
        yield Header()
        yield Input(placeholder="Type raw letters, e.g. wozaixie code review", id="raw-input")
        with Horizontal(id="main"):
            yield Static("Candidates will appear here.", id="candidates", classes="panel")
            yield Static("Analysis will appear here.", id="analysis", classes="panel")
        yield Static("Baseline comparison will appear here.", id="baseline")
        yield Footer()

    def on_mount(self) -> None:
        self.query_one("#raw-input", Input).focus()

    def on_input_changed(self, event: Input.Changed) -> None:
        if event.input.id != "raw-input":
            return
        self._render_candidates(event.value)

    def _render_candidates(self, raw: str) -> None:
        candidates_widget = self.query_one("#candidates", Static)
        analysis_widget = self.query_one("#analysis", Static)
        baseline_widget = self.query_one("#baseline", Static)

        if not raw.strip():
            candidates_widget.update("Candidates will appear here.")
            analysis_widget.update("Analysis will appear here.")
            baseline_widget.update("Baseline comparison will appear here.")
            return

        candidates = self.engine.decode(raw)
        candidates_widget.update(self._format_candidates(candidates))
        analysis_widget.update(self._format_analysis(candidates[0]))
        baseline = self.engine.baseline.decode_pinyin(raw.replace(" ", "")).candidates[0]
        baseline_widget.update(f"Baseline: {baseline.text}  score={baseline.score:.1f}")

    def _format_candidates(self, candidates: list[Candidate]) -> str:
        lines = ["Candidates"]
        for index, candidate in enumerate(candidates[:9], start=1):
            lines.append(f"{index}. {candidate.text}  [{candidate.source}] score={candidate.score:.1f}")
        return "\n".join(lines)

    def _format_analysis(self, candidate: Candidate) -> str:
        lines = ["Analysis", f"text: {candidate.text}", ""]
        lines.append("spans:")
        for span in candidate.spans:
            protected = " protected" if span.protected else ""
            lines.append(f"- {span.raw} ({span.kind.value}{protected})")
        lines.append("")
        lines.append("score:")
        for key, value in candidate.score_parts.items():
            lines.append(f"- {key}: {value:.1f}")
        return "\n".join(lines)
