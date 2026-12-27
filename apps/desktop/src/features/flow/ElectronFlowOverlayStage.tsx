"use client";

import { useCallback, useEffect, useState } from "react";
import { FlowOverlay } from "./FlowOverlay";
import {
  defaultAutoRewriteDelayMs,
  flowSettingsStorageKey,
  readFlowSettings
} from "./settings";
import { useFlowSession } from "./useFlowSession";

declare global {
  interface Window {
    bestInput?: {
      commitText(text: string): Promise<{ ok: boolean; error?: string | null }>;
      cancelFlow(): Promise<{ ok: boolean }>;
      decodeInput?(raw: string): Promise<unknown>;
      rewriteText?(text: string): Promise<unknown>;
      getFocusPlacement(): Promise<FlowPlacement>;
      setOverlayLayout?(layout: OverlayLayout): Promise<{ ok: boolean }>;
      onFlowReset?(callback: () => void): () => void;
      onFlowKey?(callback: (event: FlowKeyPayload) => void): () => void;
      onFlowStatus?(
        callback: (event: {
          active: boolean;
          inputMonitoringGranted?: boolean;
          detail?: string | null;
        }) => void
      ): () => void;
      onLicenseRequired?(
        callback: (status: {
          status: "needs_activation" | "active" | "grace" | "expired" | "revoked" | "error";
          plan?: "license" | "subscription";
          license_suffix?: string | null;
          error?: string | null;
        }) => void
      ): () => void;
      onFocusPlacement?(
        callback: (placement: FlowPlacement) => void
      ): () => void;
    };
  }
}

type FlowPlacement = {
  edge: "top" | "bottom";
  safeTop?: number;
  safeRight?: number;
  safeBottom?: number;
  safeLeft?: number;
};

type OverlayLayout = "bar" | "panel";

type FlowKeyPayload = {
  key: string;
  code: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
};

function setCssPixelVariable(name: string, value: number | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return;
  }

  document.documentElement.style.setProperty(name, `${Math.round(value)}px`);
}

function applyFlowPlacement(placement: FlowPlacement, setFlowEdge: (edge: "top" | "bottom") => void) {
  setFlowEdge(placement.edge);
  setCssPixelVariable("--flow-safe-top", placement.safeTop);
  setCssPixelVariable("--flow-safe-right", placement.safeRight);
  setCssPixelVariable("--flow-safe-bottom", placement.safeBottom);
  setCssPixelVariable("--flow-safe-left", placement.safeLeft);
}

export function ElectronFlowOverlayStage() {
  const [autoRewriteEnabled, setAutoRewriteEnabled] = useState(false);
  const [autoRewriteDelayMs, setAutoRewriteDelayMs] = useState(defaultAutoRewriteDelayMs);
  const [flowNotice, setFlowNotice] = useState<string | null>(null);

  const commitText = useCallback(async (text: string) => {
    const result = await window.bestInput?.commitText(text);
    if (!result?.ok) {
      setFlowNotice(result?.error === "target_changed"
        ? "输入目标已更改，未提交。请按 Option + Space 关闭后重新打开。"
        : "未能提交，已保留输入。请确认权限和光标位置。");
      throw new Error(result?.error ?? "commit_failed");
    }
  }, []);

  const cancelFlow = useCallback(async () => {
    await window.bestInput?.cancelFlow();
  }, []);

  const flow = useFlowSession({
    autoRewrite: autoRewriteEnabled,
    autoRewriteDelayMs,
    initialEdge: "bottom",
    onCommitText: commitText,
    onCancel: cancelFlow
  });
  const setFlowEdge = flow.setEdge;
  const resetFlowSession = flow.resetSession;
  const overlayLayout: OverlayLayout =
    flow.phase === "panel" && flow.raw.trim().length > 0 ? "panel" : "bar";

  useEffect(() => {
    const refreshSettings = () => {
      const settings = readFlowSettings(window.localStorage);
      setAutoRewriteEnabled(settings.autoRewriteEnabled);
      setAutoRewriteDelayMs(settings.autoRewriteDelayMs);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === flowSettingsStorageKey) {
        refreshSettings();
      }
    };

    refreshSettings();
    window.addEventListener("storage", onStorage);
    window.addEventListener("best-input-flow-settings-changed", refreshSettings);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("best-input-flow-settings-changed", refreshSettings);
    };
  }, []);

  useEffect(() => {
    let active = true;

    const refreshPlacement = () => {
      void window.bestInput
        ?.getFocusPlacement()
        .then((placement) => {
          if (active) {
            applyFlowPlacement(placement, setFlowEdge);
          }
        })
        .catch(() => undefined);
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        refreshPlacement();
      }
    };

    const unsubscribe = window.bestInput?.onFocusPlacement?.((placement) => {
        if (active) {
          applyFlowPlacement(placement, setFlowEdge);
        }
    });

    refreshPlacement();
    window.addEventListener("focus", refreshPlacement);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener("focus", refreshPlacement);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [setFlowEdge]);

  useEffect(() => {
    void window.bestInput?.setOverlayLayout?.(overlayLayout);
  }, [overlayLayout]);

  useEffect(() => {
    return window.bestInput?.onFlowReset?.(() => {
      setFlowNotice(null);
      resetFlowSession();
    });
  }, [resetFlowSession]);

  useEffect(() => {
    return window.bestInput?.onFlowKey?.((event) => {
      setFlowNotice(null);
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: event.key,
          code: event.code,
          metaKey: event.metaKey === true,
          ctrlKey: event.ctrlKey === true,
          altKey: event.altKey === true,
          shiftKey: event.shiftKey === true,
          bubbles: true,
          cancelable: true
        })
      );
    });
  }, []);

  useEffect(() => {
    return window.bestInput?.onFlowStatus?.((event) => {
      if (event.detail === "target_unavailable" || event.detail === "accessibility_permission_required") {
        setFlowNotice(event.detail === "target_unavailable"
          ? "请在普通文本框中打开 Flow Bar" : "请先在系统设置中允许辅助功能");
        return;
      }
      if (
        event.inputMonitoringGranted === false ||
        event.detail === "input_monitoring_permission_required"
      ) {
        setFlowNotice("Input Monitoring 未开启");
        return;
      }
      if (event.inputMonitoringGranted === true) {
        setFlowNotice(null);
      }
    });
  }, []);

  useEffect(() => {
    return window.bestInput?.onLicenseRequired?.((status) => {
      const suffix = status.license_suffix ? ` (${status.license_suffix})` : "";
      setFlowNotice(`需要激活 Nerva Input${suffix}`);
      flow.setPhase("armed");
    });
  }, [flow]);

  return (
    <main className="bi-root overlay-root" data-theme="dark" data-density="regular">
      <FlowOverlay
        phase={flow.phase}
        edge={flow.edge}
        raw={flow.raw}
        beat={flow.beat}
        rawSegments={flow.rawSegments}
        engine={flow.engineLabel}
        decode={flow.decodeCandidates}
        rewrite={flow.rewriteCandidates}
        rewriteState={flow.rewriteState}
        activeGroup={flow.activeGroup}
        selectedIndex={flow.selectedIndex}
        notice={flowNotice}
        onPick={flow.commit}
        onGenerateRewrite={flow.generateRewrite}
      />
    </main>
  );
}
