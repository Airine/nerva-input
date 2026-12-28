"""Headless test launcher. Use real --stdio dispatch and a deterministic Rime stand-in."""
import os
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "src"))
sys.path.insert(0, str(root / "tools/packaging"))
from engine_main import EngineService, serve_pipe

assert sys.argv[1:] == ["--stdio"]
home = Path.home()
assert (home / "synthetic.gguf").exists()
os.environ.update(
    BEST_INPUT_METHOD_AI="local",
    BEST_INPUT_METHOD_LLAMA_SERVER=str(Path(__file__).with_name("mock_llama_server.py")),
    BEST_INPUT_METHOD_GGUF=str(home / "synthetic.gguf"),
)
serve_pipe(EngineService.for_test(), sys.stdin.buffer, sys.stdout.buffer)
