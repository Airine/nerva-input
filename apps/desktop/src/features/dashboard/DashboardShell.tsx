"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  autoRewriteDelayStepMs,
  defaultAutoRewriteDelayMs,
  formatDelaySeconds,
  maxAutoRewriteDelayMs,
  minAutoRewriteDelayMs,
  readFlowSettings,
  writeFlowSettings
} from "../flow/settings";

type DashboardView = "overview" | "settings" | "dictionary" | "activity";

type DashboardShellProps = {
  active: DashboardView;
};

type DeepSeekConfig = {
  apiKeyConfigured: boolean;
  apiKeyPreview: string;
  baseUrl: string;
  model: string;
  envPath: string;
  restartRequired: boolean;
};

type RuntimeStatus = {
  accessibilityTrusted: boolean;
  flowTapRunning: boolean;
  flowTapActive: boolean;
  flowTapPermissionGranted: boolean | null;
  flowTapLastError: string | null;
  engineUrl: string;
};

type LicenseState = {
  status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
  plan?: "license" | "subscription";
  features?: string[];
  license_suffix?: string | null;
  last_check?: string | null;
  activated_at?: string | null;
  grace_until?: string | null;
  error?: string | null;
  apiUrl?: string;
};

type DashboardWindow = Window & {
  bestInput?: {
    getRuntimeStatus?(): Promise<RuntimeStatus>;
    openPermissionSettings?(target: "accessibility" | "inputMonitoring"): Promise<{ ok: boolean }>;
    resetPermissionGrants?(): Promise<{
      ok: boolean;
      results: Array<{ service: "Accessibility" | "ListenEvent"; ok: boolean; error?: string | null }>;
    }>;
    onRuntimeStatus?(callback: (status: RuntimeStatus) => void): () => void;
    getDeepSeekConfig?(): Promise<DeepSeekConfig>;
    setDeepSeekConfig?(input: {
      apiKey?: string;
      baseUrl?: string;
      model?: string;
    }): Promise<DeepSeekConfig>;
    getLicenseStatus?(): Promise<LicenseState>;
    takeActivationPrefill?(): Promise<string | null>;
    onActivationPrefillAvailable?(callback: () => void): () => void;
    activateLicense?(input: { licenseKey?: string }): Promise<LicenseState>;
    refreshLicense?(): Promise<LicenseState>;
    openBillingCheckout?(): Promise<{ ok: boolean; url?: string; error?: string | null }>;
    openBillingPortal?(): Promise<{ ok: boolean; url?: string; error?: string | null }>;
    onLicenseStatusUpdated?(callback: (status: LicenseState) => void): () => void;
  };
};

const navItems: Array<{ id: DashboardView; href: string; label: string; mark: string }> = [
  { id: "overview", href: "/", label: "Dashboard", mark: "D" },
  { id: "settings", href: "/settings", label: "设置", mark: "S" },
  { id: "dictionary", href: "/dictionary", label: "词典管理", mark: "L" },
  { id: "activity", href: "/activity", label: "活动记录", mark: "A" }
];

function ShellPanel({
  title,
  action,
  children
}: {
  title: string;
  action?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-md border border-white/10 bg-white/[0.045] p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white/90">{title}</h2>
        {action ? (
          <button className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10" type="button">
            {action}
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function StatusPill({ text, tone = "neutral" }: { text: string; tone?: "good" | "neutral" | "warn" }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-1 text-xs ${
        tone === "good"
          ? "bg-emerald-400/12 text-emerald-200"
          : tone === "warn"
            ? "bg-amber-400/12 text-amber-100"
          : "bg-white/[0.08] text-white/60"
      }`}
    >
      {text}
    </span>
  );
}

function permissionTone(ready: boolean | null | undefined) {
  if (ready === true) {
    return "good" as const;
  }
  return "warn" as const;
}

function permissionText(ready: boolean | null | undefined) {
  if (ready === true) {
    return "已开启";
  }
  if (ready === null || ready === undefined) {
    return "待检测";
  }
  return "未开启";
}

function OnboardingView() {
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [resetStatus, setResetStatus] = useState<string | null>(null);
  const bestInput = typeof window === "undefined" ? undefined : (window as DashboardWindow).bestInput;

  const refreshRuntimeStatus = useCallback(() => {
    void bestInput
      ?.getRuntimeStatus?.()
      .then(setRuntimeStatus)
      .catch(() => undefined);
  }, [bestInput]);

  useEffect(() => {
    refreshRuntimeStatus();
    const unsubscribe = bestInput?.onRuntimeStatus?.(setRuntimeStatus);
    const interval = window.setInterval(refreshRuntimeStatus, 3500);
    return () => {
      unsubscribe?.();
      window.clearInterval(interval);
    };
  }, [bestInput, refreshRuntimeStatus]);

  const openPermissionSettings = async (target: "accessibility" | "inputMonitoring") => {
    await bestInput?.openPermissionSettings?.(target);
    window.setTimeout(refreshRuntimeStatus, 1000);
  };

  const resetPermissionGrants = async () => {
    setResetStatus("重置中");
    const result = await bestInput?.resetPermissionGrants?.();
    setResetStatus(result?.ok ? "已重置，重新开启两个权限后生效" : "重置失败");
    window.setTimeout(refreshRuntimeStatus, 1000);
  };

  const inputMonitoringReady = runtimeStatus?.flowTapPermissionGranted;
  const accessibilityReady = runtimeStatus?.accessibilityTrusted;

  return (
    <ShellPanel title="权限和启动检查">
      <div className="grid gap-3">
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-3">
          <div>
            <div className="text-sm font-medium text-white/[0.85]">Input Monitoring</div>
            <div className="mt-1 text-xs text-white/[0.42]">Flow Bar 字母捕获</div>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill text={permissionText(inputMonitoringReady)} tone={permissionTone(inputMonitoringReady)} />
            <button
              className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10"
              onClick={() => void openPermissionSettings("inputMonitoring")}
              type="button"
            >
              打开设置
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-3">
          <div>
            <div className="text-sm font-medium text-white/[0.85]">Accessibility</div>
            <div className="mt-1 text-xs text-white/[0.42]">提交候选和写回前台输入框</div>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill text={permissionText(accessibilityReady)} tone={permissionTone(accessibilityReady)} />
            <button
              className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10"
              onClick={() => void openPermissionSettings("accessibility")}
              type="button"
            >
              打开设置
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white/[0.85]">FlowTap</div>
            <div className="mt-1 text-xs text-white/[0.42]">
              {runtimeStatus?.flowTapLastError ?? runtimeStatus?.engineUrl ?? "等待本地服务"}
            </div>
          </div>
          <StatusPill
            text={runtimeStatus?.flowTapRunning ? "运行中" : "未运行"}
            tone={runtimeStatus?.flowTapRunning ? "good" : "warn"}
          />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] pt-3">
          <div className="text-xs text-white/[0.42]">
            {resetStatus ?? "系统设置显示已开启但仍未生效时，重置授权记录。"}
          </div>
          <button
            className="rounded-md border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10"
            onClick={() => void resetPermissionGrants()}
            type="button"
          >
            重置授权记录
          </button>
        </div>
      </div>
    </ShellPanel>
  );
}

function licenseStatusText(status: LicenseState["status"] | undefined) {
  if (status === "active") {
    return "已激活";
  }
  if (status === "grace") {
    return "离线宽限期";
  }
  if (status === "revoked") {
    return "已作废";
  }
  if (status === "expired") {
    return "已过期";
  }
  if (status === "error") {
    return "校验失败";
  }
  return "需要激活";
}

function licenseMessageFor(state: LicenseState) {
  if (state.status === "revoked" || state.status === "expired") return licenseStatusText(state.status);
  if (state.status === "grace") return "授权服务暂时不可用，正在使用离线宽限期。请稍后联网刷新。";
  switch (state.error) {
    case "machine_not_activated": return "这台设备已解绑，请重新激活。";
    case "machine_limit_reached": return "已达设备上限，请先解绑其他设备。";
    case "license_not_found": return "找不到许可证，请核对密钥。";
    case "keychain_unavailable": return "无法读取钥匙串，请解锁后刷新。";
    case "license_refresh_due": return "正在联网核验许可证。";
    case "offline_grace_expired": return "离线宽限期已结束，请联网刷新。";
    case "invalid_entitlement": return "授权凭据无效，请联网重新激活。";
    case "invalid_license_key": return "请检查许可证密钥。";
    default: return licenseStatusText(state.status);
  }
}

function licenseTone(status: LicenseState["status"] | undefined) {
  if (status === "active" || status === "grace") {
    return "good" as const;
  }
  return "warn" as const;
}

function LicensePanel() {
  const [licenseState, setLicenseState] = useState<LicenseState | null>(null);
  const [licenseKey, setLicenseKey] = useState("");
  const [linkKey, setLinkKey] = useState("");
  const [licenseMessage, setLicenseMessage] = useState("读取许可证状态中");
  const bestInput = typeof window === "undefined" ? undefined : (window as DashboardWindow).bestInput;

  const refreshLicenseState = useCallback(() => {
    void bestInput
      ?.getLicenseStatus?.()
      .then((state) => {
        setLicenseState(state);
        setLicenseMessage(licenseMessageFor(state));
      })
      .catch(() => {
        setLicenseMessage("许可证状态读取失败");
      });
  }, [bestInput]);

  useEffect(() => {
    refreshLicenseState();
    const unsubscribe = bestInput?.onLicenseStatusUpdated?.((state) => {
      setLicenseState(state);
      setLicenseMessage(licenseMessageFor(state));
    });
    const loadPrefill = () => {
      void bestInput?.takeActivationPrefill?.()
        .then(key => { if (key) setLinkKey(current => current || key); })
        .catch(() => setLicenseMessage("无法读取激活链接，请手动输入密钥。"));
    };
    const stopPrefill = bestInput?.onActivationPrefillAvailable?.(loadPrefill);
    loadPrefill();
    return () => {
      unsubscribe?.();
      stopPrefill?.();
    };
  }, [bestInput, refreshLicenseState]);

  const activateLicense = async () => {
    setLicenseMessage("激活许可证中");
    try {
      const state = await bestInput?.activateLicense?.({ licenseKey: licenseKey || linkKey });
      if (!state) {
        setLicenseMessage("当前运行环境不支持激活");
        return;
      }
      setLicenseState(state);
      if (state.status === "active" && !state.error) {
        setLicenseKey("");
        setLinkKey("");
      }
      setLicenseMessage(licenseMessageFor(state));
    } catch {
      setLicenseMessage("激活失败");
    }
  };

  const refreshLicense = async () => {
    setLicenseMessage("刷新许可证中");
    try {
      const state = await bestInput?.refreshLicense?.();
      if (state) {
        setLicenseState(state);
        setLicenseMessage(licenseMessageFor(state));
      }
    } catch {
      setLicenseMessage("刷新失败");
    }
  };

  const openBillingCheckout = async () => {
    setLicenseMessage("打开 Checkout");
    try {
      const result = await bestInput?.openBillingCheckout?.();
      setLicenseMessage(result?.ok ? "已打开 Checkout" : result?.error ?? "Checkout 打开失败");
    } catch {
      setLicenseMessage("Checkout 打开失败");
    }
  };

  const openBillingPortal = async () => {
    setLicenseMessage("打开订阅管理");
    try {
      const result = await bestInput?.openBillingPortal?.();
      setLicenseMessage(result?.ok ? "已打开订阅管理" : result?.error ?? "订阅管理打开失败");
    } catch {
      setLicenseMessage("订阅管理打开失败");
    }
  };

  return (
    <ShellPanel title="许可证">
      <div className="grid gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white/[0.85]">Nerva Input</div>
            <div className="mt-1 text-xs text-white/[0.42]">
              {licenseState?.plan === "subscription" ? "订阅 · 内置 DeepSeek" : "License · BYOK DeepSeek"}
              {licenseState?.license_suffix ? ` · ${licenseState.license_suffix}` : ""}
            </div>
          </div>
          <StatusPill text={licenseStatusText(licenseState?.status)} tone={licenseTone(licenseState?.status)} />
        </div>
        <label className="grid gap-2">
          <span className="text-sm font-medium text-white/75">License Key</span>
          <input
            autoComplete="off"
            className="rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 font-mono text-sm text-white outline-none placeholder:text-white/[0.28] focus:border-white/25"
            onChange={(event) => { setLinkKey(""); setLicenseKey(event.target.value); }}
            placeholder="NERVA-..."
            type="password"
            value={licenseKey || linkKey}
          />
          {linkKey && !licenseKey ? (
            <span className="text-xs text-amber-200">
              已从链接填入密钥。确认来源后再点按“激活许可证”，激活成功后会替换当前授权。
              <button type="button" className="ml-2 underline" onClick={() => setLinkKey("")}>清除</button>
            </span>
          ) : null}
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
            onClick={() => void activateLicense()}
            type="button"
          >
            激活许可证
          </button>
          <button
            className="rounded-md border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/10"
            onClick={() => void refreshLicense()}
            type="button"
          >
            刷新状态
          </button>
          <button
            className="rounded-md border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/10"
            onClick={() => void openBillingCheckout()}
            type="button"
          >
            打开 Checkout
          </button>
          <button
            className="rounded-md border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={licenseState?.plan !== "subscription"}
            onClick={() => void openBillingPortal()}
            type="button"
          >
            管理订阅
          </button>
        </div>
        <div className="grid gap-1 text-xs text-white/[0.42]">
          <div>{licenseMessage}</div>
          {licenseState?.activated_at ? <div>Activated at {licenseState.activated_at}</div> : null}
          {licenseState?.grace_until ? <div>Grace until {licenseState.grace_until}</div> : null}
          {licenseState?.apiUrl ? <div className="break-all font-mono">{licenseState.apiUrl}</div> : null}
        </div>
      </div>
    </ShellPanel>
  );
}

function OverviewView() {
  return (
    <div className="grid gap-5">
      <OnboardingView />
      <LicensePanel />

      <div className="grid gap-4 md:grid-cols-4">
        {[
          ["Flow sessions", "128", "本周"],
          ["Rewrite latency", "1.3s", "DeepSeek V4 Flash"],
          ["Baseline", "Rime", "已连接"],
          ["Protected words", "24", "词典"]
        ].map(([label, value, meta]) => (
          <div className="rounded-md border border-white/10 bg-white/[0.045] p-4" key={label}>
            <div className="text-xs uppercase tracking-[0.16em] text-white/[0.35]">{label}</div>
            <div className="mt-3 text-2xl font-semibold tracking-normal text-white">{value}</div>
            <div className="mt-1 text-xs text-white/[0.45]">{meta}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
        <ShellPanel title="输入链路">
          <div className="grid gap-3">
            {[
              ["Option+Space", "打开 Flow 浮窗", "active"],
              ["Rime baseline", "拼音候选和词频基线", "active"],
              ["Local rewrite", "输入暂停后自动生成 Rewrite", "active"],
              ["Commit bridge", "写回前台输入框", "active"]
            ].map(([label, desc, state]) => (
              <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] pb-3 last:border-0 last:pb-0" key={label}>
                <div>
                  <div className="text-sm font-medium text-white/[0.85]">{label}</div>
                  <div className="mt-1 text-sm text-white/[0.45]">{desc}</div>
                </div>
                <StatusPill text={state === "active" ? "运行中" : "待接入"} tone={state === "active" ? "good" : "neutral"} />
              </div>
            ))}
          </div>
        </ShellPanel>

        <ShellPanel title="快捷入口">
          <div className="grid gap-3">
            <Link className="rounded-md border border-white/10 px-4 py-3 text-sm text-white/75 hover:bg-white/10" href="/settings">
              调整快捷键和模型
            </Link>
            <Link className="rounded-md border border-white/10 px-4 py-3 text-sm text-white/75 hover:bg-white/10" href="/dictionary">
              管理专有词和保护词
            </Link>
            <Link className="rounded-md border border-white/10 px-4 py-3 text-sm text-white/75 hover:bg-white/10" href="/dev/prototype">
              打开设计原型
            </Link>
          </div>
        </ShellPanel>
      </div>
    </div>
  );
}

function SettingsView() {
  const [autoRewriteEnabled, setAutoRewriteEnabled] = useState(false);
  const [autoRewriteDelayMs, setAutoRewriteDelayMs] = useState(defaultAutoRewriteDelayMs);
  const [deepSeekConfig, setDeepSeekConfig] = useState<DeepSeekConfig | null>(null);
  const [deepSeekApiKey, setDeepSeekApiKey] = useState("");
  const [deepSeekBaseUrl, setDeepSeekBaseUrl] = useState("https://api.deepseek.com");
  const [deepSeekModel, setDeepSeekModel] = useState("deepseek-v4-flash");
  const [deepSeekStatus, setDeepSeekStatus] = useState("读取配置中");

  useEffect(() => {
    const settings = readFlowSettings(window.localStorage);
    setAutoRewriteEnabled(settings.autoRewriteEnabled);
    setAutoRewriteDelayMs(settings.autoRewriteDelayMs);
    const bestInput = (window as DashboardWindow).bestInput;
    void bestInput
      ?.getDeepSeekConfig?.()
      .then((config) => {
        setDeepSeekConfig(config);
        setDeepSeekBaseUrl(config.baseUrl);
        setDeepSeekModel(config.model);
        setDeepSeekStatus(config.apiKeyConfigured ? "DeepSeek 已配置" : "等待填写 API Key");
      })
      .catch(() => {
        setDeepSeekStatus("配置读取失败");
      });
  }, []);

  const updateAutoRewriteDelay = (value: number) => {
    const nextSettings = { autoRewriteEnabled, autoRewriteDelayMs: value };
    setAutoRewriteDelayMs(value);
    writeFlowSettings(nextSettings, window.localStorage);
  };

  const saveDeepSeekConfig = async () => {
    setDeepSeekStatus("保存中");
    try {
      const config = await (window as DashboardWindow).bestInput?.setDeepSeekConfig?.({
        apiKey: deepSeekApiKey,
        baseUrl: deepSeekBaseUrl,
        model: deepSeekModel
      });
      if (!config) {
        setDeepSeekStatus("当前运行环境不支持保存");
        return;
      }
      setDeepSeekConfig(config);
      setDeepSeekApiKey("");
      setDeepSeekBaseUrl(config.baseUrl);
      setDeepSeekModel(config.model);
      setDeepSeekStatus(config.restartRequired ? "已保存，重启 Nerva Input 后生效" : "已保存");
    } catch {
      setDeepSeekStatus("保存失败");
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="lg:col-span-2">
        <OnboardingView />
      </div>
      <div className="lg:col-span-2">
        <LicensePanel />
      </div>

      <ShellPanel title="快捷键">
        <div className="grid gap-3">
          {[
            ["呼出 Flow", "Option + Space"],
            ["提交 Decode", "Enter"],
            ["生成/提交 Rewrite", "Command + Enter"],
            ["切换候选组", "Tab"]
          ].map(([label, value]) => (
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 last:border-0 last:pb-0" key={label}>
              <span className="text-sm text-white/70">{label}</span>
              <kbd className="rounded-md border border-white/[0.12] bg-white/[0.08] px-2 py-1 text-xs text-white/70">{value}</kbd>
            </div>
          ))}
        </div>
      </ShellPanel>

      <ShellPanel title="模型和基线">
        <div className="grid gap-3 text-sm">
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Pinyin baseline</span><StatusPill text="Rime" tone="good" /></div>
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Rewrite model</span><StatusPill text="DeepSeek V4 Flash" tone={deepSeekConfig?.apiKeyConfigured ? "good" : "neutral"} /></div>
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Auto rewrite</span><StatusPill text={autoRewriteEnabled ? formatDelaySeconds(autoRewriteDelayMs) : "已关闭"} tone={autoRewriteEnabled ? "good" : "neutral"} /></div>
          <div className="flex items-center justify-between"><span className="text-white/[0.55]">Engine endpoint</span><span className="font-mono text-xs text-white/[0.45]">仅本机 · 随机端口</span></div>
        </div>
      </ShellPanel>

      <ShellPanel title="Flow">
        <div className="grid gap-4">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-white/80">
            <input
              checked={autoRewriteEnabled}
              className="mt-1 accent-emerald-300"
              onChange={(event) => {
                const enabled = event.target.checked;
                writeFlowSettings({ autoRewriteDelayMs, autoRewriteEnabled: enabled }, window.localStorage);
                setAutoRewriteEnabled(enabled);
              }}
              type="checkbox"
            />
            <span>
              暂停输入后自动改写
              <span className="mt-1 block text-xs leading-5 text-white/60">
                开启后，首选候选会发往订阅服务或配置的 DeepSeek 接口。默认关闭，可按 ⌘ + 回车单次发送。
              </span>
            </span>
          </label>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-white/75">Auto rewrite delay</div>
              <div className="mt-1 text-xs text-white/[0.4]">输入暂停后触发 Rewrite</div>
            </div>
            <span className="font-mono text-sm text-white/70">{formatDelaySeconds(autoRewriteDelayMs)}</span>
          </div>
          <input
            aria-label="Auto rewrite delay"
            className="w-full accent-white"
            max={maxAutoRewriteDelayMs}
            min={minAutoRewriteDelayMs}
            onChange={(event) => updateAutoRewriteDelay(Number(event.target.value))}
            disabled={!autoRewriteEnabled}
            step={autoRewriteDelayStepMs}
            type="range"
            value={autoRewriteDelayMs}
          />
          <div className="flex justify-between text-xs text-white/[0.35]">
            <span>{formatDelaySeconds(minAutoRewriteDelayMs)}</span>
            <span>{formatDelaySeconds(maxAutoRewriteDelayMs)}</span>
          </div>
        </div>
      </ShellPanel>

      <ShellPanel title="DeepSeek">
        <div className="grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-medium text-white/75">DeepSeek API Key</span>
            <input
              autoComplete="off"
              className="rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 text-sm text-white outline-none placeholder:text-white/[0.28] focus:border-white/25"
              onChange={(event) => setDeepSeekApiKey(event.target.value)}
              placeholder={deepSeekConfig?.apiKeyConfigured ? deepSeekConfig.apiKeyPreview : "sk-..."}
              type="password"
              value={deepSeekApiKey}
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-medium text-white/75">Base URL</span>
            <input
              className="rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/25"
              onChange={(event) => setDeepSeekBaseUrl(event.target.value)}
              type="text"
              value={deepSeekBaseUrl}
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-medium text-white/75">Model</span>
            <input
              className="rounded-md border border-white/10 bg-white/[0.06] px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/25"
              onChange={(event) => setDeepSeekModel(event.target.value)}
              type="text"
              value={deepSeekModel}
            />
          </label>
          <div className="grid gap-2 text-xs text-white/[0.42]">
            <div>{deepSeekStatus}</div>
            {deepSeekConfig?.envPath ? <div className="break-all font-mono">{deepSeekConfig.envPath}</div> : null}
          </div>
          <button
            className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
            onClick={() => void saveDeepSeekConfig()}
            type="button"
          >
            保存 DeepSeek 配置
          </button>
        </div>
      </ShellPanel>
    </div>
  );
}

function DictionaryView() {
  const terms = ["baseline", "Rime", "DeepSeek", "Typeless", "code review", "Flow"];
  return (
    <div className="grid gap-5">
      <ShellPanel title="保护词" action="添加">
        <div className="flex flex-wrap gap-2">
          {terms.map((term) => (
            <span className="rounded-md border border-white/10 bg-white/[0.08] px-3 py-2 text-sm text-white/75" key={term}>{term}</span>
          ))}
        </div>
      </ShellPanel>
      <ShellPanel title="匹配规则">
        <div className="grid gap-3 text-sm text-white/60">
          <div className="rounded-md border border-white/[0.08] p-3">英文 token 默认保护，不参与中文改写。</div>
          <div className="rounded-md border border-white/[0.08] p-3">空格作为中英文切分边界，标点附近建议保留空格。</div>
          <div className="rounded-md border border-white/[0.08] p-3">Rewrite 只改写首选 Decode 结果，不回写原始字母。</div>
        </div>
      </ShellPanel>
    </div>
  );
}

function ActivityView() {
  return (
    <ShellPanel title="最近活动">
      <div className="grid gap-3">
        {[
          ["Flow overlay", "候选浮窗已启动", "刚刚"],
          ["Rewrite", "自动 rewrite 已启用", "刚刚"],
          ["Rime", "baseline health ok", "1 分钟前"],
          ["Electron", "Cmd+R reload 已拦截", "1 分钟前"]
        ].map(([label, desc, time]) => (
          <div className="grid grid-cols-[130px_1fr_90px] gap-3 border-b border-white/[0.08] pb-3 text-sm last:border-0 last:pb-0" key={label}>
            <span className="font-medium text-white/80">{label}</span>
            <span className="text-white/[0.55]">{desc}</span>
            <span className="text-right text-white/[0.35]">{time}</span>
          </div>
        ))}
      </div>
    </ShellPanel>
  );
}

export function DashboardShell({ active }: DashboardShellProps) {
  const title =
    active === "overview"
      ? "Dashboard"
      : active === "settings"
        ? "设置"
        : active === "dictionary"
          ? "词典管理"
          : "活动记录";

  return (
    <main className="desktop-shell h-screen overflow-hidden bg-[#101014] text-white">
      <div className="desktop-drag-region" aria-hidden="true" />
      <div className="desktop-shell-grid grid min-h-0 grid-cols-[220px_1fr]">
        <aside className="min-h-0 overflow-y-auto border-r border-white/10 bg-white/[0.035] p-4">
          <div className="mb-8">
            <div className="text-lg font-semibold tracking-normal">Nerva Input</div>
            <div className="mt-1 text-xs text-white/40">Flow desktop companion</div>
          </div>
          <nav className="grid gap-1">
            {navItems.map((item) => (
              <Link
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm ${
                  item.id === active ? "bg-white text-black" : "text-white/60 hover:bg-white/[0.08] hover:text-white"
                }`}
                href={item.href}
                key={item.id}
              >
                <span className={`grid h-6 w-6 place-items-center rounded-md text-xs ${item.id === active ? "bg-black/10" : "bg-white/[0.08]"}`}>
                  {item.mark}
                </span>
                {item.label}
              </Link>
            ))}
          </nav>
        </aside>

        <section className="min-h-0 overflow-y-auto p-8">
          <header className="mb-7 flex items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-normal">{title}</h1>
              <p className="mt-1 text-sm text-white/[0.45]">管理输入体验、模型、词典和本地服务状态。</p>
            </div>
            <StatusPill text="Engine online" tone="good" />
          </header>
          {active === "overview" ? <OverviewView /> : null}
          {active === "settings" ? <SettingsView /> : null}
          {active === "dictionary" ? <DictionaryView /> : null}
          {active === "activity" ? <ActivityView /> : null}
        </section>
      </div>
    </main>
  );
}
