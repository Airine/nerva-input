import json
from pathlib import Path
import plistlib
import subprocess
import sys
from unittest.mock import Mock

import pytest


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/packaging"))
import distribution
import signing
from build_runtime import stage_data


def test_release_signing_requires_a_valid_developer_id(monkeypatch, tmp_path):
    keychain = tmp_path / "signing.keychain-db"
    keychain.touch()
    monkeypatch.setenv("NERVA_SIGNING_KEYCHAIN", str(keychain))
    monkeypatch.setenv("NERVA_NOTARY_PROFILE", "fixture")
    monkeypatch.setenv("NERVA_SIGNING_TEAM", "ABCDEF1234")
    prefix = '   1) ' + 'A' * 40
    invalid = prefix + ' "Apple Development: Example (ABCDEF1234)"'
    monkeypatch.setattr(signing, "run", lambda *args: invalid)
    with pytest.raises(ValueError):
        signing.Signing.from_environment()
    valid = prefix + ' "Developer ID Application: Example (ABCDEF1234)"'
    monkeypatch.setattr(signing, "run", lambda *args: valid)
    signer = signing.Signing.from_environment()
    assert signer.fingerprint == "A" * 40
    assert "fixture" not in repr(signer)
    monkeypatch.setattr(signing, "run", lambda *args: valid + "\n" + valid)
    with pytest.raises(ValueError):
        signing.Signing.from_environment()


def test_signature_verification_requires_timestamp_team_and_runtime(monkeypatch, tmp_path):
    signer = signing.Signing(tmp_path, "A" * 40, "ABCDEF1234", "fixture")
    fields = ["Authority=Developer ID Application: Example", "TeamIdentifier=ABCDEF1234", "Timestamp=now", "flags=0x10000(runtime)"]
    for field in fields:
        monkeypatch.setattr(signing, "run", lambda *args: "\n".join(line for line in fields if line != field))
        with pytest.raises(ValueError):
            signer.verify(tmp_path / "Example.app")
    monkeypatch.setattr(signing, "run", lambda *args: "\n".join(fields))
    signer.verify(tmp_path / "Example.app")


def test_payload_scan_checks_configuration_filenames_markers_and_external_symlinks(tmp_path):
    root = tmp_path / "App"
    root.mkdir()
    asset = root / "app.asar"
    asset.write_bytes(b"public resources")
    assert distribution.inspect_payload(root) == 1
    for name in ("weights.GGUF", "model.gguf.part", ".env", ".env.local", ".wrangler", "wrangler.toml.local", "user.yaml", "identity.p12"):
        path = root / name
        path.touch()
        with pytest.raises(ValueError):
            distribution.inspect_payload(root)
        path.unlink()
    for marker in distribution.BAD_TOKENS:
        asset.write_bytes(b"stub\0" + marker + b"\0")
        with pytest.raises(ValueError) as failure:
            distribution.inspect_payload(root)
        assert marker.decode() not in str(failure.value)
    asset.unlink()
    asset.symlink_to(tmp_path)
    with pytest.raises(ValueError):
        distribution.inspect_payload(root)


def test_schema_staging_rejects_overrides_and_omits_untracked_files(monkeypatch, tmp_path):
    import build_runtime
    monkeypatch.setattr(build_runtime, "BRIDGE_DIR", tmp_path)
    data = tmp_path / "rime-data"
    data.mkdir()
    schema = data / "default.yaml"
    schema.write_text("schema")
    (data / "user.yaml").write_text("untracked")
    (tmp_path / "data-sha256.json").write_text(json.dumps({"default.yaml": distribution.digest(schema)}))
    stage_data(tmp_path / "out")
    assert not (tmp_path / "out/user.yaml").exists()
    schema.write_text("unexpected")
    with pytest.raises(ValueError):
        stage_data(tmp_path / "another")


def test_accepted_submission_resumes_without_resubmitting(monkeypatch, tmp_path):
    monkeypatch.setattr(distribution, "ROOT", tmp_path)
    monkeypatch.setattr(distribution, "run", Mock())
    monkeypatch.setattr(distribution, "verify_ticket", Mock())
    image = tmp_path / "sample.dmg"
    image.write_bytes(b"archive")
    release = distribution.Distribution("test", tmp_path, Mock())
    release.notary = Mock(side_effect=[
        {"id": "00000000-0000-4000-a000-000000000000"}, {"status": "Accepted"}
    ])
    release.notarize(image, [image])
    resumed = distribution.Distribution("test", tmp_path, Mock())
    resumed.notary = Mock()
    resumed.notarize(image, [image])
    resumed.notary.assert_not_called()
    assert release.results["verified"] == [image.name]
    assert "profile" not in release.receipt.read_text()


def test_uncertain_submission_never_blindly_retries(monkeypatch, tmp_path):
    monkeypatch.setattr(distribution, "ROOT", tmp_path)
    release = distribution.Distribution("test", tmp_path, Mock())
    archive = tmp_path / "fixture.zip"
    archive.write_bytes(b"record")
    release.notary = Mock(side_effect=RuntimeError("lost connection"))
    with pytest.raises(RuntimeError):
        release.notarize(archive, [])
    with pytest.raises(ValueError, match="unknown"):
        release.notarize(archive, [])
    assert release.notary.call_count == 1


def test_reviewer_needs_an_expected_team_and_no_signing_identity(monkeypatch, tmp_path):
    with pytest.raises(ValueError):
        signing.Publisher("")
    publisher = signing.Publisher("ABCDEF1234")
    details = "Authority=Developer ID Application: Example\nTeamIdentifier=OTHER12345\nTimestamp=now\nflags=0x10000(runtime)"
    commands = []

    def system_tool(*args, **kwargs):
        commands.append(args[0])
        return details

    monkeypatch.setattr(signing, "run", system_tool)
    with pytest.raises(ValueError):
        publisher.verify(tmp_path / "Example.app")
    assert commands == ["codesign", "codesign"]


def test_review_requires_exact_final_checksum_and_filename(tmp_path):
    import verify_release

    image = tmp_path / verify_release.IMAGE
    image.write_bytes(b"example")
    manifest = tmp_path / "SHA256SUMS.txt"
    manifest.write_text(f"{distribution.digest(image)}  {image.name}\n")
    assert verify_release.verify_manifest(tmp_path) == image
    manifest.write_text(f"{distribution.digest(image)}  other.dmg\n")
    with pytest.raises(ValueError):
        verify_release.verify_manifest(tmp_path)
    manifest.write_text(f"{distribution.digest(image)}  {image.name}\n")
    image.write_bytes(b"changed")
    with pytest.raises(ValueError):
        verify_release.verify_manifest(tmp_path)


def test_mounted_app_requires_a_real_bundle_and_expected_top_level_files(tmp_path):
    app = tmp_path / "Example.app"
    app.mkdir()
    assert distribution.mounted_app(tmp_path, app.name, applications_link=False) == app
    with pytest.raises(ValueError):
        distribution.mounted_app(tmp_path, app.name, applications_link=True)
    (tmp_path / "Applications").symlink_to("/Applications")
    assert distribution.mounted_app(tmp_path, app.name, applications_link=True) == app
    unexpected = tmp_path / "extra.txt"
    unexpected.touch()
    with pytest.raises(ValueError):
        distribution.mounted_app(tmp_path, app.name, applications_link=True)
    unexpected.unlink()
    app.rmdir()
    app.symlink_to(tmp_path)
    with pytest.raises(ValueError):
        distribution.mounted_app(tmp_path, app.name, applications_link=True)


def test_binary_review_includes_non_executable_libraries_and_minimum_os(monkeypatch, tmp_path):
    import verify_release

    publisher = Mock()
    binary = tmp_path / "embedded.so"
    binary.write_bytes(bytes.fromhex("cffaedfe"))
    (tmp_path / "Info.plist").write_bytes(b"example")
    (tmp_path / "alias").symlink_to(binary)
    monkeypatch.setattr(verify_release, "run", lambda *args: "minos 26.0\nversion 1266.8")
    assert verify_release.check_binaries(tmp_path, publisher, "26.0") == 1
    publisher.verify.assert_called_once_with(binary)
    with pytest.raises(ValueError):
        verify_release.check_binaries(tmp_path, publisher, "15.0")
    monkeypatch.setattr(verify_release, "run", lambda *args: "minos 26.0.1")
    with pytest.raises(ValueError):
        verify_release.check_binaries(tmp_path, publisher, "26.0")


@pytest.mark.parametrize("flags", (
    "flags=0x0(none)\nRuntime Version=26.0", "flags=runtime", "flags=0x10000(runtime_mode)",
    "flags=0x0(none)\nExecutable=/path/runtime/bin/engine",
))
def test_hardened_runtime_must_be_a_codesign_flag(monkeypatch, tmp_path, flags):
    info = "Authority=Developer ID Application: Example\nTeamIdentifier=ABCDEF1234\nTimestamp=now\n"
    monkeypatch.setattr(signing, "run", lambda *args: info + flags)
    with pytest.raises(ValueError, match="hardened runtime"):
        signing.Publisher("ABCDEF1234").verify(tmp_path / "bin" / "engine")


def test_rpaths_parser_accepts_spaces_and_ignores_other_load_commands(monkeypatch, tmp_path):
    import build_runtime as runtime

    commands = """
          cmd LC_RPATH
      cmdsize 56
         path /opt/homebrew/opt/librime/lib (offset 12)
          cmd LC_LOAD_DYLIB
      cmdsize 112
         name @loader_path/librime.1.dylib (offset 24)
          cmd LC_RPATH
      cmdsize 48
         path /path with spaces/lib (offset 12)
    """
    monkeypatch.setattr(runtime, "run", lambda *args: commands)
    assert runtime.rpaths(tmp_path / "bridge") == ["/opt/homebrew/opt/librime/lib", "/path with spaces/lib"]


@pytest.mark.parametrize("signed", (False, True))
def test_runtime_always_compiles_and_checks_the_frozen_engine(monkeypatch, tmp_path, signed):
    import build_runtime as runtime

    events = []
    signer = Mock() if signed else None
    output = tmp_path / "resources"

    def fake_run(*args, **kwargs):
        if "PyInstaller" in args:
            assert "--codesign-identity" not in args
            events.append("freeze")
            frozen = Path(args[args.index("--distpath") + 1]) / "best-input-engine"
            framework = frozen / "python/Python.framework/Versions/3.12"
            framework.mkdir(parents=True)
            (framework / "Python").write_bytes(b"python")
            (frozen / "python/Python.framework/Python").symlink_to("Versions/3.12/Python")
            (frozen / "python/module.so").write_bytes(b"module")
            (frozen / "python/lib.dylib").write_bytes(b"library")
            (frozen / "best-input-engine").write_bytes(b"engine")
            return ""
        assert args == (output / "bin/best-input-engine", "--self-test")
        env = kwargs["env"]
        assert env["PATH"] == "/usr/bin:/bin" and "PYTHONPATH" not in env
        assert not any(Path(env["HOME"]).iterdir())
        assert Path(env["BIM_HOME"]).parent == Path(env["HOME"])
        events.append("self-test")
        return '{"baseline":"rime","passed":true}'

    def fake_bridge(bin_dir, *_):
        (bin_dir / "best-input-rime-bridge").write_bytes(b"bridge")

    def compile_schema(bin_dir, data_dir):
        assert (bin_dir / "best-input-engine").is_file()
        events.append("precompile")
        (data_dir / "build").mkdir()
        (data_dir / "build/luna_pinyin_simp.schema.yaml").write_bytes(b"schema")

    monkeypatch.setattr(runtime.sys, "version_info", (3, 12))
    monkeypatch.setattr(runtime.sys, "prefix", str(tmp_path))
    monkeypatch.setattr(runtime, "stage_data", lambda dest: (dest / "licenses").mkdir(parents=True))
    monkeypatch.setattr(runtime, "stage_notices", lambda *_: None)
    monkeypatch.setattr(runtime, "bundle_bridge", fake_bridge)
    monkeypatch.setattr(runtime, "rpaths", lambda *_: [])
    monkeypatch.setattr(runtime, "precompile_schema", compile_schema)
    monkeypatch.setattr(runtime, "run", fake_run)
    runtime.build(output, signer)
    assert events == ["freeze", "precompile", "self-test"]
    if signed:
        targets = [call.args[0] for call in signer.sign.call_args_list]
        assert [p.name for p in targets] == ["Python", "Python.framework", "lib.dylib", "module.so", "best-input-engine"]
        assert not any(p.is_symlink() for p in targets)
    notices = output / "licenses/THIRD_PARTY_NOTICES.txt"
    assert "GNU GENERAL PUBLIC LICENSE" in notices.read_text()
    assert "END OF TERMS AND CONDITIONS" in notices.read_text()
    notices.write_bytes(b"incomplete")
    with pytest.raises(ValueError, match="third-party notices"):
        runtime.check_runtime(output)
    (output / "rime-data/build/luna_pinyin_simp.schema.yaml").unlink()
    with pytest.raises(ValueError, match="luna_pinyin_simp.schema.yaml"):
        runtime.check_runtime(output)


@pytest.fixture
def native_resources(tmp_path, monkeypatch):
    import build_native

    product = tmp_path / "stub"
    product.write_bytes(b"stub")
    monkeypatch.setattr(build_native, "compile_product", lambda _: product)
    monkeypatch.setattr(build_native, "run", lambda *_: "")
    return {
        name: build_native.prepare_app(tmp_path / f"{name}.app", name, f"com.bestinput.{identifier}", name)
        for name, identifier in (
            ("BestInputIME", "inputmethod.bestinput"), ("BestInputCompanion", "companion"), ("BestInputSetup", "setup")
        )
    }


def test_ime_plists_and_packaged_helpers_have_one_deployment_target(native_resources):
    import build_native

    for name in ("Info.plist", "ContainerInfo.plist"):
        info = plistlib.loads((build_native.IME / name).read_bytes())
        assert info["LSMinimumSystemVersion"] == "26.0"
        assert info["CFBundleShortVersionString"] == distribution.VERSION.split("-")[0]
        assert info["CFBundleVersion"] == "2"

    resources = native_resources["BestInputIME"]
    assert plistlib.loads((resources.parent / "Info.plist").read_bytes())["LSMinimumSystemVersion"] == "26.0"
    assert (resources / "licenses/THIRD_PARTY_NOTICES.txt").is_file()


def test_native_apps_share_an_icns_and_only_ime_uses_a_menu_template(native_resources):
    import build_native

    for name, resources in native_resources.items():
        info = plistlib.loads((resources.parent / "Info.plist").read_bytes())
        assert info["CFBundleIconFile"] == "AppIcon.icns"
        assert (resources / "AppIcon.icns").read_bytes() == build_native.APP_ICON.read_bytes()
        if name != "BestInputIME":
            assert "tsInputMethodIconFileKey" not in info
            continue
        icon = info["tsInputMethodIconFileKey"]
        assert icon.endswith("Template.tiff") and info["TISIconIsTemplate"] is True
        assert info["TICapsLockLanguageSwitchCapable"] is True
        assert (resources / icon).read_bytes() == (build_native.IME / icon).read_bytes()
        modes = info["ComponentInputModeDict"]["tsInputModeListKey"]
        assert modes
        for mode in modes.values():
            assert mode["tsInputModeMenuIconFileKey"] == mode["tsInputModePaletteIconFileKey"] == icon
            assert "tsInputModeAlternateMenuIconFileKey" not in mode


@pytest.mark.skipif(sys.platform != "darwin", reason="Requires AppKit")
def test_appkit_reads_packaged_icon_sizes_and_template_pixels(native_resources):
    app = native_resources["BestInputIME"].parents[1]
    subprocess.run(["swift", ROOT / "tools/packaging/check_icons.swift", app], check=True)
