import SwiftUI
import NoteCore
import NoteEditor
import NoteGraph

@main
struct NotesApp: App {
    @State private var notes: [Note] = []
    @State private var selectedNoteId: UUID?
    @State private var statusMessage: String = "Initializing Note…"

    var body: some Scene {
        WindowGroup("Note") {
            VStack(alignment: .leading, spacing: 12) {
                Text("Note")
                    .font(.title2.bold())
                Text(statusMessage)
                    .foregroundStyle(.secondary)
                List(notes, selection: $selectedNoteId) { note in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(note.title)
                            .font(.headline)
                        Text(note.snippet)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
            }
            .padding()
            .frame(minWidth: 680, minHeight: 460)
            .task {
                loadInitialNotes()
            }
        }
    }

    private func loadInitialNotes() {
        do {
            let db = try DatabaseManager()
            let repo = NoteRepository(database: db)
            _ = try SampleDataSeeder.seedIfNeeded(repository: repo)
            let loaded = try repo.fetchAllNotes()
            notes = loaded
            selectedNoteId = loaded.first?.id
            statusMessage = "\(loaded.count) notes ready"
        } catch {
            statusMessage = "Storage error: \(error.localizedDescription)"
        }
    }
}
