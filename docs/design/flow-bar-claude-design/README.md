# Flow Bar Claude Design Prototype

This directory archives the Claude Design prototype for the Best Input Flow Bar direction.

## Source

- Imported from: `/Users/aaron/Downloads/Best Input Method.zip`
- Imported on: 2026-06-05
- Related design doc: `docs/plans/2026-06-05-flow-bar-input-design.md`
- Related implementation plan: `docs/plans/2026-06-05-flow-bar-input-implementation.md`

## How To View

Open `Best Input.html` in a browser.

The prototype uses React, ReactDOM, and Babel from `unpkg.com`, so the browser needs network access for the interactive version. Static screenshots are preserved in `screens/`.

## Product Notes

This is a visual and interaction reference, not production app code. The macOS implementation should translate the design into native AppKit components:

- a compact edge `Flow Bar` indicator;
- top or bottom placement based on focused text field location;
- decode/rerank and rewrite candidate groups;
- keyboard-first candidate selection;
- a lightweight companion settings/onboarding surface.
