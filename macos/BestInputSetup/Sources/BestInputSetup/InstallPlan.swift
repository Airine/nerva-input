import BestInputTransport
import Foundation

enum SetupFailure: String, LocalizedError {
    case unsigned = "应用签名不匹配。请从可信来源重新获取安装镜像。"
    case conflict = "目标路径已有其他程序、链接或配置。为保护现有文件，安装已停止。"
    case active = "请先切换到其他输入法，再更新或卸载 Best Input。"
    case root = "请以当前登录用户运行安装器，无需 sudo。"
    case service = "无法管理后台项目。请在系统设置的登录项中检查权限，然后重试。"
    case engine = "内置引擎自检失败。请重新获取安装镜像。"
    case recovery = "文件恢复未完成。请保留目标目录中的 .nerva-backup-* 备份并联系维护者。"
    var errorDescription: String? { rawValue }
}

protocol SetupSystem {
    func verify(_ app: URL, identifier: String) throws
    func checkEngine(_ companion: URL) throws
    func isLoaded(_ label: String) -> Bool
    func stop(_ label: String) throws
    func start(_ plist: URL) throws
}

struct InstallPlan {
    let home: URL
    let helpers: URL
    var ime: URL { home.appending(path: "Library/Input Methods/BestInputIME.app") }
    var companion: URL { home.appending(path: "Applications/BestInputCompanion.app") }
    var agent: URL { home.appending(path: "Library/LaunchAgents/\(FlowBarPeer.service).plist") }
    var legacy: URL { home.appending(path: "Library/LaunchAgents/com.bestinput.engine.plist") }

    private var apps: [(URL, String)] {
        [(ime, FlowBarPeer.ime), (companion, FlowBarPeer.companion)]
    }

    private var arguments: [String] {
        [companion.appending(path: "Contents/MacOS/BestInputCompanion").path, "--flow-agent"]
    }

    func agentData() throws -> Data {
        let plist: [String: Any] = [
            "Label": FlowBarPeer.service,
            "MachServices": [FlowBarPeer.service: true],
            "ProgramArguments": arguments,
            "RunAtLoad": true,
            "ProcessType": "Interactive"
        ]
        return try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
    }

    func checkPackage(using system: SetupSystem) throws {
        for (app, identifier) in apps {
            try system.verify(helpers.appending(path: app.lastPathComponent), identifier: identifier)
        }
        try system.checkEngine(helpers.appending(path: companion.lastPathComponent))
        _ = try agentData()
    }

    private func plist(_ url: URL) throws -> [String: Any] {
        guard let data = try? Data(contentsOf: url),
              let info = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
        else { throw SetupFailure.conflict }
        return info
    }

    private func ownedTargets() throws -> [(URL, String)] {
        let files = FileManager.default
        for path in [ime, companion, agent, legacy] {
            guard path.resolvingSymlinksInPath().standardizedFileURL == path.standardizedFileURL,
                  (try? files.destinationOfSymbolicLink(atPath: path.path)) == nil else {
                throw SetupFailure.conflict
            }
        }
        for (app, identifier) in apps where files.fileExists(atPath: app.path) {
            let info = try plist(app.appending(path: "Contents/Info.plist"))
            guard info["CFBundleIdentifier"] as? String == identifier else { throw SetupFailure.conflict }
        }
        var agents = [(URL, String)]()
        if files.fileExists(atPath: agent.path) {
            let item = try plist(agent)
            guard item["Label"] as? String == FlowBarPeer.service,
                  item["ProgramArguments"] as? [String] == arguments else { throw SetupFailure.conflict }
            agents.append((agent, FlowBarPeer.service))
        }
        if files.fileExists(atPath: legacy.path) {
            let item = try plist(legacy)
            guard item["Label"] as? String == "com.bestinput.engine",
                  let old = item["ProgramArguments"] as? [String],
                  old.dropFirst().elementsEqual(["-m", "best_input_method", "serve"]) else {
                throw SetupFailure.conflict
            }
            agents.append((legacy, "com.bestinput.engine"))
        }
        return agents
    }

    /// Stage in sibling directories and validate signatures before stopping any previous agent.
    /// Backups stay on the same volume and are only removed after bootstrap succeeds.
    func apply(install: Bool, using system: SetupSystem) throws {
        let files = FileManager.default
        let agents = try ownedTargets()
        let loaded = agents.filter { system.isLoaded($0.1) }
        guard agents.contains(where: { $0.0 == agent }) || !system.isLoaded(FlowBarPeer.service) else {
            throw SetupFailure.conflict
        }
        var staged = [(URL, URL)]()
        defer { for (path, _) in staged { try? files.removeItem(at: path) } }
        if install {
            try checkPackage(using: system)
            for (destination, identifier) in apps {
                let parent = destination.deletingLastPathComponent()
                try files.createDirectory(at: parent, withIntermediateDirectories: true)
                let temp = parent.appending(path: ".nerva-stage-\(UUID().uuidString).app")
                staged.append((temp, destination))
                try files.copyItem(at: helpers.appending(path: destination.lastPathComponent), to: temp)
                try system.verify(temp, identifier: identifier)
            }
            try files.createDirectory(at: agent.deletingLastPathComponent(), withIntermediateDirectories: true)
            let temp = agent.deletingLastPathComponent().appending(path: ".nerva-stage-\(UUID().uuidString)")
            staged.append((temp, agent))
            try agentData().write(to: temp, options: .withoutOverwriting)
            try files.setAttributes([.posixPermissions: 0o600], ofItemAtPath: temp.path)
        }
        var backups = [(URL, URL)]()
        var installed = [URL]()
        var stopped = [URL]()
        do {
            for (path, label) in loaded {
                try system.stop(label)
                stopped.append(path)
            }
            for target in [ime, companion] + agents.map(\.0) where files.fileExists(atPath: target.path) {
                let backup = target.deletingLastPathComponent().appending(path: ".nerva-backup-\(UUID().uuidString)")
                try files.moveItem(at: target, to: backup)
                backups.append((backup, target))
            }
            for (source, destination) in staged {
                try files.moveItem(at: source, to: destination)
                installed.append(destination)
            }
            if install { try system.start(agent) }
        } catch {
            var recovered = true
            for path in installed.reversed() {
                do { try files.removeItem(at: path) } catch { recovered = false }
            }
            for (backup, original) in backups.reversed() {
                do { try files.moveItem(at: backup, to: original) } catch { recovered = false }
            }
            for path in stopped {
                do { try system.start(path) } catch { recovered = false }
            }
            if !recovered { throw SetupFailure.recovery }
            throw error
        }
        for (backup, _) in backups { try files.removeItem(at: backup) }
    }
}
