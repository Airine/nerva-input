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
            exclude: [
                "BestInput.tiff",
                "BestInputIMEExtension.entitlements",
                "ContainerInfo.plist",
                "Info.plist",
                "en.lproj"
            ]
        ),
        .testTarget(
            name: "BestInputIMETests",
            dependencies: ["BestInputIME"],
            path: "Tests/BestInputIMETests"
        )
    ]
)
