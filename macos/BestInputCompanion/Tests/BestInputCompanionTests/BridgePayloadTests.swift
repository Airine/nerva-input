import AppKit
import XCTest
@testable import BestInputBridge

final class BridgePayloadTests: XCTestCase {
    func testTemporaryPasteItemCarriesBothPrivacyHintsWithoutTouchingTheSystemClipboard() throws {
        let item = try CommitProtection.temporaryItem("测试 example")
        XCTAssertEqual(item.string(forType: .string), "测试 example")
        XCTAssertNotNil(item.data(forType: .init("org.nspasteboard.TransientType")))
        XCTAssertNotNil(item.data(forType: .init("org.nspasteboard.ConcealedType")))
    }

    func testCommitRequestDecodesPIDAndText() throws {
        let data = Data("""
        {"pid":42,"text":"你好 baseline"}
        """.utf8)

        let request = try JSONDecoder().decode(BridgeCommitRequest.self, from: data)

        XCTAssertEqual(request.pid, 42)
        XCTAssertEqual(request.text, "你好 baseline")
        XCTAssertTrue(request.restoreClipboard)
    }

    func testCommitRequestDecodesClipboardRestoreFlag() throws {
        let data = Data("""
        {"pid":42,"text":"你好 baseline","restoreClipboard":true}
        """.utf8)

        let request = try JSONDecoder().decode(BridgeCommitRequest.self, from: data)

        XCTAssertTrue(request.restoreClipboard)
    }

    func testCommitRequestDecodesFocusedFrame() throws {
        let data = Data("""
        {"pid":42,"text":"你好 baseline","focusedFrame":{"x":10,"y":20,"width":300,"height":44}}
        """.utf8)

        let request = try JSONDecoder().decode(BridgeCommitRequest.self, from: data)

        XCTAssertEqual(request.focusedFrame, BridgeFrame(x: 10, y: 20, width: 300, height: 44))
    }

    func testCaptureResponseEncodesPIDAndFocusedFrame() throws {
        let response = BridgeCaptureResponse(
            ok: true,
            pid: 42,
            focusedFrame: BridgeFrame(x: 10, y: 20, width: 300, height: 44),
            error: nil
        )

        let data = try JSONEncoder().encode(response)
        let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let frame = object?["focusedFrame"] as? [String: Any]

        XCTAssertEqual(object?["ok"] as? Bool, true)
        XCTAssertEqual(object?["pid"] as? Int, 42)
        XCTAssertEqual(frame?["x"] as? Double, 10)
        XCTAssertEqual(frame?["y"] as? Double, 20)
        XCTAssertEqual(frame?["width"] as? Double, 300)
        XCTAssertEqual(frame?["height"] as? Double, 44)
    }

    func testCommandResponseEncodesInsertMethod() throws {
        let response = BridgeCommandResponse(
            ok: true,
            error: nil,
            method: "paste_shortcut",
            detail: "no_focused_element"
        )

        let data = try JSONEncoder().encode(response)
        let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]

        XCTAssertEqual(object?["ok"] as? Bool, true)
        XCTAssertEqual(object?["method"] as? String, "paste_shortcut")
        XCTAssertEqual(object?["detail"] as? String, "no_focused_element")
    }

    func testCommitOnlyAcceptsTheOriginalNonSecureTarget() {
        XCTAssertFalse(CommitProtection.validTarget(expected: nil, current: 42, secure: false))
        XCTAssertFalse(CommitProtection.validTarget(expected: 42, current: nil, secure: false))
        XCTAssertFalse(CommitProtection.validTarget(expected: 42, current: 43, secure: false))
        XCTAssertFalse(CommitProtection.validTarget(expected: 42, current: 42, secure: true))
        XCTAssertTrue(CommitProtection.validTarget(expected: 42, current: 42, secure: false))
    }

    func testClipboardRestorationRespectsConcurrentUserCopy() {
        XCTAssertTrue(CommitProtection.mayRestore(ownChange: 21, latestChange: 21))
        XCTAssertFalse(CommitProtection.mayRestore(ownChange: 21, latestChange: 22))
    }
}
