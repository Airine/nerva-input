// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "BestInputSetup",
    platforms: [.macOS(.v26)],
    dependencies: [.package(path: "../BestInputTransport")],
    targets: [
        .executableTarget(name: "BestInputSetup", dependencies: ["BestInputTransport"]),
        .testTarget(name: "BestInputSetupTests", dependencies: ["BestInputSetup", "BestInputTransport"])
    ]
)
