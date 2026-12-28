"""Build a self-contained per-user IME installer. Never installs, registers or opens an app."""

import argparse
from pathlib import Path
import platform
import plistlib
import shutil
import sys
import tempfile

from build_runtime import build as build_runtime, check_runtime
from distribution import Distribution, ROOT, VERSION, inspect_payload, verify_ticket
from signing import Signing, run

IME = ROOT / "macos/BestInputIME/Sources/BestInputIME"
APP_ICON = ROOT / "macos/Branding/AppIcon.icns"
ENTITLEMENTS = IME / "BestInputIMEExtension.entitlements"
WORK = ROOT / "build" / f"native-{VERSION}"


def compile_product(product: str) -> Path:
    package = ROOT / "macos" / product
    command = ("swift", "build", "--package-path", package, "-c", "release", "-j", "3")
    run(*command, "--product", product, timeout=900)
    binary = Path(run(*command, "--show-bin-path").strip()) / product
    run("lipo", binary, "-verify_arch", "arm64")
    return binary


def prepare_app(app: Path, product: str, identifier: str, title: str) -> Path:
    print(f"Building {product} in release mode.", flush=True)
    contents = app / "Contents"
    (contents / "MacOS").mkdir(parents=True)
    resources = contents / "Resources"
    resources.mkdir()
    shutil.copyfile(APP_ICON, resources / APP_ICON.name)
    if product != "BestInputCompanion":
        (resources / "licenses").mkdir()
        shutil.copyfile(ROOT / "third_party/THIRD_PARTY_NOTICES.txt", resources / "licenses/THIRD_PARTY_NOTICES.txt")
    shutil.copy2(compile_product(product), contents / "MacOS" / product)
    metadata = {
        "CFBundleDevelopmentRegion": "en", "CFBundleExecutable": product,
        "CFBundleIconFile": APP_ICON.name,
        "CFBundleIdentifier": identifier, "CFBundleName": title,
        "CFBundleDisplayName": title, "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundlePackageType": "APPL", "CFBundleShortVersionString": VERSION.split("-")[0],
        "CFBundleVersion": "2", "LSMinimumSystemVersion": "26.0",
        "NSHighResolutionCapable": True, "NSPrincipalClass": "NSApplication",
        "NSHumanReadableCopyright": "Copyright 2026 Aaron Tian",
    }
    if product == "BestInputIME":
        metadata.update(plistlib.loads((IME / "Info.plist").read_bytes()))
        icon = metadata["tsInputMethodIconFileKey"]
        if Path(icon).name != icon or not icon.endswith("Template.tiff"):
            raise ValueError("Expected a template TIFF resource name for the IME")
        shutil.copyfile(IME / icon, resources / icon)
        (resources / "en.lproj").mkdir()
        shutil.copyfile(IME / "en.lproj/InfoPlist.strings", resources / "en.lproj/InfoPlist.strings")
    elif product == "BestInputCompanion":
        metadata.update(
            LSUIElement=True,
            NSAppleEventsUsageDescription="Only legacy raw-capture mode uses System Events to paste accepted text.",
        )
    for key, expected in {
        "CFBundleIdentifier": identifier, "CFBundleExecutable": product,
        "CFBundleShortVersionString": VERSION.split("-")[0], "CFBundleVersion": "2",
        "LSMinimumSystemVersion": "26.0",
    }.items():
        if metadata.get(key) != expected:
            raise ValueError(f"Wrong {key} in {product}")
    (contents / "Info.plist").write_bytes(plistlib.dumps(metadata))
    run("plutil", "-lint", contents / "Info.plist")
    return resources


def check_package(installer: Path) -> None:
    helpers = installer / "Contents/Helpers"
    companion = helpers / "BestInputCompanion.app"
    run("swift", ROOT / "tools/packaging/check_icons.swift", helpers / "BestInputIME.app")
    check_runtime(companion / "Contents/Resources")
    for bundle in (installer, helpers / "BestInputIME.app", companion):
        info = plistlib.loads((bundle / "Contents/Info.plist").read_bytes())
        if (info.get("CFBundleIconFile") != APP_ICON.name or
                (bundle / "Contents/Resources" / APP_ICON.name).read_bytes() != APP_ICON.read_bytes()):
            raise ValueError(f"Wrong application icon in {bundle.name}")
        if (info.get("LSMinimumSystemVersion") != "26.0" or info.get("CFBundleVersion") != "2"
                or info.get("CFBundleShortVersionString") != VERSION.split("-")[0]):
            raise ValueError(f"Unexpected deployment target or version in {bundle.name}")
        if not (bundle / "Contents/Resources/licenses/THIRD_PARTY_NOTICES.txt").is_file():
            raise ValueError(f"Missing third-party notices in {bundle.name}")


def check_installer(installer: Path, signer: Signing, *, tickets: bool = True) -> None:
    check_package(installer)
    signer.verify(installer)
    for product in ["BestInputIME", "BestInputCompanion"]:
        component = installer / f"Contents/Helpers/{product}.app"
        if tickets:
            verify_ticket(component, signer)
        else:
            signer.verify(component)
    result = run(installer / "Contents/MacOS/BestInputSetup", "--check-package", timeout=180)
    if "local bilingual decode OK" not in result:
        raise RuntimeError("Setup did not confirm package integrity.")
    print("Headless installer signature, agent plist and live Rime pipe verified.", flush=True)


def build(work: Path, signer: Signing | None):
    release = Distribution("native", work, signer) if signer else None
    helpers = work / "NativeComponents"
    ime = helpers / "BestInputIME.app"
    companion = helpers / "BestInputCompanion.app"
    setup = work / "image/Nerva Input Native.app"
    if not (work / "components-ready").exists():
        prepare_app(ime, "BestInputIME", "com.bestinput.inputmethod.bestinput", "Best Input")
        resources = prepare_app(companion, "BestInputCompanion", "com.bestinput.companion", "Best Input Companion")
        build_runtime(resources, signer)
        if signer:
            signer.sign(ime, entitlements=ENTITLEMENTS)
            signer.sign(companion)
        result = run(companion / "Contents/MacOS/BestInputCompanion", "--check-engine", timeout=180)
        if "Native companion engine pipe OK" not in result:
            raise RuntimeError("The companion did not complete the engine pipe check.")
        print("Native companion engine pipe OK (headless).", flush=True)
        (work / "components-ready").touch()
    if release:
        release.notarize_apps(helpers, "Nerva-Input-Native-Components", [ime, companion])
    if not (work / "setup-ready").exists():
        resources = prepare_app(setup, "BestInputSetup", "com.bestinput.setup", "Nerva Input Native")
        for name in ("LICENSE", "NOTICE"):
            shutil.copyfile(ROOT / name, resources / name)
        run("ditto", helpers, setup / "Contents/Helpers")
        if signer:
            signer.sign(setup)
            check_installer(setup, signer)
        (work / "setup-ready").touch()
    if release:
        release.notarize_apps(setup, "Nerva-Input-Native-Setup", [setup])
        release.finish(
            setup, "Nerva-Input-Native", "Nerva Input Native",
            lambda app: check_installer(app, signer),
        )
    else:
        check_package(setup)
        count = inspect_payload(setup)
        print(f"Dry run passed ({count} files). No release signing, notarization or installation.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    flags = parser.add_mutually_exclusive_group(required=True)
    flags.add_argument("--dry-run", action="store_true")
    flags.add_argument("--release", action="store_true", help="Sign, notarize, validate and retain a local DMG")
    flags.add_argument("--resume", action="store_true", help="Continue the same local notarization work directory")
    args = parser.parse_args()
    if sys.platform != "darwin" or platform.machine() != "arm64":
        raise ValueError("The native distribution is built on Apple Silicon.")
    WORK.parent.mkdir(exist_ok=True)
    if args.dry_run:
        with tempfile.TemporaryDirectory(dir=WORK.parent, prefix="native-dry-") as work:
            build(Path(work), None)
    else:
        signer = Signing.from_environment()
        if args.release:
            WORK.mkdir()
        elif not (WORK / "components-ready").is_file():
            raise ValueError("No resumable native application staging directory found.")
        build(WORK, signer)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError) as error:
        raise SystemExit(f"Native packaging stopped: {error}") from None
