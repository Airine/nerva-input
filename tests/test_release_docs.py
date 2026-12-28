"""Check the installation guide and release metadata shipped to downstream users."""
from pathlib import Path
import json
import re
import shutil
import subprocess
import tomllib

import pytest


ROOT = Path(__file__).resolve().parents[1]
DESKTOP = (ROOT / "apps/desktop/package.json").exists()


def test_active_documentation_links_and_install_commands_resolve():
    documents = [
        "README.md", "docs/cli.md", "docs/release.md", "tools/rime_bridge/README.md",
        "docs/plans/README.md",
        *(["apps/desktop/README.md", "apps/licensing-worker/README.md"] if DESKTOP
          else ["docs/macos-companion-runbook.md", "docs/native-local-ai.md"]),
    ]
    for relative in documents:
        source = ROOT / relative
        content = source.read_text(encoding="utf-8")
        for target in re.findall(r"\[[^\]\n]+\]\(([^)\s]+)\)", content):
            if target.startswith(("https://", "http://", "#")):
                continue
            path = (source.parent / target.split("#")[0]).resolve()
            assert path.is_relative_to(ROOT) and path.exists(), (relative, target)
        for script in re.findall(r"(?m)^(scripts/[a-z0-9-]+\.sh)\b", content):
            assert (ROOT / script).is_file(), script
        assert "xattr -d" not in content
        assert "curl | bash" not in content


def test_release_version_and_license_match_active_branch():
    metadata = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]
    text = (ROOT / "tools/packaging/distribution.py").read_text()
    version = re.search(r'^VERSION = "([^"]+)"', text, re.M)[1]
    assert metadata["version"] == version.replace("-rc.", "rc")
    assert metadata["license"] == "Apache-2.0"
    for relative in ("LICENSE", "NOTICE", "README.md"):
        assert "Copyright 2026 Aaron Tian" in (ROOT / relative).read_text()
    line = "Desktop" if DESKTOP else "Native"
    name = f"Nerva-Input-{line}-{version}-arm64.dmg"
    for relative in ("README.md", "docs/release.md"):
        assert name in (ROOT / relative).read_text()
    if DESKTOP:
        for relative in ("apps/desktop", "apps/licensing-worker"):
            package = json.loads((ROOT / relative / "package.json").read_bytes())
            lock = json.loads((ROOT / relative / "package-lock.json").read_bytes())
            assert package["license"] == "Apache-2.0"
            assert package["version"] == lock["version"] == lock["packages"][""]["version"] == version


@pytest.mark.skipif(not (ROOT / ".git").exists() or not shutil.which("git"), reason="Requires Git checkout")
def test_ignored_release_inputs_and_outputs():
    private = {
        "weights.gguf", "weights.GGUF", "weights.gguf.part", ".release/test/release.dmg", ".release/test/SHA256SUMS.txt", "build/test/verification.json",
        "dist/example.whl", ".bim/env", ".env.local", "config/licensing.env",
        "apps/licensing-worker/.wrangler/state/cache", "apps/licensing-worker/wrangler.toml.local",
        "apps/licensing-worker/.dev.vars", "AuthKey_example.p8", "identity.p12", "verification.jwk",
    }
    result = subprocess.run(["git", "check-ignore", "--no-index", "--stdin"], cwd=ROOT,
                            input="\n".join(private) + "\n", text=True, capture_output=True, check=True)
    assert set(result.stdout.splitlines()) == private
    if DESKTOP:
        policy = "apps/desktop/build/entitlements.mac.plist"
        assert subprocess.run(["git", "check-ignore", "--no-index", policy], cwd=ROOT).returncode == 1
        assert (ROOT / policy).is_file()


def test_third_party_notices_track_all_pinned_rime_sources():
    from hashlib import sha256

    notice = (ROOT / "third_party/THIRD_PARTY_NOTICES.txt").read_bytes()
    bridge = ROOT / "tools/rime_bridge"
    sources = re.findall(rb'"(rime-[a-z-]+)": "([0-9a-f]{40})"', (bridge / "prepare_data.py").read_bytes())
    assert len(sources) == 3
    for project, revision in sources:
        assert b"https://github.com/rime/" + project + b"\n  " + revision in notice
    text = notice.split(b"GNU GPL v3 from https://www.gnu.org/licenses/gpl-3.0.txt.\n\n", 1)[1]
    lgpl, gpl = text.split(b"\n\n                    GNU GENERAL PUBLIC LICENSE\n", 1)
    manifest = json.loads((bridge / "data-sha256.json").read_bytes())
    for project, _ in sources:
        assert sha256(lgpl).hexdigest() == manifest[f"licenses/{project.decode()}/LICENSE"]
    assert sha256(b"                    GNU GENERAL PUBLIC LICENSE\n" + gpl).hexdigest() == (
        "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986"
    )
