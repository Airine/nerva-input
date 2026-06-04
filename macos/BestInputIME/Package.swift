// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BestInputIME",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "BestInputIME", targets: ["BestInputIME"])
    ],
    targets: [
        .executableTarget(
            name: "BestInputIME",
            path: "Sources/BestInputIME",
            exclude: ["Info.plist", "BestInputIME.entitlements", "AppDelegate.swift", "BestInput.tiff"]
        )
    ]
)
