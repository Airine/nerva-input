"""Exercise build-time field selection with fixtures only. Never open a developer's config."""

import json
from pathlib import Path
import sys

import pytest


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/packaging"))
from public_config import FIELDS, read_public_fields, validate, write_packaged_license_config


def example_values():
    return dict(zip(FIELDS, [
        "https://licensing.example.com", "https://licensing.example.com",
        json.dumps({"kty": "EC", "crv": "P-256", "x": "A" * 43, "y": "B" * 43, "ext": True}),
        "wechat_manual", "",
    ], strict=True))


def test_exact_public_allowlist_and_only_two_main_process_fields(tmp_path, capsys):
    values = example_values()
    file = tmp_path / "settings with spaces"
    irrelevant = ["UNRELATED", "LICENSE_KEY_PEPPER", "ADMIN_API_TOKEN", "NERVA_PROD_SMOKE_TEST"]
    file.write_text("\n".join([
        *(f"export {name}='{value}'" for name, value in values.items()),
        *(f"{name}=ignored" for name in irrelevant),
    ]))
    config = read_public_fields(file)
    assert set(config) == set(FIELDS)
    assert not config[FIELDS[4]]
    write_packaged_license_config(tmp_path / "config", config)
    text = (tmp_path / "config/license.json").read_text()
    payload = json.loads(text)
    assert set(payload) == {"licenseApiUrl", "entitlementPublicKey"}
    assert set(json.loads(payload["entitlementPublicKey"])) == {"kty", "crv", "x", "y"}
    assert "ignored" not in text and all(field not in text for field in irrelevant)
    assert capsys.readouterr() == ("", "")


def test_missing_or_duplicate_public_values_are_not_silently_replaced(tmp_path):
    file = tmp_path / "settings"
    file.write_text(f"{FIELDS[0]}=https://example.com\n")
    with pytest.raises(ValueError):
        read_public_fields(file)
    file.write_text(file.read_text() * 2)
    with pytest.raises(ValueError, match="duplicate"):
        read_public_fields(file)


@pytest.mark.parametrize("index,bad", [
    (0, "https://different.example.com"), (1, "http://insecure.example.com"),
    (2, "{"), (2, '["unexpected"]'), (3, "unsupported"), (4, "//third.example.com/qr.png"),
    (4, "javascript:alert(1)"), (4, "https://u:p@example.com/qr.png"),
])
def test_invalid_or_ambiguous_settings_are_rejected(index, bad):
    fields = example_values()
    fields[FIELDS[index]] = bad
    with pytest.raises(ValueError):
        validate(fields)


def test_private_material_is_rejected_before_packaging():
    values = example_values()
    public = json.loads(values[FIELDS[2]])
    public["d"] = "not-a-key"
    values[FIELDS[2]] = json.dumps(public)
    with pytest.raises(ValueError) as error:
        validate(values)
    assert "not-a-key" not in str(error.value)


def test_desktop_minimum_accounts_for_native_dependencies_and_signing_policy():
    package = json.loads((ROOT / "apps/desktop/package.json").read_text())
    settings = package["build"]
    assert settings["mac"]["minimumSystemVersion"] == "26.0"
    assert settings["mac"]["target"] == [{"target": "dir", "arch": ["arm64"]}]
    assert settings["electronFuses"]["enableEmbeddedAsarIntegrityValidation"]
    assert settings["electronFuses"]["onlyLoadAppFromAsar"]
    assert not settings["electronFuses"]["runAsNode"]
    assert not settings["electronFuses"]["enableNodeOptionsEnvironmentVariable"]
    assert not settings["electronFuses"]["enableNodeCliInspectArguments"]
    assert "build-desktop-dmg.sh --release" in package["scripts"]["dist:mac"]
