# Flow Bar 输入实现计划

> **给 Claude:** 必需子技能：使用 `superpowers:executing-plans`，按任务逐项实现本计划。

**目标：** 构建一个 macOS Flow Bar demo：通过全局快捷键打开，在浮层里捕捉用户输入的原始字母，展示 Best Input 候选项，并把用户选择的候选文本插回之前聚焦的文本框。

**架构：** 保留现有 Python 引擎服务作为候选后端。用 Swift/AppKit 配套应用替换目前受阻的系统输入法产品路径，由该 app 负责全局快捷键、Accessibility 焦点捕捉、浮层位置计算和基于剪贴板的插入。尽可能把纯粹的位置和 session 逻辑保持在 AppKit 之外，方便测试。

**技术栈：** Swift 5.9、AppKit、ApplicationServices Accessibility APIs、Carbon hotkey APIs 或 AppKit event monitoring、现有 Python FastAPI 引擎服务、现有 Python 测试使用 pytest、Swift 模型测试使用 XCTest。

---

### Task 1: 增加可测试的 Flow Session 模型

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/FlowModels.swift`
- 修改：`macos/BestInputCompanion/Package.swift`
- 新建：`macos/BestInputCompanion/Tests/BestInputCompanionTests/FlowModelsTests.swift`

**Step 1: 写失败测试**

为浮层位置和候选组选择创建测试：

```swift
import XCTest
@testable import BestInputCompanion

final class FlowModelsTests: XCTestCase {
    func testPlacesOverlayAtTopWhenFocusedElementIsInLowerHalf() {
        let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let focus = CGRect(x: 400, y: 650, width: 500, height: 40)

        let placement = FlowPlacement.decide(screenFrame: screen, focusedFrame: focus)

        XCTAssertEqual(placement.edge, .top)
        XCTAssertEqual(placement.expansion, .down)
    }

    func testPlacesOverlayAtBottomWhenFocusedElementIsInUpperHalf() {
        let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let focus = CGRect(x: 400, y: 200, width: 500, height: 40)

        let placement = FlowPlacement.decide(screenFrame: screen, focusedFrame: focus)

        XCTAssertEqual(placement.edge, .bottom)
        XCTAssertEqual(placement.expansion, .up)
    }

    func testDefaultsToBottomWithoutFocusedFrame() {
        let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)

        let placement = FlowPlacement.decide(screenFrame: screen, focusedFrame: nil)

        XCTAssertEqual(placement.edge, .bottom)
        XCTAssertEqual(placement.expansion, .up)
    }
}
```

**Step 2: 运行测试，确认失败**

运行：

```bash
cd macos/BestInputCompanion
swift test
```

预期：失败，因为 `FlowPlacement` 还不存在。

**Step 3: 实现最小模型代码**

创建：

```swift
import CoreGraphics

enum FlowEdge: Equatable {
    case top
    case bottom
}

enum FlowExpansion: Equatable {
    case up
    case down
}

struct FlowPlacement: Equatable {
    let edge: FlowEdge
    let expansion: FlowExpansion

    static func decide(screenFrame: CGRect, focusedFrame: CGRect?) -> FlowPlacement {
        guard let focusedFrame else {
            return FlowPlacement(edge: .bottom, expansion: .up)
        }

        let focusedMidY = focusedFrame.midY
        let screenMidY = screenFrame.midY
        if focusedMidY > screenMidY {
            return FlowPlacement(edge: .top, expansion: .down)
        }
        return FlowPlacement(edge: .bottom, expansion: .up)
    }
}
```

在 `Package.swift` 里增加测试 target：

```swift
.testTarget(
    name: "BestInputCompanionTests",
    dependencies: ["BestInputCompanion"]
)
```

**Step 4: 运行测试**

运行：

```bash
cd macos/BestInputCompanion
swift test
```

预期：通过。

**Step 5: 提交**

```bash
git add macos/BestInputCompanion/Package.swift macos/BestInputCompanion/Sources/BestInputCompanion/FlowModels.swift macos/BestInputCompanion/Tests/BestInputCompanionTests/FlowModelsTests.swift
git commit -m "feat: add flow bar placement model"
```

### Task 2: 增加 Decode 和 Rewrite 的引擎客户端

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/EngineClient.swift`
- 新建：`macos/BestInputCompanion/Tests/BestInputCompanionTests/EngineClientTests.swift`

**Step 1: 写失败的 JSON 解码测试**

```swift
import XCTest
@testable import BestInputCompanion

final class EngineClientTests: XCTestCase {
    func testDecodesCandidatesResponse() throws {
        let json = """
        {"candidates":[{"text":"中文输入 baseline","source":"local","score":12.0}],"latency_ms":3.5,"status":"ok"}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(DecodeResponse.self, from: json)

        XCTAssertEqual(response.candidates.first?.text, "中文输入 baseline")
        XCTAssertEqual(response.status, "ok")
    }

    func testDecodesRewriteResponse() throws {
        let json = """
        {"candidates":[{"text":"中文输入的效果不低于 baseline。","source":"rewrite","score":0.0}]}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(RewriteResponse.self, from: json)

        XCTAssertEqual(response.candidates.first?.source, "rewrite")
    }
}
```

**Step 2: 运行测试**

运行：

```bash
cd macos/BestInputCompanion
swift test
```

预期：失败，因为 response 类型还不存在。

**Step 3: 实现 response 类型和 async client**

```swift
import Foundation

struct EngineCandidate: Codable, Equatable, Identifiable {
    var id: String { "\(source ?? "unknown"):\(text)" }
    let text: String
    let source: String?
    let score: Double?
}

struct DecodeResponse: Codable, Equatable {
    let candidates: [EngineCandidate]
    let latencyMs: Double?
    let status: String

    enum CodingKeys: String, CodingKey {
        case candidates
        case latencyMs = "latency_ms"
        case status
    }
}

struct RewriteResponse: Codable, Equatable {
    let candidates: [EngineCandidate]
}

final class EngineClient {
    private let baseURL: URL
    private let session: URLSession

    init(baseURL: URL = URL(string: "http://127.0.0.1:8765")!, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
    }

    func decode(raw: String) async throws -> DecodeResponse {
        var request = URLRequest(url: baseURL.appendingPathComponent("decode"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["raw": raw])
        let (data, _) = try await session.data(for: request)
        return try JSONDecoder().decode(DecodeResponse.self, from: data)
    }
}
```

**Step 4: 运行测试**

运行：

```bash
cd macos/BestInputCompanion
swift test
```

预期：通过。

**Step 5: 提交**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/EngineClient.swift macos/BestInputCompanion/Tests/BestInputCompanionTests/EngineClientTests.swift
git commit -m "feat: add flow bar engine client"
```

### Task 3: 构建 Flow Bar 浮层窗口

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift`
- 修改：`macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`

**Step 1: 实现无边框 AppKit 浮层**

创建一个 `NSPanel`，具备：

- `.borderless`；
- `.statusBar` 或 `.floating` 层级；
- `collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]`；
- 透明背景；
- 紧凑的 indicator 行；
- 用于原始输入的 `NSTextField`；
- 两个垂直候选堆栈。

最小 API：

```swift
final class FlowBarWindowController: NSWindowController {
    func show(placement: FlowPlacement)
    func hide()
    func updateRawText(_ text: String)
    func updateDecodeCandidates(_ candidates: [EngineCandidate])
    func updateRewriteCandidates(_ candidates: [EngineCandidate])
}
```

**Step 2: 接入手动启动路径**

这个任务先在 app 启动时把浮层显示在底部，这样在加入全局快捷键前就能检查 UI。

**Step 3: 运行**

运行：

```bash
cd macos/BestInputCompanion
swift run
```

预期：出现一个小型底部 Flow Bar。

**Step 4: 提交**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift macos/BestInputCompanion/Sources/BestInputCompanion/main.swift
git commit -m "feat: add flow bar overlay"
```

### Task 4: 增加 Accessibility 焦点捕捉

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/AccessibilityFocus.swift`
- 修改：`macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`

**Step 1: 增加聚焦元素捕捉**

使用 `AXUIElementCreateSystemWide`、`kAXFocusedUIElementAttribute`、`kAXPositionAttribute` 和 `kAXSizeAttribute`。

暴露：

```swift
struct FocusSnapshot {
    let appPID: pid_t?
    let focusedFrame: CGRect?
}

final class AccessibilityFocusReader {
    func hasPermission() -> Bool
    func requestPermission()
    func capture() -> FocusSnapshot
}
```

**Step 2: 用焦点 frame 决定位置**

session 启动时调用 `capture()`，把 `focusedFrame` 传给 `FlowPlacement.decide`，然后显示浮层。

**Step 3: 手动检查**

运行：

```bash
cd macos/BestInputCompanion
swift run
```

预期：如果没有 Accessibility 权限，app 会请求权限或展示清晰提示。有权限后，浮层根据聚焦元素位置出现在顶部或底部。

**Step 4: 提交**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/AccessibilityFocus.swift macos/BestInputCompanion/Sources/BestInputCompanion/main.swift
git commit -m "feat: capture focused element for flow placement"
```

### Task 5: 增加全局快捷键

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/GlobalHotkey.swift`
- 修改：`macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`

**Step 1: 增加快捷键注册**

第一版使用 Carbon `RegisterEventHotKey` 注册 `Option+Space`。

暴露：

```swift
final class GlobalHotkey {
    init(keyCode: UInt32, modifiers: UInt32, handler: @escaping () -> Void)
    func register() throws
    func unregister()
}
```

**Step 2: 通过快捷键启动 flow session**

handler 捕捉焦点并显示 Flow Bar。

**Step 3: 手动检查**

运行：

```bash
cd macos/BestInputCompanion
swift run
```

预期：按下 `Option+Space` 后打开浮层。

**Step 4: 提交**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/GlobalHotkey.swift macos/BestInputCompanion/Sources/BestInputCompanion/main.swift
git commit -m "feat: open flow bar with global hotkey"
```

### Task 6: 把输入 Session 接到引擎候选项

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift`
- 修改：`macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift`

**Step 1: 增加 session 状态**

跟踪：

- 原始输入；
- 当前激活候选组：decode 或 rewrite；
- decode 候选项；
- rewrite 候选项；
- 被选择的 focus snapshot。

**Step 2: 对 decode 调用做防抖**

原始文本变化后，延迟一小段时间调用 `EngineClient.decode(raw:)`，例如 100 ms。如果原始文本已经变化，则忽略过期响应。

**Step 3: 增加 rewrite 触发**

第一版 demo 使用 `Cmd+Enter` 或一个可见按钮，对首选 decode 候选项请求 rewrite。

**Step 4: 手动检查**

先启动 Python 引擎服务，再运行 companion：

```bash
python -m best_input_method service
cd macos/BestInputCompanion
swift run
```

预期：在 Flow Bar 中输入原始字母会更新 decode 候选项。

**Step 5: 提交**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift
git commit -m "feat: show engine candidates in flow bar"
```

### Task 7: 把选择的文本插回原应用

**文件：**
- 新建：`macos/BestInputCompanion/Sources/BestInputCompanion/InsertionAdapter.swift`
- 修改：`macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift`

**Step 1: 实现剪贴板粘贴适配器**

适配器应该：

1. 保存当前 pasteboard 字符串；
2. 把选择文本写入 `NSPasteboard.general`；
3. 如果有 PID，激活原来的应用；
4. 使用 `CGEvent` 发送 `Cmd+V`；
5. 短暂延迟后恢复原来的 pasteboard 字符串。

暴露：

```swift
final class InsertionAdapter {
    func insert(_ text: String, into snapshot: FocusSnapshot) async throws
}
```

**Step 2: 绑定提交按键**

- `Enter`：插入当前激活候选组的首选候选项。
- `1` 到 `5`：插入编号候选项。
- `Esc`：隐藏浮层，不插入任何内容。

**Step 3: 手动检查**

打开 TextEdit 或 Notes，把光标放在文本框里，触发 Flow Bar，输入原始内容，选择候选项。

预期：被选择的文本粘贴到原来的光标位置。

**Step 4: 提交**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/InsertionAdapter.swift macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift
git commit -m "feat: insert flow candidate into focused app"
```

### Task 8: 增加文档和冒烟验证

**文件：**
- 修改：`README.md`
- 新建：`scripts/run-flow-companion.sh`

**Step 1: 增加用户使用说明**

记录：

- 如何启动引擎服务；
- 如何运行 companion；
- 如何授予 Accessibility 权限；
- 默认快捷键；
- 提交和取消快捷键。

**Step 2: 增加冒烟脚本**

创建一个脚本，验证 Swift build 和 Python tests：

```bash
#!/usr/bin/env bash
set -euo pipefail

python -m pytest
(cd macos/BestInputCompanion && swift test && swift build)
echo "Flow companion smoke passed."
```

**Step 3: 运行冒烟测试**

运行：

```bash
scripts/run-flow-companion.sh
```

预期：Python 测试通过，Swift 测试通过，Swift 构建成功。

**Step 4: 提交**

```bash
git add README.md scripts/run-flow-companion.sh
git commit -m "docs: add flow companion usage"
```
