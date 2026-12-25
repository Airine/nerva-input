# Distributable DMG Design

## Goal

Build a macOS DMG that can be distributed as a desktop app. The package should not depend on `npm run dev`, a local Swift build path, or a manually started Python service.

## Approach

The packaged Electron app bundles three runtime pieces:

- Electron main/preload scripts.
- Next.js standalone production renderer.
- Native helper binaries under app resources:
  - `BestInputBridge` for focus capture and write-back.
  - `best-input-engine` for local decode/rewrite HTTP service.

At app startup, Electron starts the bundled engine on a free localhost port, then starts the bundled Next standalone server on a free localhost port. The renderer talks to the Next server. Next API routes receive `BEST_INPUT_ENGINE_URL` from Electron so they proxy to the bundled engine.

## Distribution Scope

The first distributable DMG uses the mock baseline by default. This keeps the artifact self-contained and avoids bundling librime and dictionaries in this phase. Rime can become an optional packaged enhancement later.

## Signing

The DMG can be built unsigned for local testing. For external distribution, the same `electron-builder` config supports Developer ID signing and notarization through environment variables. Apple Developer ID setup is intentionally left to the distributor.
