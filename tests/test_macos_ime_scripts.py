import plistlib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_best_input_ime_build_script_declares_installable_bundle_layout():
    script = ROOT / "scripts" / "build-best-input-ime-app.sh"

    assert script.exists()

    text = script.read_text()
    assert "macos/BestInputIME" in text
    assert ".release/BestInputIME.app" in text
    assert "Sources/BestInputIME/Info.plist" in text
    assert "Sources/BestInputIME/BestInput.tiff" in text
    assert "Sources/BestInputIME/BestInputIMEExtension.entitlements" in text
    assert "codesign --force --deep --sign" in text
    assert '--entitlements "$ENTITLEMENTS"' in text


def test_best_input_ime_install_script_uses_user_input_methods_directory():
    script = ROOT / "scripts" / "install-best-input-ime.sh"

    assert script.exists()

    text = script.read_text()
    assert "build-best-input-ime-app.sh" in text
    assert "$HOME/Library/Input Methods" in text
    assert "BestInputIME.app" in text
    assert "pkill -x BestInputIME" in text
    assert "register-best-input-ime.sh" in text
    assert "install-best-input-engine-agent.sh" in text
    assert ".build/xcode-ime/Best Input.app" in text


def test_engine_launch_agent_installer_starts_local_candidate_service():
    script = ROOT / "scripts" / "install-best-input-engine-agent.sh"

    assert script.exists()

    text = script.read_text()
    assert "com.bestinput.engine.plist" in text
    assert "python -m best_input_method serve" in text
    assert "sys.executable" in text
    assert "launchctl bootstrap" in text
    assert "launchctl kickstart" in text
    assert "BEST_INPUT_METHOD_SERVICE_PORT" in text
    assert "127.0.0.1:8765/health" in text
    assert "--noproxy '*'" in text


def test_best_input_ime_registration_script_uses_text_input_sources_api():
    script = ROOT / "scripts" / "register-best-input-ime.sh"

    assert script.exists()

    text = script.read_text()
    assert "import Carbon" in text
    assert "TISRegisterInputSource" in text
    assert "TISEnableInputSource" in text
    assert "parentInputMethod" in text
    assert "visibleInputMode" in text
    assert "TISEnableInputSource(parentInputMethod)" in text
    assert "TISEnableInputSource(visibleInputMode)" in text
    assert "parentBeforeEnable=" in text
    assert "parentAfterEnable=" in text
    assert "visibleBeforeEnable=" in text
    assert "visibleAfterEnable=" in text
    assert "com.bestinput.inputmethod.bestinput" in text
    assert "com.bestinput.inputmethod.bestinput.BestInput" in text
    assert "AppleEnabledInputSources" in text
    assert "Keyboard Input Method" in text


def test_best_input_ime_diagnose_script_reports_tis_and_hitoolbox_state():
    script = ROOT / "scripts" / "diagnose-best-input-ime.sh"

    assert script.exists()

    text = script.read_text()
    assert "TISCreateInputSourceList" in text
    assert "kTISPropertyInputSourceIsEnabled" in text
    assert "kTISPropertyInputSourceIsSelectCapable" in text
    assert "AppleEnabledInputSources" in text
    assert "enabledListContainsBestInputParent" in text
    assert "parentTisSourceFound" in text
    assert "visibleTisSourceFound" in text
    assert "parentTisEnabled" in text
    assert "visibleTisEnabled" in text
    assert "visibleTisBundleID" in text
    assert "visibleTisLanguages" in text
    assert "visibleTisASCIICapable" in text
    assert "visibleTisEnableCapable" in text
    assert "TISSelectInputSource" in text
    assert "InputMethodConnectionName" in text
    assert "codesign -d --entitlements" in text
    assert "machRegisterEntitlementContainsConnection" in text
    assert "lsregister" in text


def test_best_input_ime_refresh_script_restarts_input_source_agents_and_probes():
    script = ROOT / "scripts" / "refresh-best-input-ime-session.sh"

    assert script.exists()

    text = script.read_text()
    assert "TextInputMenuAgent" in text
    assert "TextInputSwitcher" in text
    assert "keyboardservicesd" in text
    assert "diagnose-best-input-ime.sh" in text
    assert "--probe-select" in text
    assert "set +e" in text
    assert "set -e" in text
    assert "probe_status=$?" in text
    assert "parentTisEnabled" in text
    assert "visibleTisEnabled" in text
    assert "This is not an Input Monitoring requirement" in text
    assert 'exit "$probe_status"' in text


def test_macos_product_smoke_uses_native_ime_and_companion_paths():
    script = ROOT / "scripts" / "smoke-macos-product.sh"

    assert script.exists()

    text = script.read_text()
    assert "macos/BestInputIME" in text
    assert "macos/BestInputCompanion" in text
    assert "swift test" in text
    assert "build-best-input-ime-app.sh" in text
    assert "build-flow-companion-app.sh" in text
    assert "BEST_INPUT_SMOKE_INSTALL" in text
    assert "BEST_INPUT_SMOKE_PROBE" in text
    assert "diagnose-best-input-ime.sh" in text
    assert "--probe-select" in text
    assert "build-macos-ime.sh" not in text


def test_native_ime_e2e_verification_script_gates_real_app_testing_on_probe():
    script = ROOT / "scripts" / "verify-native-ime-e2e.sh"

    assert script.exists()

    text = script.read_text()
    assert "install-flow-companion-app.sh" in text
    assert "install-best-input-ime.sh" in text
    assert "diagnose-best-input-ime.sh" in text
    assert "com.bestinput.companion" in text
    assert "urlForApplication(withBundleIdentifier:" in text
    assert "/health" in text
    assert "/decode" in text
    assert "--noproxy '*'" in text
    assert "wozaixie code review" in text
    assert "python -m best_input_method serve" in text
    assert "--probe-select" in text
    assert "TextEdit" in text
    assert "Chrome" in text
    assert "Visual Studio Code" in text
    assert "requiresInputFocus=false" in text
    assert "Input Monitoring" in text
    assert "parentTisEnabled" in text
    assert "visibleTisEnabled" in text


def test_native_ime_textedit_smoke_verifies_real_app_commit_path():
    script = ROOT / "scripts" / "verify-native-ime-textedit.sh"

    assert script.exists()

    text = script.read_text()
    assert "install-flow-companion-app.sh" in text
    assert "install-best-input-ime.sh" in text
    assert "diagnose-best-input-ime.sh" in text
    assert "--probe-select" in text
    assert "TISSelectInputSource" in text
    assert "com.bestinput.inputmethod.bestinput.BestInput" in text
    assert "BEST_INPUT_KEEP_SOURCE" in text
    assert "keepingInputSource=" in text
    assert "restoreInputSource=" in text
    assert "TextEdit" in text
    assert "System Events" in text
    assert "wozaixie code review" in text
    assert "我在写 code review" in text
    assert "BestInputCompanion" in text
    assert "requiresInputFocus=false" in text


def test_select_best_input_ime_script_leaves_best_input_selected_for_manual_testing():
    script = ROOT / "scripts" / "select-best-input-ime.sh"

    assert script.exists()

    text = script.read_text()
    assert "diagnose-best-input-ime.sh" in text
    assert "--probe-select" not in text
    assert "TISSelectInputSource" in text
    assert "com.bestinput.inputmethod.bestinput.BestInput" in text
    assert "selectedInputSource=" in text
    assert "Best Input is selected" in text


def test_flow_companion_install_script_registers_launch_services_bundle():
    script = ROOT / "scripts" / "install-flow-companion-app.sh"

    assert script.exists()

    text = script.read_text()
    assert "build-flow-companion-app.sh" in text
    assert "$HOME/Applications" in text
    assert "BestInputCompanion.app" in text
    assert "lsregister" in text


def test_best_input_ime_xcode_project_includes_composition_sources():
    project = ROOT / "macos" / "BestInputIME" / "BestInputIME.xcodeproj" / "project.pbxproj"

    text = project.read_text()
    assert "BestInputComposition.swift" in text
    assert "BestInputInputSession.swift" in text
    assert "FlowBarSnapshotPublisher.swift" in text
    assert "CODE_SIGN_ENTITLEMENTS = Sources/BestInputIME/BestInputIMEExtension.entitlements;" in text


def test_best_input_ime_connection_name_matches_entitlement():
    source_dir = ROOT / "macos" / "BestInputIME" / "Sources" / "BestInputIME"
    info = plistlib.loads((source_dir / "Info.plist").read_bytes())
    entitlements = plistlib.loads((source_dir / "BestInputIMEExtension.entitlements").read_bytes())

    connection_name = info["InputMethodConnectionName"]
    mach_names = entitlements["com.apple.security.temporary-exception.mach-register.global-name"]

    assert mach_names == [connection_name]
    assert connection_name == "com.bestinput.inputmethod.bestinput_Connection"
