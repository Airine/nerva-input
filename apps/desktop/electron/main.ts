import { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen } from "electron";
import path from "node:path";

const rendererUrl = process.env.BEST_INPUT_DESKTOP_URL ?? "http://127.0.0.1:3020";

let settingsWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;

function preloadPath() {
  return path.join(__dirname, "preload.cjs");
}

function guardRefreshShortcut(window: BrowserWindow) {
  window.webContents.on("before-input-event", (event, input) => {
    if (input.meta && input.key.toLowerCase() === "r") {
      event.preventDefault();
    }
  });
}

function createSettingsWindow() {
  settingsWindow = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 860,
    minHeight: 560,
    title: "Best Input",
    backgroundColor: "#111116",
    titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  guardRefreshShortcut(settingsWindow);
  void settingsWindow.loadURL(rendererUrl);
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

function createOverlayWindow() {
  const display = screen.getPrimaryDisplay();
  const bounds = display.workArea;

  overlayWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  guardRefreshShortcut(overlayWindow);
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setAlwaysOnTop(true, "status");
  void overlayWindow.loadURL(`${rendererUrl}/overlay/flow`);
  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });
}

function toggleOverlay() {
  if (!overlayWindow) {
    createOverlayWindow();
  }

  if (!overlayWindow) {
    return;
  }

  if (overlayWindow.isVisible()) {
    overlayWindow.hide();
    return;
  }

  const display = screen.getPrimaryDisplay();
  overlayWindow.setBounds(display.workArea);
  overlayWindow.show();
  overlayWindow.focus();
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createSettingsWindow();
  createOverlayWindow();
  globalShortcut.register("Alt+Space", toggleOverlay);

  ipcMain.handle("best-input:commit-text", (_event, text: string) => {
    console.log("[Best Input] commitText stub:", text);
    overlayWindow?.hide();
    return { ok: true };
  });

  ipcMain.handle("best-input:cancel-flow", () => {
    overlayWindow?.hide();
    return { ok: true };
  });

  ipcMain.handle("best-input:get-focus-placement", () => {
    return { edge: "bottom" };
  });
});

app.on("activate", () => {
  if (!settingsWindow) {
    createSettingsWindow();
  }
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
