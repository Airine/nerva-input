import BestInputTransport
import Foundation
import Testing
@testable import BestInputSetup

private final class FakeSystem: SetupSystem {
    var loaded = Set<String>()
    var failNextStart = false
    var invalid = false
    var engineFailure = false
    var changes = [String]()

    func verify(_ app: URL, identifier: String) throws {
        let info = try Data(contentsOf: app.appending(path: "Contents/Info.plist"))
        let plist = try PropertyListSerialization.propertyList(from: info, format: nil) as? [String: Any]
        if invalid || plist?["CFBundleIdentifier"] as? String != identifier { throw SetupFailure.unsigned }
    }
    func checkEngine(_ companion: URL) throws {
        if engineFailure { throw SetupFailure.engine }
    }
    func isLoaded(_ label: String) -> Bool { loaded.contains(label) }
    func stop(_ label: String) throws {
        changes.append("stop " + label)
        loaded.remove(label)
    }
    func start(_ plist: URL) throws {
        let label = plist.deletingPathExtension().lastPathComponent
        if failNextStart {
            failNextStart = false
            throw SetupFailure.service
        }
        changes.append("start " + label)
        loaded.insert(label)
    }
}

private func plist(_ body: [String: Any], at url: URL) throws {
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try PropertyListSerialization.data(fromPropertyList: body, format: .xml, options: 0).write(to: url)
}

private func fixture(_ body: (InstallPlan, FakeSystem) throws -> Void) throws {
    let files = FileManager.default
    let temp = files.temporaryDirectory.resolvingSymlinksInPath().appending(path: UUID().uuidString)
    defer { try? files.removeItem(at: temp) }
    let plan = InstallPlan(home: temp.appending(path: "home & 中文"), helpers: temp.appending(path: "Helpers"))
    for (app, identifier) in [(plan.ime, FlowBarPeer.ime), (plan.companion, FlowBarPeer.companion)] {
        let info = plan.helpers.appending(path: app.lastPathComponent + "/Contents/Info.plist")
        try plist(["CFBundleIdentifier": identifier], at: info)
    }
    try body(plan, FakeSystem())
}

@Test func installAndUninstallPreservePersonalFilesAndEscapePaths() throws {
    try fixture { plan, system in
        let data = plan.home.appending(path: "Library/Application Support/Nerva Input Native/rime-1/user.yaml")
        try FileManager.default.createDirectory(at: data.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("preserved".utf8).write(to: data)
        try plan.apply(install: true, using: system)
        let contents = try Data(contentsOf: plan.agent)
        let job = try #require(try PropertyListSerialization.propertyList(from: contents, format: nil) as? [String: Any])
        #expect(job["Label"] as? String == FlowBarPeer.service)
        #expect(job["MachServices"] as? [String: Bool] == [FlowBarPeer.service: true])
        #expect(job["ProgramArguments"] as? [String] == [
            plan.companion.appending(path: "Contents/MacOS/BestInputCompanion").path, "--flow-agent"
        ])
        #expect(system.isLoaded(FlowBarPeer.service))
        try plan.apply(install: false, using: system)
        try plan.apply(install: false, using: system)
        #expect(!system.isLoaded(FlowBarPeer.service))
        for item in [plan.agent, plan.ime, plan.companion] {
            #expect(!FileManager.default.fileExists(atPath: item.path))
        }
        #expect(try Data(contentsOf: data) == Data("preserved".utf8))
    }
}

@Test func bootstrapFailureRestoresPreviousVersionAndLoadedState() throws {
    try fixture { plan, system in
        try plan.apply(install: true, using: system)
        let marker = plan.ime.appending(path: "Contents/old-version")
        try Data("v1".utf8).write(to: marker)
        system.failNextStart = true
        #expect(throws: SetupFailure.service) { try plan.apply(install: true, using: system) }
        #expect(try Data(contentsOf: marker) == Data("v1".utf8))
        #expect(system.isLoaded(FlowBarPeer.service))
        #expect(try Data(contentsOf: plan.agent) == plan.agentData())
        try plan.apply(install: true, using: system)
        #expect(!FileManager.default.fileExists(atPath: marker.path))
    }
}

@Test func packageChecksRunBeforeAnyChange() throws {
    try fixture { plan, system in
        system.invalid = true
        #expect(throws: SetupFailure.unsigned) { try plan.apply(install: true, using: system) }
        system.invalid = false
        system.engineFailure = true
        #expect(throws: SetupFailure.engine) { try plan.apply(install: true, using: system) }
        #expect(system.changes.isEmpty)
        #expect(!FileManager.default.fileExists(atPath: plan.home.path))
    }
}

@Test func refuseUnknownBundlesAndSymlinksOnInstallAndRemoval() throws {
    try fixture { plan, system in
        try plist(["CFBundleIdentifier": "org.example.other"], at: plan.ime.appending(path: "Contents/Info.plist"))
        for install in [true, false] {
            #expect(throws: SetupFailure.conflict) { try plan.apply(install: install, using: system) }
        }
        try FileManager.default.removeItem(at: plan.ime)
        try FileManager.default.createSymbolicLink(at: plan.ime, withDestinationURL: plan.helpers)
        #expect(throws: SetupFailure.conflict) { try plan.apply(install: true, using: system) }
        #expect(system.changes.isEmpty)
    }
}

@Test func migrateOnlyRecognizedLegacyAgent() throws {
    try fixture { plan, system in
        let label = "com.bestinput.engine"
        system.loaded.insert(label)
        try plist(["Label": label, "ProgramArguments": ["unrelated"]], at: plan.legacy)
        #expect(throws: SetupFailure.conflict) { try plan.apply(install: true, using: system) }
        #expect(system.changes.isEmpty)
        try plist(["Label": label, "ProgramArguments": ["python", "-m", "best_input_method", "serve"]], at: plan.legacy)
        try plan.apply(install: true, using: system)
        #expect(system.loaded == [FlowBarPeer.service])
        #expect(!FileManager.default.fileExists(atPath: plan.legacy.path))
    }
}
