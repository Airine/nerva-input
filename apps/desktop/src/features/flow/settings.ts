export const flowSettingsStorageKey = "best-input.flow-settings.v1";
export const defaultAutoRewriteDelayMs = 3000;
export const minAutoRewriteDelayMs = 500;
export const maxAutoRewriteDelayMs = 5000;
export const autoRewriteDelayStepMs = 250;

export type FlowSettings = {
  autoRewriteDelayMs: number;
};

export function clampAutoRewriteDelayMs(value: number) {
  if (!Number.isFinite(value)) {
    return defaultAutoRewriteDelayMs;
  }

  return Math.min(
    maxAutoRewriteDelayMs,
    Math.max(minAutoRewriteDelayMs, Math.round(value / autoRewriteDelayStepMs) * autoRewriteDelayStepMs)
  );
}

export function readFlowSettings(storage?: Storage | null): FlowSettings {
  if (!storage) {
    return { autoRewriteDelayMs: defaultAutoRewriteDelayMs };
  }

  try {
    const raw = storage.getItem(flowSettingsStorageKey);
    if (!raw) {
      return { autoRewriteDelayMs: defaultAutoRewriteDelayMs };
    }

    const parsed = JSON.parse(raw) as Partial<FlowSettings>;
    return {
      autoRewriteDelayMs: clampAutoRewriteDelayMs(
        parsed.autoRewriteDelayMs ?? defaultAutoRewriteDelayMs
      )
    };
  } catch {
    return { autoRewriteDelayMs: defaultAutoRewriteDelayMs };
  }
}

export function writeFlowSettings(settings: FlowSettings, storage?: Storage | null) {
  if (!storage) {
    return;
  }

  storage.setItem(
    flowSettingsStorageKey,
    JSON.stringify({
      autoRewriteDelayMs: clampAutoRewriteDelayMs(settings.autoRewriteDelayMs)
    })
  );
  window.dispatchEvent(new Event("best-input-flow-settings-changed"));
}

export function formatDelaySeconds(delayMs: number) {
  return `${(delayMs / 1000).toFixed(delayMs % 1000 === 0 ? 0 : 2)}s`;
}
