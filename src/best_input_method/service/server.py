import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import perf_counter

from pydantic import ValidationError

from best_input_method.baseline import (
    BaselineAdapter,
    MockBaselineAdapter,
    create_baseline_runtime,
)
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.service.models import DecodeRequest, DecodeResponse


class EngineService:
    def __init__(
        self,
        baseline: BaselineAdapter,
        lexicon: EnglishLexicon,
        baseline_name: str = "mock",
    ) -> None:
        self.baseline_name = baseline_name
        self.engine = CompositionEngine(baseline, lexicon)

    @classmethod
    def for_test(
        cls,
        baseline: BaselineAdapter | None = None,
        lexicon: EnglishLexicon | None = None,
    ) -> "EngineService":
        return cls(
            baseline=baseline or MockBaselineAdapter(),
            lexicon=lexicon or EnglishLexicon.default(),
            baseline_name="mock",
        )

    def handle(self, method: str, path: str, body: bytes) -> tuple[int, dict]:
        if method == "GET" and path == "/health":
            return 200, {"status": "ok", "baseline": self.baseline_name}

        if method == "POST" and path == "/decode":
            return self._handle_decode(body)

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
) -> ThreadingHTTPServer:
    baseline_runtime = create_baseline_runtime()
    service = EngineService(
        baseline=baseline_runtime.adapter,
        lexicon=EnglishLexicon.default(),
        baseline_name=baseline_runtime.name,
    )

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

    Handler.service = service
    return ThreadingHTTPServer((host, port), Handler)


def run_http_service(host: str = "127.0.0.1", port: int = 8765) -> None:
    with make_http_server(host=host, port=port) as httpd:
        httpd.serve_forever()
