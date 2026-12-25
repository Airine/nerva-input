struct LaunchOptions {
    let smokeMode: Bool
    let legacyRawCapture: Bool
    let showOnLaunch: Bool
    let rawInput: String
    let autoSubmitAfter: Double?
    let diagnosePermissions: Bool

    init(arguments: [String]) {
        smokeMode = arguments.contains("--smoke")
        legacyRawCapture = arguments.contains("--legacy-raw-capture")
        let allowsLegacyRawCapture = smokeMode || legacyRawCapture
        showOnLaunch = smokeMode || (allowsLegacyRawCapture && arguments.contains("--show-on-launch"))
        rawInput = allowsLegacyRawCapture ? Self.value(after: "--raw-input", in: arguments) ?? "" : ""
        autoSubmitAfter = allowsLegacyRawCapture
            ? Self.value(after: "--auto-submit-after", in: arguments).flatMap(Double.init)
            : nil
        diagnosePermissions = arguments.contains("--diagnose-permissions")
    }

    private static func value(after flag: String, in arguments: [String]) -> String? {
        guard
            let flagIndex = arguments.firstIndex(of: flag),
            arguments.indices.contains(flagIndex + 1)
        else {
            return nil
        }

        return arguments[flagIndex + 1]
    }
}
