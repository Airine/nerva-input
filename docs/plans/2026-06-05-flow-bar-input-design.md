# Flow Bar Input Design

## Product Direction

Best Input should stop depending on macOS Input Sources for the first usable product. The system input method path adds too much installation friction and is difficult to verify in an ad-hoc development build. The next product slice should behave more like Typeless: a normal macOS companion app with a global shortcut, a lightweight capture indicator, dynamic candidates, and explicit insertion back into the original text field.

This design treats Best Input as a global composition layer rather than a registered system IME.

## User Experience

The user presses a global shortcut, such as `Option+Space`. Best Input records the frontmost application and the currently focused editable element, then opens a thin `Flow Bar` at the edge of the screen. The bar takes keyboard focus. The user types raw letters into the bar, without modifying the original text field.

While the user types, the bar shows a compact capture state and a short preview. After enough input exists, the bar expands into candidate mode. The user can submit the top candidate with `Enter`, pick a candidate with `1` to `5`, switch candidate groups with `Tab`, or cancel with `Esc`.

On submit, Best Input closes the overlay, restores the previous app, and inserts the selected text into the text field that was focused when the shortcut started.

## Placement

The Flow Bar should avoid covering the focused text area:

- If the focused element or cursor is in the lower half of the active screen, place the Flow Bar at the top edge and expand candidates downward.
- If the focused element or cursor is in the upper half of the active screen, place the Flow Bar at the bottom edge and expand candidates upward.
- If the focused element bounds cannot be read, default to the bottom edge.

This follows the Typeless pattern of using a low-profile edge indicator while adapting expansion direction to available reading space.

## Candidate Layout

The expanded overlay has two candidate groups:

- `Decode / Rerank`: candidate interpretations of the raw letters, including baseline and LLM-reranked output.
- `Rewrite`: post-processing candidates for turning the top decode result into more fluent bilingual prose.

The first implementation should keep rewrite explicit or debounced. Decode should update quickly on every edit; rewrite should wait for a pause, such as 500 to 800 ms, or for a shortcut.

## Keyboard Model

- `Enter`: submit the active top candidate.
- `Cmd+Enter`: submit the top rewrite candidate if one exists.
- `1` to `5`: submit the numbered candidate in the active group.
- `Tab`: switch focus between decode/rerank and rewrite groups.
- `Esc`: cancel the session and leave the original field untouched.
- `Delete`: edit the raw input inside the Flow Bar.

The first version should avoid low-level global key interception while the overlay is active. The overlay owns a normal text input field, which makes typing predictable and keeps cancellation safe.

## Architecture

```mermaid
flowchart TD
  Hotkey["Global hotkey"] --> Session["Flow input session"]
  Session --> Focus["Capture focused app and element"]
  Session --> Overlay["Flow Bar overlay"]
  Overlay --> Engine["BestInput engine service"]
  Engine --> Decode["Decode/rerank candidates"]
  Engine --> Rewrite["Rewrite candidates"]
  Overlay --> Selection["Candidate selection"]
  Selection --> Insert["Insertion adapter"]
  Insert --> Clipboard["Clipboard + paste fallback"]
  Insert --> AX["Future AX direct insertion"]
```

### Flow Companion App

The macOS app owns:

- global hotkey registration;
- Accessibility permission onboarding;
- focused element capture;
- overlay window placement;
- keyboard handling inside the overlay;
- insertion into the original focused text field.

### Engine Service

The existing Python service remains the composition backend:

- `POST /decode` for raw letters to candidates;
- `POST /rerank` or local rerank path when enabled;
- `POST /rewrite` for rewrite candidates;
- `/health` for app status.

The Flow Bar should use the same candidate logic already proven in the TUI.

### Insertion Adapter

The first reliable adapter should:

1. save the current clipboard contents;
2. place the chosen text on the clipboard;
3. activate the original app;
4. send paste via `Cmd+V`;
5. optionally restore the previous clipboard after a short delay.

Direct Accessibility value insertion can be added later for apps where paste is undesirable or unavailable.

## Permission Model

The app needs Accessibility permission for:

- reading the focused UI element and its bounds;
- returning focus to the previous app;
- simulating paste.

This is less product friction than adding a custom input source. The app can explain one permission in its own onboarding screen instead of sending users into the Keyboard Input Sources picker.

## Failure Handling

- If Accessibility is missing, show onboarding and do not start a session.
- If focused bounds cannot be read, use bottom placement.
- If the engine service is offline, keep the overlay usable and show raw input plus an offline status.
- If insertion fails, leave the selected text on the clipboard and show a short failure notification.
- If rewrite fails or times out, keep decode candidates available.

## First Demo Scope

The first demo should prove:

- global shortcut opens the Flow Bar;
- placement flips between top and bottom based on focused element location;
- raw input updates decode candidates;
- rewrite candidates can be requested or debounced;
- choosing a candidate inserts text into the original text field;
- `Esc` cancels without modifying the original field.

Out of scope for the first demo:

- true system IME installation;
- low-level key interception while another app remains focused;
- direct AX text mutation;
- multi-monitor polish beyond active screen placement;
- visual design polish beyond a clean Typeless-like indicator and candidate stack.
