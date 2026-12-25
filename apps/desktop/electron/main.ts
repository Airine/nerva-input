import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  net as electronNet,
  protocol,
  screen,
  shell,
  systemPreferences
} from "electron";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createPublicKey, verify as verifySignature, type JsonWebKey as NodeJsonWebKey } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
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
  } catch (error) {
    console.warn("[Nerva Input] packaged license config unavailable", error);
    return {};
  }
}

const packagedLicenseConfig = readPackagedLicenseConfig();
let rendererUrl = process.env.BEST_INPUT_DESKTOP_URL ?? "http://127.0.0.1:3020";
let engineUrl = process.env.BEST_INPUT_ENGINE_URL ?? "http://127.0.0.1:8765";
const licenseApiUrl =
  process.env.NERVA_LICENSE_API_URL ??
  packagedLicenseConfig.licenseApiUrl ??
  "https://license.nerva.input";

let settingsWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let lastFocusSnapshot: BridgeCaptureResponse | null = null;
let lastExternalFocusSnapshot: BridgeCaptureResponse | null = null;
let lastFlowPlacement: FlowPlacement = {
  edge: "bottom",
  safeTop: 48,
  safeRight: 24,
  safeBottom: 42,
  safeLeft: 24
};
let overlayLayout: OverlayLayout = "bar";
let focusPollTimer: ReturnType<typeof setInterval> | null = null;
let focusPollInFlight = false;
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
const entitlementPublicKey =
  process.env.NERVA_ENTITLEMENT_PUBLIC_KEY ??
  packagedLicenseConfig.entitlementPublicKey ??
  "";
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

type LicensePlan = "license" | "subscription";

type LicenseStatus = "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";

type SignedEntitlement = {
  payload?: {
    license_id?: string;
    plan?: LicensePlan;
    status?: "active";
    features?: string[];
    expires_at?: string;
    machine_hash?: string;
    activated_at?: string;
    issued_at?: string;
    check_after?: string;
    grace_until?: string;
    signature_version?: "p256.v1";
  };
  signature?: string;
};

type VerifiedSignedEntitlement = SignedEntitlement & {
  payload: Required<NonNullable<SignedEntitlement["payload"]>>;
  signature: string;
};

type LicenseLocalState = {
  status?: LicenseStatus;
  plan?: LicensePlan;
  features?: string[];
  license_suffix?: string | null;
  signed_entitlement?: SignedEntitlement | null;
  last_check?: string | null;
  activated_at?: string | null;
  grace_until?: string | null;
  error?: string | null;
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
  return process.env.BIM_HOME ?? path.join(app.getPath("home"), ".bim");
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
  if (!value) {
    return "";
  }
  if (value.length <= 10) {
    return "已配置";
  }
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

function readDeepSeekConfig() {
  const values = readDeepSeekEnvValues();
  const apiKey = process.env.DEEPSEEK_API_KEY || values.get("DEEPSEEK_API_KEY") || "";
  const baseUrl =
    process.env.DEEPSEEK_BASE_URL || values.get("DEEPSEEK_BASE_URL") || "https://api.deepseek.com";
  const model = process.env.DEEPSEEK_MODEL || values.get("DEEPSEEK_MODEL") || "deepseek-v4-flash";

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

  const managedLines = Object.entries(nextValues).map(([key, value]) => `${key}=${value}`);
  fs.writeFileSync(
    envFile,
    [...preserved.filter(Boolean), ...managedLines, ""].join("\n"),
    { encoding: "utf8", mode: 0o600 }
  );
  fs.chmodSync(envFile, 0o600);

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

function execFileText(command: string, args: string[], input?: string) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(command, args, { timeout: 4000 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message));
        return;
      }
      resolve(stdout.trim());
    });
    if (input !== undefined) {
      child.stdin?.end(input);
    }
  });
}

async function readKeychainSecret(service: string) {
  try {
    return await execFileText("/usr/bin/security", [
      "find-generic-password",
      "-a",
      appBundleId,
      "-s",
      service,
      "-w"
    ]);
  } catch {
    return null;
  }
}

async function writeKeychainSecret(service: string, value: string) {
  try {
    await execFileText("/usr/bin/security", [
      "delete-generic-password",
      "-a",
      appBundleId,
      "-s",
      service
    ]).catch(() => "");
    await execFileText("/usr/bin/security", [
      "add-generic-password",
      "-a",
      appBundleId,
      "-s",
      service,
      "-w",
      value,
      "-U"
    ]);
    return true;
  } catch (error) {
    console.warn(`${logPrefix} keychain write failed`, { service, error });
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

function writePrivateFile(filePath: string, content: string) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

async function getOrCreateMachineId() {
  const service = "Nerva Input Machine ID";
  const existing = await readKeychainSecret(service);
  if (existing) {
    return existing;
  }

  const fallback = readJsonFile<{ machine_id?: string }>(machineIdFallbackPath());
  if (fallback?.machine_id) {
    void writeKeychainSecret(service, fallback.machine_id);
    return fallback.machine_id;
  }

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
  try {
    if (fs.existsSync(licenseKeyFallbackPath())) {
      return fs.readFileSync(licenseKeyFallbackPath(), "utf8").trim();
    }
  } catch {
    return null;
  }
  return null;
}

async function writeStoredLicenseKey(value: string) {
  if (await writeKeychainSecret("Nerva Input License Key", value)) {
    return;
  }
  writePrivateFile(licenseKeyFallbackPath(), `${value}\n`);
}

function readLicenseState(): LicenseLocalState {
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
  writePrivateFile(licenseStatePath(), JSON.stringify(persisted, null, 2));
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
  if (!entitlement.payload.expires_at || Date.parse(entitlement.payload.expires_at) <= Date.now()) {
    return false;
  }
  if (!entitlement.payload.activated_at || Date.parse(entitlement.payload.activated_at) <= 0) {
    return false;
  }
  if (!entitlement.payload.check_after || Date.parse(entitlement.payload.check_after) <= 0) {
    return false;
  }
  if (!entitlement.payload.grace_until || Date.parse(entitlement.payload.grace_until) <= 0) {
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
  } catch (error) {
    console.warn(`${logPrefix} entitlement verification failed`, error);
    return false;
  }
}

function normalizeLicenseState(state: LicenseLocalState): LicenseLocalState {
  const entitlement = state.signed_entitlement;
  if (
    verifySignedEntitlement(entitlement) &&
    (state.status === "active" || state.status === "grace" || state.status === "error")
  ) {
    const checkAfterMs = Date.parse(entitlement.payload.check_after);
    const graceUntilMs = Date.parse(entitlement.payload.grace_until);
    if (state.status === "active" && checkAfterMs > Date.now()) {
      return state;
    }
    if (graceUntilMs > Date.now()) {
      return { ...state, status: "grace", error: state.error ?? "license_refresh_due" };
    }
    return { ...state, status: "error", error: "offline_grace_expired" };
  }
  if (state.status === "active" || state.status === "grace") {
    return { ...state, status: "needs_activation", error: "invalid_entitlement" };
  }
  return state.status ? state : { ...state, status: "needs_activation" };
}

function scheduleLicenseRefresh(state: LicenseLocalState = readLicenseState()) {
  if (licenseRefreshTimer) {
    clearTimeout(licenseRefreshTimer);
    licenseRefreshTimer = null;
  }

  const normalized = normalizeLicenseState(state);
  const entitlement = normalized.signed_entitlement;
  if (
    (normalized.status !== "active" && normalized.status !== "grace") ||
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
    (state.status !== "active" && state.status !== "grace") ||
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

async function postLicenseApi(pathname: string, body: unknown) {
  const response = await fetch(`${licenseApiUrl}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      typeof payload.error === "string" ? payload.error : `license_api_${response.status}`
    );
  }
  return payload;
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
  } catch (error) {
    console.warn(`${logPrefix} usage metadata upload failed`, error);
  }
}

function stateFromEntitlement(payload: Record<string, unknown>, fallbackSuffix?: string) {
  const entitlement = payload.entitlement as SignedEntitlement | undefined;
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

async function activateLicense(input: LicenseActivationInput) {
  const licenseKey = input.licenseKey?.trim() ?? "";
  if (!licenseKey) {
    return writeLicenseState({ status: "needs_activation", error: "empty_license_key" });
  }
  const machineId = await getOrCreateMachineId();
  const payload = await postLicenseApi("/v1/licenses/activate", {
    license_key: licenseKey,
    machine_id: machineId
  });
  await writeStoredLicenseKey(licenseKey);
  return stateFromEntitlement(payload, licenseKey.slice(-6).toUpperCase());
}

async function refreshLicense() {
  const current = readLicenseState();
  const licenseKey = await readStoredLicenseKey();
  if (!licenseKey) {
    return writeLicenseState({ ...current, status: "needs_activation", error: "missing_license_key" });
  }

  try {
    const machineId = await getOrCreateMachineId();
    const payload = await postLicenseApi("/v1/licenses/check", {
      license_key: licenseKey,
      machine_id: machineId
    });
    return stateFromEntitlement(payload, current.license_suffix ?? undefined);
  } catch (error) {
    const message = error instanceof Error ? error.message : "license_check_failed";
    const nextStatus: LicenseStatus =
      message === "revoked" ? "revoked" : message === "expired" ? "expired" : "error";
    const state = normalizeLicenseState(
      writeLicenseState({ ...current, status: nextStatus, error: message })
    );
    scheduleLicenseRefresh(state);
    return state;
  }
}

async function openBillingCheckout() {
  const payload = await postLicenseApi("/v1/billing/checkout", {
    success_url: "https://nerva.input/checkout/success",
    cancel_url: "https://nerva.input/pricing"
  });
  if (typeof payload.url === "string") {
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
  const payload = await postLicenseApi("/v1/billing/portal", {
    license_key: licenseKey,
    machine_id: machineId,
    return_url: "https://nerva.input/settings"
  });
  if (typeof payload.url === "string") {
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
  if (!app.isReady()) {
    pendingActivationDeepLinks.push(value);
    return { ok: true, queued: true };
  }

  try {
    const state = await activateLicense({ licenseKey });
    focusSettingsWindow();
    settingsWindow?.webContents.send("best-input:license-status-updated", publicLicenseStatus());
    return { ok: state.status === "active", state };
  } catch (error) {
    console.error(`${logPrefix} activation deep link failed`, error);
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
  if (process.env.NERVA_LICENSE_BYPASS === "1") {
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
  lastFlowPlacement = flowPlacementForFocusSnapshot(lastExternalFocusSnapshot);
  overlayWindow?.setBounds(overlayBoundsForPlacement(lastExternalFocusSnapshot, overlayLayout));
  resetOverlayRenderer();
  overlayWindow?.showInactive();
  overlayWindow?.webContents.send("best-input:focus-placement", lastFlowPlacement);
  overlayWindow?.webContents.send("best-input:license-required", state);
  return false;
}

function trackChildProcess(child: ChildProcess) {
  childProcesses.add(child);
  child.on("exit", () => {
    childProcesses.delete(child);
  });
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

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : null;
      server.close(() => {
        if (port) {
          resolve(port);
        } else {
          reject(new Error("Unable to allocate localhost port"));
        }
      });
    });
  });
}

function waitForHttp(url: string, timeoutMs = 10_000) {
  const startedAt = Date.now();

  return new Promise<void>((resolve, reject) => {
    const poll = () => {
      const request = http.get(url, (response) => {
        response.resume();
        if ((response.statusCode ?? 500) < 500) {
          resolve();
          return;
        }
        retry();
      });

      request.on("error", retry);
      request.setTimeout(1000, () => {
        request.destroy();
        retry();
      });
    };

    const retry = () => {
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`Timed out waiting for ${url}`));
        return;
      }
      setTimeout(poll, 150);
    };

    poll();
  });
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

  const decodedPathname = decodeURIComponent(url.pathname);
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
    const response = await fetch(url, { ...init, signal: controller.signal });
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
  if (typeof raw !== "string") {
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
    return { status: "offline", offline: true };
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
  } catch (error) {
    console.warn(`${logPrefix} cloud rewrite proxy failed; falling back to local rewrite`, error);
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
  const enginePath = resourcePath("bin", "best-input-engine");
  if (!fs.existsSync(enginePath)) {
    throw new Error(`Packaged engine not found at ${enginePath}`);
  }

  const port = await freePort();
  console.log(`${logPrefix} starting packaged engine`, { enginePath, port });
  const child = trackChildProcess(
    spawn(enginePath, ["--host", "127.0.0.1", "--port", String(port)], {
      env: {
        ...process.env,
        BEST_INPUT_METHOD_BASELINE: "rime",
        BEST_INPUT_METHOD_RIME_COMMAND: resourcePath("bin", "best-input-rime-bridge"),
        BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR: resourcePath("rime-data"),
        BEST_INPUT_METHOD_RIME_SCHEMA: "luna_pinyin_simp",
        BEST_INPUT_METHOD_RIME_DEPLOY: process.env.BEST_INPUT_METHOD_RIME_DEPLOY ?? "1",
        BIM_HOME: packagedBimHome()
      },
      stdio: "ignore"
    })
  );

  child.once("error", (error) => {
    console.error(`${logPrefix} packaged engine failed:`, error);
  });

  const packagedEngineUrl = `http://127.0.0.1:${port}`;
  await waitForHttp(`${packagedEngineUrl}/health`, 45_000);
  console.log(`${logPrefix} packaged engine ready`, { pid: child.pid, engineUrl: packagedEngineUrl });
  return packagedEngineUrl;
}

async function prepareRuntime() {
  if (!app.isPackaged || process.env.BEST_INPUT_DESKTOP_URL) {
    return;
  }

  engineUrl = await startPackagedEngine();
  registerStaticRendererProtocol();
  rendererUrl = rendererUrlForRoute();
  console.log(`${logPrefix} packaged runtime ready`, { rendererUrl, engineUrl });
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
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  if (app.isPackaged) {
    const packagedPath = resourcePath("bin", "BestInputBridge");
    if (fs.existsSync(packagedPath)) {
      return packagedPath;
    }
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
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  if (app.isPackaged) {
    const packagedPath = resourcePath("bin", "BestInputFlowTap");
    if (fs.existsSync(packagedPath)) {
      return packagedPath;
    }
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
    overlayWindow?.webContents.send("best-input:flow-key", message);
    return;
  }

  if (message.type === "status") {
    flowTapActive = message.active;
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
    console.error(`${logPrefix} flow tap error:`, message.error);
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
  const lines = flowTapBuffer.split(/\r?\n/);
  flowTapBuffer = lines.pop() ?? "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    try {
      handleFlowTapMessage(JSON.parse(trimmed) as FlowTapMessage);
    } catch (error) {
      console.error(`${logPrefix} flow tap output parse failed:`, error);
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

  const child = spawn(flowTapPath, [], { stdio: ["pipe", "pipe", "pipe"] });
  flowTapProcess = child;
  flowTapLastError = null;
  childProcesses.add(child);
  child.stdout?.on("data", handleFlowTapOutput);
  child.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8").trim();
    if (text) {
      console.error(`${logPrefix} flow tap stderr:`, text);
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

  flowTapProcess?.stdin?.write(`${JSON.stringify({ active })}\n`);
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
      { timeout: 4000 },
      (error, stdout, stderr) => {
        try {
          const payload = parseBridgeOutput<T | BridgeCommandResponse>(stdout);
          if (payload) {
            resolve(payload);
            return;
          }
        } catch (parseError) {
          console.error(`${logPrefix} bridge output parse failed:`, parseError);
        }

        resolve({
          ok: false,
          error:
            error?.message ||
            stderr.trim() ||
            "bridge_failed"
        });
      }
    );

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
    console.warn(`${logPrefix} focus capture failed:`, response.error);
    return null;
  }

  return response as BridgeCaptureResponse;
}

async function refreshExternalFocusSnapshot() {
  if (focusPollInFlight || overlayWindow?.isVisible() || app.isActive()) {
    return;
  }

  focusPollInFlight = true;
  try {
    const snapshot = await captureFocusSnapshot();
    if (snapshot?.pid) {
      lastExternalFocusSnapshot = snapshot;
    }
  } finally {
    focusPollInFlight = false;
  }
}

function startFocusPolling() {
  if (focusPollTimer) {
    return;
  }

  focusPollTimer = setInterval(() => {
    void refreshExternalFocusSnapshot();
  }, 350);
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

  if (!(await ensureFlowEntitled())) {
    return;
  }

  if (overlayWindow.isVisible()) {
    setFlowTapActive(false);
    overlayWindow.hide();
    lastFocusSnapshot = null;
    return;
  }

  lastFocusSnapshot = lastExternalFocusSnapshot;
  if (!lastFocusSnapshot) {
    lastFocusSnapshot = await captureFocusSnapshot();
  }

  overlayLayout = "bar";
  lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
  overlayWindow.setBounds(overlayBoundsForPlacement(lastFocusSnapshot, overlayLayout));
  resetOverlayRenderer();
  setFlowTapActive(true);
  overlayWindow.showInactive();
  overlayWindow.webContents.send("best-input:focus-placement", lastFlowPlacement);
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
  focusSettingsWindow();
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  registerDeepLinkProtocol();
  try {
    await prepareRuntime();
  } catch (error) {
    console.error(`${logPrefix} packaged runtime failed:`, error);
    app.quit();
    return;
  }

  createSettingsWindow();
  createOverlayWindow();
  startFlowTap();
  startFocusPolling();
  void scheduleLicenseRefresh();
  void refreshLicenseIfDue();
  void drainActivationDeepLinks();
  globalShortcut.register("Alt+Space", () => {
    void toggleOverlay();
  });

  ipcMain.handle("best-input:commit-text", async (_event, text: string) => {
    setFlowTapActive(false);
    overlayWindow?.hide();
    overlayLayout = "bar";
    if (!text) {
      return { ok: false, error: "empty_text" };
    }

    const snapshot = lastFocusSnapshot;
    lastFocusSnapshot = null;
    console.info(`${logPrefix} commit target`, {
      pid: snapshot?.pid ?? null,
      focusedFrame: snapshot?.focusedFrame ?? null,
      textLength: text.length
    });

    const startedAt = Date.now();
    const response = await runBridge<BridgeCommandResponse>("commit", {
      pid: snapshot?.pid ?? null,
      text,
      focusedFrame: snapshot?.focusedFrame ?? null,
      restoreClipboard: false
    });
    updateBridgeAccessibilityStatus(response as BridgeCommandResponse);
    if (!response.ok) {
      console.error(`${logPrefix} commit failed:`, response.error);
      enqueueUsageEvent({
        type: "commit_error",
        status: 0,
        latency_ms: Date.now() - startedAt,
        error_code: response.error ?? "commit_failed"
      });
    } else {
      console.info(`${logPrefix} commit completed`, {
        method: response.method ?? null,
        detail: response.detail ?? null
      });
      enqueueUsageEvent({
        type: "commit",
        status: 200,
        latency_ms: Date.now() - startedAt
      });
    }

    resetOverlayRenderer();
    return response;
  });

  ipcMain.handle("best-input:cancel-flow", () => {
    setFlowTapActive(false);
    overlayWindow?.hide();
    overlayLayout = "bar";
    lastFocusSnapshot = null;
    resetOverlayRenderer();
    return { ok: true };
  });

  ipcMain.handle("best-input:get-focus-placement", () => {
    lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
    return lastFlowPlacement;
  });

  ipcMain.handle("best-input:set-overlay-layout", (_event, layout: OverlayLayout) => {
    overlayLayout = layout === "panel" ? "panel" : "bar";
    if (!overlayWindow || !overlayWindow.isVisible()) {
      return { ok: true };
    }

    lastFlowPlacement = flowPlacementForFocusSnapshot(lastFocusSnapshot);
    overlayWindow.setBounds(overlayBoundsForPlacement(lastFocusSnapshot, overlayLayout));
    overlayWindow.webContents.send("best-input:focus-placement", lastFlowPlacement);
    return { ok: true };
  });

  ipcMain.handle("best-input:get-deepseek-config", () => {
    return readDeepSeekConfig();
  });

  ipcMain.handle("best-input:set-deepseek-config", (_event, input: DeepSeekConfigInput) => {
    return writeDeepSeekConfig(input);
  });

  ipcMain.handle("best-input:get-license-status", () => {
    return publicLicenseStatus();
  });

  ipcMain.handle("best-input:activate-license", async (_event, input: LicenseActivationInput) => {
    return await activateLicense(input);
  });

  ipcMain.handle("best-input:refresh-license", async () => {
    return await refreshLicense();
  });

  ipcMain.handle("best-input:open-billing-checkout", async () => {
    return await openBillingCheckout();
  });

  ipcMain.handle("best-input:open-billing-portal", async () => {
    return await openBillingPortal();
  });

  ipcMain.handle("best-input:get-runtime-status", async () => {
    return await refreshRuntimeStatus();
  });

  ipcMain.handle("best-input:reset-permission-grants", async () => {
    return await resetPermissionGrants();
  });

  ipcMain.handle(
    "best-input:open-permission-settings",
    (_event, target: "accessibility" | "inputMonitoring") => {
      if (target === "accessibility") {
        systemPreferences.isTrustedAccessibilityClient(true);
      }
      if (target === "inputMonitoring") {
        setTimeout(maybeRestartFlowTapForPermissionRecheck, 1500);
        setTimeout(maybeRestartFlowTapForPermissionRecheck, 4000);
        setTimeout(maybeRestartFlowTapForPermissionRecheck, 8000);
      }
      void shell.openExternal(permissionSettingsUrl(target));
      return { ok: true };
    }
  );

  ipcMain.handle("best-input:decode-input", (_event, raw: string) => {
    return proxyDecodeInput(raw);
  });

  ipcMain.handle("best-input:rewrite-text", (_event, text: string) => {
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
