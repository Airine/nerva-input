# Nerva Input Desktop

Electron + Next.js desktop shell for the Nerva Input Flow Bar companion.

## Browser Prototype

Start the engine service:

```bash
PYTHONPATH=src python -m best_input_method serve
```

Start the Next.js renderer:

```bash
cd apps/desktop
npm run dev
```

Open:

```text
http://127.0.0.1:3020/dev/prototype
```

If port `8765` is already used by another process, run the engine on another port and point the renderer at it:

```bash
PYTHONPATH=src python -m best_input_method serve --port 8766
cd apps/desktop
BEST_INPUT_ENGINE_URL=http://127.0.0.1:8766 npm run dev
```

## Interaction

- Type directly when the Flow indicator is visible.
- `Esc` cancels the current Flow session.
- `Tab` switches between Decode and Rewrite groups.
- `Enter` commits the top Decode candidate.
- `Cmd+Enter` generates or commits Rewrite.
- `1` to `5` commits a numbered candidate.
- `F2` toggles top/bottom placement in the prototype route.

## Electron Shell

Build the Electron main and preload scripts:

```bash
cd apps/desktop
npm run electron:build
```

Run Electron in development:

```bash
cd apps/desktop
npm run electron:dev
```

The first Electron run may need to download the platform binary. If the download is slow, use the browser prototype first; the renderer and engine integration are the same.
