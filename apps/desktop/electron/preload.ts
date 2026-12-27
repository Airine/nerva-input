import { contextBridge, ipcRenderer } from "electron";

const bestInput = {
  commitText(text: string) {
    return ipcRenderer.invoke("best-input:commit-text", text) as Promise<{
      ok: boolean;
      error?: string | null;
    }>;
  },
  cancelFlow() {
    return ipcRenderer.invoke("best-input:cancel-flow") as Promise<{ ok: boolean }>;
  },
  getFocusPlacement() {
    return ipcRenderer.invoke("best-input:get-focus-placement") as Promise<{
      edge: "top" | "bottom";
      safeTop?: number;
      safeRight?: number;
      safeBottom?: number;
      safeLeft?: number;
    }>;
  },
  setOverlayLayout(layout: "bar" | "panel") {
    return ipcRenderer.invoke(
      "best-input:set-overlay-layout",
      layout
    ) as Promise<{ ok: boolean }>;
  },
  getDeepSeekConfig() {
    return ipcRenderer.invoke("best-input:get-deepseek-config") as Promise<{
      apiKeyConfigured: boolean;
      apiKeyPreview: string;
      baseUrl: string;
      model: string;
      envPath: string;
      restartRequired: boolean;
    }>;
  },
  setDeepSeekConfig(input: { apiKey?: string; baseUrl?: string; model?: string }) {
    return ipcRenderer.invoke("best-input:set-deepseek-config", input) as Promise<{
      apiKeyConfigured: boolean;
      apiKeyPreview: string;
      baseUrl: string;
      model: string;
      envPath: string;
      restartRequired: boolean;
    }>;
  },
  getLicenseStatus() {
    return ipcRenderer.invoke("best-input:get-license-status") as Promise<{
      status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
      plan?: "license" | "subscription";
      features?: string[];
      license_suffix?: string | null;
      last_check?: string | null;
      activated_at?: string | null;
      grace_until?: string | null;
      error?: string | null;
      apiUrl?: string;
    }>;
  },
  takeActivationPrefill() {
    return ipcRenderer.invoke("best-input:take-activation-prefill") as Promise<string | null>;
  },
  onActivationPrefillAvailable(callback: () => void) {
    const listener = () => callback();
    ipcRenderer.on("best-input:activation-prefill-available", listener);
    return () => ipcRenderer.removeListener("best-input:activation-prefill-available", listener);
  },
  activateLicense(input: { licenseKey?: string }) {
    return ipcRenderer.invoke("best-input:activate-license", input) as Promise<{
      status: string;
      plan?: "license" | "subscription";
      license_suffix?: string | null;
      activated_at?: string | null;
      error?: string | null;
    }>;
  },
  refreshLicense() {
    return ipcRenderer.invoke("best-input:refresh-license") as Promise<{
      status: string;
      plan?: "license" | "subscription";
      license_suffix?: string | null;
      activated_at?: string | null;
      error?: string | null;
    }>;
  },
  openBillingCheckout() {
    return ipcRenderer.invoke("best-input:open-billing-checkout") as Promise<{
      ok: boolean;
      url?: string;
      error?: string | null;
    }>;
  },
  openBillingPortal() {
    return ipcRenderer.invoke("best-input:open-billing-portal") as Promise<{
      ok: boolean;
      url?: string;
      error?: string | null;
    }>;
  },
  getRuntimeStatus() {
    return ipcRenderer.invoke("best-input:get-runtime-status") as Promise<{
      accessibilityTrusted: boolean;
      flowTapRunning: boolean;
      flowTapActive: boolean;
      flowTapPermissionGranted: boolean | null;
      flowTapLastError: string | null;
      engineUrl: string;
    }>;
  },
  openPermissionSettings(target: "accessibility" | "inputMonitoring") {
    return ipcRenderer.invoke("best-input:open-permission-settings", target) as Promise<{
      ok: boolean;
    }>;
  },
  resetPermissionGrants() {
    return ipcRenderer.invoke("best-input:reset-permission-grants") as Promise<{
      ok: boolean;
      results: Array<{ service: "Accessibility" | "ListenEvent"; ok: boolean; error?: string | null }>;
    }>;
  },
  decodeInput(raw: string) {
    return ipcRenderer.invoke("best-input:decode-input", raw) as Promise<unknown>;
  },
  rewriteText(text: string) {
    return ipcRenderer.invoke("best-input:rewrite-text", text) as Promise<unknown>;
  },
  onFlowReset(callback: () => void) {
    const listener = () => callback();
    ipcRenderer.on("best-input:flow-reset", listener);
    return () => ipcRenderer.removeListener("best-input:flow-reset", listener);
  },
  onFlowKey(
    callback: (event: {
      key: string;
      code: string;
      metaKey?: boolean;
      ctrlKey?: boolean;
      altKey?: boolean;
      shiftKey?: boolean;
    }) => void
  ) {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: {
        key: string;
        code: string;
        metaKey?: boolean;
        ctrlKey?: boolean;
        altKey?: boolean;
        shiftKey?: boolean;
      }
    ) => callback(payload);
    ipcRenderer.on("best-input:flow-key", listener);
    return () => ipcRenderer.removeListener("best-input:flow-key", listener);
  },
  onFlowStatus(
    callback: (event: {
      active: boolean;
      inputMonitoringGranted?: boolean;
      detail?: string | null;
    }) => void
  ) {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: {
        active: boolean;
        inputMonitoringGranted?: boolean;
        detail?: string | null;
      }
    ) => callback(payload);
    ipcRenderer.on("best-input:flow-status", listener);
    return () => ipcRenderer.removeListener("best-input:flow-status", listener);
  },
  onLicenseRequired(
    callback: (status: {
      status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
      plan?: "license" | "subscription";
      license_suffix?: string | null;
      activated_at?: string | null;
      error?: string | null;
    }) => void
  ) {
    const listener = (
      _event: Electron.IpcRendererEvent,
      status: {
        status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
        plan?: "license" | "subscription";
        license_suffix?: string | null;
        activated_at?: string | null;
        error?: string | null;
      }
    ) => callback(status);
    ipcRenderer.on("best-input:license-required", listener);
    return () => ipcRenderer.removeListener("best-input:license-required", listener);
  },
  onLicenseStatusUpdated(
    callback: (status: {
      status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
      plan?: "license" | "subscription";
      features?: string[];
      license_suffix?: string | null;
      last_check?: string | null;
      activated_at?: string | null;
      grace_until?: string | null;
      error?: string | null;
      apiUrl?: string;
    }) => void
  ) {
    const listener = (
      _event: Electron.IpcRendererEvent,
      status: {
        status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
        plan?: "license" | "subscription";
        features?: string[];
        license_suffix?: string | null;
        last_check?: string | null;
        activated_at?: string | null;
        grace_until?: string | null;
        error?: string | null;
        apiUrl?: string;
      }
    ) => callback(status);
    ipcRenderer.on("best-input:license-status-updated", listener);
    return () => ipcRenderer.removeListener("best-input:license-status-updated", listener);
  },
  onRuntimeStatus(
    callback: (status: {
      accessibilityTrusted: boolean;
      flowTapRunning: boolean;
      flowTapActive: boolean;
      flowTapPermissionGranted: boolean | null;
      flowTapLastError: string | null;
      engineUrl: string;
    }) => void
  ) {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: {
        accessibilityTrusted: boolean;
        flowTapRunning: boolean;
        flowTapActive: boolean;
        flowTapPermissionGranted: boolean | null;
        flowTapLastError: string | null;
        engineUrl: string;
      }
    ) => callback(payload);
    ipcRenderer.on("best-input:runtime-status", listener);
    return () => ipcRenderer.removeListener("best-input:runtime-status", listener);
  },
  onFocusPlacement(
    callback: (placement: {
      edge: "top" | "bottom";
      safeTop?: number;
      safeRight?: number;
      safeBottom?: number;
      safeLeft?: number;
    }) => void
  ) {
    const listener = (
      _event: Electron.IpcRendererEvent,
      placement: {
        edge: "top" | "bottom";
        safeTop?: number;
        safeRight?: number;
        safeBottom?: number;
        safeLeft?: number;
      }
    ) => {
      callback(placement);
    };
    ipcRenderer.on("best-input:focus-placement", listener);
    return () => ipcRenderer.removeListener("best-input:focus-placement", listener);
  }
};

contextBridge.exposeInMainWorld("bestInput", bestInput);
