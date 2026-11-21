import XCTest
@testable import NoteEditor

final class PlaceholderTests: XCTestCase {
    func testEditorStubControllerInitialization() {
        let controller = EditorCommandController()
        XCTAssertEqual(controller.activeFormatting.paragraphStyle, .body)
    }
}
