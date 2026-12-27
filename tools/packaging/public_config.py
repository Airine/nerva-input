"""Select exactly five non-secret build values. Never source an env file or export a private line."""

import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit


FIELDS = (
    "NERVA_LICENSE_API_URL", "NEXT_PUBLIC_NERVA_LICENSE_API_URL", "NERVA_ENTITLEMENT_PUBLIC_KEY",
    "NEXT_PUBLIC_NERVA_PAYMENT_PROVIDER", "NEXT_PUBLIC_NERVA_WECHAT_QR_IMAGE_URL",
)


def _unquote(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] == "'":
        return value[1:-1]
    if len(value) >= 2 and value[0] == value[-1] == '"':
        return value[1:-1].replace('\\"', '"')
    return value


def https(value: str) -> bool:
    try:
        parsed = urlsplit(value)
        return bool(
            parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password
            and not parsed.fragment and not parsed.query and not any(c.isspace() for c in value)
            and not any(c in value for c in ('\\', '"', "'", '$', chr(96)))
        )
    except ValueError:
        return False


def validate(values: dict[str, str]) -> dict[str, str]:
    if set(values.keys()) != set(FIELDS):
        raise ValueError("Expected exactly the five documented public build fields.")
    api, public_api, key, provider, qr = (values[field] for field in FIELDS)
    if not https(api) or api != public_api or api.endswith("/"):
        raise ValueError("The two public API origins must be matching HTTPS URLs without a trailing slash.")
    if provider not in {"stripe", "wechat_manual"}:
        raise ValueError("Unsupported public payment provider.")
    if not (https(qr) or re.fullmatch(r"/(?!/)(?!.*\.\.)[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp)", qr) or not qr):
        raise ValueError("Invalid public QR image URL.")
    try:
        public = json.loads(key)
    except (ValueError, RecursionError):
        raise ValueError("Expected the public P-256 key in JWK format.") from None
    if not (
        isinstance(public, dict) and public.get("kty") == "EC" and public.get("crv") == "P-256"
        and set(public).issubset({"kty", "crv", "x", "y", "key_ops", "ext", "use", "alg", "kid"})
        and all(isinstance(public.get(axis), str) and re.fullmatch(r"[\w-]{43}", public[axis], re.ASCII)
                for axis in ("x", "y"))
    ):
        raise ValueError("Only a public P-256 entitlement verification key may be embedded.")
    # Only the four fields needed by createPublicKey are packaged.
    result = values.copy()
    result[FIELDS[2]] = json.dumps({k: public[k] for k in ("kty", "crv", "x", "y")}, separators=(",", ":"))
    return result


def read_public_fields(file: Path) -> dict[str, str]:
    if not file.is_file():
        raise ValueError("Set NERVA_PUBLIC_CONFIG_FILE to the local protected configuration file.")
    # Let grep return allowlisted lines only. No dotenv expansion, eval, shell, or logging.
    pattern = "^[[:space:]]*(export[[:space:]]+)?(" + "|".join(FIELDS) + ")="
    selected = subprocess.run(
        ["/usr/bin/grep", "-E", pattern, "--", str(file.resolve())],
        capture_output=True, env={"LC_ALL": "C"}, timeout=5,
    )
    if selected.returncode:
        raise ValueError("The public build configuration could not be selected.")
    values = {}
    for line in selected.stdout.decode("utf-8").splitlines():
        name, _, value = line.lstrip().removeprefix("export").lstrip().partition("=")
        if name not in FIELDS or name in values:
            raise ValueError("Unexpected or duplicate public build field.")
        values[name] = _unquote(value)
    return validate(values)


def write_packaged_license_config(directory: Path, values: dict[str, str]) -> None:
    values = validate(values)
    directory.mkdir(parents=True, exist_ok=True)
    config = {"licenseApiUrl": values[FIELDS[0]], "entitlementPublicKey": values[FIELDS[2]]}
    (directory / "license.json").write_text(json.dumps(config, separators=(",", ":")) + "\n")
