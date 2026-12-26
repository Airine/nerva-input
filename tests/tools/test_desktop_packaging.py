import json
from pathlib import Path


def test_packaged_desktop_defaults_to_rime_runtime():
    engine = Path("tools/packaging/engine_main.py").read_text()
    assert 'BEST_INPUT_METHOD_BASELINE="rime"' in engine
    assert 'BEST_INPUT_METHOD_RIME_COMMAND' in engine
    assert 'best-input-rime-bridge' in engine
    assert 'BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR' in engine
    assert 'rime-data' in engine
    assert 'BEST_INPUT_ENGINE_TOKEN' in engine
    assert 'args.port != 0' in engine
    assert 'args.host != "127.0.0.1"' in engine
    assert 'os.environ["BEST_INPUT_METHOD_RIME_DEPLOY"] = "0"' in engine


def test_packaging_script_bundles_rime_bridge_and_data():
    script = Path("tools/packaging/build_runtime.py").read_text()
    assert "bundle_bridge(bin_dir, data_dir, notices, signer)" in script
    assert "precompile_schema(bin_dir, data_dir)" in script
    assert "data-sha256.json" in script
    assert "@loader_path/" in script
    assert "opencc" in script
    assert "best-input-rime-bridge" in script
    assert "best-input-engine" in script


def test_packaging_embeds_required_license_config_for_distributable_dmg():
    script = Path("tools/packaging/build_desktop.py").read_text()
    config = Path("tools/packaging/public_config.py").read_text()
    main = Path("apps/desktop/electron/main.ts").read_text()
    assert "read_public_fields" in script
    assert "write_packaged_license_config" in script
    for key in ["NERVA_ENTITLEMENT_PUBLIC_KEY", "NERVA_LICENSE_API_URL", "NEXT_PUBLIC_NERVA_LICENSE_API_URL",
                "NEXT_PUBLIC_NERVA_PAYMENT_PROVIDER", "NEXT_PUBLIC_NERVA_WECHAT_QR_IMAGE_URL"]:
        assert key in config
    assert "license.json" in config
    assert "NERVA_ALLOW_INCOMPLETE_COMMERCIAL_BUILD" not in script
    assert script.index("values = read_public_fields") < script.index("WORK.mkdir()")
    assert "readPackagedLicenseConfig" in main
    assert 'path.join(process.resourcesPath, "config", "license.json")' in main
    assert "packagedLicenseConfig.licenseApiUrl" in main
    assert "packagedLicenseConfig.entitlementPublicKey" in main
    assert 'if (!app.isPackaged && process.env.NERVA_LICENSE_BYPASS' in main


def test_packaging_script_bundles_native_flow_tap_helper():
    package = Path("macos/BestInputCompanion/Package.swift").read_text()
    script = Path("tools/packaging/build_desktop.py").read_text()
    main = Path("apps/desktop/electron/main.ts").read_text()
    for product in ("BestInputBridge", "BestInputFlowTap"):
        assert f'executable(name: "{product}"' in package
        assert f'Sources/{product}' in package
        assert product in script and product in main
    assert '"--product", product' in script
    assert '"--show-bin-path"' in script
    assert "signer.sign(target)" in script
    assert "startFlowTap" in main and "setFlowTapActive" in main


def test_desktop_package_does_not_duplicate_next_runtime_in_app_asar():
    package_json = json.loads(Path("apps/desktop/package.json").read_text(encoding="utf-8"))
    script = Path("tools/packaging/build_desktop.py").read_text(encoding="utf-8")
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")
    next_config = Path("apps/desktop/next.config.mjs").read_text(encoding="utf-8")

    runtime_deps = {"next", "react", "react-dom"}
    production_deps = set(package_json.get("dependencies", {}))
    development_deps = set(package_json.get("devDependencies", {}))

    assert production_deps.isdisjoint(runtime_deps)
    assert runtime_deps.issubset(development_deps)
    assert 'output: "export"' in next_config
    assert 'shutil.copytree(DESKTOP / "out", resources / "renderer")' in script
    assert 'resources = app / "Contents/Resources"' in script
    assert package_json["build"]["files"] == ["package.json", ".electron/main.cjs", ".electron/preload.cjs"]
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


def test_distributable_images_only_follow_notarization_and_mounted_verification():
    wrapper = Path("scripts/build-desktop-dmg.sh").read_text()
    script = Path("tools/packaging/build_desktop.py").read_text()
    dist = Path("tools/packaging/distribution.py").read_text()
    assert "build_desktop.py" in wrapper and "--release" in wrapper
    assert '"/usr/bin/security"' not in wrapper
    assert "prepare_packaged_app(" in script and "sign_prepared_app(" in script
    assert '"--mac", "dir", "--arm64", "--publish", "never"' in script
    assert script.index("release.notarize_apps") < script.index("release.finish")
    assert 'self.notary("submit"' in dist and 'self.notary("wait"' in dist
    assert 'run("xcrun", "stapler", "staple"' in dist
    assert 'run("spctl", "-a", "-vvv"' in dist
    assert "mount_read_only" in dist and "SHA256SUMS.txt" in dist
    assert "osascript" not in wrapper + script + dist


def test_packaging_requires_developer_id_and_hardened_runtime():
    script = Path("tools/packaging/signing.py").read_text()
    assert "Developer ID Application" in script
    assert "Apple Development" not in script
    assert "NERVA_ADHOC_SIGNING" not in script
    assert '"--options", "runtime"' in script
    assert '"--timestamp"' in script
    assert 'run("codesign", "--verify", "--deep", "--strict"' in script
    assert '"--force", "--deep"' not in script


def test_packaging_signs_electron_runtime_with_required_entitlements():
    import plistlib
    script = Path("tools/packaging/build_desktop.py").read_text()
    permissions = plistlib.loads(Path("apps/desktop/build/entitlements.mac.plist").read_bytes())
    assert permissions["com.apple.security.cs.allow-jit"]
    assert not permissions["com.apple.security.cs.allow-unsigned-executable-memory"]
    assert not permissions["com.apple.security.cs.disable-library-validation"]
    assert "chrome_crashpad_handler" in script and "ShipIt" in script
    assert script.index("signer.sign(path)") < script.index("signer.sign(app, entitlements=ENTITLEMENTS)")


def test_signing_never_imports_or_exports_private_keys():
    script = Path("tools/packaging/signing.py").read_text()
    assert '"find-identity", "-v", "-p", "codesigning"' in script
    assert "NERVA_SIGNING_KEYCHAIN" in script and "NERVA_NOTARY_PROFILE" in script
    assert '"--keychain", self.keychain' in script
    for command in ("create-keychain", "set-key-partition-list", "CSC_LINK", "CSC_KEY_PASSWORD"):
        assert command not in script


def test_engine_packaging_uses_clean_python_venv():
    script = Path("tools/packaging/build_runtime.py").read_text()
    requirements = Path("tools/packaging/requirements.txt").read_text().splitlines()
    assert "sys.prefix == sys.base_prefix" in script
    assert "sys.version_info[:2] != (3, 12)" in script
    assert "dist.version != version" in script
    assert all("==" in item for item in requirements if item and not item.startswith("#"))
    assert '"--codesign-identity"' not in script and '"--onedir"' in script
    assert 'sign_frozen_engine(bin_dir, signer)' in script


def test_engine_packaging_excludes_optional_interactive_modules():
    script = Path("tools/packaging/build_runtime.py").read_text()
    for module in ["textual", "pytest", "IPython", "matplotlib", "PIL", "numpy", "pygame"]:
        assert f'"{module}"' in script
    assert '"--exclude-module", module' in script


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


def test_public_installer_accepts_only_notarized_images_and_never_resigns():
    installer = Path("apps/desktop/public/install.sh").read_text()
    assert "hdiutil attach -readonly -nobrowse -noautoopen" in installer
    assert "ditto" in installer and "Nerva Input.app" in installer
    assert "spctl -a -t open" in installer and "spctl -a -t exec" in installer
    assert "codesign --verify --deep --strict" in installer
    assert "stapler validate" in installer
    assert "com.nerva.input" in installer and "TeamIdentifier" in installer
    for unsafe in ("xattr", "codesign --force", "open /Applications", "sudo ", "curl "):
        assert unsafe not in installer


def test_public_installer_requires_release_checksum_by_default():
    installer = Path("apps/desktop/public/install.sh").read_text()
    assert "NERVA_ALLOW_MISSING_CHECKSUM" not in installer
    assert "SHA256SUMS.txt" in installer
    assert "shasum -a 256" in installer
    assert installer.index("shasum -a 256") < installer.index("hdiutil attach")
    assert installer.index('verify_app "$app"') < installer.index("/usr/bin/ditto")


def test_download_page_exposes_checksum_and_no_quarantine_bypass():
    page = Path("apps/desktop/src/app/download/page.tsx").read_text()
    command = Path("apps/desktop/src/features/download/InstallCommand.tsx").read_text()
    assert "InstallCommand" in page and "GitHub Releases" in page
    assert "v0.1.0" in page and "Apple 公证" in page
    assert "shasum -a 256 -c SHA256SUMS.txt" in command
    for unsafe in ("| bash", "xattr -dr", "codesign --force"):
        assert unsafe not in page + command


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
    handler = main.split("function handleActivationDeepLink", 1)[1].split("function ensureFlowEntitled", 1)[0]
    assert "activateLicense(" not in handler and "writeStoredLicenseKey(" not in handler
    assert "activationPrefill.offer(value)" in handler
    assert 'handleTrusted("settings", "best-input:take-activation-prefill"' in main
    assert "onActivationPrefillAvailable" in preload and "takeActivationPrefill" in dashboard
    assert "licenseKey || linkKey" in dashboard and "激活成功后会替换当前授权" in dashboard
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
    assert "command.requestPermission == true" in flow_tap
    assert "IsSecureEventInputEnabled()" in flow_tap
    assert "NSWorkspace.shared.frontmostApplication?.processIdentifier == pid" in flow_tap
    assert "target_changed" in flow_tap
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

    assert "lastFocusSnapshot = await captureFocusSnapshot()" in main
    assert "startFocusPolling" not in main
    assert "lastExternalFocusSnapshot" not in main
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


def test_flow_resets_between_sessions_and_preserves_text_after_commit_failure():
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
    assert "catch {" in session
    assert "未能提交，可重试" in session
    assert "compositionVersion.current !== version" in session
    assert "decodedRaw.current === rawRef.current" in session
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

    guard = Path("apps/desktop/electron/licenseGuard.ts").read_text(encoding="utf-8")
    assert "activated_at?: string" in guard
    assert "activated_at?: string | null" in guard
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
    guard = Path("apps/desktop/electron/licenseGuard.ts").read_text(encoding="utf-8")
    assert "normalizeStoredLicense(state, verifySignedEntitlement)" in main
    assert "failedLicenseRefresh(current, error, verifySignedEntitlement)" in main
    assert "Date.parse(entitlement.payload.check_after)" in guard
    assert "Date.parse(entitlement.payload.grace_until)" in guard
    assert "graceUntilMs > now" in guard
    assert '"offline_grace_expired"' in guard
    assert '"license_refresh_due"' in guard
    assert "error instanceof LicenseApiError && error.transient" in guard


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


def test_commit_bridge_requires_unchanged_target_and_respects_clipboard_ownership():
    bridge = Path("macos/BestInputCompanion/Sources/BestInputBridge/main.swift").read_text(
        encoding="utf-8"
    )
    main = Path("apps/desktop/electron/main.ts").read_text(encoding="utf-8")

    assert "verifiedTarget(request)" in bridge
    assert "pasteboardPropagationDelayNanoseconds" in bridge
    assert "activateAllWindows" not in bridge
    assert "focusCapturedElement" not in bridge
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
    assert "AXUIElementCopyElementAtPosition" not in bridge
    assert "AXSecureTextField" in bridge
    assert "kAXFocusedUIElementAttribute" in bridge
    assert "kAXSelectedTextRangeAttribute" in bridge
    assert "kAXValueAttribute" in bridge
    assert "CommitProtection.mayRestore" in bridge
    assert "pasteboard.changeCount" in bridge
    assert 'restoreClipboard: true' in main
    assert "Task.sleep(nanoseconds: pasteboardPropagationDelayNanoseconds)" in bridge
    assert "Task.sleep(nanoseconds: accessibilityVerificationDelayNanoseconds)" in bridge
    assert bridge.index("insertTextWithAccessibility") < bridge.index("pasteboard.writeObjects([item])")
    assert bridge.index("pasteboard.writeObjects([item])") < bridge.index("sendPasteShortcut()")
    assert "org.nspasteboard.TransientType" in bridge and "org.nspasteboard.ConcealedType" in bridge
    assert "restoreDelayNanoseconds: UInt64 = 500_000_000" in bridge
    assert "focusedFrame: snapshot?.focusedFrame ?? null" in main
    assert "commit target" not in main
    assert "textLength: text.length" not in main
    assert "event.sender !== overlayWindow?.webContents" in main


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


def test_privileged_ipc_is_scoped_to_the_expected_window_and_keeps_macos_edit_shortcuts():
    main = Path("apps/desktop/electron/main.ts").read_text()
    assert main.count("ipcMain.handle(") == 1
    registration = main.split("ipcMain.handle(channel,", 1)[1].split("const gotSingleInstanceLock", 1)[0]
    assert registration.index("assertTrustedSender(event,") < registration.index("return handler(")
    for channel in ("set-deepseek-config", "activate-license", "reset-permission-grants",
                    "open-permission-settings", "get-license-status", "open-billing-portal"):
        assert f'handleTrusted("settings", "best-input:{channel}"' in main
    for channel in ("commit-text", "cancel-flow", "get-focus-placement", "set-overlay-layout"):
        assert f'handleTrusted("overlay", "best-input:{channel}"' in main
    assert 'role: "editMenu"' in main
    assert "Menu.setApplicationMenu(null)" not in main
