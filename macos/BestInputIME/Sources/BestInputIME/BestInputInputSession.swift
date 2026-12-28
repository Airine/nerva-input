#if SWIFT_PACKAGE
import BestInputTransport
#endif
import Foundation

enum BestInputKeyCode {
    static let `return` = 36
    static let tab = 48
    static let escape = 53
    static let delete = 51
    static let space = 49
}

/// Pure decision layer that sits at the IMK key boundary. It decides whether a key event
/// should drive the composition at all, so that application shortcuts and navigation keys
/// are never swallowed into the buffer while Best Input is the active source.
enum BestInputKeyGate {
    // A pinyin apostrophe can separate syllables and must stay in the buffer.
    static func isCommitPunctuation(_ text: String?) -> Bool {
        guard let text, text.count == 1, let character = text.first else { return false }
        return ",.?!;:，。？！；：、…".contains(character)
    }

    static func needsCurrentCandidates(_ text: String?, keyCode: Int) -> Bool {
        keyCode == BestInputKeyCode.return || keyCode == BestInputKeyCode.tab
            || isCommitPunctuation(text) || candidateIndex(text) != nil
    }

    static func candidateIndex(_ text: String?) -> Int? {
        guard let text, text.count == 1, let digit = Int(text), (1...9).contains(digit) else {
            return nil
        }
        return digit
    }

    /// Control keys we own even though their character payload is non-printable.
    static let handledKeyCodes: Set<Int> = [
        BestInputKeyCode.return,
        BestInputKeyCode.tab,
        BestInputKeyCode.escape,
        BestInputKeyCode.delete,
        BestInputKeyCode.space,
    ]

    static func feedsComposition(characters: String?, keyCode: Int, hasShortcutModifier: Bool) -> Bool {
        // Command/Control combinations are application shortcuts, never composition input.
        if hasShortcutModifier {
            return false
        }

        if handledKeyCodes.contains(keyCode) {
            return true
        }

        return isTextInput(characters)
    }

    /// True only for characters a user would expect to type into the buffer. Excludes ASCII
    /// control codes and the 0xF700–0xF8FF private-use range AppKit uses for function/arrow keys.
    static func isTextInput(_ string: String?) -> Bool {
        guard let string, !string.isEmpty else {
            return false
        }

        return string.unicodeScalars.allSatisfy { scalar in
            scalar.value >= 0x20 && !(0xF700...0xF8FF).contains(scalar.value)
        }
    }
}

enum BestInputSessionAction: Equatable {
    case passThrough
    case updateMarkedText(String, FlowBarSnapshot)
    case commit(String)
    case clearMarkedText
}

struct BestInputInputSession {
    private let decode: (String) -> [EngineCandidate]
    private(set) var composition = BestInputComposition()
    private(set) var generation: UInt64 = 0
    private var beforeRewrite: BestInputComposition?

    var current: BestInputSessionAction {
        .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
    }

    mutating func beginRewrite() -> BestInputSessionAction {
        guard !composition.isEmpty else { return .passThrough }
        generation &+= 1
        if let beforeRewrite { composition = beforeRewrite }
        beforeRewrite = composition
        composition.rewriteState = .loading
        return current
    }

    mutating func enhanced(_ candidates: [EngineCandidate], status: String, for raw: String,
                           generation expected: UInt64, rewrite: Bool) -> BestInputSessionAction {
        guard generation == expected, !raw.isEmpty, raw == composition.rawInput else { return .passThrough }
        if rewrite {
            guard composition.rewriteState == .loading else { return .passThrough }
            switch status {
            case "ok" where !candidates.isEmpty:
                composition.replaceCandidates(Array(candidates.prefix(2)))
                composition.rewriteState = .ready
            case "timeout": composition.rewriteState = .timeout
            case "loading": composition.rewriteState = .warming
            case "rejected": composition.rewriteState = .rejected
            default: composition.rewriteState = .unavailable
            }
        } else {
            guard composition.rewriteState == nil, status == "ok", !candidates.isEmpty else { return .passThrough }
            composition.replaceCandidates(candidates)
        }
        return current
    }

    mutating func reset() {
        generation &+= 1
        composition = BestInputComposition()
        beforeRewrite = nil
    }

    init(decode: @escaping (String) -> [EngineCandidate]) {
        self.decode = decode
    }

    // A shortcut may start Rewrite before the very first Rime reply.
    // Only wait for the baseline, never for model generation.
    mutating func resolvePending(_ pending: PendingDecode) -> Bool {
        guard composition.rewriteState == nil || composition.rewriteState == .loading else { return false }
        let ready = pending.candidates(waitingUpTo: 0.12)
        guard !ready.isEmpty else { return false }
        _ = updateCandidates(ready, for: composition.rawInput, ai: pending.ai)
        return true
    }

    mutating func updateCandidates(_ candidates: [EngineCandidate], for raw: String, ai: String? = nil) -> BestInputSessionAction {
        guard !raw.isEmpty, raw == composition.rawInput, !candidates.isEmpty else { return .passThrough }
        guard composition.rewriteState == nil || composition.rewriteState == .loading else { return .passThrough }
        composition.replaceCandidates(candidates)
        composition.protectedTerms = candidates.first?.spans?.filter(\.protected).map(\.raw) ?? []
        composition.ai = ai
        if beforeRewrite != nil {
            beforeRewrite = composition
            beforeRewrite?.rewriteState = nil
        }
        return .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
    }

    mutating func handleText(_ string: String?, keyCode: Int) -> BestInputSessionAction {
        if let beforeRewrite, keyCode == BestInputKeyCode.escape || keyCode == BestInputKeyCode.tab {
            generation &+= 1
            composition = beforeRewrite
            self.beforeRewrite = nil
            return current
        }
        let previous = composition.rawInput
        let action = processKey(string, keyCode: keyCode)
        if composition.rawInput != previous {
            generation &+= 1
            beforeRewrite = nil
            composition.rewriteState = nil
            composition.protectedTerms = []
            composition.ai = nil
            if !composition.isEmpty { return current }
        }
        return action
    }

    private mutating func processKey(_ string: String?, keyCode: Int) -> BestInputSessionAction {
        if keyCode == BestInputKeyCode.return {
            guard !composition.isEmpty else {
                return .passThrough
            }

            let text = composition.defaultCommitText
            composition.clear()
            return .commit(text)
        }

        if keyCode == BestInputKeyCode.escape {
            guard !composition.isEmpty else {
                return .passThrough
            }

            composition.clear()
            return .clearMarkedText
        }

        if keyCode == BestInputKeyCode.tab {
            guard !composition.isEmpty else {
                return .passThrough
            }

            generation &+= 1
            composition.selectNextCandidate()
            return .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
        }

        if keyCode == BestInputKeyCode.delete {
            guard !composition.isEmpty else {
                return .passThrough
            }

            let nextRawInput = String(composition.rawInput.dropLast())
            composition.deleteBackward(candidates: decode(nextRawInput))
            guard !composition.isEmpty else {
                return .clearMarkedText
            }

            return .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
        }

        if keyCode == BestInputKeyCode.space && !composition.isEmpty {
            let nextRawInput = composition.rawInput + " "
            composition.append(" ", candidates: decode(nextRawInput))
            return .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
        }

        guard let string, !string.isEmpty else {
            return .passThrough
        }

        if BestInputKeyGate.isCommitPunctuation(string) {
            guard !composition.isEmpty else { return .passThrough }
            // Settle the selection and insert the literal mark in one IMK edit.
            let text = composition.defaultCommitText + string
            composition.clear()
            return .commit(text)
        }

        if let digit = BestInputKeyGate.candidateIndex(string) {
            guard !composition.isEmpty else {
                return .passThrough
            }

            guard let candidate = composition.candidate(atUserVisibleIndex: digit) else {
                // Returning false would let the client replace marked text behind our back.
                // Keeping rawInput unchanged also keeps the outstanding decode alive.
                return .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
            }

            composition.clear()
            return .commit(candidate.text)
        }

        if composition.isEmpty && string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return .passThrough
        }

        let nextRawInput = composition.rawInput + string
        composition.append(string, candidates: decode(nextRawInput))
        return .updateMarkedText(composition.markedText, composition.flowBarSnapshot)
    }
}
