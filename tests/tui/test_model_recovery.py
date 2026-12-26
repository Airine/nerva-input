from threading import Event

from best_input_method.tui import BestInputApp


async def test_stale_rewrite_cannot_replace_new_input(monkeypatch):
    monkeypatch.setenv("BEST_INPUT_METHOD_BASELINE", "mock")
    started, resume = Event(), Event()

    def slow_rewrite(text):
        started.set()
        resume.wait(timeout=3)
        return ["stale"]

    app = BestInputApp(rewrite_provider=slow_rewrite)
    async with app.run_test() as pilot:
        app._render_candidates("wozaixie")
        app.action_rewrite()
        await pilot.pause()
        try:
            assert started.is_set()
            app._render_candidates("nihao")
        finally:
            resume.set()
        await app.workers.wait_for_complete()
        assert app.current_rewrites == []
        assert "stale" not in str(app.query_one("#rewrite").content)
        assert app._current_send_item() == ("candidate", "你好")


async def test_failed_retry_clears_old_rewrite_and_redacts_exception(monkeypatch):
    monkeypatch.setenv("BEST_INPUT_METHOD_BASELINE", "mock")

    def failing(text):
        raise RuntimeError("private-test-canary")

    app = BestInputApp(rewrite_provider=failing)
    async with app.run_test():
        app._render_candidates("wozaixie")
        app.current_rewrites = ["old"]
        app.action_rewrite()
        await app.workers.wait_for_complete()
        assert app._current_send_item() == ("candidate", "我在写")
        assert "private-test-canary" not in str(app.query_one("#rewrite").content)
