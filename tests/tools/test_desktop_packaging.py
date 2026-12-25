import json
from pathlib import Path


def test_packaged_desktop_defaults_to_rime_runtime():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert 'BEST_INPUT_METHOD_BASELINE: "rime"' in main
    assert 'BEST_INPUT_METHOD_RIME_COMMAND' in main
    assert 'best-input-rime-bridge' in main
    assert 'BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR' in main
    assert 'rime-data' in main


def test_packaging_script_bundles_rime_bridge_and_data():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")
    package_json = Path("apps/desktop/package.json").read_text(encoding="utf-8")

    assert "tools/rime_bridge/build.sh" in script
    assert "best-input-rime-bridge" in script
    assert "rime-data" in script
    assert '"to": "rime-data"' in package_json


def test_packaging_embeds_required_license_config_for_distributable_dmg():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")
    package_json = json.loads(Path("apps/desktop/package.json").read_text(encoding="utf-8"))
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    readme = Path("apps/licensing-worker/README.md").read_text(encoding="utf-8")

    assert "require_commercial_build_env()" in script
    assert "NERVA_ENTITLEMENT_PUBLIC_KEY" in script
    assert "NERVA_LICENSE_API_URL" in script
    assert "NEXT_PUBLIC_NERVA_LICENSE_API_URL" in script
    assert "NERVA_ALLOW_INCOMPLETE_COMMERCIAL_BUILD" in script
    assert "write_packaged_license_config()" in script
    assert "LICENSE_CONFIG_BUILD_DIR" in script
    assert "license.json" in script
    assert script.index("require_commercial_build_env") < script.index('rm -rf "$BUILD_DIR"')
    assert script.index("write_packaged_license_config") < script.index("npm run --prefix")

    assert {"from": "../../build/desktop/config", "to": "config"} in package_json["build"]["extraResources"]
    assert "readPackagedLicenseConfig" in main
    assert 'path.join(process.resourcesPath, "config", "license.json")' in main
    assert "packagedLicenseConfig.licenseApiUrl" in main
    assert "packagedLicenseConfig.entitlementPublicKey" in main
    assert "NERVA_ALLOW_INCOMPLETE_COMMERCIAL_BUILD" in readme


def test_packaging_script_bundles_native_flow_tap_helper():
    package_swift = Path("macos/BestInputCompanion/Package.swift").read_text(
        encoding="utf-8"
    )
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert 'executable(name: "BestInputFlowTap"' in package_swift
    assert 'name: "BestInputFlowTap"' in package_swift
    assert "Sources/BestInputFlowTap" in package_swift
    assert "--product BestInputFlowTap" in script
    assert 'cp "$ROOT_DIR/macos/BestInputCompanion/.build/release/BestInputFlowTap"' in script
    assert "BestInputFlowTap" in main
    assert "startFlowTap" in main
    assert "setFlowTapActive" in main


def test_desktop_package_does_not_duplicate_next_runtime_in_app_asar():
    package_json = json.loads(Path("apps/desktop/package.json").read_text(encoding="utf-8"))
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    next_config = Path("apps/desktop/next.config.mjs").read_text(encoding="utf-8")

    runtime_deps = {"next", "react", "react-dom"}
    production_deps = set(package_json.get("dependencies", {}))
    development_deps = set(package_json.get("devDependencies", {}))

    assert production_deps.isdisjoint(runtime_deps)
    assert runtime_deps.issubset(development_deps)
    assert 'output: "export"' in next_config
    assert '"to": "renderer"' in json.dumps(package_json["build"]["extraResources"])
    assert "Contents/Resources/renderer" in script
    assert ".next/standalone" not in script
    assert 'rsync -a --delete "$NEXT_DIR/node_modules/"' not in script
    assert 'resourcePath("next", "node_modules")' not in main
    assert "startPackagedRenderer" not in main
    assert "registerStaticRendererProtocol" in main
    assert "best-input:decode-input" in main
    assert "best-input:rewrite-text" in main


def test_static_renderer_does_not_define_next_api_routes():
    assert not Path("apps/desktop/src/app/api/engine/decode/route.ts").exists()
    assert not Path("apps/desktop/src/app/api/engine/rewrite/route.ts").exists()

    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    engine_client = Path("apps/desktop/src/features/flow/engineClient.ts").read_text(
        encoding="utf-8"
    )
    assert "decodeInput" in preload
    assert "rewriteText" in preload
    assert "window.bestInput.decodeInput" in engine_client
    assert "window.bestInput.rewriteText" in engine_client


def test_desktop_package_prunes_electron_locales():
    package_json = json.loads(Path("apps/desktop/package.json").read_text(encoding="utf-8"))

    assert package_json["build"]["electronLanguages"] == ["en", "zh_CN", "zh_TW"]


def test_packaging_uses_same_prepared_app_flow_for_signed_and_unsigned_dmg():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")

    assert "prepare_packaged_app()" in script
    assert "sign_prepared_app()" in script
    assert "build_prepackaged_dmg()" in script
    assert "npm run dist:mac" not in script
    assert 'electron_builder_no_sign --mac dmg --prepackaged "$APP_PATH"' in script
    assert 'codesign --force --deep --sign "$SIGNING_IDENTITY"' in script
    assert 'codesign --force --deep --sign -' in script


def test_packaging_uses_stable_local_signing_before_adhoc():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")

    assert "discover_local_signing_identity()" in script
    assert "NERVA_ADHOC_SIGNING" in script
    assert "Developer ID Application" in script
    assert "Apple Development" in script
    assert "SIGNING_TIMESTAMP_MODE" in script
    assert "local_development" in script


def test_packaging_signs_electron_runtime_with_required_entitlements():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")
    entitlements_path = Path("apps/desktop/build/entitlements.mac.plist")

    assert entitlements_path.exists()
    entitlements = entitlements_path.read_text(encoding="utf-8")
    assert "DESKTOP_ENTITLEMENTS" in script
    assert "sign_electron_framework_libraries()" in script
    assert "sign_packaged_resource_binaries()" in script
    assert "Electron Framework.framework/Versions/A/Libraries" in script
    assert 'Contents/Resources/bin' in script
    assert 'file "$binary_path"' in script
    assert '--entitlements "$DESKTOP_ENTITLEMENTS"' in script
    assert "com.apple.security.cs.allow-jit" in entitlements
    assert "com.apple.security.cs.allow-unsigned-executable-memory" in entitlements
    assert "com.apple.security.cs.disable-library-validation" in entitlements


def test_packaging_imports_csc_link_for_post_processed_signing():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")

    assert "CSC_LINK alone cannot re-sign" not in script
    assert "configure_code_signing()" in script
    assert "import_csc_link_certificate()" in script
    assert "cleanup_signing_keychain()" in script
    assert "security create-keychain" in script
    assert "security import" in script
    assert "security find-identity -v -p codesigning" in script
    assert "security set-key-partition-list" in script
    assert "SIGNING_IDENTITY" in script
    assert '--keychain "$TEMP_KEYCHAIN_PATH"' in script
    assert "env -u CSC_LINK -u CSC_NAME -u CSC_KEY_PASSWORD -u CSC_LINK_PASSWORD" in script


def test_engine_packaging_uses_clean_python_venv():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")

    assert "PYTHON_VENV_DIR" in script
    assert "-m venv" in script
    assert "python_bin=\"$PYTHON_VENV_DIR/bin/python\"" in script
    assert "python_bin=\"$HOME/miniconda3/bin/python\"" not in script
    assert "pip install pyinstaller httpx pydantic" in script


def test_engine_packaging_excludes_optional_interactive_modules():
    script = Path("scripts/build-desktop-dmg.sh").read_text(encoding="utf-8")

    assert "PYINSTALLER_EXCLUDES" in script
    for module_name in [
        "textual",
        "pytest",
        "IPython",
        "matplotlib",
        "PIL",
        "numpy",
        "pygame",
    ]:
        assert f"--exclude-module {module_name}" in script


def test_desktop_window_has_draggable_title_safe_region():
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )
    css = Path("apps/desktop/src/app/globals.css").read_text(encoding="utf-8")

    assert "desktop-shell" in dashboard
    assert "desktop-drag-region" in dashboard
    assert "-webkit-app-region: drag" in css
    assert "padding-top: var(--desktop-titlebar-safe)" in css


def test_dashboard_main_content_scrolls_inside_fixed_window():
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )
    css = Path("apps/desktop/src/app/globals.css").read_text(encoding="utf-8")

    assert "desktop-shell h-screen overflow-hidden" in dashboard
    assert "desktop-shell-grid grid min-h-0" in dashboard
    assert "min-h-0 overflow-y-auto p-8" in dashboard
    assert "height: calc(100vh - var(--desktop-titlebar-safe));" in css
    assert "min-height: 0;" in css


def test_onboarding_surfaces_permissions_and_flow_tap_status():
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "OnboardingView" in dashboard
    assert "启动检查" in dashboard
    assert "Input Monitoring" in dashboard
    assert "Accessibility" in dashboard
    assert "openPermissionSettings" in dashboard
    assert "getRuntimeStatus" in preload
    assert "openPermissionSettings" in preload
    assert "best-input:get-runtime-status" in main
    assert "best-input:open-permission-settings" in main
    assert "flowTapPermissionGranted" in main


def test_settings_page_keeps_permission_recovery_entrypoints():
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )
    settings_view = dashboard.split("function SettingsView()", 1)[1].split(
        "function DictionaryView()", 1
    )[0]

    assert "<OnboardingView />" in settings_view
    assert "权限和启动检查" in dashboard
    assert "openPermissionSettings(\"inputMonitoring\")" in dashboard
    assert "openPermissionSettings(\"accessibility\")" in dashboard


def test_dashboard_can_reset_stale_tcc_permission_grants():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )

    assert "best-input:reset-permission-grants" in main
    assert "/usr/bin/tccutil" in main
    assert "Accessibility" in main
    assert "ListenEvent" in main
    assert "resetPermissionGrants" in preload
    assert "resetPermissionGrants" in dashboard
    assert "重置授权记录" in dashboard


def test_runtime_status_recovers_from_stale_flow_tap_permission_state():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "restartFlowTap" in main
    assert "maybeRestartFlowTapForPermissionRecheck" in main
    assert "flowTapPermissionGranted === false" in main
    assert "flowTapPermissionGranted = null" in main
    assert "flowTapLastError = null" in main
    assert "best-input:get-runtime-status" in main
    assert "await refreshRuntimeStatus()" in main


def test_runtime_status_uses_bridge_accessibility_health():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "bridgeAccessibilityTrusted" in main
    assert "refreshBridgeAccessibilityStatus" in main
    assert 'response.error === "accessibility_permission_required"' in main
    assert "bridgeAccessibilityTrusted ?? systemPreferences.isTrustedAccessibilityClient(false)" in main


def test_public_installer_downloads_latest_release_and_locally_signs_app():
    installer_path = Path("apps/desktop/public/install.sh")

    assert installer_path.exists()
    installer = installer_path.read_text(encoding="utf-8")

    assert "NERVA_RELEASE_REPO" in installer
    assert "Airine/nerva-input" in installer
    assert "api.github.com/repos" in installer
    assert "releases/latest" in installer
    assert "browser_download_url" in installer
    assert "SHA256SUMS" in installer
    assert "hdiutil attach" in installer
    assert "ditto" in installer
    assert "Nerva Input.app" in installer
    assert "xattr -dr com.apple.quarantine" in installer
    assert 'codesign --force --deep --sign - "$APP_PATH"' in installer


def test_public_installer_requires_release_checksum_by_default():
    installer = Path("apps/desktop/public/install.sh").read_text(encoding="utf-8")

    assert "NERVA_ALLOW_MISSING_CHECKSUM" in installer
    assert "Missing SHA256SUMS release asset" in installer
    assert "does not include ${asset_name}" in installer
    assert 'shasum -a 256 -c -' in installer


def test_download_page_exposes_origin_aware_one_line_installer():
    page = Path("apps/desktop/src/app/download/page.tsx").read_text(encoding="utf-8")
    command = Path("apps/desktop/src/features/download/InstallCommand.tsx").read_text(
        encoding="utf-8"
    )

    assert "InstallCommand" in page
    assert "临时安装未公证构建" in page
    assert "GitHub Releases" in page
    assert "curl -fsSL" in command
    assert "/install.sh | bash" in command
    assert "window.location.origin" in command
    assert "navigator.clipboard.writeText" in command


def test_public_pricing_and_checkout_success_pages_call_license_worker():
    pricing = Path("apps/desktop/src/app/pricing/page.tsx")
    success = Path("apps/desktop/src/app/checkout/success/page.tsx")
    checkout_component = Path("apps/desktop/src/features/billing/PricingCheckout.tsx")
    success_component = Path("apps/desktop/src/features/billing/CheckoutSuccess.tsx")

    assert pricing.exists()
    assert success.exists()
    assert checkout_component.exists()
    assert success_component.exists()

    pricing_text = pricing.read_text(encoding="utf-8")
    success_text = success.read_text(encoding="utf-8")
    checkout_text = checkout_component.read_text(encoding="utf-8")
    success_component_text = success_component.read_text(encoding="utf-8")

    assert "PricingCheckout" in pricing_text
    assert "CheckoutSuccess" in success_text
    assert "NEXT_PUBLIC_NERVA_LICENSE_API_URL" in checkout_text
    assert "/v1/billing/checkout" in checkout_text
    assert "success_url" in checkout_text
    assert "cancel_url" in checkout_text
    assert "window.location.origin" in checkout_text
    assert "/v1/billing/checkout-success" in success_component_text
    assert "session_id" in success_component_text
    assert "license_key" in success_component_text
    assert "navigator.clipboard.writeText" in success_component_text
    assert "nerva://activate" in success_component_text
    assert "Activate in Nerva Input" in success_component_text


def test_desktop_registers_activation_deep_link_for_checkout_success():
    package_json = json.loads(Path("apps/desktop/package.json").read_text(encoding="utf-8"))
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )

    assert package_json["build"]["protocols"][0]["schemes"] == ["nerva"]
    assert "app.setAsDefaultProtocolClient" in main
    assert "app.on(\"open-url\"" in main
    assert "app.on(\"second-instance\"" in main
    assert "handleActivationDeepLink" in main
    assert "nerva://activate" in main
    assert "activateLicense({ licenseKey" in main
    assert "best-input:license-status-updated" in main
    assert "onLicenseStatusUpdated" in preload
    assert "onLicenseStatusUpdated" in dashboard


def test_long_decode_timeout_degrades_without_offline_label():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    engine_client = Path("apps/desktop/src/features/flow/engineClient.ts").read_text(
        encoding="utf-8"
    )

    assert "DECODE_TIMEOUT_MS = 6000" in main
    assert "isAbortError" in main
    assert "decodeFallbackCandidate(raw)" in main
    assert 'status: "timeout"' in main
    assert "degraded: true" in main
    assert "offline: false" in main
    assert 'payload.status === "timeout"' in engine_client
    assert "长输入处理中" in engine_client


def test_flow_tap_requests_input_monitoring_and_reports_permission_status():
    flow_tap = Path("macos/BestInputCompanion/Sources/BestInputFlowTap/main.swift").read_text(
        encoding="utf-8"
    )
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    stage = Path("apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx").read_text(
        encoding="utf-8"
    )

    assert "CGPreflightListenEventAccess()" in flow_tap
    assert "CGRequestListenEventAccess()" in flow_tap
    assert "installEventTapIfPossible" in flow_tap
    assert "Timer.scheduledTimer" in flow_tap
    assert "inputMonitoringGranted" in flow_tap
    assert "flowTapPermissionGranted" in main
    assert "best-input:flow-status" in main
    assert "onFlowStatus" in preload
    assert "onFlowStatus" in stage
    assert "input_monitoring_permission_required" in stage


def test_flow_overlay_uses_full_display_bounds_and_real_focus_edge():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "lastExternalFocusSnapshot" in main
    assert "startFocusPolling" in main
    assert "app.isActive()" in main
    assert "displayForFocusSnapshot" in main
    assert "flowEdgeForFocusSnapshot" in main
    assert "flowPlacementForFocusSnapshot" in main
    assert "overlayBoundsForPlacement" in main
    assert "display.workArea" in main
    assert "overlayWindow.setBounds(display.bounds)" not in main


def test_bridge_does_not_prompt_for_accessibility_during_flow():
    bridge = Path("macos/BestInputCompanion/Sources/BestInputBridge/main.swift").read_text(
        encoding="utf-8"
    )

    assert "AXIsProcessTrustedWithOptions" not in bridge
    assert "kAXTrustedCheckOptionPrompt" not in bridge


def test_overlay_uses_compact_focusable_window_not_fullscreen_mouse_passthrough():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    stage = Path("apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx").read_text(
        encoding="utf-8"
    )

    assert "setIgnoreMouseEvents(true" not in main
    assert "setIgnoreMouseEvents(true" not in preload
    assert "best-input:set-overlay-mouse-passthrough" not in main
    assert "setOverlayMousePassthrough" not in preload
    assert "closest(\".flow-surface\")" not in stage
    assert "focusable: false" in main
    assert "showInactive()" in main
    assert "overlayWindow.focus()" not in main
    assert "best-input:set-overlay-layout" in main
    assert "setOverlayLayout" in preload
    assert "best-input:flow-key" in main
    assert "onFlowKey" in preload
    assert "onFlowKey" in stage


def test_flow_bar_uses_safe_overlay_edges():
    css = Path("apps/desktop/src/app/globals.css").read_text(encoding="utf-8")
    stage = Path("apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx").read_text(
        encoding="utf-8"
    )

    assert "--flow-safe-bottom" in css
    assert "--flow-safe-top" in css
    assert "applyFlowPlacement" in stage


def test_flow_resets_between_overlay_sessions_and_after_commit_failure():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    stage = Path("apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx").read_text(
        encoding="utf-8"
    )
    session = Path("apps/desktop/src/features/flow/useFlowSession.ts").read_text(
        encoding="utf-8"
    )

    assert "best-input:flow-reset" in main
    assert "onFlowReset" in preload
    assert "onFlowReset" in stage
    assert "resetSession" in session
    assert "catch (error) {" in session
    assert "finally {" in session
    assert "decodeRequestId.current += 1;" in session
    assert "resetSession();" in session


def test_desktop_license_ipc_uses_keychain_and_local_entitlement_state():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")

    assert "NERVA_LICENSE_API_URL" in main
    assert "getOrCreateMachineId" in main
    assert "readLicenseState" in main
    assert "writeLicenseState" in main
    assert "Nerva Input License Key" in main
    assert "Nerva Input Machine ID" in main
    assert "/usr/bin/security" in main
    assert "generic-password" in main
    assert "license_suffix" in main
    assert "signed_entitlement" in main
    assert "license_key" not in main.split("function writeLicenseState", 1)[1].split("}", 1)[0]
    assert "best-input:get-license-status" in main
    assert "best-input:activate-license" in main
    assert "best-input:refresh-license" in main
    assert "best-input:open-billing-checkout" in main
    assert "getLicenseStatus" in preload
    assert "activateLicense" in preload
    assert "refreshLicense" in preload
    assert "openBillingCheckout" in preload


def test_desktop_verifies_local_entitlement_signature_before_offline_use():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "NERVA_ENTITLEMENT_PUBLIC_KEY" in main
    assert "createPublicKey" in main
    assert 'format: "jwk"' in main
    assert "verifySignedEntitlement" in main
    assert "canonicalLicenseJson" in main
    assert "base64UrlToBuffer" in main
    assert 'dsaEncoding: "ieee-p1363"' in main
    assert "entitlement.payload.signature_version !== \"p256.v1\"" in main
    assert "Date.parse(entitlement.payload.expires_at)" in main
    assert "Date.parse(entitlement.payload.grace_until)" in main
    assert "verifySignedEntitlement(entitlement)" in main
    assert 'status: "needs_activation"' in main


def test_desktop_persists_signed_license_activation_date():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )

    assert "activated_at?: string" in main
    assert "activated_at?: string | null" in main
    assert "activated_at: state.activated_at" in main
    assert "entitlement?.payload?.activated_at" in main
    assert "Date.parse(entitlement.payload.activated_at)" in main
    assert "activated_at?: string | null" in preload
    assert "activated_at?: string | null" in dashboard
    assert "Activated at" in dashboard


def test_desktop_schedules_license_refresh_from_entitlement_check_after():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "licenseRefreshTimer" in main
    assert "scheduleLicenseRefresh" in main
    assert "refreshLicenseIfDue" in main
    assert "entitlement.payload.check_after" in main
    assert "Date.parse(entitlement.payload.check_after)" in main
    schedule_section = main.split("function scheduleLicenseRefresh", 1)[1].split(
        "async function refreshLicenseIfDue",
        1,
    )[0]
    assert "setTimeout" in schedule_section
    assert "void refreshLicenseIfDue()" in schedule_section
    assert "void scheduleLicenseRefresh()" in main


def test_desktop_offline_entitlement_expires_after_grace_window():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    normalize_section = main.split("function normalizeLicenseState", 1)[1].split(
        "function scheduleLicenseRefresh",
        1,
    )[0]

    assert "const checkAfterMs = Date.parse(entitlement.payload.check_after)" in normalize_section
    assert "const graceUntilMs = Date.parse(entitlement.payload.grace_until)" in normalize_section
    assert 'state.status === "active"' in normalize_section
    assert 'status: "grace"' in normalize_section
    assert '"license_refresh_due"' in normalize_section
    assert 'error: "offline_grace_expired"' in normalize_section
    assert "checkAfterMs > Date.now()" in normalize_section
    assert "graceUntilMs > Date.now()" in normalize_section


def test_subscription_rewrite_uses_worker_deepseek_proxy_before_local_byok_fallback():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "proxyCloudRewriteText" in main
    assert "/v1/deepseek/rewrite" in main
    assert 'state.plan !== "subscription"' in main
    assert "deepseek_proxy" in main
    assert "state.signed_entitlement" in main
    assert "getOrCreateMachineId" in main
    assert "machine_id" in main
    assert "entitlement" in main
    assert "cloud_deepseek_proxy" in main
    assert "proxyLocalRewriteText" in main
    assert main.index("await proxyCloudRewriteText(text)") < main.index("return proxyLocalRewriteText(text)")


def test_dashboard_exposes_license_activation_and_billing_actions():
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")

    assert "LicenseState" in dashboard
    assert "许可证" in dashboard
    assert "激活许可证" in dashboard
    assert "打开 Checkout" in dashboard
    assert "管理订阅" in dashboard
    assert "getLicenseStatus" in dashboard
    assert "activateLicense" in dashboard
    assert "openBillingCheckout" in dashboard
    assert "openBillingPortal" in dashboard
    assert "best-input:open-billing-portal" in main
    assert "/v1/billing/portal" in main
    assert "openBillingPortal" in preload


def test_flow_overlay_blocks_unlicensed_sessions_with_activation_notice():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    stage = Path("apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx").read_text(
        encoding="utf-8"
    )

    assert "ensureFlowEntitled" in main
    assert "best-input:license-required" in main
    assert "onLicenseRequired" in stage
    assert "需要激活 Nerva Input" in stage


def test_desktop_reports_usage_metadata_without_raw_text():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "enqueueUsageEvent" in main
    assert "flushUsageEvents" in main
    assert '"/v1/usage"' in main
    assert "usageQueue" in main
    assert "usageFlushTimer" in main
    assert "readStoredLicenseKey()" in main
    assert "getOrCreateMachineId()" in main
    assert "latency_ms" in main
    assert "error_code" in main
    usage_section = main.split("function sanitizeUsageEvent", 1)[1].split(
        "function enqueueUsageEvent",
        1,
    )[0]
    assert "raw" not in usage_section
    assert "text" not in usage_section


def test_licensing_worker_documents_deployment_secrets_and_public_key_flow():
    readme_path = Path("apps/licensing-worker/README.md")
    keygen_path = Path("apps/licensing-worker/scripts/generate-entitlement-keys.mjs")
    deploy_check_path = Path("apps/licensing-worker/scripts/deploy-check.mjs")
    package_json = json.loads(Path("apps/licensing-worker/package.json").read_text(encoding="utf-8"))

    assert readme_path.exists()
    assert keygen_path.exists()
    assert deploy_check_path.exists()

    readme = readme_path.read_text(encoding="utf-8")
    keygen = keygen_path.read_text(encoding="utf-8")
    deploy_check = deploy_check_path.read_text(encoding="utf-8")

    assert "wrangler d1 create" in readme
    assert "wrangler d1 execute" in readme
    assert "wrangler secret put STRIPE_SECRET_KEY" in readme
    assert "wrangler secret put STRIPE_WEBHOOK_SECRET" in readme
    assert "wrangler secret put DEEPSEEK_API_KEY" in readme
    assert "wrangler secret put LICENSE_KEY_PEPPER" in readme
    assert "wrangler secret put ENTITLEMENT_PRIVATE_KEY" in readme
    assert "NERVA_ENTITLEMENT_PUBLIC_KEY" in readme
    assert "CF_ACCESS_TEAM_DOMAIN" in readme
    assert "CF_ACCESS_AUD" in readme
    assert "NEXT_PUBLIC_NERVA_LICENSE_API_URL" in readme
    assert "Cloudflare Access" in readme
    assert "/v1/stripe/webhook" in readme
    assert "/admin" in readme
    assert "NERVA_LICENSE_API_URL" in readme
    assert "generate-entitlement-keys.mjs" in readme
    assert package_json["scripts"]["keys"] == "node scripts/generate-entitlement-keys.mjs"
    assert package_json["scripts"]["deploy:check"] == "node scripts/deploy-check.mjs"
    assert "ECDSA" in keygen
    assert "P-256" in keygen
    assert "ENTITLEMENT_PRIVATE_KEY" in keygen
    assert "NERVA_ENTITLEMENT_PUBLIC_KEY" in keygen
    assert "replace-with-cloudflare-d1-database-id" in deploy_check
    assert "wrangler secret list" in deploy_check
    assert "STRIPE_SECRET_KEY" in deploy_check
    assert "STRIPE_WEBHOOK_SECRET" in deploy_check
    assert "DEEPSEEK_API_KEY" in deploy_check
    assert "LICENSE_KEY_PEPPER" in deploy_check
    assert "ENTITLEMENT_PRIVATE_KEY" in deploy_check
    assert "CF_ACCESS_TEAM_DOMAIN" in deploy_check
    assert "CF_ACCESS_AUD" in deploy_check
    assert "ADMIN_EMAIL_ALLOWLIST" in deploy_check


def test_licensing_worker_has_seed_license_ops_script_and_env_template():
    package_json = json.loads(Path("apps/licensing-worker/package.json").read_text(encoding="utf-8"))
    readme = Path("apps/licensing-worker/README.md").read_text(encoding="utf-8")
    gitignore = Path(".gitignore").read_text(encoding="utf-8")
    env_example_path = Path("apps/licensing-worker/.dev.vars.example")
    seed_script_path = Path("apps/licensing-worker/scripts/create-seed-license.mjs")

    assert env_example_path.exists()
    assert seed_script_path.exists()
    assert package_json["scripts"]["seed:license"] == "node scripts/create-seed-license.mjs"
    assert ".dev.vars" in gitignore

    env_example = env_example_path.read_text(encoding="utf-8")
    seed_script = seed_script_path.read_text(encoding="utf-8")

    for name in [
        "STRIPE_SECRET_KEY",
        "STRIPE_WEBHOOK_SECRET",
        "DEEPSEEK_API_KEY",
        "LICENSE_KEY_PEPPER",
        "ENTITLEMENT_PRIVATE_KEY",
        "STRIPE_PRICE_ID",
        "ADMIN_EMAIL_ALLOWLIST",
        "CF_ACCESS_TEAM_DOMAIN",
        "CF_ACCESS_AUD",
    ]:
        assert name in env_example

    assert "createHmac" in seed_script
    assert "license_key_hash" in seed_script
    assert "LICENSE_KEY_PEPPER" in seed_script
    assert "wrangler" in seed_script
    assert "d1" in seed_script
    assert "execute" in seed_script
    assert "raw key is not stored" in seed_script
    assert "NERVA-" in seed_script
    assert "seed:license" in readme
    assert "--dry-run" in readme


def test_licensing_worker_has_live_smoke_script_for_deployed_api():
    package_json = json.loads(Path("apps/licensing-worker/package.json").read_text(encoding="utf-8"))
    readme = Path("apps/licensing-worker/README.md").read_text(encoding="utf-8")
    smoke_path = Path("apps/licensing-worker/scripts/smoke-live.mjs")

    assert smoke_path.exists()
    assert package_json["scripts"]["smoke:live"] == "node scripts/smoke-live.mjs"

    smoke = smoke_path.read_text(encoding="utf-8")
    assert "/health" in smoke
    assert "/v1/billing/checkout" in smoke
    assert "/v1/licenses/activate" in smoke
    assert "/v1/licenses/check" in smoke
    assert "/v1/usage" in smoke
    assert "/v1/deepseek/rewrite" in smoke
    assert "/v1/billing/portal" in smoke
    assert "--portal" in smoke
    assert "--portal-return-url" in smoke
    assert "machine_id" in smoke
    assert "license_key" in smoke
    assert "raw" not in smoke
    assert "smoke:live" in readme
    assert "NERVA_LICENSE_API_URL" in readme


def test_commit_bridge_waits_for_target_activation_and_pasteboard_propagation():
    bridge = Path("macos/BestInputCompanion/Sources/BestInputBridge/main.swift").read_text(
        encoding="utf-8"
    )
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "activationDelayNanoseconds" in bridge
    assert "pasteboardPropagationDelayNanoseconds" in bridge
    assert "activateAllWindows" in bridge
    assert "focusCapturedElement" in bridge
    assert "currentFocusedElement" in bridge
    assert "insertTextWithAccessibility" in bridge
    assert "valueReflectsInsertion" in bridge
    assert "didRequestMutation" in bridge
    assert 'method: "accessibility_unverified"' in bridge
    assert "accessibilityVerificationDelayNanoseconds" in bridge
    assert "accessibility_insert_unverified" in bridge
    assert "BridgeInsertResult" in bridge
    assert 'method: "accessibility"' in bridge
    assert 'method: "paste_shortcut"' in bridge
    assert "replaceSelectedRangeText" in bridge
    assert "AXUIElementCopyElementAtPosition" in bridge
    assert "kAXFocusedAttribute" in bridge
    assert "kAXFocusedUIElementAttribute" in bridge
    assert "kAXSelectedTextRangeAttribute" in bridge
    assert "kAXValueAttribute" in bridge
    assert "Task.sleep(nanoseconds: activationDelayNanoseconds)" in bridge
    assert "Task.sleep(nanoseconds: pasteboardPropagationDelayNanoseconds)" in bridge
    assert "Task.sleep(nanoseconds: accessibilityVerificationDelayNanoseconds)" in bridge
    assert bridge.index("insertTextWithAccessibility") < bridge.index("pasteboard.setString")
    assert bridge.index("pasteboard.setString") < bridge.index("sendPasteShortcut()")
    assert "focusedFrame: snapshot?.focusedFrame ?? null" in main
    assert "commit target" in main
    assert "commit completed" in main


def test_flow_commit_waits_for_decode_candidate_when_enter_is_fast():
    session = Path("apps/desktop/src/features/flow/useFlowSession.ts").read_text(
        encoding="utf-8"
    )

    assert "commitInFlight" in session
    assert "resolveDecodeCandidateForCommit" in session
    assert "await decodeRawInput(rawInput" in session
    assert "await resolveDecodeCandidateForCommit(index)" in session


def test_flow_enter_commits_current_candidate_group():
    session = Path("apps/desktop/src/features/flow/useFlowSession.ts").read_text(
        encoding="utf-8"
    )
    enter_branch = session.split('if (event.key === "Enter") {', 1)[1].split(
        'if (/^[1-5]$/.test(event.key))',
        1,
    )[0]

    assert "commit(activeGroup, selectedIndex)" in enter_branch
    assert 'commit("decode", 0)' not in enter_branch


def test_dashboard_can_configure_deepseek_api_key_via_ipc():
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    preload = Path("apps/desktop/electron/preload.ts").read_text(encoding="utf-8")
    dashboard = Path("apps/desktop/src/features/dashboard/DashboardShell.tsx").read_text(
        encoding="utf-8"
    )

    assert "best-input:get-deepseek-config" in main
    assert "best-input:set-deepseek-config" in main
    assert "DEEPSEEK_API_KEY" in main
    assert "getDeepSeekConfig" in preload
    assert "setDeepSeekConfig" in preload
    assert "DeepSeek API Key" in dashboard
    assert "保存 DeepSeek 配置" in dashboard
