import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  net as electronNet,
  protocol,
  safeStorage,
  screen,
  shell,
  systemPreferences
} from "electron";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createPublicKey, verify as verifySignature, type JsonWebKey as NodeJsonWebKey } from "node:crypto";
import fs from "node:fs";
import {
  assertTrustedSender, checkedSettings, engineRequest, isHTTPS, isTrustedPage, launchEngine, migrateMachineId, writePrivateFile,
  type EngineSession
} from "./runtimeGuard";
import {
  canRefreshLicense, failedLicenseRefresh, normalizeStoredLicense, postLicenseApi, serializeLicenseChanges,
  type LicenseLocalState, type SignedEntitlement, type VerifiedSignedEntitlement
} from "./licenseGuard";
import path from "node:path";
import { pathToFileURL } from "node:url";

function readPackagedLicenseConfig(): {
  licenseApiUrl?: string;
  entitlementPublicKey?: string;
} {
  if (!app.isPackaged) {
    return {};
  }

  const configPath = path.join(process.resourcesPath, "config", "license.json");
  try {
    const payload = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Record<string, unknown>;
    return {
      licenseApiUrl:
        typeof payload.licenseApiUrl === "string" && payload.licenseApiUrl.trim()
          ? payload.licenseApiUrl.trim()
          : undefined,
      entitlementPublicKey:
        typeof payload.entitlementPublicKey === "string" && payload.entitlementPublicKey.trim()
          ? payload.entitlementPublicKey.trim()
          : undefined
    };
  } catch {
    return {};
  }
}

const packagedLicenseConfig = readPackagedLicenseConfig();
let rendererUrl = app.isPackaged ? "" : process.env.BEST_INPUT_DESKTOP_URL ?? "http://127.0.0.1:3020";
let engineUrl = app.isPackaged ? "" : process.env.BEST_INPUT_ENGINE_URL ?? "http://127.0.0.1:8765";
let engineSession: EngineSession | undefined;
let runtimeReady = false;
let restartAttempts = 0;
const licenseApiUrl = app.isPackaged
  ? packagedLicenseConfig.licenseApiUrl ?? ""
  : process.env.NERVA_LICENSE_API_URL ?? "https://licensing.example.com";

let settingsWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let lastFocusSnapshot: BridgeCaptureResponse | null = null;
let lastFlowPlacement: FlowPlacement = {
  edge: "bottom",
  safeTop: 48,
  safeRight: 24,
  safeBottom: 42,
  safeLeft: 24
};
let overlayLayout: OverlayLayout = "bar";
let flowTapProcess: ChildProcess | null = null;
let flowTapBuffer = "";
let flowTapActive = false;
let flowTapPermissionGranted: boolean | null = null;
let flowTapLastError: string | null = null;
let bridgeAccessibilityTrusted: boolean | null = null;
let lastFlowTapPermissionRestartAt = 0;
let isQuitting = false;
const childProcesses = new Set<ChildProcess>();
const productName = "Nerva Input";
const appBundleId = "com.nerva.input";
const logPrefix = "[Nerva Input]";
const appProtocol = "nerva";
const rendererProtocol = appProtocol;
const activationDeepLinkPrefix = "nerva://activate";
const DECODE_TIMEOUT_MS = 6000;
const entitlementPublicKey = app.isPackaged
  ? packagedLicenseConfig.entitlementPublicKey ?? ""
  : process.env.NERVA_ENTITLEMENT_PUBLIC_KEY ?? "";
let staticRendererProtocolRegistered = false;
const pendingActivationDeepLinks: string[] = [];

protocol.registerSchemesAsPrivileged([
  {
    scheme: rendererProtocol,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

type BridgeFrame = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type BridgeCaptureResponse = {
  ok: boolean;
  pid?: number | null;
  focusedFrame?: BridgeFrame | null;
  error?: string | null;
};

type BridgeCommandResponse = {
  ok: boolean;
  error?: string | null;
  method?: string | null;
  detail?: string | null;
};

type PermissionResetResult = {
  service: "Accessibility" | "ListenEvent";
  ok: boolean;
  error?: string | null;
};

type FlowPlacement = {
  edge: "top" | "bottom";
  safeTop: number;
  safeRight: number;
  safeBottom: number;
  safeLeft: number;
};

type OverlayLayout = "bar" | "panel";

type DeepSeekConfigInput = {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
};

type LicenseActivationInput = {
  licenseKey?: string;
};

type FlowTapKeyPayload = {
  type: "key";
  key: string;
  code: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
};

type FlowTapMessage =
  | FlowTapKeyPayload
  | {
      type: "status";
      active: boolean;
      inputMonitoringGranted?: boolean;
      detail?: string | null;
    }
  | { type: "error"; error: string };

type EngineProxyPayload = Record<string, unknown>;

type UsageEvent = {
  type: string;
  status?: number;
  latency_ms?: number;
  token_count?: number;
  error_code?: string;
};

const usageQueue: UsageEvent[] = [];
let usageFlushTimer: ReturnType<typeof setTimeout> | null = null;
let licenseRefreshTimer: ReturnType<typeof setTimeout> | null = null;
const usageApiPath = "/v1/usage";
const LICENSE_REFRESH_MIN_DELAY_MS = 60_000;
const LICENSE_REFRESH_MAX_DELAY_MS = 24 * 60 * 60 * 1000;

function bridgeFrameToRectangle(frame: BridgeFrame | null | undefined) {
  if (!frame || frame.width <= 0 || frame.height <= 0) {
    return null;
  }

  return {
    x: Math.round(frame.x),
    y: Math.round(frame.y),
    width: Math.round(frame.width),
    height: Math.round(frame.height)
  };
}

function displayForFocusSnapshot(snapshot: BridgeCaptureResponse | null) {
  const focusedFrame = bridgeFrameToRectangle(snapshot?.focusedFrame);
  if (focusedFrame) {
    return screen.getDisplayMatching(focusedFrame);
  }

  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function flowEdgeForFocusSnapshot(snapshot: BridgeCaptureResponse | null): "top" | "bottom" {
  const focusedFrame = bridgeFrameToRectangle(snapshot?.focusedFrame);
  if (!focusedFrame) {
    return "bottom";
  }

  const display = displayForFocusSnapshot(snapshot);
  const displayMidY = display.bounds.y + display.bounds.height / 2;
  const focusMidY = focusedFrame.y + focusedFrame.height / 2;
  return focusMidY >= displayMidY ? "top" : "bottom";
}

function flowPlacementForFocusSnapshot(snapshot: BridgeCaptureResponse | null): FlowPlacement {
  return {
    edge: flowEdgeForFocusSnapshot(snapshot),
    safeTop: 12,
    safeRight: 12,
    safeBottom: 12,
    safeLeft: 12
  };
}

function fitWithinWorkArea(desired: number, minimum: number, available: number) {
  if (available <= minimum) {
    return available;
  }

  return Math.min(desired, available);
}

function overlayBoundsForPlacement(
  snapshot: BridgeCaptureResponse | null,
  layout: OverlayLayout
) {
  const display = displayForFocusSnapshot(snapshot);
  const workArea = display.workArea;
  const desiredWidth = layout === "panel" ? 1120 : 640;
  const desiredHeight = layout === "panel" ? 520 : 88;
  const minWidth = layout === "panel" ? 520 : 320;
  const minHeight = layout === "panel" ? 320 : 72;
  const width = fitWithinWorkArea(desiredWidth, minWidth, workArea.width);
  const height = fitWithinWorkArea(desiredHeight, minHeight, workArea.height);
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y =
    flowEdgeForFocusSnapshot(snapshot) === "top"
      ? Math.round(workArea.y)
      : Math.round(workArea.y + workArea.height - height);

  return {
    x,
    y,
    width: Math.round(width),
    height: Math.round(height)
  };
}

function preloadPath() {
  return path.join(__dirname, "preload.cjs");
}

function guardRefreshShortcut(window: BrowserWindow) {
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const preventExternal = (event: Electron.Event, url: string) => {
    if (!isTrustedPage(url, rendererUrl)) {
      event.preventDefault();
      if (isHTTPS(url) && ["github.com", "checkout.stripe.com", "billing.stripe.com"].includes(new URL(url).hostname)) {
        void shell.openExternal(url);
      }
    }
  };
  contents.on("will-navigate", preventExternal);
  contents.on("will-redirect", preventExternal);
  contents.on("will-attach-webview", (event) => event.preventDefault());
  window.webContents.on("before-input-event", (event, input) => {
    if (input.meta && input.key.toLowerCase() === "r") {
      event.preventDefault();
    }
  });
}

function resourcePath(...segments: string[]) {
  return path.join(process.resourcesPath, ...segments);
}

function packagedBimHome() {
  if (!app.isPackaged && process.env.BIM_HOME) return process.env.BIM_HOME;
  return path.join(app.getPath("home"), ".bim");
}

function deepSeekEnvPath() {
  return path.join(packagedBimHome(), "env");
}

function parseEnvContent(content: string) {
  const values = new Map<string, string>();
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }

    const [rawKey, ...valueParts] = trimmed.split("=");
    const key = rawKey.trim();
    let value = valueParts.join("=").trim();
    if (value.length >= 2 && value[0] === value[value.length - 1] && ["\"", "'"].includes(value[0])) {
      value = value.slice(1, -1);
    }
    values.set(key, value);
  }
  return values;
}

function readDeepSeekEnvValues() {
  const envFile = deepSeekEnvPath();
  if (!fs.existsSync(envFile)) {
    return new Map<string, string>();
  }
  return parseEnvContent(fs.readFileSync(envFile, "utf8"));
}

function previewSecret(value: string | undefined) {
  return value ? "已配置" : "";
}

function readDeepSeekConfig() {
  const values = readDeepSeekEnvValues();
  const apiKey = (!app.isPackaged && process.env.DEEPSEEK_API_KEY) || values.get("DEEPSEEK_API_KEY") || "";
  const baseUrl =
    (!app.isPackaged && process.env.DEEPSEEK_BASE_URL) || values.get("DEEPSEEK_BASE_URL") || "https://api.deepseek.com";
  const model = (!app.isPackaged && process.env.DEEPSEEK_MODEL) || values.get("DEEPSEEK_MODEL") || "deepseek-v4-flash";

  return {
    apiKeyConfigured: Boolean(apiKey),
    apiKeyPreview: previewSecret(apiKey),
    baseUrl,
    model,
    envPath: deepSeekEnvPath(),
    restartRequired: false
  };
}

function writeDeepSeekConfig(input: DeepSeekConfigInput) {
  const envFile = deepSeekEnvPath();
  fs.mkdirSync(path.dirname(envFile), { recursive: true, mode: 0o700 });
  const existing = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8").split(/\r?\n/) : [];
  const managedKeys = new Set(["DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL", "DEEPSEEK_MODEL"]);
  const preserved = existing.filter((line) => {
    const key = line.trim().split("=", 1)[0]?.trim();
    return !managedKeys.has(key);
  });

  const nextValues: Record<string, string> = {
    DEEPSEEK_BASE_URL: input.baseUrl?.trim() || "https://api.deepseek.com",
    DEEPSEEK_MODEL: input.model?.trim() || "deepseek-v4-flash"
  };
  if (input.apiKey?.trim()) {
    nextValues.DEEPSEEK_API_KEY = input.apiKey.trim();
  } else {
    const existingKey = readDeepSeekEnvValues().get("DEEPSEEK_API_KEY");
    if (existingKey) {
      nextValues.DEEPSEEK_API_KEY = existingKey;
    }
  }

  const managedLines = checkedSettings(nextValues);
  writePrivateFile(envFile, [...preserved.filter(Boolean), ...managedLines, ""].join("\n"));

  return {
    ...readDeepSeekConfig(),
    restartRequired: true
  };
}

function licenseStatePath() {
  return path.join(packagedBimHome(), "license.json");
}

function machineIdFallbackPath() {
  return path.join(packagedBimHome(), "machine.json");
}

function licenseKeyFallbackPath() {
  return path.join(packagedBimHome(), "license-key");
}

function encryptedSecretPath(service: string) {
  const file = service === "Nerva Input License Key" ? "license-key.enc" : "machine-id.enc";
  return path.join(packagedBimHome(), file);
}

async function readKeychainSecret(service: string) {
  const file = encryptedSecretPath(service);
  if (fs.existsSync(file)) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("keychain_unavailable");
    try {
      return safeStorage.decryptString(fs.readFileSync(file));
    } catch {
      throw new Error("keychain_unavailable");
    }
  }
  // Read historical Keychain entries without passing new secrets on the command line.
  const legacy = await new Promise<string | null>((resolve) => {
    execFile("/usr/bin/security", ["find-generic-password", "-a", appBundleId, "-s", service, "-w"],
      { timeout: 4000 }, (error, stdout) => resolve(error ? null : stdout.trim()));
  });
  if (legacy) await writeKeychainSecret(service, legacy);
  return legacy;
}

async function writeKeychainSecret(service: string, value: string) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    writePrivateFile(encryptedSecretPath(service), safeStorage.encryptString(value));
    return true;
  } catch {
    return false;
  }
}

function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

async function getOrCreateMachineId() {
  const service = "Nerva Input Machine ID";
  const existing = await migrateMachineId(
    machineIdFallbackPath(), await readKeychainSecret(service), id => writeKeychainSecret(service, id)
  );
  if (existing) return existing;

  const machineId = crypto.randomUUID();
  if (!(await writeKeychainSecret(service, machineId))) {
    writePrivateFile(machineIdFallbackPath(), JSON.stringify({ machine_id: machineId }, null, 2));
  }
  return machineId;
}

async function readStoredLicenseKey() {
  const fromKeychain = await readKeychainSecret("Nerva Input License Key");
  if (fromKeychain) {
    return fromKeychain;
  }
  const legacyFile = licenseKeyFallbackPath();
  if (!fs.existsSync(legacyFile)) return null;
  const value = fs.readFileSync(legacyFile, "utf8").trim();
  if (!value) return null;
  await writeStoredLicenseKey(value);
  return value;
}

async function writeStoredLicenseKey(value: string) {
  if (!(await writeKeychainSecret("Nerva Input License Key", value))) {
    throw new Error("keychain_unavailable");
  }
  // Only retire the legacy plaintext file after the encrypted write has succeeded.
  fs.rmSync(licenseKeyFallbackPath(), { force: true });
}

// Keep a refusal in force even if the local cache cannot be replaced (e.g. full disk).
let unpersistedRefusal: LicenseLocalState | undefined;

function readLicenseState(): LicenseLocalState {
  if (unpersistedRefusal) return unpersistedRefusal;
  return readJsonFile<LicenseLocalState>(licenseStatePath()) ?? {
    status: "needs_activation",
    plan: undefined,
    features: [],
    license_suffix: null,
    signed_entitlement: null,
    last_check: null,
    activated_at: null,
    grace_until: null,
    error: null
  };
}

function writeLicenseState(state: LicenseLocalState) {
  const persisted: LicenseLocalState = {
    status: state.status,
    plan: state.plan,
    features: state.features ?? [],
    license_suffix: state.license_suffix ?? null,
    signed_entitlement: state.signed_entitlement ?? null,
    last_check: state.last_check ?? null,
    activated_at: state.activated_at ?? null,
    grace_until: state.grace_until ?? null,
    error: state.error ?? null
  };
  try {
    writePrivateFile(licenseStatePath(), JSON.stringify(persisted, null, 2));
    unpersistedRefusal = undefined;
  } catch {
    if (state.status === "active" || state.status === "grace") throw new Error("license_cache_unavailable");
    unpersistedRefusal = persisted;
    console.warn(`${logPrefix} unable to persist license refusal`);
  }
  return persisted;
}

function canonicalLicenseJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalLicenseJson).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
    left.localeCompare(right)
  );
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalLicenseJson(item)}`)
    .join(",")}}`;
}

function base64UrlToBuffer(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Buffer.from(padded, "base64");
}

function normalizedEntitlementPublicKey() {
  return entitlementPublicKey.trim().replace(/\\n/g, "\n");
}

function entitlementVerificationKey() {
  const publicKey = normalizedEntitlementPublicKey();
  if (!publicKey) {
    return null;
  }
  if (publicKey.startsWith("{")) {
    return createPublicKey({
      key: JSON.parse(publicKey) as NodeJsonWebKey,
      format: "jwk"
    });
  }
  return createPublicKey(publicKey);
}

function verifySignedEntitlement(
  entitlement: SignedEntitlement | null | undefined
): entitlement is VerifiedSignedEntitlement {
  if (!entitlement?.payload || !entitlement.signature) {
    return false;
  }
  if (entitlement.payload.signature_version !== "p256.v1") {
    return false;
  }
  if (entitlement.payload.status !== "active") {
    return false;
  }
  if (!entitlement.payload.expires_at || !Number.isFinite(Date.parse(entitlement.payload.expires_at)) ||
      Date.parse(entitlement.payload.expires_at) <= Date.now()) {
    return false;
  }
  if (!entitlement.payload.activated_at || !Number.isFinite(Date.parse(entitlement.payload.activated_at)) ||
      Date.parse(entitlement.payload.activated_at) <= 0) {
    return false;
  }
  if (!entitlement.payload.check_after || !Number.isFinite(Date.parse(entitlement.payload.check_after)) ||
      Date.parse(entitlement.payload.check_after) <= 0) {
    return false;
  }
  if (!entitlement.payload.grace_until || !Number.isFinite(Date.parse(entitlement.payload.grace_until)) ||
      Date.parse(entitlement.payload.grace_until) <= 0) {
    return false;
  }

  try {
    const publicKey = entitlementVerificationKey();
    if (!publicKey) {
      return false;
    }
    return verifySignature(
      "sha256",
      Buffer.from(canonicalLicenseJson(entitlement.payload)),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      base64UrlToBuffer(entitlement.signature)
    );
  } catch {
    console.warn(`${logPrefix} entitlement verification failed`);
    return false;
  }
}

function normalizeLicenseState(state: LicenseLocalState): LicenseLocalState {
  return normalizeStoredLicense(state, verifySignedEntitlement);
}

function scheduleLicenseRefresh(state: LicenseLocalState = readLicenseState()) {
  if (licenseRefreshTimer) {
    clearTimeout(licenseRefreshTimer);
    licenseRefreshTimer = null;
  }

  const normalized = normalizeLicenseState(state);
  const entitlement = normalized.signed_entitlement;
  if (
    !canRefreshLicense(normalized) ||
    !entitlement?.payload?.check_after
  ) {
    return;
  }

  const checkAfterMs = Date.parse(entitlement.payload.check_after);
  if (!Number.isFinite(checkAfterMs)) {
    return;
  }

  const delayMs = Math.min(
    LICENSE_REFRESH_MAX_DELAY_MS,
    Math.max(LICENSE_REFRESH_MIN_DELAY_MS, checkAfterMs - Date.now())
  );
  licenseRefreshTimer = setTimeout(() => {
    licenseRefreshTimer = null;
    void refreshLicenseIfDue();
  }, delayMs);
}

async function refreshLicenseIfDue() {
  const state = normalizeLicenseState(readLicenseState());
  const entitlement = state.signed_entitlement;
  if (
    !canRefreshLicense(state) ||
    !entitlement?.payload?.check_after
  ) {
    scheduleLicenseRefresh(state);
    return state;
  }

  const checkAfterMs = Date.parse(entitlement.payload.check_after);
  if (Number.isFinite(checkAfterMs) && checkAfterMs <= Date.now()) {
    return await refreshLicense();
  }

  scheduleLicenseRefresh(state);
  return state;
}

function sanitizeUsageEvent(event: UsageEvent): UsageEvent {
  const sanitized: UsageEvent = {
    type: event.type.slice(0, 80) || "unknown"
  };
  if (typeof event.status === "number" && Number.isFinite(event.status)) {
    sanitized.status = Math.trunc(event.status);
  }
  if (typeof event.latency_ms === "number" && Number.isFinite(event.latency_ms)) {
    sanitized.latency_ms = Math.max(0, Math.trunc(event.latency_ms));
  }
  if (typeof event.token_count === "number" && Number.isFinite(event.token_count)) {
    sanitized.token_count = Math.max(0, Math.trunc(event.token_count));
  }
  if (event.error_code) {
    sanitized.error_code = event.error_code.slice(0, 120);
  }
  return sanitized;
}

function enqueueUsageEvent(event: UsageEvent) {
  usageQueue.push(sanitizeUsageEvent(event));
  if (usageQueue.length >= 20) {
    void flushUsageEvents();
    return;
  }
  if (usageFlushTimer) {
    return;
  }
  usageFlushTimer = setTimeout(() => {
    usageFlushTimer = null;
    void flushUsageEvents();
  }, 5000);
}

async function flushUsageEvents() {
  if (usageFlushTimer) {
    clearTimeout(usageFlushTimer);
    usageFlushTimer = null;
  }
  const events = usageQueue.splice(0, usageQueue.length);
  if (events.length === 0) {
    return;
  }

  try {
    const licenseKey = await readStoredLicenseKey();
    if (!licenseKey) {
      return;
    }
    const machineId = await getOrCreateMachineId();
    await fetchJsonWithTimeout(
      `${licenseApiUrl}${usageApiPath}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          license_key: licenseKey,
          machine_id: machineId,
          events
        })
      },
      2500
    );
  } catch {
    console.warn(`${logPrefix} usage metadata upload failed`);
  }
}

function stateFromEntitlement(payload: Record<string, unknown>, fallbackSuffix?: string) {
  const entitlement = payload.entitlement as SignedEntitlement | undefined;
  if (!verifySignedEntitlement(entitlement)) throw new Error("invalid_entitlement");
  const licenseSuffix =
    typeof payload.license_suffix === "string"
      ? payload.license_suffix
      : fallbackSuffix ?? null;
  const state = writeLicenseState({
    status: "active",
    plan: entitlement?.payload?.plan,
    features: entitlement?.payload?.features ?? [],
    license_suffix: licenseSuffix,
    signed_entitlement: entitlement ?? null,
    last_check: new Date().toISOString(),
    activated_at: entitlement?.payload?.activated_at ?? null,
    grace_until: entitlement?.payload?.grace_until ?? null,
    error: null
  });
  scheduleLicenseRefresh(state);
  return state;
}

function publicLicenseStatus() {
  return {
    ...normalizeLicenseState(readLicenseState()),
    apiUrl: licenseApiUrl
  };
}

// A late offline refresh must never undo a later revocation or a new activation.
const changeLicense = serializeLicenseChanges();

function activateLicense(input: LicenseActivationInput) {
  return changeLicense(() => performActivation(input));
}

async function performActivation(input: LicenseActivationInput) {
  const licenseKey = input.licenseKey?.trim() ?? "";
  if (!licenseKey || licenseKey.length > 512 || /[\r\n\0]/.test(licenseKey)) {
    return { ...normalizeLicenseState(readLicenseState()), error: "invalid_license_key" };
  }
  const machineId = await getOrCreateMachineId();
  const payload = await postLicenseApi(licenseApiUrl + "/v1/licenses/activate", {
    license_key: licenseKey,
    machine_id: machineId
  });
  if (!verifySignedEntitlement(payload.entitlement as SignedEntitlement | undefined)) {
    throw new Error("invalid_entitlement");
  }
  await writeStoredLicenseKey(licenseKey);
  return stateFromEntitlement(payload, licenseKey.slice(-6).toUpperCase());
}

function refreshLicense() {
  return changeLicense(async () => {
    const state = await performLicenseRefresh();
    if (state.status !== "active" && state.status !== "grace" && overlayWindow?.isVisible()) {
      setFlowTapActive(false);
      lastFocusSnapshot = null;
      resetOverlayRenderer();
      overlayWindow.webContents.send("best-input:license-required", state);
    }
    settingsWindow?.webContents.send("best-input:license-status-updated", publicLicenseStatus());
    return state;
  });
}

async function performLicenseRefresh() {
  const current = readLicenseState();
  try {
    const licenseKey = await readStoredLicenseKey();
    if (!licenseKey) {
      throw new Error("missing_license_key");
    }
    const machineId = await getOrCreateMachineId();
    const payload = await postLicenseApi(licenseApiUrl + "/v1/licenses/check", {
      license_key: licenseKey,
      machine_id: machineId
    });
    return stateFromEntitlement(payload, current.license_suffix ?? undefined);
  } catch (error) {
    const state = writeLicenseState(failedLicenseRefresh(current, error, verifySignedEntitlement));
    scheduleLicenseRefresh(state);
    return state;
  }
}

async function openBillingCheckout() {
  const payload = await postLicenseApi(licenseApiUrl + "/v1/billing/checkout", {
    success_url: "https://nerva.input/checkout/success",
    cancel_url: "https://nerva.input/pricing"
  });
  if (isHTTPS(payload.url)) {
    await shell.openExternal(payload.url);
    return { ok: true, url: payload.url };
  }
  return { ok: false, error: "missing_checkout_url" };
}

async function openBillingPortal() {
  const licenseKey = await readStoredLicenseKey();
  if (!licenseKey) {
    return { ok: false, error: "missing_license_key" };
  }
  const machineId = await getOrCreateMachineId();
  const payload = await postLicenseApi(licenseApiUrl + "/v1/billing/portal", {
    license_key: licenseKey,
    machine_id: machineId,
    return_url: "https://nerva.input/settings"
  });
  if (isHTTPS(payload.url)) {
    await shell.openExternal(payload.url);
    return { ok: true, url: payload.url };
  }
  return { ok: false, error: "missing_portal_url" };
}

function registerDeepLinkProtocol() {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(appProtocol, process.execPath, [
      path.resolve(process.argv[1])
    ]);
    return;
  }
  app.setAsDefaultProtocolClient(appProtocol);
}

function activationDeepLinkFromArgs(argv: string[]) {
  return argv.find((arg) => arg.startsWith(activationDeepLinkPrefix)) ?? null;
}

function licenseKeyFromActivationDeepLink(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== `${appProtocol}:` || url.hostname !== "activate") {
      return "";
    }
    return url.searchParams.get("license_key")?.trim() ?? "";
  } catch {
    return "";
  }
}

function focusSettingsWindow() {
  if (!settingsWindow) {
    createSettingsWindow();
  }
  if (settingsWindow?.isMinimized()) {
    settingsWindow.restore();
  }
  settingsWindow?.show();
  settingsWindow?.focus();
}

async function handleActivationDeepLink(value: string) {
  const licenseKey = licenseKeyFromActivationDeepLink(value);
  if (!licenseKey) {
    return { ok: false, error: "invalid_activation_link" };
  }
  if (!runtimeReady) {
    pendingActivationDeepLinks.push(value);
    return { ok: true, queued: true };
  }

  try {
    const state = await activateLicense({ licenseKey });
    focusSettingsWindow();
    settingsWindow?.webContents.send("best-input:license-status-updated", publicLicenseStatus());
    return { ok: state.status === "active", state };
  } catch (error) {
    console.error(`${logPrefix} activation deep link failed`);
    focusSettingsWindow();
    return {
      ok: false,
      error: error instanceof Error ? error.message : "activation_failed"
    };
  }
}

async function drainActivationDeepLinks() {
  const links = pendingActivationDeepLinks.splice(0);
  for (const link of links) {
    await handleActivationDeepLink(link);
  }
}

async function ensureFlowEntitled() {
  if (!app.isPackaged && process.env.NERVA_LICENSE_BYPASS === "1") {
    return true;
  }

  const state = normalizeLicenseState(readLicenseState());
  if (state.status === "active" || state.status === "grace") {
    return true;
  }

  if (!overlayWindow) {
    createOverlayWindow();
  }
  overlayLayout = "bar";
  lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
  overlayWindow?.setBounds(overlayBoundsForPlacement(lastFocusSnapshot, overlayLayout));
  resetOverlayRenderer();
  overlayWindow?.showInactive();
  overlayWindow?.webContents.send("best-input:focus-placement", lastFlowPlacement);
  overlayWindow?.webContents.send("best-input:license-required", state);
  return false;
}

function trackChildProcess(child: ChildProcess) {
  childProcesses.add(child);
  child.once("close", () => childProcesses.delete(child));
  child.on("error", () => childProcesses.delete(child));
  return child;
}

function stopChildProcesses() {
  for (const child of childProcesses) {
    child.kill();
  }
  childProcesses.clear();
}

function resetOverlayRenderer() {
  overlayWindow?.webContents.send("best-input:flow-reset");
}

function rendererResourceRoot() {
  return resourcePath("renderer");
}

function rendererUrlForRoute(route = "") {
  return `${rendererProtocol}://renderer${route}`;
}

function resolveStaticRendererFile(requestUrl: string) {
  const root = rendererResourceRoot();
  const url = new URL(requestUrl);
  if (url.hostname !== "renderer") {
    return null;
  }

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(url.pathname);
  } catch { return null; }
  const relativePath = decodedPathname === "/" ? "index.html" : decodedPathname.slice(1);
  const normalizedPath = path.normalize(relativePath);
  if (normalizedPath.startsWith("..") || path.isAbsolute(normalizedPath)) {
    return null;
  }

  const directPath = path.join(root, normalizedPath);
  const candidates = [
    directPath,
    path.join(directPath, "index.html"),
    path.join(root, `${normalizedPath}.html`)
  ];

  return candidates.find((candidate) => {
    try {
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  }) ?? null;
}

function registerStaticRendererProtocol() {
  if (staticRendererProtocolRegistered) {
    return;
  }

  protocol.handle(rendererProtocol, (request) => {
    const filePath = resolveStaticRendererFile(request.url);
    if (!filePath) {
      return new Response("Not found", { status: 404 });
    }
    return electronNet.fetch(pathToFileURL(filePath).toString());
  });
  staticRendererProtocolRegistered = true;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<EngineProxyPayload> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const options = engineRequest(url, init, engineSession);
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Engine returned ${response.status}`);
    }
    return (await response.json()) as EngineProxyPayload;
  } finally {
    clearTimeout(timeout);
  }
}

function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

function decodeFallbackCandidate(raw: string) {
  return {
    text: raw,
    source: "local",
    score: 0,
    spans: [],
    score_parts: { timeout_fallback: 0 }
  };
}

async function proxyDecodeInput(raw: string) {
  if (typeof raw !== "string" || !raw.trim() || Array.from(raw).length > 2048) {
    return { status: "bad_request", offline: true };
  }

  const startedAt = Date.now();
  try {
    const [healthPayload, decodePayload] = await Promise.all([
      fetchJsonWithTimeout(`${engineUrl}/health`, { method: "GET" }, 1500).catch(
        (): EngineProxyPayload => ({})
      ),
      fetchJsonWithTimeout(
        `${engineUrl}/decode`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            raw,
            options: { max_candidates: 5 }
          })
        },
        DECODE_TIMEOUT_MS
      )
    ]);

    const decodeStatus = typeof decodePayload.status === "string" ? decodePayload.status : "ok";
    const payload = {
      ...decodePayload,
      baseline:
        typeof healthPayload.baseline === "string"
          ? healthPayload.baseline
          : "local",
      rewrite:
        typeof healthPayload.rewrite === "object" && healthPayload.rewrite !== null
          ? healthPayload.rewrite
          : null,
      offline: false
    };
    enqueueUsageEvent({
      type: "decode",
      status: 200,
      latency_ms: Date.now() - startedAt,
      error_code: decodeStatus === "ok" ? undefined : decodeStatus
    });
    return payload;
  } catch (error) {
    if (isAbortError(error)) {
      enqueueUsageEvent({
        type: "decode_timeout",
        status: 408,
        latency_ms: Date.now() - startedAt,
        error_code: "decode_timeout"
      });
      return {
        status: "timeout",
        candidates: [decodeFallbackCandidate(raw)],
        baseline: "rime",
        rewrite: null,
        degraded: true,
        offline: false
      };
    }

    enqueueUsageEvent({
      type: "decode_error",
      status: 0,
      latency_ms: Date.now() - startedAt,
      error_code: "engine_offline"
    });
    return { status: "offline", offline: true, degraded: true, candidates: [decodeFallbackCandidate(raw)] };
  }
}

function subscriptionEntitlementForCloudRewrite() {
  const state = normalizeLicenseState(readLicenseState());
  if (state.status !== "active" && state.status !== "grace") {
    return null;
  }
  if (state.plan !== "subscription") {
    return null;
  }
  if (!state.features?.includes("deepseek_proxy")) {
    return null;
  }
  return state.signed_entitlement ?? null;
}

async function proxyCloudRewriteText(text: string) {
  const entitlement = subscriptionEntitlementForCloudRewrite();
  if (!entitlement) {
    return null;
  }

  const startedAt = Date.now();
  try {
    const machineId = await getOrCreateMachineId();
    const payload = await fetchJsonWithTimeout(
      `${licenseApiUrl}/v1/deepseek/rewrite`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entitlement,
          machine_id: machineId,
          text
        })
      },
      6500
    );
    const rewrite = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!rewrite) {
      return null;
    }
    return {
      status: "ok",
      candidates: [
        {
          text: rewrite,
          source: "rewrite",
          score: 0,
          spans: [],
          score_parts: { cloud_deepseek_proxy: 1 }
        }
      ],
      latency_ms: Date.now() - startedAt,
      rewrite: {
        provider: "deepseek",
        model: "deepseek-v4-flash",
        configured: true,
        source: "cloud_deepseek_proxy"
      },
      offline: false
    };
  } catch {
    console.warn(`${logPrefix} cloud rewrite proxy failed. Using local rewrite.`);
    enqueueUsageEvent({
      type: "cloud_rewrite_error",
      status: 0,
      latency_ms: Date.now() - startedAt,
      error_code: "cloud_rewrite_failed"
    });
    return null;
  }
}

async function proxyLocalRewriteText(text: string) {
  if (typeof text !== "string") {
    return { status: "bad_request", offline: true };
  }

  const startedAt = Date.now();
  try {
    const rewritePayload = await fetchJsonWithTimeout(
      `${engineUrl}/rewrite`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      },
      6500
    );
    enqueueUsageEvent({
      type: "local_rewrite",
      status: 200,
      latency_ms: Date.now() - startedAt,
      error_code: rewritePayload.status === "ok" ? undefined : String(rewritePayload.status ?? "rewrite_degraded")
    });
    return { ...rewritePayload, offline: false };
  } catch {
    enqueueUsageEvent({
      type: "local_rewrite_error",
      status: 0,
      latency_ms: Date.now() - startedAt,
      error_code: "local_rewrite_offline"
    });
    return { status: "offline", offline: true };
  }
}

async function proxyRewriteText(text: string) {
  if (typeof text !== "string" || !text.trim() || Array.from(text).length > 8192) {
    return { status: "bad_request", offline: true };
  }
  if (typeof text !== "string") {
    return { status: "bad_request", offline: true };
  }

  const cloudRewrite = await proxyCloudRewriteText(text);
  if (cloudRewrite) {
    return cloudRewrite;
  }
  return proxyLocalRewriteText(text);
}

async function startPackagedEngine() {
  const session = await launchEngine(
    resourcePath("bin", "best-input-engine"), app.getPath("home"), packagedBimHome(), trackChildProcess
  );
  if (isQuitting || session.child.exitCode !== null || session.child.signalCode !== null) {
    session.child.kill();
    throw new Error("Engine unavailable");
  }
  engineSession = session;
  engineUrl = session.origin;
  session.child.once("exit", () => {
    if (engineSession !== session) return;
    engineSession = undefined;
    engineUrl = "";
    scheduleEngineRecovery();
  });
  setTimeout(() => {
    if (engineSession === session) restartAttempts = 0;
  }, 30_000).unref();
}

function scheduleEngineRecovery() {
  if (isQuitting || engineSession || restartAttempts >= 4) return;
  const delay = 1000 * 2 ** restartAttempts++;
  setTimeout(() => {
    if (!isQuitting && !engineSession) {
      void startPackagedEngine().catch(scheduleEngineRecovery);
    }
  }, delay).unref();
}

async function prepareRuntime() {
  if (!app.isPackaged) return;
  if (!isHTTPS(licenseApiUrl) || !entitlementPublicKey || !entitlementVerificationKey()) {
    throw new Error("Invalid package configuration");
  }
  registerStaticRendererProtocol();
  rendererUrl = rendererUrlForRoute();
  // Keep settings and the raw-text fallback available while recovering a failed engine.
  await startPackagedEngine().catch(scheduleEngineRecovery);
}

function findRepoRoot(start: string) {
  let current = start;
  while (current !== path.dirname(current)) {
    if (fs.existsSync(path.join(current, "macos", "BestInputCompanion"))) {
      return current;
    }
    current = path.dirname(current);
  }
  return null;
}

function resolveBridgePath() {
  const envPath = process.env.BEST_INPUT_MACOS_BRIDGE_PATH;
  if (!app.isPackaged && envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  if (app.isPackaged) {
    const packagedPath = resourcePath("bin", "BestInputBridge");
    return fs.existsSync(packagedPath) ? packagedPath : null;
  }

  const roots = [
    findRepoRoot(process.cwd()),
    findRepoRoot(__dirname),
    findRepoRoot(app.getAppPath())
  ].filter((value): value is string => Boolean(value));

  for (const root of roots) {
    const candidate = path.join(
      root,
      "macos",
      "BestInputCompanion",
      ".build",
      "debug",
      "BestInputBridge"
    );
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function resolveFlowTapPath() {
  const envPath = process.env.BEST_INPUT_FLOW_TAP_PATH;
  if (!app.isPackaged && envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  if (app.isPackaged) {
    const packagedPath = resourcePath("bin", "BestInputFlowTap");
    return fs.existsSync(packagedPath) ? packagedPath : null;
  }

  const roots = [
    findRepoRoot(process.cwd()),
    findRepoRoot(__dirname),
    findRepoRoot(app.getAppPath())
  ].filter((value): value is string => Boolean(value));

  for (const root of roots) {
    const candidate = path.join(
      root,
      "macos",
      "BestInputCompanion",
      ".build",
      "debug",
      "BestInputFlowTap"
    );
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function handleFlowTapMessage(message: FlowTapMessage) {
  if (message.type === "key") {
    if (lastFocusSnapshot?.pid && overlayWindow?.isVisible()) {
      overlayWindow.webContents.send("best-input:flow-key", message);
    }
    return;
  }

  if (message.type === "status") {
    flowTapActive = message.active;
    if (message.detail === "target_changed") {
      lastFocusSnapshot = null;
      overlayWindow?.hide();
      resetOverlayRenderer();
    }
    if (typeof message.inputMonitoringGranted === "boolean") {
      flowTapPermissionGranted = message.inputMonitoringGranted;
    }
    flowTapLastError = message.inputMonitoringGranted === false
      ? message.detail ?? "input_monitoring_permission_required"
      : null;
    settingsWindow?.webContents.send("best-input:runtime-status", runtimeStatus());
    overlayWindow?.webContents.send("best-input:flow-status", message);
    return;
  }

  if (message.type === "error") {
    flowTapLastError = message.error;
    if (message.error === "input_monitoring_permission_required") {
      flowTapPermissionGranted = false;
    }
    console.error(`${logPrefix} flow tap error:`);
    settingsWindow?.webContents.send("best-input:runtime-status", runtimeStatus());
    overlayWindow?.webContents.send("best-input:flow-status", {
      type: "status",
      active: false,
      inputMonitoringGranted: flowTapPermissionGranted === true,
      detail: message.error
    });
  }
}

function handleFlowTapOutput(chunk: Buffer) {
  flowTapBuffer += chunk.toString("utf8");
  if (flowTapBuffer.length > 64 * 1024) { flowTapBuffer = ""; return; }
  const lines = flowTapBuffer.split(/\r?\n/);
  flowTapBuffer = lines.pop() ?? "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    try {
      handleFlowTapMessage(JSON.parse(trimmed) as FlowTapMessage);
    } catch {
      console.error(`${logPrefix} flow tap output parse failed:`);
    }
  }
}

function startFlowTap() {
  if (flowTapProcess) {
    return;
  }

  const flowTapPath = resolveFlowTapPath();
  if (!flowTapPath) {
    console.warn(`${logPrefix} flow tap helper not found`);
    return;
  }

  const child = spawn(flowTapPath, [], {
    env: { NODE_ENV: "production", HOME: app.getPath("home"), PATH: "/usr/bin:/bin" },
    stdio: ["pipe", "pipe", "ignore"]
  });
  flowTapProcess = child;
  flowTapLastError = null;
  childProcesses.add(child);
  child.stdout?.on("data", handleFlowTapOutput);
  child.stdin?.on("error", () => { flowTapActive = false; });
  child.on("error", () => {
    childProcesses.delete(child);
    if (flowTapProcess === child) {
      flowTapProcess = null;
      flowTapActive = false;
      flowTapLastError = "helper_unavailable";
    }
  });
  child.on("exit", (code, signal) => {
    childProcesses.delete(child);
    if (flowTapProcess === child) {
      flowTapProcess = null;
      flowTapBuffer = "";
      flowTapActive = false;
    }
    settingsWindow?.webContents.send("best-input:runtime-status", runtimeStatus());
    console.warn(`${logPrefix} flow tap exited:`, { code, signal });
    if (!isQuitting) {
      setTimeout(startFlowTap, 1000);
    }
  });
}

function setFlowTapActive(active: boolean) {
  if (!flowTapProcess || flowTapProcess.killed || !flowTapProcess.stdin?.writable) {
    startFlowTap();
  }

  flowTapProcess?.stdin?.write(`${JSON.stringify({ active, pid: active ? lastFocusSnapshot?.pid : undefined })}\n`);
}

function stopFlowTap() {
  if (!flowTapProcess) {
    return;
  }

  flowTapProcess.stdin?.write(`${JSON.stringify({ active: false, quit: true })}\n`);
  flowTapProcess.kill();
  childProcesses.delete(flowTapProcess);
  flowTapProcess = null;
  flowTapBuffer = "";
  flowTapActive = false;
}

function restartFlowTap(reason: string) {
  const shouldRestoreActiveState = flowTapActive;
  console.info(`${logPrefix} restarting flow tap`, { reason });
  flowTapPermissionGranted = null;
  flowTapLastError = null;
  settingsWindow?.webContents.send("best-input:runtime-status", runtimeStatus());
  stopFlowTap();
  setTimeout(() => {
    startFlowTap();
    if (shouldRestoreActiveState) {
      setFlowTapActive(true);
    }
  }, 250);
}

function maybeRestartFlowTapForPermissionRecheck() {
  if (flowTapPermissionGranted === false) {
    const now = Date.now();
    if (now - lastFlowTapPermissionRestartAt < 3000) {
      return;
    }

    lastFlowTapPermissionRestartAt = now;
    restartFlowTap("permission-recheck");
    return;
  }
}

function runtimeStatus() {
  return {
    accessibilityTrusted: bridgeAccessibilityTrusted ?? systemPreferences.isTrustedAccessibilityClient(false),
    flowTapRunning: Boolean(flowTapProcess && !flowTapProcess.killed),
    flowTapActive,
    flowTapPermissionGranted,
    flowTapLastError,
    engineUrl
  };
}

function permissionSettingsUrl(target: "accessibility" | "inputMonitoring") {
  if (target === "accessibility") {
    return "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";
  }

  return "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent";
}

function resetTccService(service: PermissionResetResult["service"]): Promise<PermissionResetResult> {
  return new Promise((resolve) => {
    execFile("/usr/bin/tccutil", ["reset", service, appBundleId], (error, _stdout, stderr) => {
      resolve({
        service,
        ok: !error,
        error: error?.message ?? (stderr.trim() || null)
      });
    });
  });
}

async function resetPermissionGrants() {
  const results = await Promise.all([
    resetTccService("Accessibility"),
    resetTccService("ListenEvent")
  ]);
  bridgeAccessibilityTrusted = null;
  flowTapPermissionGranted = null;
  flowTapLastError = null;
  restartFlowTap("permission-reset");
  return {
    ok: results.every((result) => result.ok),
    results
  };
}

function parseBridgeOutput<T>(stdout: string): T | null {
  const line = stdout
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean)
    .at(-1);

  if (!line) {
    return null;
  }

  return JSON.parse(line) as T;
}

function runBridge<T>(
  command: "capture" | "commit",
  input?: unknown
): Promise<T | BridgeCommandResponse> {
  const bridgePath = resolveBridgePath();
  if (!bridgePath) {
    return Promise.resolve({ ok: false, error: "bridge_not_found" });
  }

  return new Promise((resolve) => {
    const child = execFile(
      bridgePath,
      [command],
      { timeout: 4000, env: { NODE_ENV: "production", HOME: app.getPath("home"), PATH: "/usr/bin:/bin" } },
      (error, stdout) => {
        try {
          const payload = parseBridgeOutput<T | BridgeCommandResponse>(stdout);
          if (payload) {
            resolve(payload);
            return;
          }
        } catch {
          console.error(`${logPrefix} bridge output parse failed:`);
        }

        resolve({
          ok: false,
          error: error?.killed ? "bridge_timeout" : "bridge_failed"
        });
      }
    );

    child.stdin?.on("error", () => resolve({ ok: false, error: "bridge_unavailable" }));
    child.stdin?.end(input === undefined ? undefined : JSON.stringify(input));
  });
}

function updateBridgeAccessibilityStatus(response: BridgeCaptureResponse | BridgeCommandResponse) {
  if (response.error === "accessibility_permission_required") {
    bridgeAccessibilityTrusted = false;
    return;
  }

  if (response.ok) {
    bridgeAccessibilityTrusted = true;
  }
}

async function refreshBridgeAccessibilityStatus() {
  const response = await runBridge<BridgeCaptureResponse>("capture");
  updateBridgeAccessibilityStatus(response as BridgeCaptureResponse);
}

async function refreshRuntimeStatus() {
  await refreshBridgeAccessibilityStatus();
  maybeRestartFlowTapForPermissionRecheck();
  return runtimeStatus();
}

async function captureFocusSnapshot() {
  const response = await runBridge<BridgeCaptureResponse>("capture");
  updateBridgeAccessibilityStatus(response as BridgeCaptureResponse);
  if (!response.ok) {
    console.warn(`${logPrefix} focus capture failed:`);
    return null;
  }

  return response as BridgeCaptureResponse;
}

function createSettingsWindow() {
  settingsWindow = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 860,
    minHeight: 560,
    title: productName,
    backgroundColor: "#111116",
    titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      sandbox: true,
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
  const bounds = overlayBoundsForPlacement(null, overlayLayout);

  overlayWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: true,
    focusable: false,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      sandbox: true,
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

async function toggleOverlay() {
  if (!overlayWindow) {
    createOverlayWindow();
  }

  if (!overlayWindow) {
    return;
  }

  if (overlayWindow.isVisible()) {
    setFlowTapActive(false);
    overlayWindow.hide();
    lastFocusSnapshot = null;
    resetOverlayRenderer();
    return;
  }

  if (!(await ensureFlowEntitled())) return;

  // Capture once at invocation. Never reuse a stale PID from a background poll.
  lastFocusSnapshot = await captureFocusSnapshot();
  if (lastFocusSnapshot?.pid === process.pid) lastFocusSnapshot = null;

  overlayLayout = "bar";
  lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
  overlayWindow.setBounds(overlayBoundsForPlacement(lastFocusSnapshot, overlayLayout));
  resetOverlayRenderer();
  overlayWindow.showInactive();
  overlayWindow.webContents.send("best-input:focus-placement", lastFlowPlacement);
  if (!lastFocusSnapshot?.pid || lastFocusSnapshot.error || !flowTapPermissionGranted) {
    overlayWindow.webContents.send("best-input:flow-status", {
      active: false,
      inputMonitoringGranted: flowTapPermissionGranted,
      detail: lastFocusSnapshot?.error ?? (!lastFocusSnapshot?.pid
        ? "target_unavailable" : "input_monitoring_permission_required")
    });
    return;
  }
  setFlowTapActive(true);
}

// Settings owns persistent configuration and system preferences. Only the
// non-focusable overlay may commit or cancel a captured flow. The prototype
// in the settings renderer also uses the text-only decode/rewrite adapter.
function handleTrusted<Args extends unknown[], Result>(
  role: "settings" | "overlay" | "renderer",
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => Result
) {
  ipcMain.handle(channel, (event, ...args) => {
    const overlay = role === "overlay" || (role === "renderer" && event.sender === overlayWindow?.webContents);
    const owner = overlay ? overlayWindow : settingsWindow;
    assertTrustedSender(event, owner?.webContents, app.isPackaged ? rendererUrlForRoute() : rendererUrl);
    return handler(event, ...args as Args);
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

const startupActivationDeepLink = activationDeepLinkFromArgs(process.argv);
if (startupActivationDeepLink) {
  pendingActivationDeepLinks.push(startupActivationDeepLink);
}

app.on("open-url", (event, url) => {
  event.preventDefault();
  void handleActivationDeepLink(url);
});

app.on("second-instance", (_event, argv) => {
  const deepLink = activationDeepLinkFromArgs(argv);
  if (deepLink) {
    void handleActivationDeepLink(deepLink);
    return;
  }
  if (runtimeReady) focusSettingsWindow();
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([
    { role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }
  ]) : null);
  registerDeepLinkProtocol();
  try {
    await prepareRuntime();
  } catch {
    console.error(`${logPrefix} packaged runtime failed:`);
    app.quit();
    return;
  }

  runtimeReady = true;
  createSettingsWindow();
  createOverlayWindow();
  startFlowTap();
  void scheduleLicenseRefresh();
  void refreshLicenseIfDue();
  void drainActivationDeepLinks();
  globalShortcut.register("Alt+Space", () => {
    void toggleOverlay();
  });

  handleTrusted("overlay", "best-input:commit-text", async (event, text: string) => {
    const snapshot = lastFocusSnapshot;
    if (!snapshot?.pid || event.sender !== overlayWindow?.webContents || !overlayWindow.isVisible()) {
      return { ok: false, error: "target_changed" };
    }
    if (typeof text !== "string" || !text || text.length > 16384) {
      return { ok: false, error: "invalid_text" };
    }
    setFlowTapActive(false);
    lastFocusSnapshot = null;

    const startedAt = Date.now();
    const response = await runBridge<BridgeCommandResponse>("commit", {
      pid: snapshot?.pid ?? null,
      text,
      focusedFrame: snapshot?.focusedFrame ?? null,
      restoreClipboard: true
    });
    updateBridgeAccessibilityStatus(response as BridgeCommandResponse);
    if (!response.ok) {
      if (overlayWindow?.isVisible() && !lastFocusSnapshot &&
          !["target_changed", "secure_input"].includes(response.error ?? "")) {
        lastFocusSnapshot = snapshot;
        setFlowTapActive(true);
      }
      enqueueUsageEvent({
        type: "commit_error",
        status: 0,
        latency_ms: Date.now() - startedAt,
        error_code: response.error ?? "commit_failed"
      });
    } else {
      if (!lastFocusSnapshot) {
        overlayWindow?.hide();
        overlayLayout = "bar";
        resetOverlayRenderer();
      }
      enqueueUsageEvent({
        type: "commit",
        status: 200,
        latency_ms: Date.now() - startedAt
      });
    }

    return response;
  });

  handleTrusted("overlay", "best-input:cancel-flow", () => {
    setFlowTapActive(false);
    overlayWindow?.hide();
    overlayLayout = "bar";
    lastFocusSnapshot = null;
    resetOverlayRenderer();
    return { ok: true };
  });

  handleTrusted("overlay", "best-input:get-focus-placement", () => {
    lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
    return lastFlowPlacement;
  });

  handleTrusted("overlay", "best-input:set-overlay-layout", (_event, layout: OverlayLayout) => {
    overlayLayout = layout === "panel" ? "panel" : "bar";
    if (!overlayWindow || !overlayWindow.isVisible()) {
      return { ok: true };
    }

    lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
    overlayWindow.setBounds(overlayBoundsForPlacement(lastFocusSnapshot, overlayLayout));
    overlayWindow.webContents.send("best-input:focus-placement", lastFlowPlacement);
    return { ok: true };
  });

  handleTrusted("settings", "best-input:get-deepseek-config", () => {
    return readDeepSeekConfig();
  });

  handleTrusted("settings", "best-input:set-deepseek-config", (_event, input: DeepSeekConfigInput) => {
    return writeDeepSeekConfig(input);
  });

  handleTrusted("settings", "best-input:get-license-status", () => {
    return publicLicenseStatus();
  });

  handleTrusted("settings", "best-input:activate-license", async (_event, input: LicenseActivationInput) => {
    return await activateLicense(input);
  });

  handleTrusted("settings", "best-input:refresh-license", async () => {
    return await refreshLicense();
  });

  handleTrusted("settings", "best-input:open-billing-checkout", async () => {
    return await openBillingCheckout();
  });

  handleTrusted("settings", "best-input:open-billing-portal", async () => {
    return await openBillingPortal();
  });

  handleTrusted("settings", "best-input:get-runtime-status", async () => {
    return await refreshRuntimeStatus();
  });

  handleTrusted("settings", "best-input:reset-permission-grants", async () => {
    return await resetPermissionGrants();
  });

  handleTrusted("settings", "best-input:open-permission-settings",
    (_event, target: "accessibility" | "inputMonitoring") => {
      if (target !== "accessibility" && target !== "inputMonitoring") throw new Error("invalid_permission");
      if (target === "accessibility") {
        systemPreferences.isTrustedAccessibilityClient(true);
      }
      if (target === "inputMonitoring") {
        flowTapProcess?.stdin?.write(JSON.stringify({ requestPermission: true }) + "\n");
        setTimeout(maybeRestartFlowTapForPermissionRecheck, 1500);
        setTimeout(maybeRestartFlowTapForPermissionRecheck, 4000);
        setTimeout(maybeRestartFlowTapForPermissionRecheck, 8000);
      }
      void shell.openExternal(permissionSettingsUrl(target));
      return { ok: true };
    }
  );

  handleTrusted("renderer", "best-input:decode-input", (_event, raw: string) => {
    return proxyDecodeInput(raw);
  });

  handleTrusted("renderer", "best-input:rewrite-text", (_event, text: string) => {
    return proxyRewriteText(text);
  });
});

app.on("activate", () => {
  if (!settingsWindow) {
    createSettingsWindow();
  }
});

app.on("will-quit", () => {
  isQuitting = true;
  stopFlowTap();
  globalShortcut.unregisterAll();
  if (licenseRefreshTimer) {
    clearTimeout(licenseRefreshTimer);
    licenseRefreshTimer = null;
  }
  stopChildProcesses();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
