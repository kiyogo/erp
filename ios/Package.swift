// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "KiyoEmployee",
    defaultLocalization: "vi",
    platforms: [
        .iOS(.v17)
    ],
    products: [
        .library(
            name: "KiyoEmployee",
            targets: ["KiyoEmployee"]
        )
    ],
    targets: [
        .target(
            name: "KiyoEmployee",
            path: "Sources/KiyoEmployee",
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        )
    ]
)
