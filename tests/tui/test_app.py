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
