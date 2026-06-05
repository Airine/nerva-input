import CoreGraphics
import XCTest
@testable import BestInputCompanion

final class FlowModelsTests: XCTestCase {
    func testPlacesOverlayAtTopAndExpandsDownWhenFocusedElementIsInLowerHalf() {
        let screenFrame = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let focusedFrame = CGRect(x: 200, y: 650, width: 320, height: 44)

        let placement = FlowPlacement.decide(
            screenFrame: screenFrame,
            focusedFrame: focusedFrame
        )

        XCTAssertEqual(placement, FlowPlacement(edge: .top, expansion: .down))
    }

    func testPlacesOverlayAtBottomAndExpandsUpWhenFocusedElementIsInUpperHalf() {
        let screenFrame = CGRect(x: 0, y: 0, width: 1440, height: 900)
        let focusedFrame = CGRect(x: 200, y: 180, width: 320, height: 44)

        let placement = FlowPlacement.decide(
            screenFrame: screenFrame,
            focusedFrame: focusedFrame
        )

        XCTAssertEqual(placement, FlowPlacement(edge: .bottom, expansion: .up))
    }

    func testDefaultsToBottomAndExpandsUpWhenFocusedFrameIsNil() {
        let screenFrame = CGRect(x: 0, y: 0, width: 1440, height: 900)

        let placement = FlowPlacement.decide(
            screenFrame: screenFrame,
            focusedFrame: nil
        )

        XCTAssertEqual(placement, FlowPlacement(edge: .bottom, expansion: .up))
    }
}
