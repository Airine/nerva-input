import json
from pathlib import Path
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
    fields = ["Authority=Developer ID Application: Example", "TeamIdentifier=ABCDEF1234", "Timestamp=now", "flags=runtime"]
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
    for name in (".env", ".env.local", ".wrangler", "wrangler.toml.local", "user.yaml", "identity.p12"):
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
