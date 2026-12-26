import AppKit
import ApplicationServices
import Carbon
import CoreGraphics
import Foundation

struct FlowTapCommand: Decodable {
    let active: Bool?
    let quit: Bool?
    let pid: pid_t?
    let requestPermission: Bool?
}

struct FlowTapKeyEvent: Encodable {
    let type = "key"
    let key: String
    let code: String
    let metaKey: Bool
    let ctrlKey: Bool
    let altKey: Bool
    let shiftKey: Bool
}

struct FlowTapStatusEvent: Encodable {
    let type = "status"
    let active: Bool
    let inputMonitoringGranted: Bool
    let detail: String?
}

struct FlowTapErrorEvent: Encodable {
    let type = "error"
    let error: String
}

final class FlowTapController {
    private var eventTap: CFMachPort?
    private var targetPID: pid_t?
    private var permissionRetryTimer: Timer?
    private var hasEmittedPermissionError = false
    private let lock = NSLock()
    private let encoder = JSONEncoder()

    func run() {
        startCommandReader()
        if !installEventTapIfPossible(requestAccess: false) {
            permissionRetryTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] timer in
                guard let self else {
                    timer.invalidate()
                    return
                }

                if self.installEventTapIfPossible(requestAccess: false) {
                    timer.invalidate()
                    self.permissionRetryTimer = nil
                }
            }
        }
        CFRunLoopRun()
    }

    @discardableResult
    private func installEventTapIfPossible(requestAccess: Bool) -> Bool {
        if eventTap != nil {
            return true
        }

        let preflightGranted = CGPreflightListenEventAccess()
        if !preflightGranted && requestAccess {
            _ = CGRequestListenEventAccess()
        }

        guard CGPreflightListenEventAccess() else {
            if !hasEmittedPermissionError {
                emit(FlowTapStatusEvent(active: false, inputMonitoringGranted: false,
                                        detail: "input_monitoring_permission_required"))
                hasEmittedPermissionError = true
            }
            return false
        }
        let mask = CGEventMask(1 << CGEventType.keyDown.rawValue)
        let context = Unmanaged.passUnretained(self).toOpaque()
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .defaultTap,
            eventsOfInterest: mask,
            callback: flowTapCallback,
            userInfo: context
        ) else {
            emit(FlowTapStatusEvent(
                active: false,
                inputMonitoringGranted: false,
                detail: "input_monitoring_permission_required"
            ))
            if !hasEmittedPermissionError {
                emit(FlowTapErrorEvent(error: "input_monitoring_permission_required"))
                hasEmittedPermissionError = true
            }
            return false
        }

        hasEmittedPermissionError = false
        eventTap = tap
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        emit(FlowTapStatusEvent(
            active: false,
            inputMonitoringGranted: true,
            detail: "ready"
        ))
        return true
    }

    func handle(
        proxy: CGEventTapProxy,
        type: CGEventType,
        event: CGEvent
    ) -> Unmanaged<CGEvent>? {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let eventTap {
                CGEvent.tapEnable(tap: eventTap, enable: true)
            }
            return Unmanaged.passUnretained(event)
        }

        guard type == .keyDown, let pid = activeTarget() else {
            return Unmanaged.passUnretained(event)
        }
        guard !IsSecureEventInputEnabled(), NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
            setActive(false, pid: nil, reason: "target_changed")
            return Unmanaged.passUnretained(event)
        }
        guard let keyEvent = flowKeyEvent(from: event) else {
            return Unmanaged.passUnretained(event)
        }

        emit(keyEvent)
        return nil
    }

    private func startCommandReader() {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            while let line = readLine() {
                guard let data = line.data(using: .utf8),
                      let command = try? JSONDecoder().decode(FlowTapCommand.self, from: data)
                else {
                    continue
                }

                if command.quit == true {
                    exit(0)
                }

                if command.requestPermission == true {
                    DispatchQueue.main.async { [weak self] in
                        _ = self?.installEventTapIfPossible(requestAccess: true)
                    }
                }
                if let active = command.active {
                    self?.setActive(active, pid: command.pid)
                }
            }
            // EOF means the parent exited. Never leave an orphaned active tap.
            exit(0)
        }
    }

    private func setActive(_ active: Bool, pid: pid_t?, reason: String? = nil) {
        let enabled = active && (pid ?? 0) > 0 && CGPreflightListenEventAccess()
        lock.lock()
        targetPID = enabled ? pid : nil
        lock.unlock()
        emit(FlowTapStatusEvent(
            active: enabled,
            inputMonitoringGranted: CGPreflightListenEventAccess(),
            detail: reason ?? (enabled ? "active" : "inactive")
        ))
    }

    private func activeTarget() -> pid_t? {
        lock.lock()
        defer { lock.unlock() }
        return targetPID
    }

    private func flowKeyEvent(from event: CGEvent) -> FlowTapKeyEvent? {
        let keyCode = Int(event.getIntegerValueField(.keyboardEventKeycode))
        let flags = event.flags
        let shiftKey = flags.contains(.maskShift)
        let metaKey = flags.contains(.maskCommand)
        let ctrlKey = flags.contains(.maskControl)
        let altKey = flags.contains(.maskAlternate)

        // Leave application shortcuts and the global overlay toggle to macOS.
        guard !altKey, !(metaKey || ctrlKey) || keyCode == 36 else { return nil }
        guard let mapped = mapKeyCode(keyCode, shifted: shiftKey) else {
            return nil
        }

        let isTextKey = mapped.key.count == 1 && mapped.code != "Enter" && mapped.code != "Tab"
            && mapped.code != "Backspace" && mapped.code != "Escape"
            && !mapped.code.hasPrefix("Arrow")

        return FlowTapKeyEvent(
            key: mapped.key,
            code: mapped.code,
            metaKey: isTextKey ? false : metaKey,
            ctrlKey: isTextKey ? false : ctrlKey,
            altKey: isTextKey ? false : altKey,
            shiftKey: shiftKey
        )
    }

    private func mapKeyCode(_ keyCode: Int, shifted: Bool) -> (key: String, code: String)? {
        let letters: [Int: (String, String)] = [
            0: ("a", "KeyA"), 1: ("s", "KeyS"), 2: ("d", "KeyD"), 3: ("f", "KeyF"),
            4: ("h", "KeyH"), 5: ("g", "KeyG"), 6: ("z", "KeyZ"), 7: ("x", "KeyX"),
            8: ("c", "KeyC"), 9: ("v", "KeyV"), 11: ("b", "KeyB"), 12: ("q", "KeyQ"),
            13: ("w", "KeyW"), 14: ("e", "KeyE"), 15: ("r", "KeyR"), 16: ("y", "KeyY"),
            17: ("t", "KeyT"), 31: ("o", "KeyO"), 32: ("u", "KeyU"), 34: ("i", "KeyI"),
            35: ("p", "KeyP"), 37: ("l", "KeyL"), 38: ("j", "KeyJ"), 40: ("k", "KeyK"),
            45: ("n", "KeyN"), 46: ("m", "KeyM")
        ]
        if let letter = letters[keyCode] {
            return (shifted ? letter.0.uppercased() : letter.0, letter.1)
        }

        let digits: [Int: (String, String, String)] = [
            18: ("1", "!", "Digit1"), 19: ("2", "@", "Digit2"), 20: ("3", "#", "Digit3"),
            21: ("4", "$", "Digit4"), 23: ("5", "%", "Digit5"), 22: ("6", "^", "Digit6"),
            26: ("7", "&", "Digit7"), 28: ("8", "*", "Digit8"), 25: ("9", "(", "Digit9"),
            29: ("0", ")", "Digit0")
        ]
        if let digit = digits[keyCode] {
            return (shifted ? digit.1 : digit.0, digit.2)
        }

        let punctuation: [Int: (String, String, String)] = [
            24: ("=", "+", "Equal"), 27: ("-", "_", "Minus"), 30: ("]", "}", "BracketRight"),
            33: ("[", "{", "BracketLeft"), 39: ("'", "\"", "Quote"), 41: (";", ":", "Semicolon"),
            42: ("\\", "|", "Backslash"), 43: (",", "<", "Comma"), 44: ("/", "?", "Slash"),
            47: (".", ">", "Period"), 50: ("`", "~", "Backquote")
        ]
        if let symbol = punctuation[keyCode] {
            return (shifted ? symbol.1 : symbol.0, symbol.2)
        }

        switch keyCode {
        case 36:
            return ("Enter", "Enter")
        case 48:
            return ("Tab", "Tab")
        case 49:
            return (" ", "Space")
        case 51:
            return ("Backspace", "Backspace")
        case 53:
            return ("Escape", "Escape")
        case 123:
            return ("ArrowLeft", "ArrowLeft")
        case 124:
            return ("ArrowRight", "ArrowRight")
        case 125:
            return ("ArrowDown", "ArrowDown")
        case 126:
            return ("ArrowUp", "ArrowUp")
        default:
            return nil
        }
    }

    private func emit<T: Encodable>(_ value: T) {
        guard let data = try? encoder.encode(value) else {
            return
        }
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
}

private let flowTapCallback: CGEventTapCallBack = { proxy, type, event, userInfo in
    guard let userInfo else {
        return Unmanaged.passUnretained(event)
    }

    let controller = Unmanaged<FlowTapController>.fromOpaque(userInfo).takeUnretainedValue()
    return controller.handle(proxy: proxy, type: type, event: event)
}

@main
struct BestInputFlowTap {
    static func main() {
        FlowTapController().run()
    }
}
