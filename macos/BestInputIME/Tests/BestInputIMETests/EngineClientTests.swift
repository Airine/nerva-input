import XCTest
@testable import BestInputIME

final class EngineClientTests: XCTestCase {
    func testDefaultTimeoutAllowsLongerLocalDecode() {
        XCTAssertGreaterThanOrEqual(EngineClient.defaultTimeout, 1.0)
    }
}
