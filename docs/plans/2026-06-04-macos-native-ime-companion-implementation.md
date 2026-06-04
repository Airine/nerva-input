# macOS Native IME + Companion Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the first installable macOS input method product slice: an InputMethodKit IME shell calls the local BestInput engine service, shows/accepts candidates, and has a minimal companion/status path.

**Architecture:** Keep the IME process thin. The macOS InputMethodKit layer owns key events, marked text, candidate acceptance, and commit; a local Python engine service owns decode/rerank/rewrite and talks to Rime/LLM providers. The companion app starts as a minimal status/config surface that uses the same engine API.

**Tech Stack:** Python 3.12, stdlib HTTP server, pytest, Swift, AppKit, InputMethodKit, SwiftPM, shell scripts for development bundle/install.

---

## Ground Rules

- Use TDD for every Python behavior change.
- For Swift code, compile after each task with `swift build` or the provided build script.
- Commit after every task.
- Do not send per-keystroke text to a cloud LLM in the IME path.
- Keep Composition Mode and Rewrite Mode separate.
- Boundary spaces remain the v1 composition protocol.

## Reference Documents

- `docs/plans/2026-06-04-macos-native-ime-companion-design.md`
- `docs/plans/2026-06-03-best-input-method-technical-design.md`
- `README.md`

## Task 1: Engine Service Models

**Files:**

- Create: `src/best_input_method/service/__init__.py`
- Create: `src/best_input_method/service/models.py`
- Test: `tests/service/test_models.py`

**Step 1: Write the failing test**

Create `tests/service/test_models.py`:

```python
from best_input_method.service.models import DecodeRequest, DecodeResponse


def test_decode_request_defaults():
    request = DecodeRequest(raw="wozaixie code review")

    assert request.raw == "wozaixie code review"
    assert request.context.before == ""
    assert request.options.max_candidates == 9
    assert request.options.mode == "composition"


def test_decode_response_round_trips_candidate_payload():
    response = DecodeResponse(
        candidates=[
            {
                "text": "我在写 code review",
                "source": "local",
                "score": 23.0,
                "spans": [
                    {"raw": "wozaixie", "kind": "pinyin", "protected": False},
                    {"raw": "code review", "kind": "english", "protected": True},
                ],
            }
        ],
        latency_ms=12.0,
        status="ok",
    )

    payload = response.model_dump(mode="json")

    assert payload["status"] == "ok"
    assert payload["candidates"][0]["text"] == "我在写 code review"
```

**Step 2: Run test to verify it fails**

Run:

```bash
python -m pytest tests/service/test_models.py -v
```

Expected: FAIL because `best_input_method.service.models` does not exist.

**Step 3: Write minimal implementation**

Create `src/best_input_method/service/__init__.py`:

```python
from best_input_method.service.models import (
    DecodeContext,
    DecodeOptions,
    DecodeRequest,
    DecodeResponse,
)

__all__ = [
    "DecodeContext",
    "DecodeOptions",
    "DecodeRequest",
    "DecodeResponse",
]
```

Create `src/best_input_method/service/models.py`:

```python
from typing import Literal

from pydantic import BaseModel, Field


class DecodeContext(BaseModel):
    before: str = ""
    app_bundle_id: str | None = None


class DecodeOptions(BaseModel):
    max_candidates: int = 9
    mode: Literal["composition"] = "composition"


class DecodeRequest(BaseModel):
    raw: str
    context: DecodeContext = Field(default_factory=DecodeContext)
    options: DecodeOptions = Field(default_factory=DecodeOptions)


class DecodeResponse(BaseModel):
    candidates: list[dict]
    latency_ms: float
    status: str = "ok"
```

**Step 4: Run test to verify it passes**

Run:

```bash
python -m pytest tests/service/test_models.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/service tests/service/test_models.py
git commit -m "feat: add engine service models"
```

## Task 2: HTTP Health and Decode Service

**Files:**

- Create: `src/best_input_method/service/server.py`
- Test: `tests/service/test_server.py`

**Step 1: Write the failing test**

Create `tests/service/test_server.py`:

```python
import json

from best_input_method.baseline import MockBaselineAdapter
from best_input_method.lexicon import EnglishLexicon
from best_input_method.service.server import EngineService


def test_health_returns_ok():
    service = EngineService.for_test()

    status, payload = service.handle("GET", "/health", b"")

    assert status == 200
    assert payload["status"] == "ok"
    assert payload["baseline"] == "mock"


def test_decode_uses_composition_engine():
    service = EngineService.for_test(
        baseline=MockBaselineAdapter(),
        lexicon=EnglishLexicon.default(),
    )
    body = json.dumps({"raw": "wozaixie code review"}).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 200
    assert payload["status"] == "ok"
    assert payload["candidates"][0]["text"] == "我在写 code review"
```

**Step 2: Run test to verify it fails**

Run:

```bash
python -m pytest tests/service/test_server.py -v
```

Expected: FAIL because `best_input_method.service.server` does not exist.

**Step 3: Write minimal implementation**

Create `src/best_input_method/service/server.py`:

```python
import json
from time import perf_counter

from best_input_method.baseline import BaselineAdapter, MockBaselineAdapter
from best_input_method.engine import CompositionEngine
from best_input_method.lexicon import EnglishLexicon
from best_input_method.service.models import DecodeRequest, DecodeResponse


class EngineService:
    def __init__(
        self,
        baseline: BaselineAdapter,
        lexicon: EnglishLexicon,
        baseline_name: str = "mock",
    ) -> None:
        self.baseline_name = baseline_name
        self.engine = CompositionEngine(baseline, lexicon)

    @classmethod
    def for_test(
        cls,
        baseline: BaselineAdapter | None = None,
        lexicon: EnglishLexicon | None = None,
    ) -> "EngineService":
        return cls(
            baseline=baseline or MockBaselineAdapter(),
            lexicon=lexicon or EnglishLexicon.default(),
            baseline_name="mock",
        )

    def handle(self, method: str, path: str, body: bytes) -> tuple[int, dict]:
        if method == "GET" and path == "/health":
            return 200, {"status": "ok", "baseline": self.baseline_name}

        if method == "POST" and path == "/decode":
            start = perf_counter()
            request = DecodeRequest.model_validate_json(body)
            candidates = self.engine.decode(request.raw)
            response = DecodeResponse(
                candidates=[
                    candidate.model_dump(mode="json")
                    for candidate in candidates[: request.options.max_candidates]
                ],
                latency_ms=(perf_counter() - start) * 1000,
                status="ok",
            )
            return 200, response.model_dump(mode="json")

        return 404, {"status": "not_found"}


def encode_json(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")
```

**Step 4: Run test to verify it passes**

Run:

```bash
python -m pytest tests/service/test_server.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/service/server.py tests/service/test_server.py
git commit -m "feat: add engine decode service"
```

## Task 3: Runnable Service CLI

**Files:**

- Modify: `src/best_input_method/__main__.py`
- Modify: `src/best_input_method/service/server.py`
- Test: `tests/test_main.py`

**Step 1: Write the failing test**

Add to `tests/test_main.py`:

```python
def test_serve_command_prints_startup_message(capsys):
    from best_input_method.__main__ import main

    exit_code = main(["serve", "--dry-run"])

    output = capsys.readouterr().out
    assert exit_code == 0
    assert "BestInput engine service" in output
    assert "127.0.0.1" in output
```

**Step 2: Run test to verify it fails**

Run:

```bash
python -m pytest tests/test_main.py::test_serve_command_prints_startup_message -v
```

Expected: FAIL because `serve` is not implemented.

**Step 3: Write minimal implementation**

In `src/best_input_method/service/server.py`, add a stdlib HTTP runner:

```python
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def run_http_service(host: str = "127.0.0.1", port: int = 8765) -> None:
    service = EngineService.for_test()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            status, payload = service.handle("GET", self.path, b"")
            self._send(status, payload)

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length)
            status, payload = service.handle("POST", self.path, body)
            self._send(status, payload)

        def _send(self, status: int, payload: dict) -> None:
            body = encode_json(payload)
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            return

    ThreadingHTTPServer((host, port), Handler).serve_forever()
```

In `src/best_input_method/__main__.py`, add argument handling:

```python
if command == "serve":
    host = "127.0.0.1"
    port = 8765
    print(f"BestInput engine service listening on {host}:{port}")
    if "--dry-run" in argv:
        return 0
    from best_input_method.service.server import run_http_service

    run_http_service(host=host, port=port)
    return 0
```

Adapt the snippet to the existing `main()` structure.

**Step 4: Run test to verify it passes**

Run:

```bash
python -m pytest tests/test_main.py::test_serve_command_prints_startup_message -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/__main__.py src/best_input_method/service/server.py tests/test_main.py
git commit -m "feat: add engine service cli"
```

## Task 4: Service HTTP Smoke Test

**Files:**

- Test: `tests/service/test_http_smoke.py`

**Step 1: Write the failing test**

Create `tests/service/test_http_smoke.py`:

```python
import json
import threading
from http.client import HTTPConnection

from best_input_method.service.server import make_http_server


def test_http_decode_endpoint():
    server = make_http_server(host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address

    conn = HTTPConnection(host, port)
    conn.request(
        "POST",
        "/decode",
        body=json.dumps({"raw": "wozaixie code review"}).encode(),
        headers={"Content-Type": "application/json"},
    )
    response = conn.getresponse()
    payload = json.loads(response.read())

    server.shutdown()
    thread.join(timeout=2)

    assert response.status == 200
    assert payload["candidates"][0]["text"] == "我在写 code review"
```

**Step 2: Run test to verify it fails**

Run:

```bash
python -m pytest tests/service/test_http_smoke.py -v
```

Expected: FAIL because `make_http_server` does not exist.

**Step 3: Refactor HTTP runner**

Extract server construction:

```python
def make_http_server(host: str = "127.0.0.1", port: int = 8765) -> ThreadingHTTPServer:
    service = EngineService.for_test()

    class Handler(BaseHTTPRequestHandler):
        ...

    return ThreadingHTTPServer((host, port), Handler)


def run_http_service(host: str = "127.0.0.1", port: int = 8765) -> None:
    make_http_server(host=host, port=port).serve_forever()
```

**Step 4: Run test to verify it passes**

Run:

```bash
python -m pytest tests/service/test_http_smoke.py -v
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/best_input_method/service/server.py tests/service/test_http_smoke.py
git commit -m "test: add engine service http smoke test"
```

## Task 5: macOS IME SwiftPM Skeleton

**Files:**

- Create: `macos/BestInputIME/Package.swift`
- Create: `macos/BestInputIME/Sources/BestInputIME/main.swift`
- Create: `macos/BestInputIME/Sources/BestInputIME/BestInputController.swift`
- Create: `macos/BestInputIME/Sources/BestInputIME/Info.plist`

**Step 1: Create SwiftPM package**

Create `macos/BestInputIME/Package.swift`:

```swift
// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BestInputIME",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "BestInputIME", targets: ["BestInputIME"])
    ],
    targets: [
        .executableTarget(
            name: "BestInputIME",
            path: "Sources/BestInputIME"
        )
    ]
)
```

**Step 2: Add minimal main**

Create `main.swift`:

```swift
import AppKit
import InputMethodKit

let connectionName = "BestInput_1_Connection"
let bundleIdentifier = Bundle.main.bundleIdentifier ?? "com.bestinput.ime"

_ = IMKServer(name: connectionName, bundleIdentifier: bundleIdentifier)
NSApplication.shared.run()
```

**Step 3: Add controller class**

Create `BestInputController.swift`:

```swift
import AppKit
import InputMethodKit

@objc(BestInputController)
final class BestInputController: IMKInputController {
    private var buffer = ""

    override func inputText(_ string: String!, key keyCode: Int, modifiers flags: Int, client sender: Any!) -> Bool {
        guard let string, !string.isEmpty else {
            return false
        }
        buffer.append(string)
        if let client = sender as? IMKTextInput {
            client.setMarkedText(buffer, selectionRange: NSRange(location: buffer.count, length: 0), replacementRange: NSRange(location: NSNotFound, length: NSNotFound))
        }
        return true
    }

    override func commitComposition(_ sender: Any!) {
        guard !buffer.isEmpty else { return }
        if let client = sender as? IMKTextInput {
            client.insertText(buffer, replacementRange: NSRange(location: NSNotFound, length: NSNotFound))
        }
        buffer = ""
    }
}
```

**Step 4: Add Info.plist**

Create `Info.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>com.bestinput.ime</string>
  <key>CFBundleName</key>
  <string>Best Input</string>
  <key>CFBundleExecutable</key>
  <string>BestInputIME</string>
  <key>InputMethodConnectionName</key>
  <string>BestInput_1_Connection</string>
  <key>InputMethodServerControllerClass</key>
  <string>BestInputController</string>
</dict>
</plist>
```

**Step 5: Build**

Run:

```bash
cd macos/BestInputIME
swift build
```

Expected: build succeeds.

**Step 6: Commit**

```bash
git add macos/BestInputIME
git commit -m "feat: add macos ime swift skeleton"
```

## Task 6: Development Bundle and Install Scripts

**Files:**

- Create: `scripts/build-macos-ime.sh`
- Create: `scripts/install-macos-ime.sh`
- Modify: `README.md`

**Step 1: Add build script**

Create `scripts/build-macos-ime.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IME_DIR="$ROOT/macos/BestInputIME"
BUILD_DIR="$ROOT/.build/macos-ime"
APP_DIR="$BUILD_DIR/BestInput.app"

cd "$IME_DIR"
swift build -c debug

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS"
mkdir -p "$APP_DIR/Contents/Resources"

cp "$IME_DIR/.build/debug/BestInputIME" "$APP_DIR/Contents/MacOS/BestInputIME"
cp "$IME_DIR/Sources/BestInputIME/Info.plist" "$APP_DIR/Contents/Info.plist"

echo "$APP_DIR"
```

**Step 2: Add install script**

Create `scripts/install-macos-ime.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$("$ROOT/scripts/build-macos-ime.sh")"
DEST="$HOME/Library/Input Methods/BestInput.app"

mkdir -p "$HOME/Library/Input Methods"
rm -rf "$DEST"
cp -R "$APP_DIR" "$DEST"

echo "Installed BestInput.app to $DEST"
echo "Open System Settings > Keyboard > Text Input and add Best Input."
```

**Step 3: Make scripts executable**

Run:

```bash
chmod +x scripts/build-macos-ime.sh scripts/install-macos-ime.sh
```

**Step 4: Build bundle**

Run:

```bash
scripts/build-macos-ime.sh
```

Expected: prints `.build/macos-ime/BestInput.app`.

**Step 5: Update README**

Add a `macOS IME Development` section with:

```markdown
## macOS IME Development

```bash
scripts/build-macos-ime.sh
scripts/install-macos-ime.sh
```

After installing, open System Settings > Keyboard > Text Input and add Best Input.
```

**Step 6: Commit**

```bash
git add scripts/build-macos-ime.sh scripts/install-macos-ime.sh README.md
git commit -m "chore: add macos ime dev install scripts"
```

## Task 7: Swift Engine Client

**Files:**

- Create: `macos/BestInputIME/Sources/BestInputIME/EngineClient.swift`

**Step 1: Add client model and sync decode**

Create `EngineClient.swift`:

```swift
import Foundation

struct EngineCandidate: Decodable {
    let text: String
    let source: String?
    let score: Double?
}

struct DecodeResponse: Decodable {
    let candidates: [EngineCandidate]
    let latencyMs: Double?
    let status: String

    enum CodingKeys: String, CodingKey {
        case candidates
        case latencyMs = "latency_ms"
        case status
    }
}

final class EngineClient {
    private let endpoint: URL
    private let timeout: TimeInterval

    init(endpoint: URL = URL(string: "http://127.0.0.1:8765")!, timeout: TimeInterval = 0.05) {
        self.endpoint = endpoint
        self.timeout = timeout
    }

    func decode(raw: String) -> [EngineCandidate] {
        guard let payload = try? JSONSerialization.data(withJSONObject: ["raw": raw]) else {
            return []
        }
        var request = URLRequest(url: endpoint.appendingPathComponent("decode"))
        request.httpMethod = "POST"
        request.httpBody = payload
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = timeout

        let semaphore = DispatchSemaphore(value: 0)
        var result: [EngineCandidate] = []
        URLSession.shared.dataTask(with: request) { data, _, _ in
            defer { semaphore.signal() }
            guard let data else { return }
            if let response = try? JSONDecoder().decode(DecodeResponse.self, from: data) {
                result = response.candidates
            }
        }.resume()
        _ = semaphore.wait(timeout: .now() + timeout)
        return result
    }
}
```

**Step 2: Build**

Run:

```bash
cd macos/BestInputIME
swift build
```

Expected: build succeeds.

**Step 3: Commit**

```bash
git add macos/BestInputIME/Sources/BestInputIME/EngineClient.swift
git commit -m "feat: add ime engine client"
```

## Task 8: Wire IME Decode to Marked Text

**Files:**

- Modify: `macos/BestInputIME/Sources/BestInputIME/BestInputController.swift`

**Step 1: Update controller state**

Modify `BestInputController.swift`:

```swift
private let engineClient = EngineClient()
private var candidates: [EngineCandidate] = []
```

**Step 2: Decode after text input**

Inside `inputText`, after appending to `buffer`:

```swift
candidates = engineClient.decode(raw: buffer)
let display = candidates.first?.text ?? buffer
if let client = sender as? IMKTextInput {
    client.setMarkedText(display, selectionRange: NSRange(location: display.count, length: 0), replacementRange: NSRange(location: NSNotFound, length: NSNotFound))
}
```

**Step 3: Commit top candidate**

In `commitComposition`, use:

```swift
let text = candidates.first?.text ?? buffer
```

then insert `text`.

**Step 4: Build**

Run:

```bash
scripts/build-macos-ime.sh
```

Expected: build succeeds.

**Step 5: Commit**

```bash
git add macos/BestInputIME/Sources/BestInputIME/BestInputController.swift
git commit -m "feat: decode ime composition through engine service"
```

## Task 9: Basic Special Key Handling

**Files:**

- Modify: `macos/BestInputIME/Sources/BestInputIME/BestInputController.swift`

**Step 1: Add key constants**

Add:

```swift
private enum KeyCode {
    static let `return` = 36
    static let escape = 53
    static let delete = 51
    static let space = 49
}
```

**Step 2: Handle Enter/Escape/Backspace**

At the start of `inputText`:

```swift
if keyCode == KeyCode.return {
    commitComposition(sender)
    return true
}

if keyCode == KeyCode.escape {
    buffer = ""
    candidates = []
    if let client = sender as? IMKTextInput {
        client.setMarkedText("", selectionRange: NSRange(location: 0, length: 0), replacementRange: NSRange(location: NSNotFound, length: NSNotFound))
    }
    return true
}

if keyCode == KeyCode.delete {
    guard !buffer.isEmpty else { return false }
    buffer.removeLast()
    candidates = engineClient.decode(raw: buffer)
    let display = candidates.first?.text ?? buffer
    if let client = sender as? IMKTextInput {
        client.setMarkedText(display, selectionRange: NSRange(location: display.count, length: 0), replacementRange: NSRange(location: NSNotFound, length: NSNotFound))
    }
    return true
}
```

**Step 3: Build**

Run:

```bash
scripts/build-macos-ime.sh
```

Expected: build succeeds.

**Step 4: Commit**

```bash
git add macos/BestInputIME/Sources/BestInputIME/BestInputController.swift
git commit -m "feat: handle basic ime editing keys"
```

## Task 10: Candidate Selection by Number

**Files:**

- Modify: `macos/BestInputIME/Sources/BestInputIME/BestInputController.swift`

**Step 1: Add digit selection helper**

Add:

```swift
private func candidateIndex(for string: String) -> Int? {
    guard string.count == 1, let digit = Int(string), digit >= 1, digit <= 9 else {
        return nil
    }
    let index = digit - 1
    return index < candidates.count ? index : nil
}
```

**Step 2: Use helper in inputText**

Before appending text:

```swift
if let index = candidateIndex(for: string) {
    let text = candidates[index].text
    if let client = sender as? IMKTextInput {
        client.insertText(text, replacementRange: NSRange(location: NSNotFound, length: NSNotFound))
    }
    buffer = ""
    candidates = []
    return true
}
```

**Step 3: Build**

Run:

```bash
scripts/build-macos-ime.sh
```

Expected: build succeeds.

**Step 4: Commit**

```bash
git add macos/BestInputIME/Sources/BestInputIME/BestInputController.swift
git commit -m "feat: select ime candidates by number"
```

## Task 11: Minimal Companion Status CLI

**Files:**

- Create: `macos/BestInputCompanion/Package.swift`
- Create: `macos/BestInputCompanion/Sources/BestInputCompanion/main.swift`
- Modify: `README.md`

**Step 1: Create companion SwiftPM package**

Create `macos/BestInputCompanion/Package.swift`:

```swift
// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BestInputCompanion",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "BestInputCompanion", targets: ["BestInputCompanion"])
    ],
    targets: [
        .executableTarget(
            name: "BestInputCompanion",
            path: "Sources/BestInputCompanion"
        )
    ]
)
```

**Step 2: Create minimal status command**

Create `main.swift`:

```swift
import Foundation

let url = URL(string: "http://127.0.0.1:8765/health")!
let semaphore = DispatchSemaphore(value: 0)

URLSession.shared.dataTask(with: url) { data, _, error in
    defer { semaphore.signal() }
    if let error {
        print("BestInput engine offline: \(error.localizedDescription)")
        return
    }
    if let data, let text = String(data: data, encoding: .utf8) {
        print(text)
    }
}.resume()

_ = semaphore.wait(timeout: .now() + 2)
```

**Step 3: Build**

Run:

```bash
cd macos/BestInputCompanion
swift build
```

Expected: build succeeds.

**Step 4: Update README**

Add:

```markdown
## macOS Companion Development

```bash
cd macos/BestInputCompanion
swift build
.build/debug/BestInputCompanion
```
```

**Step 5: Commit**

```bash
git add macos/BestInputCompanion README.md
git commit -m "feat: add companion status shell"
```

## Task 12: End-to-End Developer Smoke

**Files:**

- Create: `scripts/smoke-macos-product.sh`
- Modify: `README.md`

**Step 1: Add smoke script**

Create `scripts/smoke-macos-product.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

python -m pytest -v
python -m best_input_method eval fixtures/composition_cases.jsonl
"$ROOT/scripts/build-macos-ime.sh"
(
  cd "$ROOT/macos/BestInputCompanion"
  swift build
)

echo "macOS product smoke passed."
```

**Step 2: Make executable**

Run:

```bash
chmod +x scripts/smoke-macos-product.sh
```

**Step 3: Run smoke**

Run:

```bash
scripts/smoke-macos-product.sh
```

Expected:

- Python tests pass.
- eval fixture reports 100%.
- IME Swift build succeeds.
- Companion Swift build succeeds.

**Step 4: Update README**

Add:

```markdown
## Product Smoke

```bash
scripts/smoke-macos-product.sh
```
```

**Step 5: Commit**

```bash
git add scripts/smoke-macos-product.sh README.md
git commit -m "chore: add macos product smoke script"
```

## Manual QA Checklist

After Task 12:

1. Start service:

```bash
python -m best_input_method serve
```

2. Install IME:

```bash
scripts/install-macos-ime.sh
```

3. Open System Settings > Keyboard > Text Input and add Best Input.

4. Open TextEdit.

5. Switch input source to Best Input.

6. Type:

```text
wozaixie code review
```

7. Press Enter.

Expected committed text:

```text
我在写 code review
```

8. Type:

```text
diyibanyouxianchangshi rime ruguo rime jieruchengbenyingxiang tui sudu
```

Expected top candidate includes:

```text
第一版优先尝试 rime 如果 rime 接入成本影响 tui 速度
```

## Definition of Done

- `python -m pytest -v` passes.
- `python -m best_input_method eval fixtures/composition_cases.jsonl` reports 100%.
- `scripts/build-macos-ime.sh` succeeds.
- `swift build` succeeds for companion.
- `scripts/smoke-macos-product.sh` succeeds.
- IME can be installed under `~/Library/Input Methods`.
- TextEdit manual QA can commit at least `我在写 code review`.
