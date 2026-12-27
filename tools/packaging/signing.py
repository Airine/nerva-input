"""Developer ID-only release signing. No passwords, private keys or imports."""

from dataclasses import dataclass
import os
from pathlib import Path
import re
import subprocess
import time


def run(*args, timeout=300, env=None) -> str:
    try:
        process = subprocess.run(
            args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, errors="replace", timeout=timeout, env=env,
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"{Path(args[0]).name} timed out") from None
    if process.returncode:
        # Never echo keychain arguments, the process environment or request payloads.
        reason = next((message for message in (
            "timestamp service is not available", "timestamp was not found", "network",
            "User interaction is not allowed", "errSecInternalComponent", "timed out",
            "no identity found", "not signed at all", "not a valid bundle", "rejected",
            "not found", "invalid signature", "resource fork", "unsealed contents",
        ) if message.lower() in process.stdout.lower()), "check prerequisites")
        raise RuntimeError(f"{Path(args[0]).name} exited {process.returncode} ({reason})")
    return process.stdout


@dataclass(frozen=True, repr=False)
class Signing:
    keychain: Path
    fingerprint: str
    team: str
    profile: str

    @classmethod
    def from_environment(cls) -> "Signing":
        keychain = Path(os.environ.get("NERVA_SIGNING_KEYCHAIN", "")).expanduser()
        profile = os.environ.get("NERVA_NOTARY_PROFILE")
        if not keychain.is_file() or not profile:
            raise ValueError("Set NERVA_SIGNING_KEYCHAIN and NERVA_NOTARY_PROFILE first.")
        identities = run("security", "find-identity", "-v", "-p", "codesigning", keychain)
        matches = re.findall(r'([0-9A-F]{40}) "Developer ID Application: [^"]+ \(([A-Z0-9]{10})\)"', identities)
        team = os.environ.get("NERVA_SIGNING_TEAM")
        matches = [item for item in matches if not team or item[1] == team]
        if len(matches) != 1:
            raise ValueError("Expected one valid Developer ID Application identity. Check NERVA_SIGNING_TEAM.")
        fingerprint, team = matches[0]
        return cls(keychain, fingerprint, team, profile)

    def sign(self, target: Path, *, entitlements: Path | None = None) -> None:
        args = [
            "codesign", "--force", "--sign", self.fingerprint,
            "--keychain", self.keychain, "--timestamp",
        ]
        if target.suffix != ".dmg":
            args.extend(["--options", "runtime"])
        if entitlements:
            args.extend(["--entitlements", str(entitlements)])
        for attempt in range(3):
            try:
                run(*args, target, timeout=120)
                break
            except RuntimeError as error:
                if attempt == 2 or not any(word in str(error) for word in ("timestamp", "network")):
                    raise
                time.sleep(2 ** attempt)
        self.verify(target)

    def verify(self, target: Path) -> None:
        Publisher(self.team).verify(target)


@dataclass(frozen=True, repr=False)
class Publisher:
    """A reviewer can verify trust with just the expected public team identifier."""

    team: str

    def __post_init__(self) -> None:
        if not re.fullmatch(r"[A-Z0-9]{10}", self.team):
            raise ValueError("Set NERVA_SIGNING_TEAM to the expected publisher team before verification.")

    def verify(self, target: Path) -> None:
        run("codesign", "--verify", "--deep", "--strict", target)
        info = run("codesign", "--display", "--verbose=4", target)
        if (
            "Authority=Developer ID Application:" not in info
            or f"TeamIdentifier={self.team}" not in info
            or "Timestamp=" not in info
            or (target.suffix != ".dmg" and not re.search(
                r"\bflags=0x[0-9a-f]+\([^)\r\n]*\bruntime\b[^)\r\n]*\)", info
            ))
        ):
            raise ValueError(f"Missing Developer ID, secure timestamp or hardened runtime on {target.name}")
