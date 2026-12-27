import AppKit

@main
@MainActor
struct BestInputSetupApp {
    enum Action: String {
        case install = "--install"
        case uninstall = "--uninstall"
        case check = "--check-package"
    }

    static func main() {
        let arguments = CommandLine.arguments.dropFirst().filter { !$0.hasPrefix("-psn_") }
        let interactive = arguments.isEmpty
        let action: Action
        if interactive {
            let app = NSApplication.shared
            app.setActivationPolicy(.regular)
            let prompt = NSAlert()
            prompt.messageText = "Nerva Input 原生输入法"
            prompt.informativeText = """
            安装到当前用户的「输入法」和「应用程序」目录，并注册 Flow Bar 后台项目。\
            输入仅在本机解码，无需辅助功能或输入监控权限。更新或卸载前请先切换到其他输入法。

            卸载会移除应用和后台项目，保留个人词库与配置。
            """
            prompt.addButton(withTitle: "安装或更新")
            prompt.addButton(withTitle: "取消").keyEquivalent = "\u{1b}"
            prompt.addButton(withTitle: "卸载…")
            switch prompt.runModal() {
            case .alertFirstButtonReturn: action = .install
            case .alertThirdButtonReturn:
                let confirmation = NSAlert()
                confirmation.messageText = "卸载当前用户的 Nerva Input？"
                confirmation.addButton(withTitle: "取消")
                confirmation.addButton(withTitle: "确认卸载")
                guard confirmation.runModal() == .alertSecondButtonReturn else { return }
                action = .uninstall
            default: return
            }
        } else if arguments.count == 1, let option = Action(rawValue: arguments[0]) {
            action = option
        } else {
            print("BestInputSetup [--check-package | --install | --uninstall]")
            exit(64)
        }

        do {
            let result = try perform(action)
            if interactive { show(result) } else { print(result) }
        } catch {
            let reason = (error as? SetupFailure)?.rawValue ?? "文件操作失败。请检查磁盘空间和当前用户的写入权限。"
            if interactive { show(reason, failure: true) } else { print(reason) }
            exit(1)
        }
    }

    static func show(_ message: String, failure: Bool = false) {
        let result = NSAlert()
        result.alertStyle = failure ? .warning : .informational
        result.messageText = failure ? "操作未完成" : "Nerva Input"
        result.informativeText = message
        result.runModal()
    }

    static func perform(_ action: Action) throws -> String {
        let plan = InstallPlan(
            home: FileManager.default.homeDirectoryForCurrentUser.resolvingSymlinksInPath(),
            helpers: Bundle.main.bundleURL.appending(path: "Contents/Helpers")
        )
        let system = SystemSetup()
        if action == .check {
            try plan.checkPackage(using: system)
            return "Signatures, agent configuration and local bilingual decode OK."
        }
        guard getuid() != 0 else { throw SetupFailure.root }
        try InputSource.checkInactive()
        try plan.apply(install: action == .install, using: system)
        if action == .uninstall {
            return InputSource.disable() ? "已卸载，个人词库与配置已保留。" :
                "已移除应用和后台项目。如输入法列表仍有 Best Input，请在系统设置中移除并重新登录。"
        }
        let ready = InputSource.register(plan.ime)
        let state = ready ? "已安装，请在输入法菜单中选择 Best Input。" :
            "文件和后台项目已安装。请在「系统设置 → 键盘 → 输入法」中添加 Best Input。"
        return state + "\n如列表尚未刷新或刚完成更新，请注销并重新登录。试输 wozaixie code review 后按回车。"
    }
}
