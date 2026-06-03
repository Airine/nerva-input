# Best Input Method 技术设计

日期：2026-06-03

## 设计原则

系统不从零实现一个中文拼音输入法。第一版借用成熟输入法引擎作为中文 baseline，然后在其上增加中英混排切分、英文保护、错拼纠正、用户历史排序和可选 LLM 重排。

核心目标：

```text
中文输入不低于 baseline + 中英混排显著优于 baseline
```

## 外部 baseline

### Rime/librime

Rime 是第一优先 baseline。它是跨平台输入法引擎，已有 macOS Squirrel、Windows Weasel、Linux ibus-rime/fcitx-rime 等前端，支持拼音、schema、词库、OpenCC、插件，并使用 BSD-3-Clause 许可证。

参考：https://github.com/rime/librime

### libpinyin

libpinyin 也可以作为候选 baseline。它面向句子级中文拼音输入算法，但 GPL-3.0 对产品分发约束更强。

参考：https://github.com/libpinyin/libpinyin

### 平台输入法框架

macOS InputMethodKit、Windows TSF、Android InputMethodService、Fcitx、IBus 是后续做系统级输入法时的重要框架。它们主要用于实现或承载输入法，不是稳定调用商业/系统输入法候选引擎的 API。

参考：

- https://developer.apple.com/documentation/inputmethodkit
- https://learn.microsoft.com/en-us/windows/win32/tsf/text-services-framework
- https://developer.android.com/reference/android/inputmethodservice/InputMethodService
- https://fcitx.github.io/developer-handbook/article-inputmethod.html

## 总体架构

```text
TUI
  -> BestInput Engine
      -> Baseline Adapter
          -> Rime / libpinyin / future providers
      -> Bilingual Segmenter
      -> English Lexicon
      -> Typo Corrector
      -> User History Ranker
      -> LLM Reranker
      -> Rewrite Engine
```

关键约束：

- Baseline Adapter 保证中文输入下限。
- Bilingual Segmenter 解决拼音和英文 span 的切分。
- English Lexicon 和用户词典保护英文词。
- LLM Reranker 只增强，不接管输入法。
- Rewrite Engine 是独立显式管线，不混入实时输入。

## Composition Mode 数据流

```text
raw input
  -> normalize
  -> build bilingual lattice
  -> query baseline engine for pinyin spans
  -> query English/user lexicons for English spans
  -> combine spans into candidates
  -> score candidates locally
  -> optional LLM rerank/repair
  -> validate protected spans
  -> render Top-N candidates
```

示例：

```text
raw: wozaixiecodereview

可能切分：
  wo | zai | xie | code | review
  wo | zai | xie | codereview
  wo | zai | xie | co | de | review

候选：
  我在写 code review
  我在写 codereview
  我在西 code review
```

## Protected English Span

Composition Mode 中，识别出的英文 span 是 protected span。

允许：

```text
codereveiw -> code review
pullrequset -> pull request
```

不允许：

```text
code review -> 代码 review
pull request -> 拉取请求
```

LLM 可以做英文 span 的切分、合并、错拼纠正和排序，但不能在实时输入路径里翻译或语义改写这些 span。

## Baseline Adapter

内部接口：

```text
decode_pinyin(input: string, options) -> BaselineResult
```

BaselineResult 至少包含：

- consumed raw input。
- preedit text。
- candidate list。
- rank 或 score。
- 可用的 segment metadata。
- latency。

第一版优先尝试 Rime。如果 Rime 接入成本影响 TUI 速度，可以先做 mock/builtin baseline，让 TUI、数据流和测试框架先跑起来，再补 Rime Adapter。

Adapter 必须支持 baseline-only 模式，用于评估：

```text
same raw input -> baseline candidates
same raw input -> bestinput candidates
```

## Bilingual Lattice

输入字符串被构造成一个图。每条边代表一个可能片段及其解释：

```text
span {
  raw: "xie",
  start: 5,
  end: 8,
  kind: "pinyin" | "english" | "unknown",
  candidates: [...]
}
```

信号来源：

- 合法拼音音节。
- baseline 候选置信度。
- 英文词典命中。
- 用户词典命中。
- 技术短语表命中。
- 空格硬边界。
- 已提交上下文。
- typo edit distance。

v1 prototype 要求用户在中英文切换和标点处加空格。空格是 hard boundary，`wozaixie code review` 会按 `wozaixie` + `code review` 解码，`wozaixiecodereview` 则保持为单个拼音段，不主动探索英文 substring。

## 本地评分

候选评分必须可解释：

```text
score =
  chinese_baseline_score
  + english_lexicon_score
  + user_history_score
  + context_score
  + phrase_continuity_score
  - segmentation_penalty
  - typo_penalty
  - protected_span_violation_penalty
```

TUI 需要展示每个候选的分数组成，方便判断失败原因。

## LLM Reranker

LLM 层可开关，支持本地和云端。

优先支持：

- LM Studio OpenAI-compatible API。
- Ollama。
- OpenAI-compatible cloud API。

LLM 输入：

- raw input。
- 本地 Top-N 候选。
- 切分 metadata。
- protected English spans。
- 最近已提交上下文。
- 用户词典条目。

LLM 输出必须是结构化 JSON：

```json
{
  "ranked": ["我在写 code review", "我在写 codereview"],
  "generated": [],
  "notes": "code review is a protected English phrase"
}
```

本地 validator 必须拦截违反 protected span 规则的候选。

## Rewrite Engine

Rewrite Mode 是独立管线：

```text
selected/current/committed text
  -> rewrite request
  -> LLM rewrite candidates
  -> user confirmation
  -> replace selected/current text
```

Rewrite Mode 可以：

- 翻译英文词。
- 统一中英文表达。
- 润色语气。
- 补全标点。
- 重组句子。

Rewrite Mode 不可以：

- 静默触发。
- 替代 Composition Mode。
- 在用户没有确认时覆盖文本。

## TUI 模块

TUI 至少包含：

- raw input buffer。
- committed text buffer。
- candidate list。
- baseline comparison panel。
- LLM comparison panel。
- segmentation details panel。
- score details panel。
- latency metrics。
- rewrite candidate panel。

## 测试和评估

项目维护 fixture：

```text
raw input -> expected output -> notes
```

样本类别：

- 中文-only 拼音。
- 英文-only 单词。
- 常见中英混排句。
- 技术词和品牌词。
- 带中英文边界空格输入。
- 不带空格输入保持单段的协议守卫。
- typo 输入。
- 拼音/英文重叠的歧义输入。
- Rewrite Mode 示例。

指标：

- Top-1 accuracy。
- Top-3 accuracy。
- English span preservation。
- baseline regression rate。
- average latency。
- LLM improvement rate。
- LLM violation rate。

## 延迟预算

Composition Mode 必须在没有 LLM 时可用。

第一版目标：

- 本地候选生成：短输入小于 30 ms。
- baseline adapter：warmup 后小于 20 ms。
- LLM rerank：异步执行，本地小模型尽量小于 300 ms。
- UI 先展示本地候选，再在模型结果返回后标注或重排。

## 主要风险

- Rime 接入可能更偏 C++，会增加 TUI 原型成本。
- Python 原型速度快，但 Rime 绑定或子进程通信需要验证。
- LLM 生成候选如果不校验，会破坏用户信任。
- 英文识别过强会影响中文-only 拼音。
- 英文识别过弱会失去产品核心价值。
- 系统级输入法接入复杂，应等核心引擎证明价值后再做。

## 推荐 v1 路线

第一阶段做 TUI 实验台：

- 先打通 UI、数据流、fixture、评估输出。
- baseline adapter 可先 mock，随后接 Rime。
- 实现英文/用户词典。
- 实现 bilingual lattice 和可解释评分。
- 接入可选 LM Studio/Ollama rerank。
- 实现显式 Rewrite Mode。

第一里程碑的验证标准：

```text
中文-only 不明显差于 baseline
中英混排明显优于 baseline
LLM 关闭也可用
LLM 打开能改善难例
```

## Implementation Decisions

- v1 使用 Python + Textual 做 TUI。
- baseline 通过 `BaselineAdapter` 抽象接入。
- Rime 通过 `tools/rime_bridge` 的 C++ `librime` bridge 接入；没有 bridge 或数据未配置时自动降级到 mock baseline。
- LLM 使用 DeepSeek OpenAI-compatible Chat Completions API，默认 model 为 `deepseek-v4-flash`。
- DeepSeek 请求默认关闭 thinking mode，因为实时输入重排和显式改写不需要 reasoning。
- Composition Mode 只做输入恢复；Rewrite Mode 通过 `Ctrl+R` 显式触发。
