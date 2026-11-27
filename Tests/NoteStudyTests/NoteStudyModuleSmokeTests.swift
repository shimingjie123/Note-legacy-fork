import XCTest
@testable import NoteStudy
import NoteCore

final class NoteStudyModuleSmokeTests: XCTestCase {
    func testModuleVersion() {
        XCTAssertEqual(NoteStudyModule.version, "1.0.0")
    }
}
