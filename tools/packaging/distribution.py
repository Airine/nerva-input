"""Headless, local-only Developer ID distribution, with resumable Apple submissions."""

from contextlib import contextmanager
from hashlib import file_digest
import json
import mmap
import os
from pathlib import Path
import re
import shutil
import tempfile
import time
from uuid import UUID

from signing import Publisher, Signing, run

ROOT = Path(__file__).resolve().parents[2]
VERSION = "0.1.1-rc.1"
BAD_NAMES = {
    ".wrangler", ".bim", ".git", ".dev.vars", "wrangler.toml.local", "nerva-input-licensing.env",
    "installation.yaml", "user.yaml", ".npmrc", ".pypirc",
}
BAD_TOKENS = (
    b"LICENSE_KEY_PEPPER", b"ADMIN_API_TOKEN", b"NERVA_PROD_SMOKE_",
    b"ENTITLEMENT_PRIVATE_KEY", b"CLOUDFLARE_API_TOKEN", b"CLOUDFLARE_ACCOUNT_ID",
    b"STRIPE_SECRET_KEY", b"STRIPE_WEBHOOK_SECRET", b"RESEND_API_KEY",
    b"wrangler.toml.local", b"nerva-input-licensing.env",
)
BAD_VALUES = re.compile(
    rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\s+[A-Za-z0-9+/=]{40,}"
    rb"|(?:\bsk-(?:proj-)?[A-Za-z0-9_-]{30,}|github_pat_[A-Za-z0-9_]{40,}|ghp_[A-Za-z0-9]{36})\b"
    rb"|(?:account_id|database_id)\s*=\s*['\x22][a-fA-F0-9-]{32,36}['\x22]"
)


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def inspect_payload(root: Path) -> int:
    """Scan staged and mounted files, including uncompressed asar content. Never log matching bytes."""
    count = 0
    for item in root.rglob("*"):
        name = item.name.lower()
        if ".gguf" in name or name in BAD_NAMES or name.startswith((".env", ".dev.vars.", ".wrangler")) or name.endswith(
            (".p12", ".pfx", ".jwk", ".keychain-db", ".local", ".userdb", ".provisionprofile",
             ".p8", ".key", ".keychain", ".mobileconfig", ".env")
        ):
            raise ValueError("Release contains a local configuration or personal data file.")
        if item.is_symlink():
            if not item.resolve(strict=True).is_relative_to(root.resolve()):
                raise ValueError("Bundle contains a symlink outside the app.")
            continue
        if item.is_file() and item.stat().st_size:
            count += 1
            with item.open("rb") as stream, mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ) as data:
                if any(data.find(key) >= 0 for key in BAD_TOKENS) or BAD_VALUES.search(data):
                    raise ValueError(f"Release contains a prohibited credential marker in {item.name}.")
    if not count:
        raise ValueError("No application files found.")
    return count


def write_record(path: Path, record: dict) -> None:
    pending = path.with_suffix(".pending")
    pending.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    pending.replace(path)


@contextmanager
def mount_read_only(image: Path):
    with tempfile.TemporaryDirectory(prefix="nerva-mount-") as directory:
        point = Path(directory) / "volume"
        point.mkdir()
        run("hdiutil", "attach", image, "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", point)
        try:
            yield point
        finally:
            for attempt in range(5):
                try:
                    run("hdiutil", "detach", point)
                    break
                except RuntimeError:
                    if attempt == 4:
                        raise
                    time.sleep(1)


def mounted_app(mount: Path, name: str, *, applications_link: bool) -> Path:
    allowed = {name, ".fseventsd", ".Trashes", ".DS_Store", ".Spotlight-V100", ".metadata_never_index"}
    if applications_link:
        link = mount / "Applications"
        if not link.is_symlink() or os.readlink(link) != "/Applications":
            raise ValueError("Missing Applications link.")
        allowed.add("Applications")
    if {p.name for p in mount.iterdir()} - allowed:
        raise ValueError("Unexpected additional files in the disk image.")
    app = mount / name
    if app.is_symlink() or not app.is_dir():
        raise ValueError("Expected a real application directory in the disk image.")
    return app


def verify_ticket(path: Path, signer: Signing | Publisher) -> None:
    signer.verify(path)
    run("xcrun", "stapler", "validate", path)
    kind = ["-t", "open", "--context", "context:primary-signature"] if path.suffix == ".dmg" else ["-t", "exec"]
    assessment = run("spctl", "-a", "-vvv", *kind, path)
    if "Notarized Developer ID" not in assessment:
        raise ValueError(f"Gatekeeper did not confirm notarization for {path.name}")
    print(f"{path.name}: deep strict signature, staple and Gatekeeper accepted.", flush=True)


class Distribution:
    def __init__(self, line: str, work: Path, signer: Signing):
        self.work = work
        self.output = ROOT / ".release" / f"{line}-{VERSION}"
        self.signer = signer
        self.receipt = work / "verification.json"
        self.results = json.loads(self.receipt.read_text()) if self.receipt.exists() else {
            "version": VERSION, "line": line, "submissions": {}, "verified": [],
        }
        if self.output.exists():
            raise FileExistsError(f"Refusing to overwrite an existing release in {self.output.name}.")
        if self.results["version"] != VERSION or self.results["line"] != line:
            raise ValueError("Stale release work directory.")

    def save(self):
        write_record(self.receipt, self.results)

    def notary(self, *args, timeout=1200):
        payload = run(
            "xcrun", "notarytool", *args, "--keychain-profile", self.signer.profile,
            "--keychain", self.signer.keychain, "--output-format", "json", timeout=timeout,
        )
        return json.loads(payload)

    def notarize(self, archive: Path, targets: list[Path]) -> None:
        jobs = self.results["submissions"]
        job = jobs.get(archive.name)
        if not job:
            print(f"Sending {archive.name} for Apple notarization.", flush=True)
            # Persist the submission ID before waiting. Never resubmit a slow job.
            job = {"sha256": digest(archive), "status": "Submitting"}
            jobs[archive.name] = job
            self.save()
            response = self.notary("submit", archive, "--no-wait", timeout=3600)
            job["id"] = str(UUID(response["id"]))
            job["status"] = "In Progress"
            self.save()
        if "id" not in job:
            raise ValueError("Submission status unknown. Check notarytool history before retrying.")
        if job["status"] != "Accepted":
            if job["sha256"] != digest(archive):
                raise ValueError("Archive changed after submission.")
            for attempt in range(4):
                try:
                    response = self.notary("wait", job["id"], "--timeout", "15m")
                except (RuntimeError, json.JSONDecodeError):
                    response = self.notary("info", job["id"])
                job["status"] = response.get("status")
                self.save()
                if job["status"] != "In Progress":
                    break
                if attempt < 3:
                    time.sleep(5)
        if job["status"] != "Accepted":
            raise RuntimeError(f"Notarization status {job['status']}. See the local submission receipt.")
        print(f"Apple accepted {archive.name}.", flush=True)
        for target in targets:
            if target.name not in self.results["verified"]:
                for attempt in range(6):
                    try:
                        run("xcrun", "stapler", "staple", target)
                        break
                    except RuntimeError:
                        if attempt == 5:
                            raise
                        time.sleep(2 ** attempt)
            verify_ticket(target, self.signer)
            if target.name not in self.results["verified"]:
                self.results["verified"].append(target.name)
                self.save()

    def notarize_apps(self, directory: Path, name: str, apps: list[Path]):
        for app in apps:
            self.signer.verify(app)
            count = inspect_payload(app)
            print(f"{app.name}: preflight checked {count} files.", flush=True)
        archive = self.work / f"{name}.zip"
        if not archive.exists():
            run("ditto", "-c", "-k", "--keepParent", directory, archive, timeout=600)
        self.notarize(archive, apps)

    def finish(self, app: Path, name: str, volume: str, check, *, applications_link=False):
        image = self.work / f"{name}-{VERSION}-arm64.dmg"
        if applications_link and not (app.parent / "Applications").is_symlink():
            (app.parent / "Applications").symlink_to("/Applications", target_is_directory=True)
        if not image.exists():
            run("hdiutil", "create", "-format", "UDZO", "-fs", "HFS+", "-nospotlight",
                "-volname", volume, "-srcfolder", app.parent, image, timeout=900)
            self.signer.sign(image)
        self.signer.verify(image)
        self.notarize(image, [image])
        run("hdiutil", "verify", image, timeout=600)
        with mount_read_only(image) as mount:
            mounted = mounted_app(mount, app.name, applications_link=applications_link)
            verify_ticket(mounted, self.signer)
            self.results["scannedFiles"] = inspect_payload(mounted)
            check(mounted)
        self.results["image"] = image.name
        self.results["sha256"] = digest(image)
        self.results["mountedReadOnly"] = True
        self.results["prohibitedMarkers"] = 0
        self.save()
        self.output.parent.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=self.output.parent, prefix=".staging-") as directory:
            stage = Path(directory) / self.output.name
            stage.mkdir()
            shutil.copyfile(image, stage / image.name)
            if digest(stage / image.name) != self.results["sha256"]:
                raise ValueError("Disk image copy failed verification.")
            (stage / "SHA256SUMS.txt").write_text(f"{self.results['sha256']}  {image.name}\n")
            notices = ROOT / "third_party/THIRD_PARTY_NOTICES.txt"
            shutil.copyfile(notices, stage / notices.name)
            shutil.copyfile(self.receipt, stage / self.receipt.name)
            stage.rename(self.output)
        print(f"Local release verified in {self.output}.", flush=True)
