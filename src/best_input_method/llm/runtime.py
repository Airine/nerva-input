"""The Companion owns this runtime through its private engine pipe. No service discovery."""
import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass
import os
from pathlib import Path
import secrets
import socket
import subprocess
from time import monotonic

import httpx

from best_input_method.llm.deepseek import OpenAICompatClient
from best_input_method.llm.models import DEFAULT_MODEL, MODELS, Model, executable, model_dir
from best_input_method.llm.operations import PROMPTS, completion
from best_input_method.service.models import EnhancementRequest


@dataclass(frozen=True)
class LocalServer:
    binary: Path
    weights: Path
    manifest: Model | None

    @classmethod
    def discover(cls, name: str | None = None) -> "LocalServer | None":
        binary = executable()
        custom = os.environ.get("BEST_INPUT_METHOD_GGUF") if not name else None
        model = MODELS.get(name or os.environ.get("BEST_INPUT_METHOD_LOCAL_MODEL", DEFAULT_MODEL))
        if not binary or (not custom and not model):
            return None
        path = Path(custom).expanduser() if custom else model_dir() / model.filename
        if not path.is_absolute() or path.suffix.lower() != ".gguf" or not path.is_file():
            return None
        return cls(binary, path, None if custom else model)

    @asynccontextmanager
    async def running(self, http: httpx.AsyncClient):
        if self.manifest and not await asyncio.to_thread(self.manifest.verified, self.weights):
            raise ValueError("GGUF verification failed")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        # This ephemeral token is never persisted, logged, or included in argv.
        token = secrets.token_hex(32)
        client = OpenAICompatClient(local_port=port, session_token=token)
        process = subprocess.Popen(
            [self.binary, "-m", self.weights, "--host", "127.0.0.1", "--port", str(port),
             "-ngl", "99", "-c", "2048", "-np", "2", "-fa", "on", "--cache-reuse", "16",
             "--chat-template-kwargs", '{"enable_thinking":false}', "--no-webui"],
            env={"HOME": str(Path.home()), "PATH": "/usr/bin:/bin", "LLAMA_API_KEY": token},
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            async with asyncio.timeout(60):
                while process.poll() is None:
                    if await healthy(http, port):
                        break
                    await asyncio.sleep(0.1)
                else:
                    raise RuntimeError("llama-server exited")
                for path in PROMPTS:
                    warmup = completion(client, path, EnhancementRequest(), warm=True)
                    response = await http.post(client.url, headers=client.headers, json=warmup, timeout=15)
                    response.raise_for_status()
                    # One-token warmups need not be complete JSON completions.
                    # Require an actual OpenAI chat choice, not just HTTP 200.
                    body = response.json()
                    choices = body.get("choices") if isinstance(body, dict) else None
                    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
                        raise ValueError("Invalid warmup choices")
                    message = choices[0].get("message")
                    if not isinstance(message, dict) or not isinstance(message.get("content"), str) or not message["content"]:
                        raise ValueError("Invalid warmup content")
                if process.poll() is not None:
                    raise RuntimeError("llama-server exited")
            yield client, process
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    await asyncio.to_thread(process.wait, 0.3)
                except subprocess.TimeoutExpired:
                    pass
                finally:
                    if process.poll() is None:
                        process.kill()
                        process.wait()


async def healthy(http: httpx.AsyncClient, port: int) -> bool:
    if not 1 <= port <= 65535:
        return False
    try:
        response = await http.get(f"http://127.0.0.1:{port}/health", timeout=0.4)
        return response.status_code == 200 and response.json().get("status") == "ok"
    except (httpx.HTTPError, ValueError, AttributeError):
        return False


class ModelHost:
    """One per --stdio connection. Cold starts and idle teardown run off the decode path."""

    def __init__(self, http: httpx.AsyncClient) -> None:
        self.http = http
        self.client: OpenAICompatClient | None = None
        self.server: LocalServer | None = None
        self._task: asyncio.Task | None = None
        self._retry_at = 0.0
        self._active = 0.0
        self.status = "unavailable"
        try:
            mode = os.environ.get("BEST_INPUT_METHOD_AI", "local")
            if mode == "local":
                self.idle = max(5, int(os.environ.get("BEST_INPUT_METHOD_IDLE_SECONDS", "900")))
                self.server = LocalServer.discover()
            elif mode == "deepseek":
                cloud = OpenAICompatClient()
                if cloud.is_configured:
                    self.client = cloud
                    self.status = "ok"
        except (OSError, ValueError, RuntimeError):
            pass  # Invalid optional settings must never disable Rime.

    def touch(self) -> None:
        self._active = monotonic()
        if self.server and (not self._task or self._task.done()) and self._active >= self._retry_at:
            self.status = "loading"
            self._task = asyncio.create_task(self._serve())

    async def _serve(self) -> None:
        try:
            async with self.server.running(self.http) as (client, process):
                self.client, self.status = client, "ok"
                self._active = monotonic()
                while process.poll() is None and monotonic() - self._active < self.idle:
                    await asyncio.sleep(min(1, self.idle))
                self.client = None
                if process.poll() is not None:
                    raise RuntimeError("llama-server exited during inference")
        except (OSError, ValueError, RuntimeError, httpx.HTTPError):
            self._retry_at = monotonic() + 30
        finally:
            self.client, self.status = None, "unavailable"

    async def close(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
