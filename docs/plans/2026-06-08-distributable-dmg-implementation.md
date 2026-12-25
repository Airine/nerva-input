# Distributable DMG Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Produce a macOS DMG containing the Electron shell, Next renderer, Swift bridge, and local Python engine.

**Architecture:** Electron starts packaged helper services from `process.resourcesPath` when `app.isPackaged` is true. `electron-builder` copies the standalone Next server and helper binaries into resources and emits a DMG target.

**Tech Stack:** Electron, Next.js standalone output, electron-builder, SwiftPM, PyInstaller.

---

### Task 1: Packaged Runtime

**Files:**
- Modify: `apps/desktop/electron/main.ts`

**Steps:**
1. Add free-port allocation.
2. Add packaged service startup for `best-input-engine`.
3. Add packaged Next server startup using `ELECTRON_RUN_AS_NODE=1`.
4. Load renderer after services are ready.
5. Stop child processes on quit.

### Task 2: Helper Build Scripts

**Files:**
- Create: `tools/packaging/engine_main.py`
- Create: `scripts/build-desktop-dmg.sh`

**Steps:**
1. Build Electron main/preload.
2. Build Next standalone output.
3. Copy `.next/static` into standalone output.
4. Build Swift `BestInputBridge` release binary.
5. Build Python engine binary through PyInstaller.
6. Run electron-builder mac DMG.

### Task 3: electron-builder Config

**Files:**
- Modify: `apps/desktop/package.json`

**Steps:**
1. Add `electron-builder`.
2. Add `dist:mac` script.
3. Add mac app metadata and DMG target.
4. Include `.electron`, Next standalone output, static assets, and helper binaries.

### Task 4: Verification

**Commands:**
- `swift test --package-path macos/BestInputCompanion`
- `npm run --prefix apps/desktop electron:build`
- `npm run --prefix apps/desktop typecheck`
- `npm run --prefix apps/desktop lint`
- `npm run --prefix apps/desktop build`
- `scripts/build-desktop-dmg.sh`

Manual:
- Open packaged `.app`.
- Confirm dashboard loads without dev server.
- Confirm `Option+Space` opens Flow.
- Confirm decode API returns candidates.
