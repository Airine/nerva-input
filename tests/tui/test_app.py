from best_input_method.tui import BestInputApp
from best_input_method.baseline import BaselineRuntime
from best_input_method.baseline.base import BaselineAdapter, BaselineResult
from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.tui.tmux import TmuxPane


class EmptyBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        return BaselineResult(raw=raw, candidates=[], latency_ms=0.0)


class EchoBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        return BaselineResult(
            raw=raw,
            candidates=[
                Candidate(
                    text=raw,
                    spans=[
                        Span(
                            raw=raw,
                            start=0,
                            end=len(raw),
                            kind=SpanKind.PINYIN,
                            candidates=[raw],
                        )
                    ],
                    score=10.0,
                    score_parts={"baseline": 10.0},
                    source="baseline",
                )
            ],
            latency_ms=0.0,
        )


class FakeTmuxGateway:
    def __init__(
        self,
        panes: list[TmuxPane] | None = None,
        current_pane_id: str = "%1",
    ) -> None:
        self.panes = panes or [
            TmuxPane("%1", 0, 0, 80, 24, "best-input-method"),
            TmuxPane("%2", 80, 0, 80, 24, "claude"),
        ]
        self.current = current_pane_id
        self.sent: list[tuple[str, str, bool]] = []

    def current_pane_id(self) -> str:
        return self.current

    def list_panes(self) -> list[TmuxPane]:
        return self.panes

    def other_panes(self, panes: list[TmuxPane], current_pane_id: str) -> list[TmuxPane]:
        return [pane for pane in panes if pane.pane_id != current_pane_id]

    def send_text(self, pane_id: str, text: str, send_enter: bool = False) -> None:
        self.sent.append((pane_id, text, send_enter))


def test_tui_app_constructs():
    app = BestInputApp()

    assert app.title == "Best Input Method"


async def test_tui_updates_candidates_on_input():
    app = BestInputApp()

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")

        candidates = app.query_one("#candidates")
        assert "我在写 code review" in str(candidates.content)


async def test_tui_baseline_comparison_preserves_space_delimited_input():
    app = BestInputApp(
        baseline_runtime=BaselineRuntime(
            adapter=EchoBaselineAdapter(),
            name="echo",
            status="Echo baseline for test.",
        )
    )

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"nihao shijie")

        baseline = app.query_one("#baseline")
        assert "Baseline (echo): nihao shijie" in str(baseline.content)


async def test_tui_layout_uses_two_main_panels_and_bottom_status_row():
    app = BestInputApp()

    async with app.run_test():
        assert list(app.query("#analysis")) == []
        assert app.query_one("#candidates")
        assert app.query_one("#rewrite")
        assert app.query_one("#status-row")
        assert app.query_one("#baseline")
        assert app.query_one("#model")


async def test_tui_rerank_shortcut_updates_model_panel():
    app = BestInputApp(
        reranker=lambda raw, candidates, protected: (candidates, "fake rerank applied"),
    )

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("ctrl+l")

        model = app.query_one("#model")
        assert "fake rerank applied" in str(model.content)


async def test_tui_rewrite_shortcut_updates_rewrite_panel():
    app = BestInputApp(rewrite_provider=lambda text: [text.replace("weird", "奇怪")])

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("ctrl+r")

        rewrite = app.query_one("#rewrite")
        assert "我在写 code review" in str(rewrite.content)


async def test_tui_accepts_numbered_rewrite_candidate():
    app = BestInputApp(
        rewrite_provider=lambda text: [
            "第一个结果",
            "第二个结果",
            "第三个结果",
        ]
    )

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("ctrl+r")
        await pilot.press("ctrl+shift+3")

        candidates = app.query_one("#candidates")
        rewrite = app.query_one("#rewrite")
        model = app.query_one("#model")
        assert "1. 第三个结果" in str(candidates.content)
        assert "Copy triggered" not in str(rewrite.content)
        assert "1. 第一个结果" in str(rewrite.content)
        assert "Copy triggered: rewrite 3" in str(model.content)
        assert app.clipboard == "第三个结果"


async def test_tui_accepts_numbered_candidate_and_copies_to_clipboard():
    app = BestInputApp()

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("ctrl+1")

        candidates = app.query_one("#candidates")
        rewrite = app.query_one("#rewrite")
        model = app.query_one("#model")
        assert "1. 我在写 code review" in str(candidates.content)
        assert "Copy triggered" not in str(rewrite.content)
        assert "Copy triggered: candidate 1" in str(model.content)
        assert app.clipboard == "我在写 code review"


async def test_tui_copies_candidate_with_two_step_shortcut():
    app = BestInputApp()

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("ctrl+g")
        await pilot.press("1")

        raw_input = app.query_one("#raw-input")
        rewrite = app.query_one("#rewrite")
        model = app.query_one("#model")
        assert raw_input.value == "wozaixie code review"
        assert "Copy triggered" not in str(rewrite.content)
        assert "Copy triggered: candidate 1" in str(model.content)
        assert app.clipboard == "我在写 code review"


async def test_tui_copies_rewrite_with_two_step_shortcut():
    app = BestInputApp(
        rewrite_provider=lambda text: [
            "第一个结果",
            "第二个结果",
        ]
    )

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("ctrl+r")
        await pilot.press("ctrl+o")
        await pilot.press("2")

        raw_input = app.query_one("#raw-input")
        rewrite = app.query_one("#rewrite")
        model = app.query_one("#model")
        assert raw_input.value == "wozaixie code review"
        assert "Copy triggered" not in str(rewrite.content)
        assert "1. 第一个结果" in str(rewrite.content)
        assert "Copy triggered: rewrite 2" in str(model.content)
        assert app.clipboard == "第二个结果"


async def test_tui_enter_sends_top_candidate_to_only_other_tmux_pane():
    tmux = FakeTmuxGateway()
    app = BestInputApp(
        tmux_gateway=tmux,
        tmux_send_enabled=True,
        tmux_send_enter=False,
    )

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("enter")

        model = app.query_one("#model")
        assert tmux.sent == [("%2", "我在写 code review", False)]
        assert "Sent candidate to %2 claude" in str(model.content)


async def test_tui_enter_prompts_for_tmux_target_when_multiple_other_panes():
    tmux = FakeTmuxGateway(
        panes=[
            TmuxPane("%1", 0, 0, 80, 24, "best-input-method"),
            TmuxPane("%2", 80, 0, 80, 12, "claude"),
            TmuxPane("%3", 80, 12, 80, 12, "codex"),
        ]
    )
    app = BestInputApp(
        tmux_gateway=tmux,
        tmux_send_enabled=True,
        tmux_send_enter=False,
    )

    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*"wozaixie code review")
        await pilot.press("enter")

        model = app.query_one("#model")
        assert tmux.sent == []
        assert "Select tmux target pane" in str(model.content)
        assert "> %2 claude" in str(model.content)

        await pilot.press("down")
        await pilot.press("enter")

        assert tmux.sent == [("%3", "我在写 code review", False)]
        assert "Sent candidate to %3 codex" in str(model.content)


async def test_tui_handles_empty_baseline_candidates():
    app = BestInputApp(
        baseline_runtime=BaselineRuntime(
            adapter=EmptyBaselineAdapter(),
            name="empty",
            status="Empty baseline for test.",
        )
    )

    raw = "diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu1"
    async with app.run_test() as pilot:
        await pilot.click("#raw-input")
        await pilot.press(*raw)

        candidates = app.query_one("#candidates")
        baseline = app.query_one("#baseline")
        assert (
            "diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu1"
        ) in str(candidates.content)
        assert "No baseline candidates." in str(baseline.content)
