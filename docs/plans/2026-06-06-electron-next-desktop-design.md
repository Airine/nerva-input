# Electron Next Desktop Design

## Goal

Build the Best Input desktop product shell with Electron and Next.js so the Flow Bar can match the visual prototype while leaving macOS-specific control to native code and text intelligence to the existing engine service.

## Source Prototype

The design input is `/Users/aaron/Downloads/Best Input Method.zip`. It contains a static React prototype:

- `flow.jsx` and `flow.css` define the collapsed Flow indicator and expanded candidate panel.
- `companion.jsx` and `companion.css` define onboarding and settings windows.
- `desktop.jsx` simulates a macOS chat app environment.
- `data.jsx` contains mock decode and rewrite candidates.
- `Best Input.html` runs the prototype through CDN React and Babel.

This package is a visual and interaction reference, not production code. The production app should reuse its component structure and CSS language, but replace demo state, global keyboard simulation, and mock data with real Electron, native helper, and engine integrations.

## Architecture

```text
apps/desktop
  Electron main process
    - app lifecycle
    - overlay/settings window management
    - global shortcut registration
    - engine service health checks
    - future auto-update and account bootstrap

  Next.js renderer
    - /overlay/flow
    - /settings
    - /onboarding
    - /dev/prototype

macos/native-helper
  Swift/AppKit helper
    - Accessibility permission
    - focused element snapshot
    - text insertion back to original app
    - future direct AX insertion

src/best_input_method
  Python engine service
    - /health
    - /decode
    - /rewrite
```

The Flow Bar is not a child view inside the settings app. It is a dedicated transparent Electron `BrowserWindow`, preloaded and shown by global shortcut. Settings and onboarding are regular desktop windows.

## First Product Slice

The first Electron slice should prove high-fidelity UI and real candidate data without replacing every native integration at once:

1. Scaffold `apps/desktop` with Electron, Next.js, React, TypeScript, Tailwind, and local development scripts.
2. Port the prototype Flow Bar into production-style React components.
3. Preserve a `/dev/prototype` route for visual QA against the zip.
4. Add `/overlay/flow` for the actual overlay route.
5. Connect `/overlay/flow` to the existing Python engine service for `/decode` and `/rewrite`.
6. Keep a mock fallback so the UI remains testable when the engine is offline.
7. Use Electron IPC for future focus snapshot and insertion, but keep the first slice browser-verifiable.

## Window Model

- `overlay` window: transparent, frameless, always-on-top, hidden by default, route `/overlay/flow`.
- `settings` window: normal app window, route `/settings`.
- `onboarding` window: normal app window, route `/onboarding`.
- `dev` route: route `/dev/prototype`, used for screenshot and interaction QA inside a browser.

The overlay should use the prototype's top/bottom edge model:

- focused cursor in lower half: show at top, expand downward;
- focused cursor in upper half: show at bottom, expand upward;
- unknown focus position: default bottom.

## Data Model

The renderer consumes a narrow `FlowCandidate` model:

```ts
export type FlowCandidate = {
  id: string;
  text: string;
  meta?: string;
  tag?: string;
  struct?: string[];
  source?: "local" | "rewrite" | "mock";
};
```

The engine client adapts existing Python service responses into this UI model. Rewrite candidates use the same shape to keep candidate rendering shared.

## Interaction Model

- `Option+Space`: Electron global shortcut opens the overlay in the real app.
- Text input: updates raw buffer and calls `/decode`.
- `Enter`: commit decode candidate #1.
- `Cmd+Enter`: commit rewrite candidate #1 when ready, otherwise request rewrite.
- `Tab`: switch active group.
- `1` to `5`: commit selected candidate in active group.
- `Esc`: cancel overlay.

The first browser-verifiable slice can implement the same key model inside the route. Real insertion remains behind IPC/native helper.

## Error Handling

- Engine offline: show mock candidates and a small "offline" status.
- Decode timeout: keep raw input visible and preserve last candidates.
- Rewrite timeout: leave decode candidates usable and mark rewrite as unavailable.
- Native helper unavailable: overlay still works in dev mode, commit logs selected text instead of inserting.

## Styling

Use the prototype CSS as the visual baseline, then convert it into the desktop app's Tailwind/global CSS:

- translucent panel surfaces with blur;
- compact pill indicator;
- top and bottom expansion modes;
- active candidate group state;
- keyboard hint footer;
- mixed Chinese/English typography;
- reduced-motion support.

`shadcn/ui` and Radix primitives are appropriate for settings and onboarding. The Flow overlay should remain custom because it is a specialized system interaction surface, not a generic app panel.

## Non-Goals For The First Slice

- No account login implementation.
- No cloud sync implementation.
- No auto-update implementation.
- No replacement of the Swift helper yet.
- No production packaging/signing yet.

Those features should be supported by the architecture but not built into this slice.
