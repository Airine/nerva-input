# macOS Native IME + Companion App Design

日期：2026-06-04

## 结论

下一阶段目标是把 Best Input Method 从 TUI 实验台推进成真正的 macOS 输入法产品：

- 用户可以像安装和切换普通输入法一样，在 macOS 输入源里选择 Best Input Method。
- 输入法本体使用 Apple InputMethodKit，负责按键、preedit、候选、提交。
- 当前 Python TUI 中验证过的 engine 能力沉淀为本地 engine service。
- Companion App 负责配置、词典、模型、日志、安装和调试。

推荐架构：

```text
macOS InputMethodKit IME
  -> local IPC
    -> BestInput Engine Service
       -> Rime bridge
       -> local lexicon/history
       -> DeepSeek / Ollama / LM Studio
  -> Companion App
       -> settings / dictionary / logs / install helper
```

这个结构的核心原则是：输入法进程必须轻、快、稳定；Rime、LLM、词典同步和配置 UI 放到 engine service 与 companion app。

## 参考资料

- Apple InputMethodKit: https://developer.apple.com/documentation/inputmethodkit
- Apple IMKInputController: https://developer.apple.com/documentation/inputmethodkit/imkinputcontroller
- Apple IMKCandidates: https://developer.apple.com/documentation/inputmethodkit/imkcandidates
- Apple Support custom input source: https://support.apple.com/en-nz/guide/mac-help/mchlp2866/mac

Apple 文档说明 InputMethodKit 用于开发输入法，并管理与宿主应用、候选窗口和输入法模式的通信；输入法可以提供 conversion engine、key bindings、可选事件处理和扩展 Info.plist 信息。这个能力边界和 Best Input Method 的系统级产品目标一致。

## 产品形态

### 1. Best Input Method.app

Companion desktop app，用户平时可以打开，但打字时不依赖它的主窗口。

职责：

- 首次安装和更新输入法 bundle。
- 启动、停止、健康检查 engine service。
- 配置 DeepSeek、Ollama、LM Studio、OpenAI-compatible endpoint。
- 配置 Rime schema 和词库路径。
- 管理 protected English terms、用户词典、常用短语。
- 展示最近 decode 日志、latency、baseline 输出、LLM 输出。
- 提供 TUI/Debug Panel 的替代桌面界面。

### 2. BestInputIME.app / Input Method Bundle

系统级输入法，出现在 macOS Keyboard Input Sources 中。

职责：

- 接收 keyDown 和 command events。
- 维护当前 composition buffer。
- 调用 engine service 获取候选。
- 显示候选列表。
- 处理数字键、空格、Enter、Escape、Backspace、方向键。
- commit 选中的文本到宿主输入框。
- 在用户触发时调用 rewrite。

输入法本体不直接发云端请求，不直接管理复杂设置，不承担长耗时任务。

### 3. BestInput Engine Service

本地后台服务，第一版可以先复用 Python engine，后续再迁移为 Swift/Rust/C++ 内核。

职责：

- 暴露本地 IPC API：decode、rerank、rewrite、health、config reload。
- 复用现有 CompositionEngine、Rime bridge、DeepSeek client、RewriteEngine。
- 维护用户历史和词典。
- 做超时控制和降级。
- 记录结构化日志供 companion app 调试。

## 用户体验

### Composition Mode

第一版继续使用 boundary-space 协议：

```text
diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu
```

输出：

```text
第一版优先尝试 rime 如果 rime 接入成本影响 tui 速度
```

规则：

- 中英文切换处加空格。
- 标点处建议加空格。
- 空格是 hard boundary。
- 空格内 token 要么走 Rime 拼音，要么走 protected English term。
- 不把 protected English term 翻译成中文。

系统输入法交互：

- 普通字母：追加到 composition buffer。
- 空格：在 composition buffer 中保留 boundary，必要时也可接受 top candidate。
- 数字键：选择候选。
- Enter：提交 top candidate。
- Escape：取消 composition。
- Backspace：删除 buffer 中一个字符；空 buffer 时交还宿主处理。

### Rewrite Mode

Rewrite 是显式模式，不混入实时输入。

触发方式第一版可选：

- 输入法快捷键：例如 Control+R 或 configurable hotkey。
- Companion App 菜单项。
- 输入法菜单项。

行为：

- 对当前 composition candidate 或宿主可读文本片段生成 rewrite candidates。
- 展示候选，等待用户数字键选择。
- 用户确认后才提交或替换。
- 失败时不改变原文本。

第一版优先支持 composition 内文本 rewrite；宿主输入框已提交文本 rewrite 需要额外处理 Accessibility / selected text / input client 能力，放到后续阶段。

## 技术架构

### IME Layer

建议使用 Swift + AppKit + InputMethodKit。

核心对象：

- `IMKServer`：输入法 server。
- `IMKInputController` subclass：每个输入 session 的控制器。
- `IMKCandidates`：候选窗口。
- `Info.plist`：声明输入法 bundle、server controller class、connection name、menu/preferences。

IME layer 维护最小状态：

```text
compositionBuffer: String
lastCandidates: [Candidate]
selectedIndex: Int
engineHealth: HealthState
```

IME 对 engine service 的调用必须有严格超时：

- decode target：20-50ms 内返回本地候选。
- rerank/rewrite：显式触发，可以 1-3s。
- engine 不可用：降级到 raw text 或 Rime-only。

### IPC Layer

第一版推荐 Unix domain socket 或 localhost HTTP。

推荐先用 localhost HTTP：

- 调试简单，可以 curl。
- Python service 易实现。
- Swift client 易实现。
- 后续可切 Unix domain socket 降低暴露面。

API 草案：

```http
GET /health
POST /decode
POST /rerank
POST /rewrite
POST /config/reload
```

`POST /decode` request：

```json
{
  "raw": "wozaixie code review",
  "context": {
    "before": "",
    "appBundleId": "com.apple.TextEdit"
  },
  "options": {
    "maxCandidates": 9,
    "mode": "composition"
  }
}
```

response：

```json
{
  "candidates": [
    {
      "text": "我在写 code review",
      "source": "local",
      "score": 23.0,
      "spans": [
        {"raw": "wozaixie", "kind": "pinyin"},
        {"raw": "code review", "kind": "english", "protected": true}
      ]
    }
  ],
  "latencyMs": 12,
  "status": "ok"
}
```

### Engine Service

第一版直接把现有 Python package 包装成服务：

```text
best_input_method.service
  -> FastAPI or stdlib http.server wrapper
  -> CompositionEngine
  -> RimeBaselineAdapter
  -> DeepSeekReranker
  -> DeepSeekRewriteProvider
```

为减少依赖，MVP 可以先用 Python 标准库 `http.server`，接口稳定后再决定是否引入 FastAPI。

### Companion App

建议用 SwiftUI + AppKit。

MVP 页面：

- Status：IME installed、engine running、Rime connected、LLM configured。
- Models：DeepSeek API key、base URL、model；Ollama/LM Studio endpoint。
- Dictionary：protected English terms。
- Debug：输入 raw，显示 decode/rerank/rewrite 结果。
- Install：安装/重装输入法、打开 Keyboard Settings、重启 engine。

Companion App 可以复用 engine service API，不直接调用 Python package。

## 安装与更新

开发阶段：

- build IME app/bundle。
- copy 到 `~/Library/Input Methods/BestInput.app` 或相应输入法目录。
- 提示用户打开 System Settings > Keyboard > Text Input 添加输入源。
- 重启相关 input method server 或重新登录可能需要手动说明。

产品阶段：

- Companion App 提供 Install / Repair。
- 检查 bundle version。
- 管理 LaunchAgent 启动 engine service。
- 更新时先停止 engine，再替换 bundle/service。

## 隐私与安全

默认原则：

- Composition Mode 本地优先。
- 默认不把每次击键发给云端 LLM。
- LLM rerank/rewrite 必须可开关。
- Rewrite 可以发当前文本给模型，但需要清楚标识 provider。
- 提供 per-app disable list，例如密码管理器、终端 sudo、银行网站等。
- 不记录敏感输入；debug log 默认脱敏或可关闭。

需要明确的用户设置：

- Cloud LLM enabled。
- Which provider。
- Send composition context。
- Store history。
- Per-app disable。

## 降级策略

| 故障 | 行为 |
| --- | --- |
| engine service 不可用 | IME 提交 raw 或提示 engine offline |
| Rime bridge 不可用 | 使用 mock/builtin 或 raw fallback |
| LLM 不可用 | composition 不受影响，rewrite/rerank 显示 disabled |
| IPC 超时 | 返回最近本地候选或 raw |
| Companion app 关闭 | IME 和 engine service 仍可工作 |

## MVP 范围

MVP 必须做到：

- 能作为 macOS 输入法安装并切换。
- 在 TextEdit、Notes、Cursor/VS Code 任一普通输入框中输入。
- 支持 boundary-space composition。
- 支持候选展示和选择。
- 支持 Enter 提交、Escape 取消、Backspace 删除。
- 能调用本地 engine service。
- Companion App 能显示 engine 状态和基础设置。

MVP 暂不做：

- 跨平台 Windows/Linux。
- 已提交文本的全局替换 rewrite。
- 自动云端 LLM per-keystroke。
- 复杂皮肤主题。
- 云同步。
- App Store 分发。

## 风险

- InputMethodKit 资料少，调试成本高。
- 不同宿主 app 对 marked text、候选位置、快捷键的行为可能不同。
- IME 进程崩溃会直接影响打字体验。
- Python service 打包、签名、LaunchAgent 管理需要验证。
- Rime bridge 子进程 per-token 调用有延迟风险，需要缓存或长驻 bridge。
- 云端 LLM 延迟不适合实时输入，只适合显式 rerank/rewrite。

## 里程碑

### Milestone 1: IME Skeleton

- Swift InputMethodKit skeleton。
- 可以安装到 macOS 输入源。
- 输入字母显示 marked text。
- Enter 提交 raw buffer。

### Milestone 2: Engine IPC

- Python engine service。
- `/health` 和 `/decode`。
- IME 调用 service 并显示候选。
- 超时和 offline fallback。

### Milestone 3: Candidate UX

- 数字键选择候选。
- Space/Enter 行为稳定。
- Backspace/Escape/arrow keys。
- IMKCandidates 或自定义候选窗口验证。

### Milestone 4: Companion App

- engine status。
- model config。
- protected terms config。
- install/repair helper。

### Milestone 5: Rewrite

- 显式 rewrite shortcut。
- 展示 rewrite candidates。
- 数字键接受候选。
- 失败不改原文本。

## 开放问题

- IME bundle 和 companion app 是同一个 `.app` 内的不同 target，还是两个 app/bundle？
- 第一版 IPC 用 localhost HTTP 还是 Unix domain socket？
- Python engine service 用标准库 HTTP 还是 FastAPI？
- 安装 helper 是否需要 privileged helper，还是用户目录安装足够？
- 候选窗口优先用 IMKCandidates 还是自定义 NSWindow？
