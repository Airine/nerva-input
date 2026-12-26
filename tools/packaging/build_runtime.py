"""Create a portable, signed engine and a verified, clean Rime data tree."""

import argparse
from hashlib import sha256
from importlib import metadata
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from signing import Signing, run

ROOT = Path(__file__).resolve().parents[2]
BRIDGE_DIR = ROOT / "tools/rime_bridge"
EXCLUDES = ["textual", "pytest", "IPython", "matplotlib", "PIL", "numpy", "pygame", "tkinter"]


def stage_data(destination: Path) -> None:
    source = BRIDGE_DIR / "rime-data"
    if not source.is_dir():
        run(sys.executable, BRIDGE_DIR / "prepare_data.py", timeout=450)
    manifest = json.loads((BRIDGE_DIR / "data-sha256.json").read_text())
    for relative, digest in manifest.items():
        item = source / relative
        if not item.is_file() or sha256(item.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected schema data in {relative}. Refresh the pinned Rime data.")
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(item, target)


def dependencies(path: Path) -> list[str]:
    return [
        line.strip().split(" (compatibility version")[0]
        for line in run("otool", "-L", path).splitlines()[1:]
    ]


def rpaths(path: Path) -> list[str]:
    commands = run("otool", "-l", path)
    return re.findall(r"^\s*cmd LC_RPATH\n\s*cmdsize \d+\n\s*path (.+?) \(offset \d+\)", commands, re.M)


def bundle_bridge(bin_dir: Path, data_dir: Path, notices: Path, signer: Signing | None) -> None:
    run(BRIDGE_DIR / "build.sh")
    pending = [BRIDGE_DIR / "build/best-input-rime-bridge"]
    originals = {}
    opencc = None
    while pending:
        source = pending.pop()
        dest = bin_dir / source.name
        if dest.name in originals:
            if originals[dest.name] != source.resolve():
                raise ValueError(f"Ambiguous dynamic library {source.name}")
            continue
        originals[dest.name] = source.resolve()
        shutil.copyfile(source, dest)
        dest.chmod(0o755)
        edits = []
        # All non-system references below are rewritten relative to the loader.
        # Drop stale LC_RPATHs, including Homebrew and build-directory paths.
        for path in dict.fromkeys(rpaths(source)):
            edits += ["-delete_rpath", path]
        if source.suffix == ".dylib":
            edits += ["-id", f"@loader_path/{source.name}"]
            package = source.resolve().parent.parent
            files = [*package.glob("LICENSE*"), *package.glob("COPYING*")]
            if not files:
                raise ValueError(f"Missing notices for {source.name}")
            for file in files:
                shutil.copyfile(file, notices / f"{source.name}-{file.name}")
            if source.name.startswith("libopencc."):
                opencc = package / "share/opencc"
        for name in dependencies(source):
            if name.startswith(("/System/Library/", "/usr/lib/")):
                continue
            dep = Path(name)
            if not dep.is_absolute() or not dep.is_file() or dep.suffix != ".dylib":
                raise ValueError(f"Unresolved dynamic dependency in {source.name}")
            if dep.resolve() == source.resolve():
                continue
            edits += ["-change", name, f"@loader_path/{dep.name}"]
            pending.append(dep)
        if edits:
            run("install_name_tool", *edits, dest)
    for name in originals:
        if rpaths(bin_dir / name):
            raise RuntimeError(f"Unexpected runtime search path in {name}")
        for dep in dependencies(bin_dir / name):
            if dep.startswith(("/System/Library/", "/usr/lib/")):
                continue
            if not dep.startswith("@loader_path/") or not (bin_dir / Path(dep).name).is_file():
                raise RuntimeError(f"Non-portable dependency in {name}")
        if signer:
            signer.sign(bin_dir / name)
        elif name.endswith(".dylib"):
            # install_name_tool invalidates Homebrew's arm64 code pages. The
            # kernel requires a local seal to load these temporary CLI libraries.
            # Never use this path for the app, DMG, or a release build.
            run("codesign", "--force", "--sign", "-", "--timestamp=none", bin_dir / name)
    if not opencc:
        raise RuntimeError("The simplified Chinese schema requires OpenCC.")
    target = data_dir / "opencc"
    target.mkdir()
    for path in [*opencc.glob("*.json"), *opencc.glob("*.ocd2")]:
        shutil.copyfile(path, target / path.name)
    for name in ("t2s.json", "TSCharacters.ocd2", "TSPhrases.ocd2"):
        if not (target / name).exists():
            raise RuntimeError("OpenCC dictionary missing.")
    print(f"Rime bridge and {len(originals) - 1} relocatable libraries staged (no LC_RPATH).", flush=True)


def stage_notices(notices: Path) -> None:
    for name in ("LICENSE", "NOTICE"):
        shutil.copyfile(ROOT / name, notices / name)
    python_license = next(
        (p / "LICENSE" for p in Path(sys.executable).resolve().parents if (p / "LICENSE").is_file()), None
    )
    if not python_license:
        raise ValueError("Build with a CPython install containing its LICENSE.")
    shutil.copyfile(python_license, notices / "Python-LICENSE")
    for requirement in (Path(__file__).parent / "requirements.txt").read_text().splitlines():
        if not requirement or requirement.startswith("#"):
            continue
        package, version = requirement.split("==")
        dist = metadata.distribution(package)
        if dist.version != version:
            raise ValueError(f"Wrong build dependency version for {package}")
        for file in dist.files or []:
            if file.name.upper().startswith(("LICENSE", "COPYING", "NOTICE")):
                target = notices / f"{package}-{version}" / file
                if ".." not in file.parts and not file.is_absolute():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(dist.locate_file(file), target)


def precompile_schema(bin_dir: Path, data_dir: Path) -> None:
    # Start from a fresh private home. Never copy installation.yaml, user.yaml,
    # userdb, learned phrases or other machine-specific files into the image.
    expected = (
        "default.yaml", "luna_pinyin.schema.yaml", "luna_pinyin_simp.schema.yaml",
        "luna_pinyin.prism.bin", "luna_pinyin_simp.prism.bin", "luna_pinyin.table.bin",
        "luna_pinyin.reverse.bin", "nerva_pinyin.table.bin", "nerva_pinyin.reverse.bin",
    )
    with tempfile.TemporaryDirectory(prefix="nerva-compile-") as home:
        env = {
            "HOME": home, "PATH": "/usr/bin:/bin",
            "BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR": str(data_dir),
            "BEST_INPUT_METHOD_RIME_USER_DATA_DIR": home,
            "BEST_INPUT_METHOD_RIME_DEPLOY": "1",
            "BEST_INPUT_METHOD_RIME_SCHEMA": "luna_pinyin_simp",
        }
        result = run(bin_dir / "best-input-rime-bridge", "wo", timeout=120, env=env)
        if json.loads(result)["candidates"][0] != "我":
            raise RuntimeError("Schema precompilation failed.")
        (data_dir / "build").mkdir()
        for name in expected:
            source = Path(home) / "build" / name
            if source.is_symlink() or not source.is_file() or not source.stat().st_size:
                raise RuntimeError(f"Missing precompiled schema file {name}")
            if any(item in source.read_bytes() for item in (b"/Users/", home.encode(), str(ROOT).encode())):
                raise RuntimeError(f"Non-portable path in {name}")
            shutil.copyfile(source, data_dir / "build" / name)


def sign_frozen_engine(bin_dir: Path, signer: Signing) -> None:
    # Only sign after relocation. All Developer ID signatures use the same
    # explicit keychain, secure timestamp and hardened runtime policy.
    python = bin_dir / "python"
    for file in sorted(python.rglob("*"), key=lambda p: (-len(p.parts), str(p))):
        if file.is_symlink():
            continue
        if file.is_file() and (file.suffix in {".so", ".dylib"} or file.name == "Python"):
            signer.sign(file)
        elif file.is_dir() and file.suffix == ".framework":
            signer.sign(file)
    signer.sign(bin_dir / "best-input-engine")


def check_runtime(resources: Path) -> None:
    for relative in ("bin/best-input-engine", "bin/best-input-rime-bridge",
                     "rime-data/build/luna_pinyin_simp.schema.yaml", "licenses/THIRD_PARTY_NOTICES.txt"):
        path = resources / relative
        if path.is_symlink() or not path.is_file() or not path.stat().st_size:
            raise ValueError(f"Missing required runtime file {relative}")
    if (resources / "licenses/THIRD_PARTY_NOTICES.txt").read_bytes() != (
        ROOT / "third_party/THIRD_PARTY_NOTICES.txt"
    ).read_bytes():
        raise ValueError("Packaged third-party notices differ from the reviewed notices.")
    if rpaths(resources / "bin/best-input-rime-bridge"):
        raise ValueError("A relocated Rime bridge must not retain build-time search paths.")


def check_frozen_engine(bin_dir: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="nerva-home-") as home:
        env = {"PATH": "/usr/bin:/bin", "HOME": home, "TMPDIR": home, "BIM_HOME": home + "/.bim"}
        result = run(bin_dir / "best-input-engine", "--self-test", env=env, timeout=90)
        if json.loads(result) != {"baseline": "rime", "passed": True}:
            raise RuntimeError("The frozen engine did not decode the bilingual sample.")
        print("Frozen best-input-engine --self-test passed using real Rime and an empty home.", flush=True)


def build(output: Path, signer: Signing | None) -> None:
    if sys.version_info[:2] != (3, 12) or sys.prefix == sys.base_prefix:
        raise ValueError("Use an isolated Python 3.12 environment with tools/packaging/requirements.txt.")
    output.mkdir(parents=True, exist_ok=True)
    bin_dir, data_dir = output / "bin", output / "rime-data"
    notices = data_dir / "licenses/runtime"
    bin_dir.mkdir()
    stage_data(data_dir)
    notices.mkdir()
    stage_notices(notices)
    (output / "licenses").mkdir(exist_ok=True)
    shutil.copyfile(ROOT / "third_party/THIRD_PARTY_NOTICES.txt", output / "licenses/THIRD_PARTY_NOTICES.txt")
    bundle_bridge(bin_dir, data_dir, notices, signer)
    with tempfile.TemporaryDirectory(prefix="nerva-freeze-") as work:
        args = [
            sys.executable, "-m", "PyInstaller", "--noconfirm", "--onedir", "--log-level", "ERROR",
            "--contents-directory", "python",
            "--name", "best-input-engine", "--distpath", str(Path(work) / "dist"), "--workpath", work,
            "--specpath", work, "--paths", str(ROOT / "src"),
        ]
        for module in EXCLUDES:
            args.extend(["--exclude-module", module])
        # Avoid unpacking and rescanning Python on every launch. The complete portable
        # tree is signed before the enclosing app and remains read-only at runtime.
        run(*args, ROOT / "tools/packaging/engine_main.py", timeout=1800)
        frozen = Path(work) / "dist/best-input-engine"
        for name in ("best-input-engine", "python"):
            shutil.move(frozen / name, bin_dir / name)
    if signer:
        sign_frozen_engine(bin_dir, signer)
    # Both dry runs and releases must be able to bootstrap the exact runtime
    # that ships, with neither source-tree imports nor a pre-existing user DB.
    precompile_schema(bin_dir, data_dir)
    print("Precompiled rime-data/build/luna_pinyin_simp.schema.yaml in a clean directory.", flush=True)
    check_runtime(output)
    check_frozen_engine(bin_dir)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--dry-run", action="store_true", help="Validate staging without producing a release")
    options = parser.parse_args()
    if options.dry_run:
        with tempfile.TemporaryDirectory(prefix="nerva-runtime-") as work:
            build(Path(work), None)
    else:
        build(options.output.resolve(), Signing.from_environment())
