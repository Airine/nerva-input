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
  candidates?: EngineCandidatePayload[];
  offline?: unknown;
};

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

export async function decodeRawInput(
  raw: string,
  options: EngineClientOptions = {}
): Promise<EngineClientResult> {
  try {
    const payload = await postJson("/api/engine/decode", { raw });
    const candidates =
      payload.candidates?.map((candidate, index) =>
        asCandidate(candidate, index, "local")
      ) ?? [];

    if (candidates.length === 0) {
      throw new Error("No decode candidates");
    }

    return {
      candidates,
      engine: typeof payload.baseline === "string" ? payload.baseline : "本地服务",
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
    const payload = await postJson("/api/engine/rewrite", { text });
    const candidates =
      payload.candidates?.map((candidate, index) =>
        asCandidate(candidate, index, "rewrite")
      ) ?? [];

    if (candidates.length === 0) {
      throw new Error("No rewrite candidates");
    }

    return {
      candidates,
      engine: "Rewrite",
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
