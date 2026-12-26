import { webcrypto } from "node:crypto";

import { join } from "node:path";
import { makeSecretDirectory, writeSecret } from "./private-files.mjs";

const [option, target] = process.argv.slice(2);
if (option !== "--output-dir" || !target || process.argv.length !== 4) {
  console.error("Usage: npm run keys -- --output-dir /absolute/path/to/new-private-directory");
  process.exit(64);
}
const directory = makeSecretDirectory(target);
const { subtle } = webcrypto;

const keyPair = await subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"]
);

const privateJwk = await subtle.exportKey("jwk", keyPair.privateKey);
const publicJwk = await subtle.exportKey("jwk", keyPair.publicKey);

privateJwk.key_ops = ["sign"];
publicJwk.key_ops = ["verify"];

// Keep ENTITLEMENT_PRIVATE_KEY for the Worker and NERVA_ENTITLEMENT_PUBLIC_KEY for desktop builds.
writeSecret(join(directory, "entitlement-private.jwk"), JSON.stringify(privateJwk));
writeSecret(join(directory, "entitlement-public.jwk"), JSON.stringify(publicJwk));
console.log("Wrote separate private and public JWK files with owner-only permissions.");
