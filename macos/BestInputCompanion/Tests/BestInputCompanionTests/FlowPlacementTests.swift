import CoreGraphics
import Testing
@testable import BestInputCompanion

@Test func placementDefaultsToBottomWhenFocusedFrameIsUnavailable() {
    let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)

    #expect(FlowPlacement.decide(screenFrame: screen, focusedFrame: nil) == FlowPlacement(edge: .bottom, expansion: .up))
}

@Test func placementUsesTopWhenFocusedFrameIsInLowerHalf() {
    let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
    let focused = CGRect(x: 400, y: 650, width: 400, height: 40)

    #expect(FlowPlacement.decide(screenFrame: screen, focusedFrame: focused) == FlowPlacement(edge: .top, expansion: .down))
}

@Test func placementUsesBottomWhenFocusedFrameIsInUpperHalf() {
    let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
    let focused = CGRect(x: 400, y: 200, width: 400, height: 40)

    #expect(FlowPlacement.decide(screenFrame: screen, focusedFrame: focused) == FlowPlacement(edge: .bottom, expansion: .up))
}
