"""Pinned text-only Unsloth GGUFs. Download is only reachable from an explicit CLI action."""
from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import shutil
import sys

import httpx

from best_input_method.config import DEFAULT_LOCAL_MODEL


@dataclass(frozen=True)
class Model:
    name: str
    revision: str
    size: int
    sha256: str

    @property
    def filename(self) -> str:
        return f"{self.name}-Q4_K_M.gguf"

    @property
    def url(self) -> str:
        return f"https://huggingface.co/unsloth/{self.name}-GGUF/resolve/{self.revision}/{self.filename}"

    def verified(self, path: Path) -> bool:
        if not path.is_file() or path.stat().st_size != self.size:
            return False
        with path.open("rb") as stream:
            return hashlib.file_digest(stream, "sha256").hexdigest() == self.sha256


DEFAULT_MODEL = DEFAULT_LOCAL_MODEL
MODELS = {m.name.lower(): m for m in (
    Model("Qwen3.5-4B", "e87f176479d0855a907a41277aca2f8ee7a09523", 2740937888,
          "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"),
    Model("Qwen3-4B-Instruct-2507", "a06e946bb6b655725eafa393f4a9745d460374c9", 2497281120,
          "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597"),
    Model("Qwen3.5-2B", "f6d5376be1edb4d416d56da11e5397a961aca8ae", 1280835840,
          "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"),
    Model("Qwen3.5-9B", "3885219b6810b007914f3a7950a8d1b469d598a5", 5680522464,
          "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8"),
)}


def model_dir() -> Path:
    return Path.home() / "Library/Application Support/Nerva Input Native/models"


def executable() -> Path | None:
    paths = [
        Path(sys.executable).resolve().with_name("llama-server"),
        Path(os.environ.get("BEST_INPUT_METHOD_LLAMA_SERVER", "")).expanduser(),
        Path("/opt/homebrew/bin/llama-server"), Path("/usr/local/bin/llama-server"),
        Path(shutil.which("llama-server") or ""),
    ]
    return next((p for p in paths if p.is_absolute() and p.is_file() and os.access(p, os.X_OK)), None)


@contextmanager
def _https_stream(client: httpx.Client, url: str, headers: dict[str, str]):
    # Check each redirect before sending the next request, including range resumes.
    request = client.build_request("GET", url, headers=headers)
    for _ in range(client.max_redirects + 1):
        if request.url.scheme != "https":
            raise ValueError("Insecure model redirect")
        response = client.send(request, stream=True, follow_redirects=False)
        try:
            if response.url.scheme != "https":
                raise ValueError("Insecure model URL")
            if response.next_request is None:
                yield response
                return
            request = response.next_request
        finally:
            response.close()
    raise ValueError("Too many model redirects")


def download(model: Model, directory: Path, client: httpx.Client) -> Path:
    if directory.is_symlink():
        raise ValueError("Symlink in model directory")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    dest = directory / model.filename
    part = dest.with_suffix(".gguf.part")
    if dest.is_symlink() or part.is_symlink():
        raise ValueError("Symlink in model download path")
    if dest.exists():
        if model.verified(dest):
            return dest
        raise ValueError("Existing file failed verification")
    offset = part.stat().st_size if part.exists() else 0
    if offset > model.size:
        raise ValueError("Invalid partial file size")
    if shutil.disk_usage(directory).free < model.size - offset:
        raise OSError("Not enough free space")
    if offset < model.size:
        headers = {"Accept-Encoding": "identity"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        with _https_stream(client, model.url, headers) as response:
            response.raise_for_status()
            if response.status_code == 200:
                offset = 0  # mirror ignored Range
            elif (response.status_code != 206 or
                  response.headers.get("Content-Range") != f"bytes {offset}-{model.size - 1}/{model.size}"):
                raise ValueError("Unexpected download range")
            with part.open("ab" if offset else "wb") as stream:
                for block in response.iter_bytes(1024 * 1024):
                    if stream.tell() + len(block) > model.size:
                        raise ValueError("Oversized model")
                    stream.write(block)
    if part.stat().st_size < model.size:
        raise ValueError("Incomplete download")
    if not model.verified(part):
        part.unlink()
        raise ValueError("Model SHA-256 mismatch")
    part.replace(dest)
    return dest
