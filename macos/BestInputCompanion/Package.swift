// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BestInputCompanion",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "BestInputCompanion", targets: ["BestInputCompanion"]),
        .executable(name: "BestInputBridge", targets: ["BestInputBridge"]),
        .executable(name: "BestInputFlowTap", targets: ["BestInputFlowTap"])
    ],
    targets: [
        .executableTarget(
            name: "BestInputCompanion",
            path: "Sources/BestInputCompanion"
        ),
        .executableTarget(
            name: "BestInputBridge",
            path: "Sources/BestInputBridge"
        ),
        .executableTarget(
            name: "BestInputFlowTap",
            path: "Sources/BestInputFlowTap"
        ),
        .testTarget(
            name: "BestInputCompanionTests",
            dependencies: ["BestInputCompanion", "BestInputBridge", "BestInputFlowTap"],
            path: "Tests/BestInputCompanionTests"
        )
    ]
)
