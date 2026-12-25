import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

struct BridgeFrame: Codable, Equatable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }

    init(_ rect: CGRect) {
        x = rect.origin.x
        y = rect.origin.y
        width = rect.size.width
        height = rect.size.height
    }

    var rect: CGRect {
        CGRect(x: x, y: y, width: width, height: height)
    }
}

struct BridgeCaptureResponse: Codable, Equatable {
    let ok: Bool
    let pid: pid_t?
    let focusedFrame: BridgeFrame?
    let error: String?
}

struct BridgeCommitRequest: Codable, Equatable {
    let pid: pid_t?
    let text: String
    let restoreClipboard: Bool
    let focusedFrame: BridgeFrame?

    enum CodingKeys: String, CodingKey {
        case pid
        case text
        case restoreClipboard
        case focusedFrame
    }

    init(
        pid: pid_t?,
        text: String,
        restoreClipboard: Bool = false,
        focusedFrame: BridgeFrame? = nil
    ) {
        self.pid = pid
        self.text = text
        self.restoreClipboard = restoreClipboard
        self.focusedFrame = focusedFrame
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        pid = try container.decodeIfPresent(pid_t.self, forKey: .pid)
        text = try container.decode(String.self, forKey: .text)
        restoreClipboard = try container.decodeIfPresent(Bool.self, forKey: .restoreClipboard) ?? false
        focusedFrame = try container.decodeIfPresent(BridgeFrame.self, forKey: .focusedFrame)
    }
}

struct BridgeCommandResponse: Codable, Equatable {
    let ok: Bool
    let error: String?
    let method: String?
    let detail: String?

    init(ok: Bool, error: String?, method: String? = nil, detail: String? = nil) {
        self.ok = ok
        self.error = error
        self.method = method
        self.detail = detail
    }
}

struct BridgeInsertResult: Equatable {
    let method: String
    let detail: String
}

struct AccessibilityInsertResult: Equatable {
    let ok: Bool
    let detail: String
    let didRequestMutation: Bool
}

enum BridgeError: LocalizedError {
    case unknownCommand
    case invalidInput
    case emptyText
    case accessibilityPermissionRequired
    case failedToCreateKeyDownEvent
    case failedToCreateKeyUpEvent
    case failedToWritePasteboardString

    var errorDescription: String? {
        switch self {
        case .unknownCommand:
            return "unknown_command"
        case .invalidInput:
            return "invalid_input"
        case .emptyText:
            return "empty_text"
        case .accessibilityPermissionRequired:
            return "accessibility_permission_required"
        case .failedToCreateKeyDownEvent:
            return "failed_to_create_key_down_event"
        case .failedToCreateKeyUpEvent:
            return "failed_to_create_key_up_event"
        case .failedToWritePasteboardString:
            return "failed_to_write_pasteboard_string"
        }
    }
}

struct BridgeCLI {
    let arguments: [String]
    let input: Data

    func run() async throws -> Data {
        guard let command = arguments.first else {
            throw BridgeError.unknownCommand
        }

        switch command {
        case "capture":
            return try encode(BridgeFocusReader().capture())
        case "commit":
            let request = try JSONDecoder().decode(BridgeCommitRequest.self, from: input)
            let result = try await BridgeInserter().insert(request)
            return try encode(BridgeCommandResponse(ok: true, error: nil, method: result.method, detail: result.detail))
        default:
            throw BridgeError.unknownCommand
        }
    }

    private func encode<T: Encodable>(_ value: T) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(value)
    }
}

final class BridgeFocusReader {
    func capture() -> BridgeCaptureResponse {
        let frontmostPID = NSWorkspace.shared.frontmostApplication?.processIdentifier

        guard AXIsProcessTrusted() else {
            return BridgeCaptureResponse(
                ok: frontmostPID != nil,
                pid: frontmostPID,
                focusedFrame: nil,
                error: "accessibility_permission_required"
            )
        }

        let focusedTarget = readFocusedTarget()
        return BridgeCaptureResponse(
            ok: frontmostPID != nil,
            pid: focusedTarget.pid ?? frontmostPID,
            focusedFrame: focusedTarget.frame.map(BridgeFrame.init),
            error: frontmostPID == nil ? "frontmost_app_unavailable" : nil
        )
    }

    private func readFocusedTarget() -> (pid: pid_t?, frame: CGRect?) {
        let systemWideElement = AXUIElementCreateSystemWide()
        var focusedValue: CFTypeRef?
        let focusResult = AXUIElementCopyAttributeValue(
            systemWideElement,
            kAXFocusedUIElementAttribute as CFString,
            &focusedValue
        )

        guard
            focusResult == .success,
            let focusedValue,
            CFGetTypeID(focusedValue) == AXUIElementGetTypeID()
        else {
            return (nil, nil)
        }

        let element = focusedValue as! AXUIElement
        var pid: pid_t = 0
        let pidResult = AXUIElementGetPid(element, &pid)
        guard
            let position = copyCGPointAttribute(kAXPositionAttribute, from: element),
            let size = copyCGSizeAttribute(kAXSizeAttribute, from: element)
        else {
            return (pidResult == .success ? pid : nil, nil)
        }

        return (
            pidResult == .success ? pid : nil,
            CGRect(origin: position, size: size)
        )
    }

    private func copyCGPointAttribute(_ attribute: String, from element: AXUIElement) -> CGPoint? {
        guard let axValue = copyAXValueAttribute(attribute, from: element) else {
            return nil
        }

        var point = CGPoint.zero
        guard AXValueGetValue(axValue, .cgPoint, &point) else {
            return nil
        }

        return point
    }

    private func copyCGSizeAttribute(_ attribute: String, from element: AXUIElement) -> CGSize? {
        guard let axValue = copyAXValueAttribute(attribute, from: element) else {
            return nil
        }

        var size = CGSize.zero
        guard AXValueGetValue(axValue, .cgSize, &size) else {
            return nil
        }

        return size
    }

    private func copyAXValueAttribute(_ attribute: String, from element: AXUIElement) -> AXValue? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard
            result == .success,
            let value,
            CFGetTypeID(value) == AXValueGetTypeID()
        else {
            return nil
        }

        return (value as! AXValue)
    }
}

final class BridgeInserter {
    private let pasteboard: NSPasteboard
    private let activationDelayNanoseconds: UInt64
    private let pasteboardPropagationDelayNanoseconds: UInt64
    private let accessibilityVerificationDelayNanoseconds: UInt64
    private let restoreDelayNanoseconds: UInt64

    init(
        pasteboard: NSPasteboard = .general,
        activationDelayNanoseconds: UInt64 = 150_000_000,
        pasteboardPropagationDelayNanoseconds: UInt64 = 80_000_000,
        accessibilityVerificationDelayNanoseconds: UInt64 = 120_000_000,
        restoreDelayNanoseconds: UInt64 = 250_000_000
    ) {
        self.pasteboard = pasteboard
        self.activationDelayNanoseconds = activationDelayNanoseconds
        self.pasteboardPropagationDelayNanoseconds = pasteboardPropagationDelayNanoseconds
        self.accessibilityVerificationDelayNanoseconds = accessibilityVerificationDelayNanoseconds
        self.restoreDelayNanoseconds = restoreDelayNanoseconds
    }

    func insert(_ request: BridgeCommitRequest) async throws -> BridgeInsertResult {
        guard !request.text.isEmpty else {
            throw BridgeError.emptyText
        }

        guard AXIsProcessTrusted() else {
            throw BridgeError.accessibilityPermissionRequired
        }

        let previousItems = BridgePasteboardSnapshot.capture(from: pasteboard)
        var focusedElement: AXUIElement?
        var accessibilityDetail: String?

        if let pid = request.pid {
            NSRunningApplication(processIdentifier: pid)?.activate(
                options: [.activateAllWindows, .activateIgnoringOtherApps]
            )
            try? await Task.sleep(nanoseconds: activationDelayNanoseconds)
            focusedElement = focusCapturedElement(pid: pid, frame: request.focusedFrame?.rect)
                ?? currentFocusedElement(pid: pid)
            if let focusedElement {
                let accessibilityResult = insertTextWithAccessibility(request.text, into: focusedElement)
                accessibilityDetail = accessibilityResult.detail
                if accessibilityResult.ok {
                    return BridgeInsertResult(method: "accessibility", detail: accessibilityResult.detail)
                }
                if accessibilityResult.didRequestMutation {
                    try? await Task.sleep(nanoseconds: accessibilityVerificationDelayNanoseconds)
                    if valueContainsText(request.text, in: focusedElement) {
                        return BridgeInsertResult(method: "accessibility", detail: accessibilityResult.detail)
                    }
                    return BridgeInsertResult(method: "accessibility_unverified", detail: accessibilityResult.detail)
                }
            }
        }

        if let focusedElement {
            refocusElement(focusedElement)
            try? await Task.sleep(nanoseconds: 60_000_000)
        }

        pasteboard.clearContents()
        guard pasteboard.setString(request.text, forType: .string) else {
            previousItems.restore(to: pasteboard)
            throw BridgeError.failedToWritePasteboardString
        }

        try? await Task.sleep(nanoseconds: pasteboardPropagationDelayNanoseconds)

        do {
            try sendPasteShortcut()
        } catch {
            previousItems.restore(to: pasteboard)
            throw error
        }

        if request.restoreClipboard {
            try? await Task.sleep(nanoseconds: restoreDelayNanoseconds)
            previousItems.restore(to: pasteboard)
        }

        return BridgeInsertResult(
            method: "paste_shortcut",
            detail: accessibilityDetail ?? (focusedElement == nil ? "no_focused_element" : "accessibility_insert_failed")
        )
    }

    private func currentFocusedElement(pid: pid_t) -> AXUIElement? {
        let appElement = AXUIElementCreateApplication(pid)
        var focusedValue: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(
            appElement,
            kAXFocusedUIElementAttribute as CFString,
            &focusedValue
        )

        guard
            result == .success,
            let focusedValue,
            CFGetTypeID(focusedValue) == AXUIElementGetTypeID()
        else {
            return nil
        }

        return (focusedValue as! AXUIElement)
    }

    private func refocusElement(_ element: AXUIElement) {
        AXUIElementSetAttributeValue(
            element,
            kAXFocusedAttribute as CFString,
            kCFBooleanTrue
        )
    }

    private func focusCapturedElement(pid: pid_t, frame: CGRect?) -> AXUIElement? {
        guard let frame, frame.width > 0, frame.height > 0 else {
            return nil
        }

        let appElement = AXUIElementCreateApplication(pid)
        var elementValue: AXUIElement?
        let center = CGPoint(x: frame.midX, y: frame.midY)
        let lookupResult = AXUIElementCopyElementAtPosition(
            appElement,
            Float(center.x),
            Float(center.y),
            &elementValue
        )
        guard lookupResult == .success, let element = elementValue else {
            return nil
        }

        AXUIElementSetAttributeValue(
            element,
            kAXFocusedAttribute as CFString,
            kCFBooleanTrue
        )
        AXUIElementSetAttributeValue(
            appElement,
            kAXFocusedUIElementAttribute as CFString,
            element
        )
        return element
    }

    private func insertTextWithAccessibility(_ text: String, into element: AXUIElement) -> AccessibilityInsertResult {
        if let rangeResult = replaceSelectedRangeText(text, in: element) {
            return rangeResult
        }

        guard let previousValue = copyStringAttribute(kAXValueAttribute, from: element) else {
            return AccessibilityInsertResult(
                ok: false,
                detail: "accessibility_insert_unverified",
                didRequestMutation: false
            )
        }

        let selectedTextSet = setSelectedText(text, in: element)
        if selectedTextSet,
           valueReflectsInsertion(text, previousValue: previousValue, in: element) {
            return AccessibilityInsertResult(ok: true, detail: "selected_text", didRequestMutation: true)
        }

        if selectedTextSet {
            return AccessibilityInsertResult(
                ok: false,
                detail: "accessibility_insert_unverified",
                didRequestMutation: true
            )
        }

        return AccessibilityInsertResult(
            ok: false,
            detail: "accessibility_insert_unverified",
            didRequestMutation: false
        )
    }

    private func setSelectedText(_ text: String, in element: AXUIElement) -> Bool {
        AXUIElementSetAttributeValue(
            element,
            kAXSelectedTextAttribute as CFString,
            text as CFString
        ) == .success
    }

    private func replaceSelectedRangeText(_ text: String, in element: AXUIElement) -> AccessibilityInsertResult? {
        guard
            let currentValue = copyStringAttribute(kAXValueAttribute, from: element),
            let selectedRange = copySelectedTextRange(from: element)
        else {
            return nil
        }

        let currentNSString = currentValue as NSString
        let nsRange = NSRange(location: selectedRange.location, length: selectedRange.length)
        guard nsRange.location >= 0, nsRange.length >= 0, NSMaxRange(nsRange) <= currentNSString.length else {
            return nil
        }

        let updated = currentNSString.replacingCharacters(in: nsRange, with: text)
        guard AXUIElementSetAttributeValue(
            element,
            kAXValueAttribute as CFString,
            updated as CFString
        ) == .success else {
            return AccessibilityInsertResult(
                ok: false,
                detail: "accessibility_insert_failed",
                didRequestMutation: false
            )
        }

        var insertionRange = CFRange(
            location: nsRange.location + (text as NSString).length,
            length: 0
        )
        if let axRange = AXValueCreate(.cfRange, &insertionRange) {
            AXUIElementSetAttributeValue(
                element,
                kAXSelectedTextRangeAttribute as CFString,
                axRange
            )
        }
        return AccessibilityInsertResult(
            ok: valueReflectsExpectedValue(updated, in: element),
            detail: "value_range",
            didRequestMutation: true
        )
    }

    private func valueReflectsInsertion(
        _ text: String,
        previousValue: String,
        in element: AXUIElement
    ) -> Bool {
        guard let currentValue = copyStringAttribute(kAXValueAttribute, from: element) else {
            return false
        }

        return currentValue != previousValue && currentValue.contains(text)
    }

    private func valueReflectsExpectedValue(_ expectedValue: String, in element: AXUIElement) -> Bool {
        copyStringAttribute(kAXValueAttribute, from: element) == expectedValue
    }

    private func valueContainsText(_ text: String, in element: AXUIElement) -> Bool {
        copyStringAttribute(kAXValueAttribute, from: element)?.contains(text) == true
    }

    private func copyStringAttribute(_ attribute: String, from element: AXUIElement) -> String? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard result == .success, let value else {
            return nil
        }
        return value as? String
    }

    private func copySelectedTextRange(from element: AXUIElement) -> CFRange? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(
            element,
            kAXSelectedTextRangeAttribute as CFString,
            &value
        )
        guard
            result == .success,
            let value,
            CFGetTypeID(value) == AXValueGetTypeID()
        else {
            return nil
        }

        var range = CFRange(location: 0, length: 0)
        guard AXValueGetValue(value as! AXValue, .cfRange, &range) else {
            return nil
        }
        return range
    }

    private func sendPasteShortcut() throws {
        let source = CGEventSource(stateID: .combinedSessionState)
        guard let keyDown = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(9), keyDown: true) else {
            throw BridgeError.failedToCreateKeyDownEvent
        }
        guard let keyUp = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(9), keyDown: false) else {
            throw BridgeError.failedToCreateKeyUpEvent
        }

        keyDown.flags = .maskCommand
        keyUp.flags = .maskCommand
        keyDown.post(tap: .cghidEventTap)
        keyUp.post(tap: .cghidEventTap)
    }
}

private struct BridgePasteboardSnapshot {
    private let items: [[NSPasteboard.PasteboardType: Data]]

    static func capture(from pasteboard: NSPasteboard) -> BridgePasteboardSnapshot {
        let items = (pasteboard.pasteboardItems ?? []).map { item in
            item.types.reduce(into: [NSPasteboard.PasteboardType: Data]()) { payload, type in
                payload[type] = item.data(forType: type)
            }
        }
        return BridgePasteboardSnapshot(items: items)
    }

    func restore(to pasteboard: NSPasteboard) {
        pasteboard.clearContents()
        let pasteboardItems = items.map { payload in
            let item = NSPasteboardItem()
            for (type, data) in payload {
                item.setData(data, forType: type)
            }
            return item
        }

        if !pasteboardItems.isEmpty {
            pasteboard.writeObjects(pasteboardItems)
        }
    }
}

@main
struct BestInputBridge {
    static func main() async {
        do {
            let data = try await BridgeCLI(
                arguments: Array(CommandLine.arguments.dropFirst()),
                input: FileHandle.standardInput.readDataToEndOfFile()
            ).run()
            FileHandle.standardOutput.write(data)
            FileHandle.standardOutput.write(Data("\n".utf8))
        } catch {
            let payload = BridgeCommandResponse(
                ok: false,
                error: (error as? LocalizedError)?.errorDescription ?? String(describing: error)
            )
            let data = (try? JSONEncoder().encode(payload)) ?? Data(#"{"ok":false,"error":"unknown_error"}"#.utf8)
            FileHandle.standardOutput.write(data)
            FileHandle.standardOutput.write(Data("\n".utf8))
            exit(1)
        }
    }
}
