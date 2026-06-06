import { contextBridge, ipcRenderer } from "electron";

const bestInput = {
  commitText(text: string) {
    return ipcRenderer.invoke("best-input:commit-text", text) as Promise<{ ok: boolean }>;
  },
  cancelFlow() {
    return ipcRenderer.invoke("best-input:cancel-flow") as Promise<{ ok: boolean }>;
  },
  getFocusPlacement() {
    return ipcRenderer.invoke("best-input:get-focus-placement") as Promise<{
      edge: "top" | "bottom";
    }>;
  }
};

contextBridge.exposeInMainWorld("bestInput", bestInput);
