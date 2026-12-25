# Native Flow Capture Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move Flow input away from a focus-stealing Electron overlay by adding a native macOS keyboard capture helper and a non-activating overlay.

**Architecture:** Electron remains the dashboard, settings, and renderer shell. A bundled Swift helper owns the global keyboard event tap while Flow is active, suppresses captured text keys from reaching the target app, and streams normalized key events to Electron. Electron shows a non-focusable overlay, forwards key events to the renderer, then commits selected text back to the cached target using the existing bridge.

**Tech Stack:** Swift Package Manager, CoreGraphics `CGEventTap`, Electron IPC, Next/React renderer, existing `BestInputBridge` commit path.

---

### Task 1: Package Contract Tests

**Files:**
- Modify: `tests/tools/test_desktop_packaging.py`
- Modify: `macos/BestInputCompanion/Package.swift`
- Create: `macos/BestInputCompanion/Sources/BestInputFlowTap/main.swift`
- Modify: `scripts/build-desktop-dmg.sh`
- Modify: `apps/desktop/package.json`

**Steps:**
1. Add failing packaging assertions that `BestInputFlowTap` exists as a Swift executable, is built by `scripts/build-desktop-dmg.sh`, and is bundled to `Resources/bin/BestInputFlowTap`.
2. Run `python -m pytest tests/tools/test_desktop_packaging.py -q` and verify it fails.
3. Add the Swift executable target and stub source.
4. Update the packaging script and Electron build `extraResources`.
5. Run the packaging tests and `swift test --package-path macos/BestInputCompanion`.

### Task 2: Flow Tap Protocol

**Files:**
- Modify: `macos/BestInputCompanion/Sources/BestInputFlowTap/main.swift`

**Protocol:**
- stdin commands:
  - `{"active":true}`
  - `{"active":false}`
  - `{"quit":true}`
- stdout events:
  - `{"type":"key","key":"a","code":"KeyA"}`
  - `{"type":"key","key":"Enter","code":"Enter"}`
  - `{"type":"status","active":true}`
  - `{"type":"error","error":"input_monitoring_permission_required"}`

**Steps:**
1. Implement JSON command parsing loop on a background queue.
2. Install a `CGEventTap` for `keyDown` only.
3. When inactive, pass events through.
4. When active, map supported keys and return `nil` to suppress them.
5. Emit unsupported keys only if they are control keys needed by Flow.

### Task 3: Electron Helper Lifecycle

**Files:**
- Modify: `apps/desktop/electron/main.ts`
- Modify: `apps/desktop/electron/preload.ts`

**Steps:**
1. Add helper path resolution for `BestInputFlowTap`.
2. Spawn helper during `app.whenReady`.
3. Parse stdout JSON lines and forward key events to `overlayWindow.webContents`.
4. Send `active:true` before showing Flow and `active:false` on commit/cancel/hide.
5. Restart helper on unexpected exit while app is running.

### Task 4: Non-Focus Overlay

**Files:**
- Modify: `apps/desktop/electron/main.ts`
- Modify: `apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx`

**Steps:**
1. Create overlay with `focusable:false`.
2. Use `showInactive()` instead of `show()`/`focus()`.
3. Add renderer subscription `onFlowKey`.
4. Dispatch synthetic `KeyboardEvent("keydown")` into the existing `useFlowSession` handler.

### Task 5: Verification

**Commands:**
- `python -m pytest tests/tools/test_desktop_packaging.py -q`
- `swift test --package-path macos/BestInputCompanion`
- `npm run --prefix apps/desktop typecheck`
- `npm run --prefix apps/desktop lint`
- `scripts/build-desktop-dmg.sh`

**Manual/E2E Checks:**
1. Open Chrome textarea.
2. Trigger `Option+Space`.
3. Type `nihao` immediately.
4. Confirm raw letters do not enter Chrome.
5. Press Enter and confirm `你好` writes back.
6. Repeat at least 20 times.
