// swift-tools-version: 6.0
import PackageDescription
import Foundation

let package = Package(
    name: "Notes",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(name: "NotesApp", targets: ["NotesApp"]),
        .executable(name: "note", targets: ["NoteCLI"]),
        .library(name: "NoteEngine", type: .dynamic, targets: ["NoteCore", "NoteGraph"])
    ],
    targets: [
        .target(
            name: "NoteCore",
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ],
            linkerSettings: [
                .linkedLibrary("sqlite3")
            ]
        ),
        .target(
            name: "NoteEditor",
            dependencies: ["NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .target(
            name: "NoteGraph",
            dependencies: ["NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .target(
            name: "NoteWorkspace",
            dependencies: ["NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .target(
            name: "NoteStudy",
            dependencies: ["NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .executableTarget(
            name: "NotesApp",
            dependencies: ["NoteCore", "NoteEditor", "NoteGraph", "NoteWorkspace", "NoteStudy"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .executableTarget(
            name: "NoteCLI",
            dependencies: ["NoteCore", "NoteGraph"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .testTarget(
            name: "NoteCoreTests",
            dependencies: ["NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .testTarget(
            name: "NoteEditorTests",
            dependencies: ["NoteEditor", "NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .testTarget(
            name: "NoteGraphTests",
            dependencies: ["NoteGraph", "NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .testTarget(
            name: "NoteWorkspaceTests",
            dependencies: ["NoteWorkspace", "NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        ),
        .testTarget(
            name: "NoteStudyTests",
            dependencies: ["NoteStudy", "NoteCore"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        )
    ]
)

// A distribution consumer owns the original launcher/UI module names. Excluding
// those targets here prevents duplicate modules while both executables consume
// the same dynamic product. Normal developer builds and all tests keep the full graph.
if ProcessInfo.processInfo.environment["NOTE_DISTRIBUTION_ENGINE_ONLY"] == "1" {
    package.products = package.products.filter { $0.name == "NoteEngine" }
    package.targets = package.targets.filter { ["NoteCore", "NoteGraph"].contains($0.name) }
}
