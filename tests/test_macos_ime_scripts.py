"""Native distribution contracts. None of these tests select a source or launch a desktop app."""

import plistlib
import subprocess
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
SETUP = ROOT / "macos/BestInputSetup/Sources/BestInputSetup"
IME = ROOT / "macos/BestInputIME/Sources/BestInputIME"
TRANSPORT = ROOT / "macos/BestInputTransport/Sources/BestInputTransport/FlowBarTransport.swift"


@pytest.mark.parametrize("script", sorted(SCRIPTS.glob("*.sh")), ids=lambda path: path.name)
def test_native_scripts_parse_and_never_remove_documents_or_bypass_signatures(script):
    subprocess.run(["bash", "-n", script], check=True)
    text = script.read_text()
    for forbidden in ("close every document", "pkill", "rm -rf", "xattr -", "codesign --force --deep", "osascript"):
        assert forbidden not in text


@pytest.mark.parametrize("script", [
    "build-best-input-ime-app.sh", "build-flow-companion-app.sh", "build-macos-ime.sh",
    "install-macos-ime.sh", "install-best-input-ime.sh", "install-flow-companion-app.sh",
    "register-best-input-ime.sh", "install-best-input-engine-agent.sh", "select-best-input-ime.sh",
])
def test_legacy_entry_points_require_an_explicit_action(script, tmp_path):
    result = subprocess.run(
        ["bash", SCRIPTS / script], capture_output=True, text=True,
        env={"HOME": str(tmp_path), "PATH": "/bin:/usr/bin"},
    )
    assert result.returncode in (2, 64)
    assert list(tmp_path.iterdir()) == []


def test_only_installer_registers_and_never_forces_selection():
    system = (SETUP / "SystemSetup.swift").read_text()
    assert "TISRegisterInputSource" in system
    assert "TISEnableInputSource" in system and "TISDisableInputSource" in system
    assert "TISSelectInputSource" not in system
    assert "setPersistentDomain" not in system
    assert '"bootstrap"' in system and '"bootout"' in system
    assert "signedRequirement" in system
    assert '"--verify", "--deep", "--strict"' in system
    installation = (SETUP / "InstallPlan.swift").read_text()
    assert "Library/Input Methods/BestInputIME.app" in installation
    assert "Applications/BestInputCompanion.app" in installation
    assert "Library/LaunchAgents/" in installation
    assert '"MachServices": [FlowBarPeer.service: true]' in installation
    assert "--flow-agent" in installation
    assert "nerva-backup-" in installation


def test_diagnostics_report_tis_and_agent_without_changing_the_selected_source():
    text = (SCRIPTS / "diagnose-best-input-ime.sh").read_text()
    for expected in (
        "TISCreateInputSourceList", "kTISPropertyInputSourceIsEnabled", "kTISPropertyInputSourceIsSelectCapable",
        "AppleEnabledInputSources", "parentTisSourceFound", "visibleTisBundleID", "visibleTisLanguages",
        "visibleTisASCIICapable", "visibleTisEnableCapable", "flowAgentLoaded", "codesign -d --entitlements",
        "machRegisterEntitlementContainsConnection", "lsregister",
    ):
        assert expected in text
    assert "TISSelectInputSource" not in text


def test_product_smoke_is_headless_even_when_legacy_environment_flags_are_set():
    text = (SCRIPTS / "smoke-macos-product.sh").read_text()
    for name in ("BestInputIME", "BestInputCompanion", "BestInputTransport", "BestInputSetup",
                 "swift test", "build-native-dmg.sh", "--dry-run", "BEST_INPUT_METHOD_RIME_USER_DATA_DIR"):
        assert name in text
    for forbidden in ("install-", "BEST_INPUT_SMOKE_INSTALL", "BEST_INPUT_SMOKE_PROBE", "--probe-select", "launchctl"):
        assert forbidden not in text


def test_installed_e2e_checks_signatures_and_engine_and_leaves_gui_steps_manual():
    text = (SCRIPTS / "verify-native-ime-e2e.sh").read_text()
    assert "--check-engine" in text
    assert "stapler validate" in text and "spctl -a" in text
    assert "diagnose-best-input-ime.sh" in text
    assert "launchctl print" in text
    assert "127.0.0.1" not in text and "--probe-select" not in text
    manual = (SCRIPTS / "verify-native-ime-textedit.sh").read_text()
    assert "TextEdit" in manual and "Chrome" in manual and "Visual Studio Code" in manual
    assert "wozaixie code review" in manual and "我在写 code review" in manual
    assert "System Events" not in manual


def test_native_packaging_builds_release_products_and_embeds_the_verified_runtime():
    build = (ROOT / "tools/packaging/build_native.py").read_text()
    assert '"--show-bin-path"' in build and '"release"' in build
    assert 'signer.sign(ime, entitlements=ENTITLEMENTS)' in build
    assert "build_runtime(resources, signer)" in build
    assert "InfoPlist.strings" in build
    assert "Contents/Helpers" in build
    assert build.index("signer.sign(companion)") < build.index("signer.sign(setup)")
    assert build.index("signer.sign(setup)") < build.index("release.finish(")


def test_xcode_includes_swiftpm_composition_and_transport_sources():
    text = (ROOT / "macos/BestInputIME/BestInputIME.xcodeproj/project.pbxproj").read_text()
    for name in ("BestInputComposition.swift", "BestInputInputSession.swift", "FlowBarSnapshotPublisher.swift",
                 "FlowBarTransport.swift", "Sources/BestInputIME/BestInputIMEExtension.entitlements"):
        assert name in text


def test_xcode_bundles_the_same_ime_icons_as_the_installer():
    project = ROOT / "macos/BestInputIME"
    text = (project / "BestInputIME.xcodeproj/project.pbxproj").read_text()
    info = plistlib.loads((IME / "Info.plist").read_bytes())
    menu, app = info["tsInputMethodIconFileKey"], info["CFBundleIconFile"]
    assert f"{menu} in Resources" in text and f"path = {menu};" in text
    assert f"{app} in Resources" in text and f"path = ../Branding/{app};" in text
    assert f'"{menu}"' in (project / "Package.swift").read_text()


def test_ime_mach_names_and_peer_identity_are_bound_without_network_access():
    info = plistlib.loads((IME / "Info.plist").read_bytes())
    entitlements = plistlib.loads((IME / "BestInputIMEExtension.entitlements").read_bytes())
    connection = info["InputMethodConnectionName"]
    assert connection == "com.bestinput.inputmethod.bestinput_Connection"
    assert entitlements["com.apple.security.temporary-exception.mach-register.global-name"] == [connection]
    assert entitlements["com.apple.security.temporary-exception.mach-lookup.global-name"] == [
        "com.bestinput.companion.flowbar"
    ]
    assert entitlements["com.apple.security.app-sandbox"]
    assert not entitlements.get("com.apple.security.network.client")
    transport = TRANSPORT.read_text()
    assert info["CFBundleIdentifier"] in transport
    assert "setCodeSigningRequirement(" in transport and "setConnectionCodeSigningRequirement(" in transport
    assert "DistributedNotificationCenter" not in (IME / "FlowBarSnapshotPublisher.swift").read_text()
    assert "URLSession" not in (IME / "EngineClient.swift").read_text()
