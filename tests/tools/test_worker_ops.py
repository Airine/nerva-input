"""Exercise operator defaults with no real credentials, network, Wrangler or key creation."""
from pathlib import Path
import shutil
import subprocess

import pytest


NODE = shutil.which("node")
SCRIPTS = Path("apps/licensing-worker/scripts").resolve()
pytestmark = pytest.mark.skipif(not NODE, reason="Requires Node.js")


def run_node(tmp_path, *args, ok=True):
    assert NODE
    # Isolate the process even if the shell is configured to deploy.
    result = subprocess.run(
        [NODE, *map(str, args)],
        cwd=tmp_path,
        env={"HOME": str(tmp_path), "PATH": str(tmp_path)},
        text=True, capture_output=True, timeout=10, check=False,
    )
    assert (result.returncode == 0) == ok, result
    return result.stdout + result.stderr


def test_seed_defaults_to_a_dry_run(tmp_path):
    for options in ([], ["--dry-run", "--local"], ["--dry-run", "--remote"]):
        output = run_node(tmp_path, SCRIPTS / "create-seed-license.mjs", *options)
        assert "No key or database operation" in output
        assert "INSERT" not in output
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("arguments", [
    ["--remote=false"], ["--local", "--remote"], ["--max-machines", "0"],
    ["--expires-at", "bad-date"], ["--plan", "unknown"],
    ["--output", "/placeholder", "--license-key-file", "/placeholder"],
    ["--license-key", "fictional-value"], ["--remot", "yes"],
    ["--note", "first", "--note", "second"],
])
def test_seed_rejects_ambiguous_or_unsafe_options(tmp_path, arguments):
    output = run_node(tmp_path, SCRIPTS / "create-seed-license.mjs", *arguments, ok=False)
    assert "fictional-value" not in output
    assert not list(tmp_path.iterdir())


def test_keygen_requires_explicit_destination_and_smoke_takes_no_inline_key(tmp_path):
    assert "--output-dir" in run_node(tmp_path, SCRIPTS / "generate-entitlement-keys.mjs", ok=False)
    assert "--license-key-file" in run_node(tmp_path, SCRIPTS / "smoke-live.mjs", "--help")
    output = run_node(tmp_path, SCRIPTS / "smoke-live.mjs", "--api-url", "https://example.invalid",
                      "--license-key", "fictional-value", ok=False)
    assert "fictional-value" not in output
    assert "--license-key-file" in output
    assert not list(tmp_path.iterdir())


def test_private_files_are_owned_exclusive_and_outside_checkout(tmp_path):
    program = r"""
      import { pathToFileURL } from "node:url";
      import { join } from "node:path";
      import { strict as assert } from "node:assert";
      import { chmodSync, statSync, symlinkSync } from "node:fs";
      const [module, root, checkout] = process.argv.slice(1);
      const { makeSecretDirectory, readSecret, writeSecret } = await import(pathToFileURL(module));
      const dir = makeSecretDirectory(join(root, "private"));
      const file = join(dir, "sample");
      assert.equal(statSync(dir).mode & 0o777, 0o700);
      writeSecret(file, "synthetic");
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.equal(readSecret(file), "synthetic");
      assert.throws(() => writeSecret(file, "duplicate"));
      assert.throws(() => writeSecret("relative", "ignored"));
      assert.throws(() => readSecret(join(checkout, "package.json")), /outside/);
      symlinkSync(file, join(root, "alias"));
      assert.throws(() => readSecret(join(root, "alias")));
      symlinkSync(checkout, join(root, "in-repo"));
      assert.throws(() => readSecret(join(root, "in-repo", "package.json")), /outside/);
      chmodSync(file, 0o644);
      assert.throws(() => readSecret(file));
      const multiline = join(dir, "multiple-lines");
      writeSecret(multiline, "first\nsecond");
      assert.throws(() => readSecret(multiline));
    """
    assert run_node(tmp_path, "--input-type=module", "-e", program,
                    SCRIPTS / "private-files.mjs", tmp_path, SCRIPTS.parent) == ""
