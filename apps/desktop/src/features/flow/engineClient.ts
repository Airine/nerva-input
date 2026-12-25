import type { FlowCandidate } from "./types";

export type EngineClientResult = {
  candidates: FlowCandidate[];
  engine: string;
  offline: boolean;
};

type EngineClientOptions = {
  fallbackCandidates?: FlowCandidate[];
  fallbackEngine?: string;
};

type EngineCandidatePayload = {
  text?: unknown;
  source?: unknown;
  score?: unknown;
};

type EngineResponsePayload = {
  status?: unknown;
  baseline?: unknown;
  rewrite?: {
    provider?: unknown;
    model?: unknown;
    configured?: unknown;
  };
  candidates?: EngineCandidatePayload[];
  offline?: unknown;
  degraded?: unknown;
};

function formatModelName(value: string) {
  if (value === "deepseek-v4-flash") {
    return "DeepSeek V4 Flash";
  }
  return value;
}

function formatBaselineName(value: unknown) {
  if (value === "rime") {
    return "Rime";
  }
  if (value === "mock") {
    return "Mock";
  }
  return typeof value === "string" && value ? value : "本地服务";
}

function formatDecodeEngine(payload: EngineResponsePayload) {
  if (payload.status === "timeout") {
    return "长输入处理中";
  }

  const baseline = formatBaselineName(payload.baseline);
  const rewrite = payload.rewrite;
  const model = typeof rewrite?.model === "string" ? formatModelName(rewrite.model) : "";
  if (rewrite?.provider === "deepseek" && model) {
    return rewrite.configured === true ? `${baseline} + ${model}` : `${baseline} · ${model} 未配置`;
  }
  return baseline;
}

function asCandidate(
  candidate: EngineCandidatePayload,
  index: number,
  fallbackSource: "local" | "rewrite"
): FlowCandidate {
  const text = typeof candidate.text === "string" ? candidate.text : "";
  const source = candidate.source === "rewrite" ? "rewrite" : fallbackSource;
  const score =
    typeof candidate.score === "number" && Number.isFinite(candidate.score)
      ? candidate.score.toFixed(2)
      : undefined;

  return {
    id: `${source}-${index + 1}`,
    text,
    meta: source === "local" ? score : undefined,
    tag: source === "rewrite" ? "改写" : undefined,
    source
  };
}

async function postJson(path: string, body: unknown): Promise<EngineResponsePayload> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`Engine proxy returned ${response.status}`);
  }

  return (await response.json()) as EngineResponsePayload;
}

async function decodeViaBridge(raw: string): Promise<EngineResponsePayload | null> {
  if (typeof window === "undefined" || !window.bestInput?.decodeInput) {
    return null;
  }
  return (await window.bestInput.decodeInput(raw)) as EngineResponsePayload;
}

async function rewriteViaBridge(text: string): Promise<EngineResponsePayload | null> {
  if (typeof window === "undefined" || !window.bestInput?.rewriteText) {
    return null;
  }
  return (await window.bestInput.rewriteText(text)) as EngineResponsePayload;
}

export async function decodeRawInput(
  raw: string,
  options: EngineClientOptions = {}
): Promise<EngineClientResult> {
  try {
    const payload = (await decodeViaBridge(raw)) ?? (await postJson("/api/engine/decode", { raw }));
    const candidates =
      payload.candidates?.map((candidate, index) =>
        asCandidate(candidate, index, "local")
      ) ?? [];

    if (candidates.length === 0) {
      throw new Error("No decode candidates");
    }

    return {
      candidates,
      engine: formatDecodeEngine(payload),
      offline: payload.offline === true
    };
  } catch {
    return {
      candidates: options.fallbackCandidates ?? [],
      engine: options.fallbackEngine ?? "离线",
      offline: true
    };
  }
}

export async function rewriteText(
  text: string,
  options: EngineClientOptions = {}
): Promise<EngineClientResult> {
  try {
    const payload =
      (await rewriteViaBridge(text)) ?? (await postJson("/api/engine/rewrite", { text }));
    const candidates =
      payload.candidates?.map((candidate, index) =>
        asCandidate(candidate, index, "rewrite")
      ) ?? [];

    if (candidates.length === 0) {
      throw new Error("No rewrite candidates");
    }

    return {
      candidates,
      engine: "DeepSeek V4 Flash",
      offline: payload.offline === true
    };
  } catch {
    return {
      candidates: options.fallbackCandidates ?? [],
      engine: options.fallbackEngine ?? "离线",
      offline: true
    };
  }
}
