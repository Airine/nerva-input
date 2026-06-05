# Flow Bar Input Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a macOS Flow Bar demo that opens with a global shortcut, captures typed raw letters in an overlay, shows Best Input candidates, and inserts the chosen candidate back into the previously focused text field.

**Architecture:** Keep the existing Python engine service as the candidate backend. Replace the blocked system IME product path with a Swift/AppKit companion app that owns global hotkey handling, Accessibility focus capture, overlay placement, and clipboard-based insertion. Keep pure placement/session logic testable outside AppKit where possible.

**Tech Stack:** Swift 5.9, AppKit, ApplicationServices Accessibility APIs, Carbon hotkey APIs or AppKit event monitoring, existing Python FastAPI engine service, pytest for existing Python tests, XCTest for Swift model tests.

---

### Task 1: Add Testable Flow Session Models

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/FlowModels.swift`
- Modify: `macos/BestInputCompanion/Package.swift`
- Create: `macos/BestInputCompanion/Tests/BestInputCompanionTests/FlowModelsTests.swift`

**Step 1: Write failing tests**

Create tests for overlay placement and candidate group selection:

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

**Step 2: Run tests to verify they fail**

Run:

```bash
cd macos/BestInputCompanion
swift test
```

Expected: FAIL because `FlowPlacement` does not exist.

**Step 3: Implement minimal model code**

Create:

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

Update `Package.swift` with a test target:

```swift
.testTarget(
    name: "BestInputCompanionTests",
    dependencies: ["BestInputCompanion"]
)
```

**Step 4: Run tests**

Run:

```bash
cd macos/BestInputCompanion
swift test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add macos/BestInputCompanion/Package.swift macos/BestInputCompanion/Sources/BestInputCompanion/FlowModels.swift macos/BestInputCompanion/Tests/BestInputCompanionTests/FlowModelsTests.swift
git commit -m "feat: add flow bar placement model"
```

### Task 2: Add Engine Client For Decode And Rewrite

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/EngineClient.swift`
- Create: `macos/BestInputCompanion/Tests/BestInputCompanionTests/EngineClientTests.swift`

**Step 1: Write failing JSON decoding tests**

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

**Step 2: Run tests**

Run:

```bash
cd macos/BestInputCompanion
swift test
```

Expected: FAIL because response types do not exist.

**Step 3: Implement response types and async client**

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

**Step 4: Run tests**

Run:

```bash
cd macos/BestInputCompanion
swift test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/EngineClient.swift macos/BestInputCompanion/Tests/BestInputCompanionTests/EngineClientTests.swift
git commit -m "feat: add flow bar engine client"
```

### Task 3: Build The Flow Bar Overlay Window

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift`
- Modify: `macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`

**Step 1: Implement a borderless AppKit overlay**

Create an `NSPanel` with:

- `.borderless`;
- `.statusBar` or `.floating` level;
- `collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]`;
- transparent background;
- a compact indicator row;
- an `NSTextField` for raw input;
- two vertical candidate stacks.

Minimum API:

```swift
final class FlowBarWindowController: NSWindowController {
    func show(placement: FlowPlacement)
    func hide()
    func updateRawText(_ text: String)
    func updateDecodeCandidates(_ candidates: [EngineCandidate])
    func updateRewriteCandidates(_ candidates: [EngineCandidate])
}
```

**Step 2: Wire a manual launch path**

For this task, show the overlay at bottom on app launch so the UI can be inspected before global hotkey is added.

**Step 3: Run**

Run:

```bash
cd macos/BestInputCompanion
swift run
```

Expected: a small bottom Flow Bar appears.

**Step 4: Commit**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift macos/BestInputCompanion/Sources/BestInputCompanion/main.swift
git commit -m "feat: add flow bar overlay"
```

### Task 4: Add Accessibility Focus Capture

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/AccessibilityFocus.swift`
- Modify: `macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`

**Step 1: Add focused element capture**

Use `AXUIElementCreateSystemWide`, `kAXFocusedUIElementAttribute`, `kAXPositionAttribute`, and `kAXSizeAttribute`.

Expose:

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

**Step 2: Use focus frame for placement**

On session start, call `capture()`, pass `focusedFrame` into `FlowPlacement.decide`, then show the overlay.

**Step 3: Run manual check**

Run:

```bash
cd macos/BestInputCompanion
swift run
```

Expected: without Accessibility permission, the app asks for permission or shows a clear message. With permission, the overlay appears top or bottom based on focused element bounds.

**Step 4: Commit**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/AccessibilityFocus.swift macos/BestInputCompanion/Sources/BestInputCompanion/main.swift
git commit -m "feat: capture focused element for flow placement"
```

### Task 5: Add Global Hotkey

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/GlobalHotkey.swift`
- Modify: `macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`

**Step 1: Add hotkey registration**

Use Carbon `RegisterEventHotKey` for `Option+Space` in the first version.

Expose:

```swift
final class GlobalHotkey {
    init(keyCode: UInt32, modifiers: UInt32, handler: @escaping () -> Void)
    func register() throws
    func unregister()
}
```

**Step 2: Start flow session from hotkey**

The handler captures focus and shows the Flow Bar.

**Step 3: Run manual check**

Run:

```bash
cd macos/BestInputCompanion
swift run
```

Expected: pressing `Option+Space` opens the overlay.

**Step 4: Commit**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/GlobalHotkey.swift macos/BestInputCompanion/Sources/BestInputCompanion/main.swift
git commit -m "feat: open flow bar with global hotkey"
```

### Task 6: Wire Input Session To Engine Candidates

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift`
- Modify: `macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift`

**Step 1: Add session state**

Track:

- raw input;
- active group: decode or rewrite;
- decode candidates;
- rewrite candidates;
- selected focus snapshot.

**Step 2: Debounce decode calls**

On raw text change, call `EngineClient.decode(raw:)` after a short debounce, such as 100 ms. Ignore stale responses if raw text changed.

**Step 3: Add rewrite trigger**

For first demo, use `Cmd+Enter` or a visible button to request rewrite for the top decode candidate.

**Step 4: Manual check**

Start the Python engine service, then run the companion:

```bash
python -m best_input_method service
cd macos/BestInputCompanion
swift run
```

Expected: typing raw letters into Flow Bar updates decode candidates.

**Step 5: Commit**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift macos/BestInputCompanion/Sources/BestInputCompanion/FlowBarWindowController.swift
git commit -m "feat: show engine candidates in flow bar"
```

### Task 7: Insert Selected Text Back Into Original App

**Files:**
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/InsertionAdapter.swift`
- Modify: `macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift`

**Step 1: Implement clipboard paste adapter**

The adapter should:

1. save current pasteboard string;
2. set selected text on `NSPasteboard.general`;
3. activate the original app by PID if available;
4. send `Cmd+V` using `CGEvent`;
5. restore previous pasteboard string after a short delay.

Expose:

```swift
final class InsertionAdapter {
    func insert(_ text: String, into snapshot: FocusSnapshot) async throws
}
```

**Step 2: Bind submit keys**

- `Enter`: insert top active candidate.
- `1` to `5`: insert numbered candidate.
- `Esc`: hide overlay without insertion.

**Step 3: Manual check**

Open TextEdit or Notes, place the cursor in a text field, trigger Flow Bar, type raw input, choose a candidate.

Expected: chosen text is pasted into the original cursor location.

**Step 4: Commit**

```bash
git add macos/BestInputCompanion/Sources/BestInputCompanion/InsertionAdapter.swift macos/BestInputCompanion/Sources/BestInputCompanion/FlowInputSession.swift
git commit -m "feat: insert flow candidate into focused app"
```

### Task 8: Add Docs And Smoke Verification

**Files:**
- Modify: `README.md`
- Create: `scripts/run-flow-companion.sh`

**Step 1: Add user-facing instructions**

Document:

- how to start the engine service;
- how to run the companion;
- how to grant Accessibility permission;
- default hotkey;
- submit/cancel shortcuts.

**Step 2: Add smoke script**

Create a script that verifies Swift build and Python tests:

```bash
#!/usr/bin/env bash
set -euo pipefail

python -m pytest
(cd macos/BestInputCompanion && swift test && swift build)
echo "Flow companion smoke passed."
```

**Step 3: Run smoke**

Run:

```bash
scripts/run-flow-companion.sh
```

Expected: Python tests pass, Swift tests pass, Swift build succeeds.

**Step 4: Commit**

```bash
git add README.md scripts/run-flow-companion.sh
git commit -m "docs: add flow companion usage"
```
