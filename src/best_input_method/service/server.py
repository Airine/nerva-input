import asyncio
import json
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import perf_counter

import httpx
from pydantic import ValidationError

from best_input_method.baseline import (
    BaselineAdapter,
    MockBaselineAdapter,
    create_baseline_runtime,
)
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.llm.deepseek import OpenAICompatClient
from best_input_method.llm import recovery
from best_input_method.llm.operations import PROMPTS, checked_candidates, completion, protected
from best_input_method.llm.runtime import ModelHost
from best_input_method.service.models import DecodeRequest, DecodeResponse, EnhancementRequest


class EngineService:
    def __init__(
        self,
        baseline: BaselineAdapter,
        lexicon: EnglishLexicon,
        baseline_name: str = "mock",
        client: OpenAICompatClient | None = None,
    ) -> None:
        self.client = client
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

        if method == "POST" and path in PROMPTS:
            return asyncio.run(self.enhance(path, body, self.client))

        return 404, {"status": "not_found"}

    async def enhance(self, path: str, body: bytes, client: OpenAICompatClient | None,
                      http: httpx.AsyncClient | None = None, unavailable: str = "unavailable",
                      *, host: ModelHost | None = None) -> tuple[int, dict]:
        try:
            request = EnhancementRequest.model_validate_json(body)
            if path == "/rerank" and (not request.raw or not request.candidates):
                raise ValueError
            if path == "/rewrite" and not request.text:
                raise ValueError
            if any(not t or len(t) > 8192 for t in request.candidates):
                raise ValueError
        except ValueError:
            return 400, {"status": "bad_request", "candidates": []}

        start = perf_counter()
        candidates = [{"text": t, "source": "baseline"} for t in request.candidates] if path == "/rerank" else []
        local = client.local if client else host is not None and host.server is not None
        repair = recovery.plan(request, protected(request)) if local and path == "/rerank" else None
        if local and not repair and len(candidates) == 1:
            return 200, {"candidates": candidates, "status": "ok", "latency_ms": (perf_counter() - start) * 1000}
        if host:
            host.touch()
        status = host.status if host else unavailable
        if client and client.is_configured:
            try:
                timeout = 0.65 if path == "/rerank" and not repair else 2.5
                async with asyncio.timeout(min(timeout, client.settings.timeout_seconds)):
                    # Only recovery needs short dictionary lookups. Keep the
                    # pipe reader free for new decodes and cancellation.
                    hints = await asyncio.to_thread(repair.hints, self.engine.baseline.probe_pinyin) if repair else None
                    payload = completion(client, path, request, hints=hints)
                    if http is None:
                        async with httpx.AsyncClient(trust_env=False) as temporary:
                            result = await client.request(temporary, payload)
                    else:
                        result = await client.request(http, payload)
                    accepted = checked_candidates(path, request, result, cloud=not client.local)
                    status = "rejected"
                    if accepted:
                        candidates = [{"text": c.text, "source": c.source} for c in accepted]
                        status = "ok"
            except (TimeoutError, httpx.TimeoutException):
                status = "timeout"
            except (httpx.HTTPError, ValueError, RuntimeError, OSError):
                status = "unavailable"
        return 200, {"candidates": candidates, "status": status, "latency_ms": (perf_counter() - start) * 1000}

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


MAX_REQUEST_BYTES = 64 * 1024


def validate_address(host: str, port: int, *, allow_ephemeral: bool = False) -> None:
    if host not in {"127.0.0.1", "localhost"}:
        raise ValueError("Only IPv4 loopback is supported")
    if not (0 if allow_ephemeral else 1) <= port <= 65535:
        raise ValueError("Invalid service port")


def _parse_content_length(header_value: str | None) -> int | None:
    if header_value is None:
        return 0
    if len(header_value) > 10 or not header_value.isascii() or not header_value.isdecimal():
        return None
    return int(header_value)


class _EngineHTTPServer(ThreadingHTTPServer):
    # A slow bridge or model call must never spawn unlimited threads.
    def __init__(self, *args, **kwargs) -> None:
        self._slots = threading.BoundedSemaphore(12)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        if not self._slots.acquire(blocking=False):
            try:
                request.sendall(b"HTTP/1.0 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n")
            except OSError:
                pass
            finally:
                self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()


def make_http_server(
    host: str = "127.0.0.1",
    port: int = 8765,
    service: EngineService | None = None,
    *,
    token: str | None = None,
) -> ThreadingHTTPServer:
    validate_address(host, port, allow_ephemeral=True)
    if service is None:
        runtime = create_baseline_runtime()
        service = EngineService(
            baseline=runtime.adapter,
            lexicon=EnglishLexicon.default(),
            baseline_name=runtime.name,
        )

    class Handler(BaseHTTPRequestHandler):
        timeout = 3

        def do_GET(self) -> None:
            if self._authorized():
                self._send_service_response("GET", self.path, b"")

        def do_POST(self) -> None:
            if not self._authorized():
                return
            lengths = self.headers.get_all("Content-Length", [])
            content_length = _parse_content_length(lengths[0]) if len(lengths) == 1 else None
            if content_length is None or "Transfer-Encoding" in self.headers:
                self._send_json_response(400, {"status": "bad_request"})
                return
            if content_length > MAX_REQUEST_BYTES:
                self._send_json_response(413, {"status": "payload_too_large"})
                return
            if self.headers.get_content_type() != "application/json":
                self._send_json_response(415, {"status": "unsupported_media_type"})
                return
            try:
                body = self.rfile.read(content_length)
            except TimeoutError:
                self._send_json_response(408, {"status": "timeout"})
                return
            if len(body) != content_length:
                self._send_json_response(400, {"status": "bad_request"})
                return
            self._send_service_response("POST", self.path, body)

        def _authorized(self) -> bool:
            # The desktop main process and the native IME are not browser origins.
            allowed = {"127.0.0.1", "localhost"}
            hosts = allowed | {f"{name}:{self.server.server_port}" for name in allowed}
            if self.headers.get("Host") not in hosts or "Origin" in self.headers:
                self._send_json_response(403, {"status": "forbidden"})
                return False
            if token is not None and not secrets.compare_digest(
                self.headers.get("Authorization", "").encode(), f"Bearer {token}".encode()
            ):
                self._send_json_response(401, {"status": "unauthorized"})
                return False
            return True

        def _send_service_response(self, method: str, path: str, body: bytes) -> None:
            status, payload = service.handle(method, path, body)
            self._send_json_response(status, payload)

        def _send_json_response(self, status: int, payload: dict) -> None:
            response = encode_json(payload)
            try:
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(response)))
                self.end_headers()
                self.wfile.write(response)
            except (ConnectionError, TimeoutError):
                # A more recent keystroke may already have cancelled the request.
                return

        def log_message(self, format: str, *args: object) -> None:
            return

    Handler.service = service
    return _EngineHTTPServer(("127.0.0.1", port), Handler)


def run_http_service(host: str = "127.0.0.1", port: int = 8765) -> None:
    with make_http_server(host=host, port=port) as httpd:
        httpd.serve_forever()
