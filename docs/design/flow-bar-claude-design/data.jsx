// Best Input — sample decode/rewrite data + mixed CN/EN renderer

// Render a string, wrapping latin/number runs in a mono <span class="en">
function renderMixed(text, key) {
  const parts = String(text).split(/([A-Za-z0-9][A-Za-z0-9 .\-_/]*[A-Za-z0-9]|[A-Za-z0-9])/g);
  return parts.filter(p => p !== "").map((p, i) => {
    if (/^[A-Za-z0-9]/.test(p)) {
      return <span className="en" key={(key||"m") + i}>{p}</span>;
    }
    return <React.Fragment key={(key||"m") + i}>{p}</React.Fragment>;
  });
}

// The example raw input from the brief
const RAW_INPUT = "zhongwenshurubudiyu baseline zhongyinghunpaixianzhuyouyu baseline";

// segmentation guess — how the engine chunks the raw stream (for the segmented raw treatment)
const RAW_SEGMENTS = [
  { v: "zhong", k: "py" }, { v: "wen", k: "py" }, { v: "shu", k: "py" }, { v: "ru", k: "py" },
  { v: "bu", k: "py" }, { v: "di", k: "py" }, { v: "yu", k: "py" },
  { v: "baseline", k: "en" },
  { v: "zhong", k: "py" }, { v: "ying", k: "py" }, { v: "hun", k: "py" }, { v: "pai", k: "py" },
  { v: "xian", k: "py" }, { v: "zhu", k: "py" }, { v: "you", k: "py" }, { v: "yu", k: "py" },
  { v: "baseline", k: "en" },
];

// DECODE / RERANK candidates — interpret raw letters as mixed CN/EN
const DECODE = [
  { text: "中文输入不低于 baseline，中英混排显著优于 baseline。", meta: "0.98" },
  { text: "中文输入不低于 baseline，中英混排显著由于 baseline。", meta: "0.74" },
  { text: "中文输入部第于 baseline，中英混排显著优于 baseline。", meta: "0.61" },
  { text: "中文输入不低于 baseline，中英 混派 显著优于 baseline。", meta: "0.55" },
  { text: "中文书入不低于 baseline，中英混排现卓优于 baseline。", meta: "0.49" },
];

// REWRITE candidates — polish / restructure the top decode result
const REWRITE = [
  { text: "中文输入的效果不低于基线水平，中英混排的效果显著优于基线。", tag: "润色" },
  { text: "在纯中文输入下表现持平 baseline，在中英混排场景下显著超越 baseline。", tag: "扩写" },
  { text: "中文输入达到基线水平，中英混排明显优于基线。", tag: "精简" },
  { struct: ["中文输入：不低于基线", "中英混排：显著优于基线"], tag: "结构化" },
  { text: "Chinese-only input matches the baseline; mixed CN/EN input clearly beats it.", tag: "译为英文" },
];

Object.assign(window, { renderMixed, RAW_INPUT, RAW_SEGMENTS, DECODE, REWRITE });
