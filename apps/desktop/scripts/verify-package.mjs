// Inspect the signed product from Node. Never execute the Electron binary.
import assert from "node:assert/strict";
import path from "node:path";
import { listPackage, extractFile } from "@electron/asar";
import { getCurrentFuseWire, FuseV1Options } from "@electron/fuses";

const app = process.argv[2];
const archive = path.join(app, "Contents/Resources/app.asar");
const entries = listPackage(archive);
assert.deepEqual(entries.sort(), ["/.electron", "/.electron/main.cjs", "/.electron/preload.cjs", "/package.json"].sort());
const config = JSON.parse(extractFile(archive, "package.json").toString("utf8"));
assert.equal(config.main, ".electron/main.cjs");
const fuses = await getCurrentFuseWire(app);
for (const key of ["RunAsNode", "EnableNodeOptionsEnvironmentVariable", "EnableNodeCliInspectArguments",
    "GrantFileProtocolExtraPrivileges"]) {
  assert.equal(fuses[FuseV1Options[key]], 48, key);
}
for (const key of ["OnlyLoadAppFromAsar", "EnableEmbeddedAsarIntegrityValidation"]) {
  assert.equal(fuses[FuseV1Options[key]], 49, key);
}
console.log("ASAR layout and six Electron runtime fuses verified.");
