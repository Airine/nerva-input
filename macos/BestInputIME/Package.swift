// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BestInputIME",
    platforms: [.macOS("26.0")],
    products: [
        .executable(name: "BestInputIME", targets: ["BestInputIME"])
    ],
    dependencies: [.package(path: "../BestInputTransport")],
    targets: [
        .executableTarget(
            name: "BestInputIME",
            dependencies: ["BestInputTransport"],
            path: "Sources/BestInputIME",
            exclude: [
                "BestInputTemplate.tiff",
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
