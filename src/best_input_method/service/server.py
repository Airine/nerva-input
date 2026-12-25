import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import perf_counter
from collections.abc import Callable

from pydantic import ValidationError

from best_input_method.baseline import (
    BaselineAdapter,
    BaselineRuntime,
    MockBaselineAdapter,
    create_baseline_runtime,
)
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.llm import DeepSeekClient
from best_input_method.rewrite import DeepSeekRewriteProvider, RewriteEngine
from best_input_method.service.models import (
    DecodeRequest,
    DecodeResponse,
    RewriteRequest,
    RewriteResponse,
)


class EngineService:
    def __init__(
        self,
        baseline: BaselineAdapter,
        lexicon: EnglishLexicon,
        rewrite_provider: Callable[[str], list[str]] | None = None,
        baseline_name: str = "mock",
        rewrite_name: str | None = None,
        rewrite_configured: bool | None = None,
    ) -> None:
        self.baseline_name = baseline_name
        if rewrite_provider is None:
            deepseek_client = DeepSeekClient()
            rewrite_provider = DeepSeekRewriteProvider(deepseek_client)
            self.rewrite_name = rewrite_name or deepseek_client.settings.model
            self.rewrite_configured = (
                deepseek_client.is_configured
                if rewrite_configured is None
                else rewrite_configured
            )
        else:
            self.rewrite_name = rewrite_name or "custom"
            self.rewrite_configured = True if rewrite_configured is None else rewrite_configured
        self.engine = CompositionEngine(baseline, lexicon)
        self.rewrite_engine = RewriteEngine(rewrite_provider)

    @classmethod
    def for_test(
        cls,
        baseline: BaselineAdapter | None = None,
        lexicon: EnglishLexicon | None = None,
        rewrite_provider: Callable[[str], list[str]] | None = None,
    ) -> "EngineService":
        return cls(
            baseline=baseline or MockBaselineAdapter(),
            lexicon=lexicon or EnglishLexicon.default(),
            rewrite_provider=rewrite_provider,
            baseline_name="mock",
        )

    @classmethod
    def from_runtime(
        cls,
        runtime: BaselineRuntime | None = None,
        lexicon: EnglishLexicon | None = None,
        rewrite_provider: Callable[[str], list[str]] | None = None,
    ) -> "EngineService":
        runtime = runtime or create_baseline_runtime()
        return cls(
            baseline=runtime.adapter,
            lexicon=lexicon or EnglishLexicon.default(),
            rewrite_provider=rewrite_provider,
            baseline_name=runtime.name,
        )

    def handle(self, method: str, path: str, body: bytes) -> tuple[int, dict]:
        if method == "GET" and path == "/health":
            return 200, {
                "status": "ok",
                "baseline": self.baseline_name,
                "rewrite": {
                    "provider": "deepseek",
                    "model": self.rewrite_name,
                    "configured": self.rewrite_configured,
                },
            }

        if method == "POST" and path == "/decode":
            return self._handle_decode(body)

        if method == "POST" and path == "/rewrite":
            return self._handle_rewrite(body)

        return 404, {"status": "not_found"}

    def _handle_decode(self, body: bytes) -> tuple[int, dict]:
        try:
            request = DecodeRequest.model_validate_json(body)
        except ValidationError:
            return 400, {"status": "bad_request"}

        start = perf_counter()
        try:
            candidates = self.engine.decode(request.raw)
            candidate_payloads = [
                candidate.model_dump(mode="json")
                for candidate in candidates[: request.options.max_candidates]
            ]
        except Exception:
            latency_ms = (perf_counter() - start) * 1000
            response = DecodeResponse(
                candidates=[],
                latency_ms=latency_ms,
                status="error",
            )
            return 500, response.model_dump(mode="json")

        latency_ms = (perf_counter() - start) * 1000
        response = DecodeResponse(
            candidates=candidate_payloads,
            latency_ms=latency_ms,
            status="ok",
        )

        return 200, response.model_dump(mode="json")

    def _handle_rewrite(self, body: bytes) -> tuple[int, dict]:
        try:
            request = RewriteRequest.model_validate_json(body)
        except ValidationError:
            return 400, {"status": "bad_request"}

        start = perf_counter()
        try:
            candidates = self.rewrite_engine.rewrite(request.text)
            candidate_payloads = [
                candidate.model_dump(mode="json") for candidate in candidates[:5]
            ]
        except Exception:
            latency_ms = (perf_counter() - start) * 1000
            response = RewriteResponse(
                candidates=[],
                latency_ms=latency_ms,
                status="error",
            )
            return 500, response.model_dump(mode="json")

        latency_ms = (perf_counter() - start) * 1000
        response = RewriteResponse(
            candidates=candidate_payloads,
            latency_ms=latency_ms,
            status="ok",
        )

        return 200, response.model_dump(mode="json")


def encode_json(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")


def _parse_content_length(header_value: str | None) -> int | None:
    try:
        content_length = int(header_value or "0")
    except ValueError:
        return None

    if content_length < 0:
        return None

    return content_length


def make_http_server(
    host: str = "127.0.0.1",
    port: int = 8765,
    service: EngineService | None = None,
) -> ThreadingHTTPServer:
    service = service or EngineService.from_runtime()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self._send_service_response("GET", self.path, b"")

        def do_POST(self) -> None:
            content_length = _parse_content_length(self.headers.get("Content-Length"))
            if content_length is None:
                self._send_json_response(400, {"status": "bad_request"})
                return

            body = self.rfile.read(content_length)
            self._send_service_response("POST", self.path, body)

        def _send_service_response(self, method: str, path: str, body: bytes) -> None:
            status, payload = service.handle(method, path, body)
            self._send_json_response(status, payload)

        def _send_json_response(self, status: int, payload: dict) -> None:
            response = encode_json(payload)
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(response)))
            self.end_headers()
            self.wfile.write(response)

        def log_message(self, format: str, *args: object) -> None:
            return

    return ThreadingHTTPServer((host, port), Handler)


def run_http_service(host: str = "127.0.0.1", port: int = 8765) -> None:
    with make_http_server(host=host, port=port) as httpd:
        httpd.serve_forever()
