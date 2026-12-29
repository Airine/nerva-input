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


def test_persistent_bridge_resets_across_bilingual_and_cancelled_input(tmp_path, monkeypatch):
    from best_input_method.baseline import RimeBaselineAdapter
    from best_input_method.service.server import EngineService

    root = Path("tools/rime_bridge").resolve()
    binary = root / "build/best-input-rime-bridge"
    if not binary.is_file() or not (root / "rime-data").is_dir():
        pytest.skip("Build the Rime bridge and fetch pinned data for integration coverage.")
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR", str(root / "rime-data"))
    monkeypatch.setenv("BEST_INPUT_METHOD_RIME_USER_DATA_DIR", str(tmp_path / "clean"))
    monkeypatch.setenv("BEST_INPUT_METHOD_RIME_STREAM", "1")
    bridge = RimeBaselineAdapter(command=str(binary), timeout_seconds=45)
    service = EngineService.for_test(baseline=bridge)
    try:
        raw = "huizenmeyangbiruwoguyidocuoyigezi"
        text = "会怎么样比如我故意打错一个字"
        for typed, expected in [
            (raw, text), (raw.replace("zenme", "zenm"), text),
            ("woshishi ruguo you typo " + raw, "我试试 如果 有 typo " + text),
            ("woguyi docuo yigezi", "我故意打错一个字"),
            ("dacuoyidiandiandoubuxingma rime", "打错一点点都不行吗 rime"),
            ("docuo", "打错"), ("nihso", "你好"), ("zhongwne", "中文"),
            ("pinyni", "拼音"), ("yigeiz", "一个字"), ("zenmyang", "怎么样"),
        ]:
            assert service.engine.decode(typed)[0].text == expected
        for _ in range(2):
            assert bridge.decode_pinyin("nihao.wo").candidates[0].text == "你好.我"
            assert bridge.decode_pinyin("wo{BackSpace}").candidates[0].text == "wo{BackSpace}"
            for line in Path("fixtures/composition_cases.jsonl").read_text().splitlines():
                sample = json.loads(line)
                code, answer = service.handle("POST", "/decode", json.dumps({"raw": sample["raw"]}).encode())
                assert code == 200 and answer["candidates"][0]["text"] == sample["expected"]
    finally:
        bridge.close()
