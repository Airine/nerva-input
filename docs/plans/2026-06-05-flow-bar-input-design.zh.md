# Flow Bar 输入设计

## 产品方向

Best Input 的第一版可用产品不应继续依赖 macOS 的「输入源」机制。系统输入法路径的安装阻力太大，而且在临时开发构建里很难稳定验证。下一阶段产品切片应该更像 Typeless：一个普通的 macOS 配套应用，通过全局快捷键启动，展示轻量级捕捉指示器，动态生成候选项，并把用户最终选择的文本明确插回原来的输入框。

这个设计把 Best Input 当作一个全局文本组织层，而不是一个注册到系统里的传统输入法。

## 用户体验

用户按下全局快捷键，例如 `Option+Space`。Best Input 记录当前最前台应用和当前聚焦的可编辑元素，然后在屏幕边缘打开一个很薄的 `Flow Bar`。Flow Bar 获得键盘焦点。用户在 Flow Bar 里输入原始字母，不会直接修改原来的文本框。

用户输入时，Flow Bar 展示紧凑的捕捉状态和一小段预览。当输入内容足够后，Flow Bar 展开成候选模式。用户可以用 `Enter` 提交首选候选项，用 `1` 到 `5` 选择编号候选项，用 `Tab` 在候选组之间切换，或者用 `Esc` 取消。

提交时，Best Input 关闭浮层，恢复之前的应用，并把被选择的文本插入到快捷键启动时聚焦的那个文本框里。

## 位置策略

Flow Bar 应尽量避免遮挡当前聚焦的文本区域：

- 如果聚焦元素或光标位于当前屏幕的下半部分，就把 Flow Bar 放在屏幕顶部，候选项向下展开。
- 如果聚焦元素或光标位于当前屏幕的上半部分，就把 Flow Bar 放在屏幕底部，候选项向上展开。
- 如果无法读取聚焦元素的位置，默认放在屏幕底部。

这沿用了 Typeless 的低干扰边缘指示器模式，同时根据可读空间动态决定展开方向。

## 候选布局

展开后的浮层包含两个候选组：

- `Decode / Rerank`：对原始字母的候选解释，包括 baseline 和 LLM 重排后的结果。
- `Rewrite`：对首选 decode 结果进行后处理，生成更流畅的中英混排表达。

第一版中，rewrite 应该保持显式触发或防抖触发。Decode 需要在每次编辑时快速更新；rewrite 可以等用户暂停输入后触发，例如 500 到 800 ms，或者通过快捷键触发。

## 键盘模型

- `Enter`：提交当前激活候选组里的首选候选项。
- `Cmd+Enter`：如果存在 rewrite 候选项，提交首选 rewrite 候选项。
- `1` 到 `5`：提交当前激活候选组里的编号候选项。
- `Tab`：在 decode/rerank 和 rewrite 两个候选组之间切换焦点。
- `Esc`：取消当前输入 session，原文本框保持不变。
- `Delete`：编辑 Flow Bar 内部的原始输入。

第一版应避免在其它 app 仍保持焦点时做底层全局按键拦截。浮层内部拥有一个普通文本输入框，这样输入行为更可预测，取消也更安全。

## 架构

```mermaid
flowchart TD
  Hotkey["全局快捷键"] --> Session["Flow 输入 session"]
  Session --> Focus["捕捉聚焦应用和元素"]
  Session --> Overlay["Flow Bar 浮层"]
  Overlay --> Engine["BestInput 引擎服务"]
  Engine --> Decode["Decode/rerank 候选项"]
  Engine --> Rewrite["Rewrite 候选项"]
  Overlay --> Selection["候选选择"]
  Selection --> Insert["插入适配器"]
  Insert --> Clipboard["剪贴板 + 粘贴兜底"]
  Insert --> AX["未来的 AX 直接插入"]
```

### Flow Companion App

macOS app 负责：

- 注册全局快捷键；
- Accessibility 权限引导；
- 捕捉聚焦元素；
- 决定浮层窗口位置；
- 处理浮层内部键盘交互；
- 把结果插入回原来的聚焦文本框。

### Engine Service

现有 Python 服务继续作为文本组织后端：

- `POST /decode`：把原始字母转换为候选项；
- `POST /rerank`：或在启用时走本地 rerank 路径；
- `POST /rewrite`：生成 rewrite 候选项；
- `/health`：提供 app 状态检查。

Flow Bar 应复用 TUI 中已经验证过的候选逻辑。

### 插入适配器

第一版最可靠的插入适配器应该：

1. 保存当前剪贴板内容；
2. 把被选择的文本放到剪贴板；
3. 激活原来的应用；
4. 发送 `Cmd+V` 粘贴；
5. 可选：短暂延迟后恢复之前的剪贴板内容。

之后可以为不适合粘贴或无法粘贴的 app 增加直接 Accessibility value insertion。

## 权限模型

app 需要 Accessibility 权限来完成：

- 读取当前聚焦 UI 元素及其位置；
- 把焦点还给之前的 app；
- 模拟粘贴。

这比添加自定义输入源的产品阻力更小。app 可以在自己的 onboarding 页面里解释一个权限，而不是把用户送进「键盘输入源」选择器。

## 失败处理

- 如果缺少 Accessibility 权限，展示 onboarding，不启动输入 session。
- 如果无法读取聚焦元素位置，使用底部默认位置。
- 如果引擎服务离线，浮层仍然可用，展示原始输入和离线状态。
- 如果插入失败，把被选择文本留在剪贴板，并展示短暂失败通知。
- 如果 rewrite 失败或超时，decode 候选项仍然保持可用。

## 第一版 Demo 范围

第一版 demo 应证明：

- 全局快捷键可以打开 Flow Bar；
- Flow Bar 可以根据聚焦元素位置在顶部和底部之间切换；
- 原始输入可以更新 decode 候选项；
- rewrite 候选项可以被请求或防抖触发；
- 选择候选项后可以把文本插回原文本框；
- `Esc` 可以取消，并且不修改原文本框。

第一版 demo 暂不包含：

- 真正的系统输入法安装；
- 在其它 app 仍保持焦点时进行底层按键拦截；
- 直接 AX 文本修改；
- 多显示器下的精细体验，先只做当前屏幕位置；
- 超出干净 Typeless-like 指示器和候选堆栈之外的视觉精修。
