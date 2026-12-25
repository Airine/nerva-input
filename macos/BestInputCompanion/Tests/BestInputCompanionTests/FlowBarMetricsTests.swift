import Testing
@testable import BestInputCompanion

@Test func electronExpandedPanelMetricsArePreserved() {
    #expect(FlowBarMetrics.panelWidth == 540)
    #expect(FlowBarMetrics.panelCornerRadius == 14)
    #expect(FlowBarMetrics.headerTopBottomPadding == 11)
    #expect(FlowBarMetrics.headerLeftRightPadding == 14)
    #expect(FlowBarMetrics.groupTopBottomPadding == 7)
    #expect(FlowBarMetrics.groupLeftRightPadding == 7)
    #expect(FlowBarMetrics.rowCornerRadius == 8)
    #expect(FlowBarMetrics.rowTopBottomPadding == 9)
    #expect(FlowBarMetrics.rowLeftRightPadding == 10)
    #expect(FlowBarMetrics.badgeWidth == 19)
    #expect(FlowBarMetrics.footerTopBottomPadding == 8)
    #expect(FlowBarMetrics.footerLeftRightPadding == 13)
    #expect(FlowBarMetrics.panelBackdropAlpha == 0.62)
}
