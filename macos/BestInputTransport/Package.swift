// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BestInputTransport",
    platforms: [.macOS(.v13)],
    products: [.library(name: "BestInputTransport", targets: ["BestInputTransport"])],
    targets: [
        .target(name: "BestInputTransport"),
        .testTarget(name: "BestInputTransportTests", dependencies: ["BestInputTransport"])
    ]
)
