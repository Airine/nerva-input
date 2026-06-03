from best_input_method.tui import BestInputApp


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
