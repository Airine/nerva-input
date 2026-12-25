import { webcrypto } from "node:crypto";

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

const privateValue = JSON.stringify(privateJwk);
const publicValue = JSON.stringify(publicJwk);

console.log("# Worker secret. Keep this private.");
console.log(`ENTITLEMENT_PRIVATE_KEY='${privateValue}'`);
console.log("");
console.log("# Desktop build env. This public key is safe to embed in the app.");
console.log(`NERVA_ENTITLEMENT_PUBLIC_KEY='${publicValue}'`);
console.log("");
console.log("# Convenience commands:");
console.log("printf %s \"$ENTITLEMENT_PRIVATE_KEY\" | wrangler secret put ENTITLEMENT_PRIVATE_KEY");
console.log("export NERVA_ENTITLEMENT_PUBLIC_KEY");
