import type { FlowCandidate, RawSegment } from "./types";

export const sampleRawInput =
  "zhongwenshurubudiyu baseline zhongyinghunpaixianzhuyouyu baseline";

export const sampleRawSegments: RawSegment[] = [
  { value: "zhong", kind: "py" },
  { value: "wen", kind: "py" },
  { value: "shu", kind: "py" },
  { value: "ru", kind: "py" },
  { value: "bu", kind: "py" },
  { value: "di", kind: "py" },
  { value: "yu", kind: "py" },
  { value: "baseline", kind: "en" },
  { value: "zhong", kind: "py" },
  { value: "ying", kind: "py" },
  { value: "hun", kind: "py" },
  { value: "pai", kind: "py" },
  { value: "xian", kind: "py" },
  { value: "zhu", kind: "py" },
  { value: "you", kind: "py" },
  { value: "yu", kind: "py" },
  { value: "baseline", kind: "en" }
];

export const mockDecodeCandidates: FlowCandidate[] = [
  {
    id: "decode-1",
    text: "中文输入不低于 baseline，中英混排显著优于 baseline。",
    meta: "0.98",
    source: "mock"
  },
  {
    id: "decode-2",
    text: "中文输入不低于 baseline，中英混排显著由于 baseline。",
    meta: "0.74",
    source: "mock"
  },
  {
    id: "decode-3",
    text: "中文输入部第于 baseline，中英混排显著优于 baseline。",
    meta: "0.61",
    source: "mock"
  },
  {
    id: "decode-4",
    text: "中文输入不低于 baseline，中英 混派 显著优于 baseline。",
    meta: "0.55",
    source: "mock"
  },
  {
    id: "decode-5",
    text: "中文书入不低于 baseline，中英混排现卓优于 baseline。",
    meta: "0.49",
    source: "mock"
  }
];

export const mockRewriteCandidates: FlowCandidate[] = [
  {
    id: "rewrite-1",
    text: "中文输入的效果不低于基线水平，中英混排的效果显著优于基线。",
    tag: "润色",
    source: "mock"
  },
  {
    id: "rewrite-2",
    text: "在纯中文输入下表现持平 baseline，在中英混排场景下显著超越 baseline。",
    tag: "扩写",
    source: "mock"
  },
  {
    id: "rewrite-3",
    text: "中文输入达到基线水平，中英混排明显优于基线。",
    tag: "精简",
    source: "mock"
  },
  {
    id: "rewrite-4",
    text: "",
    struct: ["中文输入：不低于基线", "中英混排：显著优于基线"],
    tag: "结构化",
    source: "mock"
  },
  {
    id: "rewrite-5",
    text: "Chinese-only input matches the baseline; mixed CN/EN input clearly beats it.",
    tag: "译为英文",
    source: "mock"
  }
];
