import json
from pathlib import Path
import subprocess

import pytest


def test_rime_bridge_sources_define_expected_contract():
    root = Path("tools/rime_bridge")

    main = (root / "main.cpp").read_text(encoding="utf-8")
    cmake = (root / "CMakeLists.txt").read_text(encoding="utf-8")

    assert "rime_get_api" in main
    assert "simulate_key_sequence" not in main
    assert "api->process_key" in main
    assert "api->get_commit" in main
    assert "api->free_commit" in main
    assert "get_context" in main
    assert "candidates" in main
    assert "find_library" in cmake
    assert "RIME_LIBRARY" in cmake


def test_real_bridge_keeps_committed_prefix_and_literal_braces(tmp_path):
    root = Path("tools/rime_bridge").resolve()
    binary = root / "build/best-input-rime-bridge"
    if not binary.is_file() or not (root / "rime-data").is_dir():
        pytest.skip("Build the Rime bridge and fetch the pinned data for integration coverage.")
    env = {
        "HOME": str(tmp_path), "PATH": "/usr/bin:/bin",
        "BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR": str(root / "rime-data"),
        "BEST_INPUT_METHOD_RIME_USER_DATA_DIR": str(tmp_path / "fresh-rime"),
    }

    def candidates(raw):
        result = subprocess.run(
            [binary, "--stdin"], input=raw + "\n", env=env, timeout=90, check=True,
            text=True, capture_output=True,
        )
        return json.loads(result.stdout)["candidates"]

    for mark in (",", ".", "!"):
        assert candidates("nihao" + mark)[0] == "你好" + mark
        following = candidates("nihao" + mark + "wo")
        assert following[0] == "你好" + mark + "我"
        assert all(item.startswith("你好" + mark) for item in following)
    for literal in ("wo{BackSpace}", "wo{Return}", "wo{", "wo}"):
        assert candidates(literal) == [literal]
