# Best Input Method PRD

日期：2026-06-03

## 产品一句话

Best Input Method 是一个为中英双语打字人群设计的输入法：用户只需要持续输入字母，系统自动判断哪些片段是拼音、哪些片段是英文，并生成最符合上下文的中英混排文本。

第一版不做系统级输入法，而是做一个 TUI 实验台，用来验证核心体验：

```text
wozaixie code review -> 我在写 code review
wozaixiecodereview -> 我在写 code review
```

## 核心判断

这个产品不是重新造一个中文输入法。成熟中文输入法已经解决了大量拼音转汉字、词频、用户词库和候选排序问题。

Best Input Method 的价值在于：

- 保持中文输入法 baseline 的下限。
- 让英文词、技术词、品牌名、缩写自然混入输入流。
- 减少切换输入法、盯候选、手动回退带来的心流中断。
- 在明确触发时提供类似 Typeless 的整段改写能力。

## 目标用户

- 经常写中英混排内容的人。
- 开发者、产品经理、研究者、学生、创作者、创业者。
- 经常输入 `code review`、`pull request`、`commit`、`Cursor`、`Claude Code`、`prompt` 等英文技术词的人。
- 对输入法模式切换和候选监控敏感的人。

## 用户问题

现有拼音输入法在遇到英文词时，有时能把英文放进候选，但用户仍然需要持续关注候选排序。

典型问题：

- 不确定当前输入法是在中文模式还是英文模式。
- 英文词可能被错误拆成拼音。
- 连续输入时需要频繁确认候选。
- 打错英文词后经常要手动回退。
- 写完一段话后想润色，但这和输入本身是两件事。

## 第一版目标

第一版做 TUI 输入法实验台，验证核心识别引擎。

必须支持：

- 连续输入字母和可选空格。
- 实时显示中英混排候选。
- 将拼音片段转换为中文。
- 识别并保护英文 span。
- 对比成熟输入法 baseline。
- 可选使用本地或云端 LLM 进行重排。
- 通过快捷键触发整段改写。
- 展示切分、评分、来源和延迟，方便调试。

暂不支持：

- 原生 macOS/Windows/Android/Linux 输入法接入。
- 完整个人数据同步。
- 从零实现成熟拼音输入法。
- 默认翻译英文技术词。
- 静默覆盖用户已经提交的文本。

## 产品模式

### 1. Composition Mode：输入恢复模式

Composition Mode 是默认实时输入模式。

它的任务是“恢复用户原本想输入的文本”，不是翻译，也不是润色。

示例：

```text
输入：wozaixie code review
输出：我在写 code review
```

关键规则：

- 拼音片段转成中文。
- 英文片段默认保留英文。
- 技术词、品牌词、缩写优先走英文/用户词典。
- 可以纠正明显 typo，例如 `codereveiw -> code review`。
- 不允许默认把 `code review` 改成 `代码 review`。
- LLM 只能重排、纠错、补充候选，不能绕过本地校验。

### 2. Rewrite Mode：显式整段改写模式

Rewrite Mode 通过快捷键触发，处理当前输入框文本、选中文本或已提交文本。

示例原文：

```text
我在写 code review，感觉这个实现有点 weird
```

改写候选：

```text
1. 我在写 code review，感觉这个实现有点奇怪。
2. 我在做 code review，感觉这个实现不太合理。
3. 我在 review 这段代码，感觉实现上有些问题。
```

关键规则：

- 可以翻译、润色、补标点、调整语气。
- 必须由用户显式触发。
- 必须展示候选并等待确认。
- 不能混入默认实时输入路径。

这条边界很重要：实时输入追求忠实恢复，整段改写追求表达优化。

## TUI 信息架构

第一版 TUI 分为五块：

### 输入区

展示当前 raw input 和已提交文本。

```text
raw: wozaixie code review
committed: 昨天我看了那个 PR。
```

### 候选区

展示 Top-N 结果：

```text
1. 我在写 code review
2. 我在写 codereview
3. 我在西 code review
```

### 分析区

展示当前候选的切分和来源：

```text
wo | zai | xie | code | review
中文: 我 / 在 / 写
英文: code / review
```

### Baseline 区

展示成熟输入法引擎的原始结果，例如 Rime-only 输出。

### Model 区

展示 LLM 重排、补充候选和耗时：

```text
local: 我在写 code review     12ms
llm:   我在写 code review     180ms
```

## TUI 交互

第一版支持：

- 持续输入。
- Backspace 删除。
- Enter 接受 Top-1。
- 数字键选择候选。
- Tab 展开或收起调试信息。
- 快捷键开关 LLM rerank。
- 快捷键触发 Rewrite Mode。

## 候选质量目标

每个测试样本需要同时记录：

- raw input。
- 期望输出。
- baseline 输出。
- 本地双语引擎输出。
- LLM rerank 后输出。
- Top-1 是否正确。
- Top-3 是否包含正确答案。
- 英文 span 是否被保护。
- 用户是否需要手动选择、回退或改写。
- 延迟。

## 成功标准

第一版成功的标准：

- 中文-only 输入不明显差于 baseline。
- 中英混排输入明显好于 baseline。
- 英文技术词不会被默认翻译。
- LLM 关闭时仍然可用。
- LLM 打开时能改善模糊、长句、错拼和上下文相关排序。
- TUI 能清楚解释为什么某个候选排第一。

## 非目标

- v1 不做系统级输入法。
- v1 不从零实现成熟中文输入法。
- v1 不把 LLM 当唯一候选生成器。
- v1 不把实时输入当翻译器。
- v1 不优化语音输入。

## 待定问题

- 第一 baseline 选 Rime/librime，还是先用更容易接入的 mock baseline 验证 TUI？
- TUI 技术栈选 Rust、Python 还是 TypeScript？
- 第一版是否持久化用户历史？
- LM Studio 和 Ollama 哪个优先支持？
- 如何构建中英混排输入 benchmark？
