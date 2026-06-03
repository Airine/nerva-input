from pathlib import Path


def test_rime_bridge_sources_define_expected_contract():
    root = Path("tools/rime_bridge")

    main = (root / "main.cpp").read_text(encoding="utf-8")
    cmake = (root / "CMakeLists.txt").read_text(encoding="utf-8")

    assert "rime_get_api" in main
    assert "simulate_key_sequence" in main
    assert "get_context" in main
    assert "candidates" in main
    assert "find_library" in cmake
    assert "RIME_LIBRARY" in cmake
