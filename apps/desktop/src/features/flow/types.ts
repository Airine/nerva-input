export type FlowEdge = "top" | "bottom";
export type FlowPhase = "hidden" | "armed" | "typing" | "panel";
export type FlowGroup = "decode" | "rewrite";
export type RewriteState = "idle" | "loading" | "ready" | "off";
export type RawSegmentKind = "py" | "en" | "plain";

export type RawSegment = {
  value: string;
  kind: RawSegmentKind;
};

export type FlowCandidate = {
  id: string;
  text: string;
  meta?: string;
  tag?: string;
  struct?: string[];
  source?: "local" | "rewrite" | "mock";
};
