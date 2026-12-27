"""Recheck a local DMG with a trusted Team ID. No signing key or Apple profile required."""

import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import tempfile

from distribution import ROOT, VERSION, digest, inspect_payload, mount_read_only, mounted_app, verify_ticket
from signing import Publisher, run


DESKTOP = (ROOT / "apps/desktop/package.json").is_file()
LINE = "desktop" if DESKTOP else "native"
APP = "Nerva Input.app" if DESKTOP else "Nerva Input Native.app"
IMAGE = f"Nerva-Input-{LINE.title()}-{VERSION}-arm64.dmg"
IDENTIFIER = "com.nerva.input" if DESKTOP else "com.bestinput.setup"
MACHO = {bytes.fromhex(magic) for magic in ("cffaedfe", "cafebabe", "cafebabf")}


def verify_manifest(directory: Path) -> Path:
    image = directory / IMAGE
    manifest = directory / "SHA256SUMS.txt"
    if any(path.is_symlink() or not path.is_file() for path in (image, manifest)):
        raise ValueError("Expected the DMG and SHA256SUMS.txt from the same release directory.")
    if manifest.read_text(encoding="utf-8").split() != [digest(image), image.name]:
        raise ValueError("Release checksum or filename does not match.")
    return image


def check_binaries(app: Path, publisher: Publisher, minimum: str) -> int:
    def version(text: str):
        fields = text.split(".")
        return tuple(map(int, fields)) + (0,) * (3 - len(fields))

    count = 0
    for binary in app.rglob("*"):
        if binary.is_symlink() or not binary.is_file():
            continue
        with binary.open("rb") as stream:
            if stream.read(4) not in MACHO:
                continue
        publisher.verify(binary)
        run("lipo", binary, "-verify_arch", "arm64")
        target = run("vtool", "-arch", "arm64", "-show-build", binary)
        systems = re.findall(r"\bminos\s+(\d+(?:\.\d+)*)\b", target)
        if not systems or max(map(version, systems)) > version(minimum):
            raise ValueError(f"Deployment target mismatch for {binary.name}.")
        count += 1
    if not count:
        raise ValueError("No arm64 code found.")
    return count


def check_engine(app: Path) -> None:
    resources = app if DESKTOP else app / "Contents/Helpers/BestInputCompanion.app"
    engine = resources / "Contents/Resources/bin/best-input-engine"
    if engine.is_symlink() or not engine.is_file():
        raise ValueError("Expected an embedded engine.")
    # Run only the non-GUI self-test, after verifying the publisher and sealed files.
    policy = (
        '(version 1)(allow default)(deny network-outbound)'
        '(deny file-read* (subpath "/opt/homebrew") (subpath "/usr/local") (subpath "/Library/Input Methods"))'
    )
    with tempfile.TemporaryDirectory(prefix="nerva-clean-") as home:
        result = run(
            "/usr/bin/sandbox-exec", "-p", policy, engine, "--self-test", timeout=120,
            env={"HOME": home, "TMPDIR": home, "PATH": "/usr/bin:/bin", "BIM_HOME": home + "/.bim"},
        )
        if json.loads(result) != {"baseline": "rime", "passed": True}:
            raise ValueError("Expected a real bilingual Rime decode.")


def verify(directory: Path, publisher: Publisher) -> None:
    image = verify_manifest(directory)
    verify_ticket(image, publisher)
    run("hdiutil", "verify", image, timeout=600)
    with mount_read_only(image) as volume:
        app = mounted_app(volume, APP, applications_link=DESKTOP)
        verify_ticket(app, publisher)
        info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
        version = VERSION if DESKTOP else VERSION.split("-")[0]
        if (info.get("CFBundleIdentifier") != IDENTIFIER or info.get("CFBundleShortVersionString") != version
                or info.get("LSMinimumSystemVersion") != "26.0"):
            raise ValueError("Unexpected product identity, version or advertised system requirement.")
        if not DESKTOP:
            for name in ("BestInputIME.app", "BestInputCompanion.app"):
                verify_ticket(app / "Contents/Helpers" / name, publisher)
        files = inspect_payload(app)
        binaries = check_binaries(app, publisher, info["LSMinimumSystemVersion"])
        check_engine(app)
    print(f"Verified {files} files, {binaries} arm64 Mach-O signatures, minimum OS, and isolated Rime.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path, default=ROOT / ".release" / f"{LINE}-{VERSION}")
    try:
        verify(parser.parse_args().directory, Publisher(os.environ.get("NERVA_SIGNING_TEAM", "")))
    except (ValueError, RuntimeError, OSError, plistlib.InvalidFileException) as error:
        raise SystemExit(f"Verification stopped: {error}") from None
