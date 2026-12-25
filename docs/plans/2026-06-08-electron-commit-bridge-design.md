# Electron Commit Bridge Design

## Goal

Make the Electron Flow overlay commit selected text back into the input field that was active before the overlay opened, and make automatic rewrite timing configurable.

## Scope

This phase implements a reliable write-back baseline:

- Capture the focused macOS app before the Electron overlay takes focus.
- Hide the overlay on commit.
- Reactivate the captured app.
- Write the selected candidate through the pasteboard and a synthesized Command+V.
- Restore the previous pasteboard contents after a short delay.
- Expose automatic rewrite delay as a user setting.

This phase does not implement the non-activating overlay plus global keyboard capture path. That remains the next spike for a Typeless-grade cursor-preserving experience.

## Architecture

Electron remains the desktop shell and renderer host. A small Swift command-line bridge performs macOS-specific focus capture and text insertion because those APIs need AppKit, ApplicationServices, and Accessibility permissions.

The bridge exposes two commands:

- `capture`: returns the current focused app PID and focused element frame.
- `commit`: accepts a JSON payload with PID and text, then restores the app and pastes the text.

Electron main stores the last focus snapshot before showing the overlay. The renderer calls `window.bestInput.commitText(text)`, and Electron forwards the text plus snapshot to the Swift bridge.

## Rewrite Delay

The overlay reads `autoRewriteDelayMs` from local settings. The default is `3000ms`. The settings page exposes a first-level slider so the user can tune delay without editing config.

## Follow-Up Spike

The next phase should test a native keyboard event tap:

- Keep overlay non-activating.
- Keep the original cursor focused.
- Capture allowed Flow keys in native code.
- Forward those keys into the Electron renderer.
- Prevent captured keys from also entering the original field.

This requires Input Monitoring and Accessibility permissions, both acceptable for this product direction.
