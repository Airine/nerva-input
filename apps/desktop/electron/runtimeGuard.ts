import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { IpcMainInvokeEvent, WebContents } from "electron";

export type EngineSession = {
  child: ChildProcess;
  origin: string;
  token: string;
};

export function parseReadyLine(text: string): number {
  if (text.length > 256) throw new Error("Invalid engine handshake");
  const data = JSON.parse(text) as { ready?: unknown; port?: unknown };
  if (data?.ready !== true || typeof data.port !== "number" || !Number.isInteger(data.port) ||
      data.port < 1 || data.port > 65535) {
    throw new Error("Invalid engine handshake");
  }
  return data.port;
}

export function engineRequest(url: string, init: RequestInit, session?: EngineSession): RequestInit {
  const headers = new Headers(init.headers);
  if (session && new URL(url).origin === session.origin && session.child.exitCode === null &&
      !session.child.killed && session.child.signalCode === null) {
    headers.set("Authorization", `Bearer ${session.token}`);
  }
  return { ...init, headers, redirect: "error" };
}

export async function launchEngine(executable: string, home: string, config: string,
                                   track: (child: ChildProcess) => void, timeoutMs = 60_000) {
  const token = randomBytes(32).toString("hex");
  const child = spawn(executable, ["--host", "127.0.0.1", "--port", "0"], {
    env: { NODE_ENV: "production", PATH: "/usr/bin:/bin", HOME: home, BIM_HOME: config, BEST_INPUT_ENGINE_TOKEN: token },
    stdio: ["ignore", "pipe", "ignore"]
  });
  track(child);

  try {
    const port = await new Promise<number>((resolve, reject) => {
      let data = "";
      const timer = setTimeout(() => fail(), timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        child.stdout.off("data", onData);
        child.off("error", fail);
        child.off("exit", fail);
      };
      function fail() {
        cleanup();
        reject(new Error("Packaged engine did not start"));
      }
      function onData(chunk: Buffer) {
        data += chunk.toString("utf8");
        if (data.length > 256) { fail(); return; }
        if (!data.includes("\n")) return;
        try {
          const ready = parseReadyLine(data);
          cleanup();
          resolve(ready);
        } catch { fail(); }
      }
      child.once("error", fail);
      child.once("exit", fail);
      child.stdout.on("data", onData);
    });

    const session = { child, origin: `http://127.0.0.1:${port}`, token };
    const url = session.origin + "/health";
    const response = await fetch(url, engineRequest(url, { signal: AbortSignal.timeout(4000) }, session));
    if (!response.ok) throw new Error("Engine health check failed");
    const health = await response.json() as { status?: string; baseline?: string };
    if (health.status !== "ok" || health.baseline !== "rime" || child.exitCode !== null) {
      throw new Error("Packaged Rime baseline unavailable");
    }
    return session;
  } catch (error) {
    if (child.pid && child.exitCode === null) child.kill();
    throw error;
  }
}

export function isTrustedPage(value: string, renderer: string): boolean {
  try {
    const target = new URL(value);
    const source = new URL(renderer);
    return !target.username && !target.password &&
      target.protocol === source.protocol && target.host === source.host;
  } catch { return false; }
}

export function assertTrustedSender(
  event: IpcMainInvokeEvent, expected: WebContents | undefined, renderer: string
) {
  const frame = event.senderFrame;
  if (!expected || expected.isDestroyed() || event.sender !== expected ||
      !frame || frame.detached || frame.parent !== null || frame !== expected.mainFrame ||
      !isTrustedPage(frame.url, renderer)) {
    throw new Error("untrusted_ipc_sender");
  }
}

function legacyMachineId(file: string): string | null {
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const value: unknown = JSON.parse(fs.readFileSync(file, "utf8"))?.machine_id;
    return typeof value === "string" && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export async function migrateMachineId(
  file: string, existing: string | null, store: (id: string) => Promise<boolean>
) {
  const legacy = legacyMachineId(file);
  if (!legacy || (existing && existing !== legacy)) return existing;
  // Retain the only usable copy on failure. Recheck after the asynchronous
  // encrypted write so a different identity is never removed.
  if (await store(legacy) && legacyMachineId(file) === legacy) {
    fs.rmSync(file, { force: true });
  }
  return legacy;
}

export function isHTTPS(value: unknown): value is string {
  if (typeof value !== "string" || /[\r\n\0]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

export function checkedSettings(values: Record<string, string>) {
  if (Object.values(values).some(value => /[\r\n\0]/.test(value) || value.length > 4096)) {
    throw new Error("配置项不能包含换行或空字符。");
  }
  const base = values.DEEPSEEK_BASE_URL;
  if (!isHTTPS(base) || new URL(base).search || new URL(base).hash) {
    throw new Error("请使用不含用户信息和查询参数的 HTTPS 模型地址。");
  }
  return Object.entries(values).map(([key, value]) => `${key}=${value}`);
}

export function writePrivateFile(filePath: string, content: string | Buffer) {
  const parent = path.dirname(filePath);
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const pending = path.join(parent, `.nerva-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(pending, content, { mode: 0o600, flag: "wx" });
    fs.renameSync(pending, filePath);
  } finally {
    fs.rmSync(pending, { force: true });
  }
}
