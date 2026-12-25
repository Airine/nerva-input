import Testing
@testable import BestInputCompanion

@Test func launchOptionsDoNotShowOnLaunchByDefault() {
    let options = LaunchOptions(arguments: ["BestInputCompanion"])

    #expect(!options.showOnLaunch)
    #expect(!options.smokeMode)
}

@Test func smokeModeShowsOnLaunch() {
    let options = LaunchOptions(arguments: ["BestInputCompanion", "--smoke"])

    #expect(options.showOnLaunch)
    #expect(options.smokeMode)
}

@Test func explicitShowOnLaunchKeepsAppRunning() {
    let options = LaunchOptions(arguments: ["BestInputCompanion", "--show-on-launch"])

    #expect(!options.legacyRawCapture)
    #expect(!options.showOnLaunch)
    #expect(!options.smokeMode)
}

@Test func legacyRawCaptureAllowsExplicitShowOnLaunch() {
    let options = LaunchOptions(arguments: [
        "BestInputCompanion",
        "--legacy-raw-capture",
        "--show-on-launch"
    ])

    #expect(options.legacyRawCapture)
    #expect(options.showOnLaunch)
    #expect(!options.smokeMode)
}

@Test func rawInputOptionPrefillsFlowBarInput() {
    let options = LaunchOptions(arguments: [
        "BestInputCompanion",
        "--legacy-raw-capture",
        "--show-on-launch",
        "--raw-input",
        "wozaixie code review"
    ])

    #expect(options.rawInput == "wozaixie code review")
}

@Test func autoSubmitOptionParsesDelay() {
    let options = LaunchOptions(arguments: [
        "BestInputCompanion",
        "--legacy-raw-capture",
        "--show-on-launch",
        "--auto-submit-after",
        "1.5"
    ])

    #expect(options.autoSubmitAfter == 1.5)
}

@Test func rawInputAndAutoSubmitAreIgnoredWithoutLegacyRawCapture() {
    let options = LaunchOptions(arguments: [
        "BestInputCompanion",
        "--raw-input",
        "wozaixie code review",
        "--auto-submit-after",
        "1.5"
    ])

    #expect(!options.legacyRawCapture)
    #expect(options.rawInput == "")
    #expect(options.autoSubmitAfter == nil)
}

@Test func diagnosePermissionsDoesNotShowOnLaunch() {
    let options = LaunchOptions(arguments: ["BestInputCompanion", "--diagnose-permissions"])

    #expect(options.diagnosePermissions)
    #expect(!options.showOnLaunch)
}
