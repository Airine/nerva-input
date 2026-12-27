// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "BestInputCompanion",
    platforms: [.macOS(.v26)],
    products: [
        .executable(name: "BestInputCompanion", targets: ["BestInputCompanion"])
    ],
    dependencies: [.package(path: "../BestInputTransport")],
    targets: [
        .executableTarget(
            name: "BestInputCompanion",
            dependencies: ["BestInputTransport"],
            path: "Sources/BestInputCompanion"
        ),
        .testTarget(
            name: "BestInputCompanionTests",
            dependencies: ["BestInputCompanion"],
            path: "Tests/BestInputCompanionTests"
        )
    ]
)
