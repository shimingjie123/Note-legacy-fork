// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Notes",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(name: "NotesApp", targets: ["NotesApp"])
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
        .executableTarget(
            name: "NotesApp",
            dependencies: ["NoteCore", "NoteEditor", "NoteGraph"],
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
        )
    ]
)
