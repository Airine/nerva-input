import BestInputTransport
import Carbon
import Foundation

struct SystemSetup: SetupSystem {
    private var domain: String { "gui/\(getuid())" }

    private func run(_ path: String, _ arguments: [String]) -> Bool {
        let command = Process()
        command.executableURL = URL(filePath: path)
        command.arguments = arguments
        command.standardInput = FileHandle.nullDevice
        command.standardOutput = FileHandle.nullDevice
        command.standardError = FileHandle.nullDevice
        do { try command.run() } catch { return false }
        command.waitUntilExit()
        return command.terminationStatus == 0
    }

    func verify(_ app: URL, identifier: String) throws {
        guard let peer = FlowBarPeer.signedRequirement(for: identifier),
              run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "-R=" + peer, app.path])
        else { throw SetupFailure.unsigned }
    }

    func checkEngine(_ companion: URL) throws {
        let executable = companion.appending(path: "Contents/MacOS/BestInputCompanion")
        guard run(executable.path, ["--check-engine"]) else { throw SetupFailure.engine }
    }

    func isLoaded(_ label: String) -> Bool {
        run("/bin/launchctl", ["print", "\(domain)/\(label)"])
    }

    func stop(_ label: String) throws {
        guard run("/bin/launchctl", ["bootout", "\(domain)/\(label)"]) else { throw SetupFailure.service }
    }

    func start(_ plist: URL) throws {
        guard run("/bin/launchctl", ["bootstrap", domain, plist.path]) else { throw SetupFailure.service }
    }
}

@MainActor
enum InputSource {
    private static let identifiers = [FlowBarPeer.ime, FlowBarPeer.ime + ".BestInput"]

    private static func find(_ identifier: String) -> TISInputSource? {
        let filter = [kTISPropertyInputSourceID as String: identifier] as CFDictionary
        return (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first
    }

    static func checkInactive() throws {
        guard let current = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue(),
              let raw = TISGetInputSourceProperty(current, kTISPropertyInputSourceID) else {
            throw SetupFailure.active
        }
        let identifier = Unmanaged<CFString>.fromOpaque(raw).takeUnretainedValue() as String
        guard !identifiers.contains(identifier) else { throw SetupFailure.active }
    }

    static func register(_ app: URL) -> Bool {
        guard TISRegisterInputSource(app as CFURL) == noErr else { return false }
        var ready = true
        for identifier in identifiers {
            guard let source = find(identifier) else { ready = false; continue }
            if TISEnableInputSource(source) != noErr { ready = false }
        }
        return ready
    }

    static func disable() -> Bool {
        var disabled = true
        for identifier in identifiers.reversed() {
            if let source = find(identifier), TISDisableInputSource(source) != noErr { disabled = false }
        }
        return disabled
    }
}
