# Electron Commit Bridge Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Commit selected Electron Flow candidates into the foreground macOS input target and expose configurable auto-rewrite delay.

**Architecture:** Add a Swift `BestInputBridge` executable for focus capture and paste-based insertion. Electron main captures focus before showing the overlay and invokes the bridge on commit. The Next dashboard stores rewrite delay in local settings read by the overlay.

**Tech Stack:** Swift Package Manager, AppKit/ApplicationServices/CoreGraphics, Electron IPC, Next.js/React, TypeScript.

---

### Task 1: Swift Bridge CLI

**Files:**
- Modify: `macos/BestInputCompanion/Package.swift`
- Create: `macos/BestInputCompanion/Sources/BestInputBridge/main.swift`
- Create: `macos/BestInputCompanion/Tests/BestInputCompanionTests/BridgePayloadTests.swift`

**Steps:**
1. Write a failing Swift test for encoding capture responses and decoding commit requests.
2. Run `swift test --package-path macos/BestInputCompanion`.
3. Add the `BestInputBridge` executable target and CLI payload models.
4. Re-run Swift tests and `swift build --package-path macos/BestInputCompanion --product BestInputBridge`.

### Task 2: Electron Bridge Invocation

**Files:**
- Modify: `apps/desktop/electron/main.ts`
- Modify: `apps/desktop/electron/preload.ts`

**Steps:**
1. Capture focus before `overlayWindow.show()`.
2. Resolve the bridge path from env or SwiftPM debug output.
3. On commit, hide the overlay and send text plus the captured snapshot to `BestInputBridge commit`.
4. Return structured IPC status for success, missing bridge, or bridge failure.
5. Re-run `npm run electron:build`, `npm run typecheck`, and `npm run lint`.

### Task 3: Auto Rewrite Delay Setting

**Files:**
- Modify: `apps/desktop/src/features/flow/useFlowSession.ts`
- Modify: `apps/desktop/src/features/flow/ElectronFlowOverlayStage.tsx`
- Modify: `apps/desktop/src/features/dashboard/DashboardShell.tsx`

**Steps:**
1. Add `autoRewriteDelayMs` to Flow session options with default `3000`.
2. Read/write delay from local settings.
3. Add a Settings slider with `500ms` to `5000ms`.
4. Verify overlay uses the setting without requiring Electron restart.

### Task 4: Verification

**Commands:**
- `swift test --package-path macos/BestInputCompanion`
- `swift build --package-path macos/BestInputCompanion --product BestInputBridge`
- `npm run --prefix apps/desktop electron:build`
- `npm run --prefix apps/desktop typecheck`
- `npm run --prefix apps/desktop lint`
- `npm run --prefix apps/desktop build`

Manual check:
- Open Electron overlay.
- Type raw input.
- Commit top candidate.
- Confirm text appears in the foreground input field after granting Accessibility permission.
