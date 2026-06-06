# Electron Next Desktop Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a browser-verifiable Electron + Next.js desktop shell that ports the Flow Bar design prototype and connects it to the existing Best Input engine service.

**Architecture:** Add `apps/desktop` as a separate desktop app package. Electron owns native window lifecycle and global shortcut wiring, while Next.js renders `/overlay/flow`, `/settings`, `/onboarding`, and `/dev/prototype`. The renderer calls the existing Python engine service through a small TypeScript client with mock fallback.

**Tech Stack:** Electron, Next.js App Router, React, TypeScript, Tailwind CSS, Node.js scripts, existing Python engine service.

---

### Task 1: Scaffold Desktop Package

**Files:**
- Create: `apps/desktop/package.json`
- Create: `apps/desktop/tsconfig.json`
- Create: `apps/desktop/next.config.mjs`
- Create: `apps/desktop/postcss.config.mjs`
- Create: `apps/desktop/tailwind.config.ts`
- Create: `apps/desktop/src/app/layout.tsx`
- Create: `apps/desktop/src/app/page.tsx`
- Create: `apps/desktop/src/app/globals.css`

**Step 1: Create package metadata and scripts**

Add scripts for:

```json
{
  "dev": "next dev -p 3020",
  "build": "next build",
  "lint": "next lint",
  "typecheck": "tsc --noEmit"
}
```

**Step 2: Install minimal dependencies**

Run:

```bash
cd apps/desktop
npm install
```

Expected: `package-lock.json` exists and dependencies install.

**Step 3: Run baseline typecheck**

Run:

```bash
npm run typecheck
```

Expected: TypeScript passes.

**Step 4: Commit**

```bash
git add apps/desktop
git commit -m "feat: scaffold electron next desktop app"
```

### Task 2: Add Flow UI Model And Mock Data

**Files:**
- Create: `apps/desktop/src/features/flow/types.ts`
- Create: `apps/desktop/src/features/flow/mockData.ts`
- Create: `apps/desktop/src/features/flow/renderMixed.tsx`

**Step 1: Add UI candidate types**

Create a `FlowCandidate` type with `id`, `text`, optional `meta`, optional `tag`, optional `struct`, and optional `source`.

**Step 2: Add prototype sample data**

Port the sample raw input, raw segments, decode candidates, and rewrite candidates from `/tmp/best-input-design/data.jsx`.

**Step 3: Add mixed text renderer**

Implement a React helper that wraps Latin runs in `<span className="en">`.

**Step 4: Run typecheck**

Run:

```bash
cd apps/desktop
npm run typecheck
```

Expected: TypeScript passes.

**Step 5: Commit**

```bash
git add apps/desktop/src/features/flow
git commit -m "feat: add flow ui data model"
```

### Task 3: Port Flow Overlay Components

**Files:**
- Create: `apps/desktop/src/features/flow/FlowOverlay.tsx`
- Create: `apps/desktop/src/features/flow/FlowBar.tsx`
- Create: `apps/desktop/src/features/flow/CandidatePanel.tsx`
- Create: `apps/desktop/src/features/flow/ComposeGlyph.tsx`
- Modify: `apps/desktop/src/app/globals.css`

**Step 1: Port collapsed indicator**

Move the prototype `FlowBar` and `ComposeGlyph` into typed React components.

**Step 2: Port candidate panel**

Move candidate group rendering, rewrite loading/off states, and keyboard hints into typed React components.

**Step 3: Port CSS**

Move the relevant visual CSS from `flow.css` into `globals.css`, preserving class names for high-fidelity matching.

**Step 4: Run typecheck**

Run:

```bash
cd apps/desktop
npm run typecheck
```

Expected: TypeScript passes.

**Step 5: Commit**

```bash
git add apps/desktop
git commit -m "feat: port flow overlay prototype"
```

### Task 4: Add Prototype Route

**Files:**
- Create: `apps/desktop/src/app/dev/prototype/page.tsx`
- Create: `apps/desktop/src/features/prototype/PrototypeStage.tsx`
- Modify: `apps/desktop/src/app/globals.css`

**Step 1: Build browser-verifiable stage**

Create a dark macOS-like stage with a simulated chat window and the Flow overlay, using mock data.

**Step 2: Add local keyboard model**

Support `Option+Space`, `Esc`, `Tab`, `Enter`, `Cmd+Enter`, and `1` to `5` inside the prototype route.

**Step 3: Run dev server**

Run:

```bash
cd apps/desktop
npm run dev
```

Expected: Next serves `http://localhost:3020/dev/prototype`.

**Step 4: Verify in browser**

Open `http://localhost:3020/dev/prototype` and confirm:

- collapsed Flow Bar appears with `Option+Space`;
- candidate panel renders;
- bottom and top edge classes can render;
- keyboard shortcuts change state without errors.

**Step 5: Commit**

```bash
git add apps/desktop
git commit -m "feat: add flow prototype route"
```

### Task 5: Add Engine Client

**Files:**
- Create: `apps/desktop/src/features/flow/engineClient.ts`
- Modify: `apps/desktop/src/features/prototype/PrototypeStage.tsx`

**Step 1: Implement decode client**

Call `POST http://127.0.0.1:8765/decode` with `{ raw }`, adapt returned candidates to `FlowCandidate[]`.

**Step 2: Implement rewrite client**

Call `POST http://127.0.0.1:8765/rewrite` with `{ text }`, adapt returned candidates to `FlowCandidate[]`.

**Step 3: Add mock fallback**

If fetch fails or the service returns no candidates, return mock candidates and expose offline status.

**Step 4: Verify with service running**

Run:

```bash
PYTHONPATH=src python -m best_input_method serve
```

Then in another terminal:

```bash
cd apps/desktop
npm run dev
```

Expected: typed raw input updates candidates from the local engine.

**Step 5: Commit**

```bash
git add apps/desktop
git commit -m "feat: connect flow prototype to engine service"
```

### Task 6: Add Electron Shell

**Files:**
- Create: `apps/desktop/electron/main.ts`
- Create: `apps/desktop/electron/preload.ts`
- Modify: `apps/desktop/package.json`
- Modify: `apps/desktop/tsconfig.json`

**Step 1: Add Electron main process**

Create settings and overlay windows. Overlay should be frameless, transparent, always-on-top, hidden by default, and load `/overlay/flow`.

**Step 2: Add global shortcut**

Register `Option+Space` to toggle overlay visibility.

**Step 3: Add preload IPC skeleton**

Expose `commitText`, `cancelFlow`, and `getFocusPlacement` stubs for future native helper integration.

**Step 4: Run Electron dev mode**

Run:

```bash
cd apps/desktop
npm run electron:dev
```

Expected: Electron opens the desktop shell and can toggle overlay.

**Step 5: Commit**

```bash
git add apps/desktop
git commit -m "feat: add electron desktop shell"
```

### Task 7: Final Verification

**Files:**
- Modify: `README.md` or create `apps/desktop/README.md`

**Step 1: Document run commands**

Document:

```bash
PYTHONPATH=src python -m best_input_method serve
cd apps/desktop
npm run dev
```

**Step 2: Run Python tests**

Run:

```bash
python -m pytest -q
```

Expected: all tests pass.

**Step 3: Run desktop checks**

Run:

```bash
cd apps/desktop
npm run typecheck
npm run build
```

Expected: both pass.

**Step 4: Commit**

```bash
git add apps/desktop/README.md
git commit -m "docs: add desktop app usage"
```
