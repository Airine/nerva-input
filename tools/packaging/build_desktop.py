"""Package Electron without opening Finder, running DMG layout AppleScript, or publishing."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import shutil
import sys
import tempfile

from build_runtime import build as build_runtime, check_runtime
from distribution import Distribution, ROOT, VERSION, inspect_payload
from public_config import FIELDS, read_public_fields, write_packaged_license_config
from signing import Signing, run

DESKTOP = ROOT / "apps/desktop"
MODULES = DESKTOP / "node_modules"
ENTITLEMENTS = DESKTOP / "build/entitlements.mac.plist"
WORK = ROOT / "build" / f"desktop-{VERSION}"


@contextmanager
def desktop_dir():
    previous = Path.cwd()
    try:
        os.chdir(DESKTOP)
        yield
    finally:
        os.chdir(previous)


def node_env() -> dict[str, str]:
    # No inherited license credentials, signing material, development overrides or Node hooks.
    return {
        "HOME": str(Path.home()), "PATH": os.environ["PATH"], "LANG": "en_US.UTF-8",
        "NEXT_TELEMETRY_DISABLED": "1", "CSC_IDENTITY_AUTO_DISCOVERY": "false",
        "npm_config_audit": "false", "npm_config_fund": "false",
    }


def preflight():
    package = json.loads((DESKTOP / "package.json").read_text())
    if package["version"] != VERSION:
        raise ValueError("Desktop version does not match the release version.")
    if any(p.is_file() and p.name != ".env.example" for p in DESKTOP.glob(".env*")):
        raise ValueError("Use a clean desktop workspace without local dotenv files.")
    if not (MODULES / "electron/dist/Electron.app").is_dir():
        raise ValueError("Install the pinned desktop dependencies and the official Electron runtime first.")
    if (MODULES / "electron/dist/version").read_text().strip().lstrip("v") != package["build"]["electronVersion"]:
        raise ValueError("Electron runtime version mismatch.")
    entitlements = plistlib.loads(ENTITLEMENTS.read_bytes())
    if {k for k, enabled in entitlements.items() if enabled} != {"com.apple.security.cs.allow-jit"}:
        raise ValueError("Unexpected Electron signing permissions.")


def prepare_packaged_app(work: Path, values: dict[str, str] | None) -> Path:
    with desktop_dir():
        for script in ("typecheck", "lint", "test:runtime", "electron:build", "build"):
            print(f"Desktop {script}", flush=True)
            env = node_env()
            if script == "build" and values:
                env.update({k: v for k, v in values.items() if k.startswith("NEXT_PUBLIC_")})
            run("npm", "run", script, env=env, timeout=1500)
        print("Staging Electron directory without publishing.", flush=True)
        run(MODULES / ".bin/electron-builder", "--mac", "dir", "--arm64", "--publish", "never",
            f"--config.directories.output={work / 'electron'}", env=node_env(), timeout=1200)
    app = work / "image/Nerva Input.app"
    app.parent.mkdir()
    shutil.move(work / "electron/mac-arm64" / app.name, app)
    resources = app / "Contents/Resources"
    # Copy explicitly rather than letting glob filters drop Python symlinks or license files.
    shutil.copytree(DESKTOP / "out", resources / "renderer")
    if values:
        write_packaged_license_config(resources / "config", values)
    stage_notices(resources / "licenses")
    return app


def stage_notices(directory: Path):
    directory.mkdir()
    for item in ("electron/dist/LICENSE", "electron/dist/LICENSES.chromium.html", "next/license.md",
                 "react/LICENSE", "react-dom/LICENSE", "scheduler/LICENSE"):
        shutil.copyfile(MODULES / item, directory / item.replace("/", "-"))
    compiled = MODULES / "next/dist/compiled"
    for item in compiled.rglob("*"):
        if item.is_file() and item.name.lower().startswith(("license", "copying", "notice")):
            target = directory / "next-compiled" / item.relative_to(compiled)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(item, target)


def build_helpers(resources: Path, signer: Signing | None):
    package = ROOT / "macos/BestInputCompanion"
    for product in ("BestInputBridge", "BestInputFlowTap"):
        args = ("swift", "build", "--package-path", package, "-c", "release", "-j", "3")
        run(*args, "--product", product, timeout=900)
        binary = Path(run(*args, "--show-bin-path").strip()) / product
        run("lipo", binary, "-verify_arch", "arm64")
        target = resources / "bin" / product
        shutil.copy2(binary, target)
        if signer:
            signer.sign(target)


def sign_prepared_app(app: Path, signer: Signing):
    frameworks = app / "Contents/Frameworks"
    # Sign individual tools and libraries before their containing frameworks and helper apps.
    for path in sorted(frameworks.rglob("*"), key=lambda p: len(p.parts), reverse=True):
        if path.is_symlink():
            continue
        if path.is_file() and (path.suffix in {".dylib", ".so", ".node"} or
                               path.name in {"chrome_crashpad_handler", "ShipIt"}):
            signer.sign(path)
        elif path.is_dir() and path.suffix in {".framework", ".xpc", ".app"}:
            signer.sign(path, entitlements=ENTITLEMENTS if path.suffix == ".app" else None)
    signer.sign(app, entitlements=ENTITLEMENTS)


def verify_minimum_system(app: Path, minimum: str):
    # Homebrew Python and librime can target newer systems than Electron itself.
    def version(text: str):
        return tuple(int(n) for n in text.split(".")) + (0,) * (3 - len(text.split(".")))

    for item in (app / "Contents/Resources/bin").rglob("*"):
        if item.is_symlink() or not item.is_file() or not os.access(item, os.X_OK):
            continue
        run("lipo", item, "-verify_arch", "arm64")
        metadata = run("vtool", "-show-build", item)
        requirements = re.findall(r"\bminos\s+(\d+(?:\.\d+)*)\b", metadata)
        if not requirements or any(version(required) > version(minimum) for required in requirements):
            raise ValueError(f"Check the deployment target for {item.name}.")


def check_package(app: Path, values: dict[str, str] | None, signer: Signing | None):
    resources = app / "Contents/Resources"
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if info["LSMinimumSystemVersion"] != "26.0":
        raise ValueError("Unexpected macOS deployment target.")
    check_runtime(resources)
    verify_minimum_system(app, info["LSMinimumSystemVersion"])
    if info["CFBundleIdentifier"] != "com.nerva.input" or not info.get("ElectronAsarIntegrity"):
        raise ValueError("Expected a signed ASAR integrity record and desktop bundle identifier.")
    for path in ["renderer/index.html", "renderer/overlay/flow/index.html", "renderer/download/index.html",
                 "bin/BestInputBridge", "bin/BestInputFlowTap", "bin/best-input-engine",
                 "rime-data/luna_pinyin_simp.schema.yaml", "rime-data/build/luna_pinyin_simp.schema.yaml",
                 "licenses/THIRD_PARTY_NOTICES.txt", "licenses/electron-dist-LICENSE"]:
        if not (resources / path).is_file():
            raise ValueError(f"Missing required resource {path}")
    run("node", DESKTOP / "scripts/verify-package.mjs", app, env=node_env())
    if signer:
        signer.verify(app)
        config = json.loads((resources / "config/license.json").read_text())
        if not values or config != {"licenseApiUrl": values[FIELDS[0]], "entitlementPublicKey": values[FIELDS[2]]}:
            raise ValueError("The packaged public license values do not match the requested configuration.")
        if not any(values[FIELDS[1]].encode() in path.read_bytes() for path in (resources / "renderer").rglob("*.js")):
            raise ValueError("The renderer does not contain the public licensing endpoint.")
        for item in (resources / "bin").rglob("*"):
            if not item.is_symlink() and item.is_file() and os.access(item, os.X_OK):
                signer.verify(item)
        print("Signed helpers and public config verified.", flush=True)
    # Import the real host adapter, spawning only the packaged CLI in a temporary home.
    env = node_env() | {"NERVA_TEST_PACKAGED_ENGINE": str(resources / "bin/best-input-engine")}
    results = run("node", "--test", DESKTOP / "electron/runtimeGuard.test.mjs", env=env, timeout=180)
    print(results.strip(), flush=True)
    print("ASAR integrity, fuses and live engine verified.", flush=True)


def build(work: Path, signer: Signing | None, values: dict[str, str] | None):
    release = Distribution("desktop", work, signer) if signer else None
    if not (work / "app-ready").exists():
        app = prepare_packaged_app(work, values)
        resources = app / "Contents/Resources"
        build_runtime(resources, signer)
        build_helpers(resources, signer)
        if signer:
            print("Signing Electron from nested frameworks out to the desktop app.", flush=True)
            sign_prepared_app(app, signer)
        (work / "app-ready").touch()
    app = work / "image/Nerva Input.app"
    check_package(app, values, signer)
    if not release:
        count = inspect_payload(app)
        print(f"Dry run passed ({count} files). No credentials, release signing, notarization or installation.", flush=True)
        return
    release.notarize_apps(app, "Nerva-Input-Desktop", [app])
    release.finish(app, "Nerva-Input-Desktop", "Nerva Input Desktop",
                   lambda target: check_package(target, values, signer), applications_link=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    flags = parser.add_mutually_exclusive_group(required=True)
    for action in ("dry-run", "release", "resume"):
        flags.add_argument("--" + action, action="store_true")
    args = parser.parse_args()
    if sys.platform != "darwin" or platform.machine() != "arm64":
        raise ValueError("The desktop distribution is built on Apple Silicon.")
    preflight()
    WORK.parent.mkdir(exist_ok=True)
    if args.dry_run:
        with tempfile.TemporaryDirectory(dir=WORK.parent, prefix="desktop-dry-") as temp:
            build(Path(temp), None, None)
    else:
        values = read_public_fields(Path(os.environ.get("NERVA_PUBLIC_CONFIG_FILE", "")).expanduser())
        signer = Signing.from_environment()
        if args.release:
            WORK.mkdir()
        elif not (WORK / "app-ready").is_file():
            raise ValueError("No resumable desktop application staging directory found.")
        build(WORK, signer, values)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError) as error:
        raise SystemExit(f"Desktop packaging stopped: {error}") from None
