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

@MainActor private func layout(_ text: String, count: Int = 1, width: Double = 1440) -> FlowBarMetrics.Layout {
    var state = FlowBarState()
    let candidates = (1...count).map { FlowCandidate(index: $0, text: text, detail: "baseline 10.0") }
    state.apply(FlowBarSnapshotMessage(
        rawInput: String(repeating: "pinyin", count: 100), candidates: candidates,
        selectedCandidateIndex: 1, requiresInputFocus: false
    ))
    return FlowBarMetrics.Layout(state: state, screenWidth: width)
}

@MainActor @Test func singleLongCandidateUsesTheAvailableWidthAndOnlyItsOwnHeight() throws {
    let sentence = "打错一点点都不行吗好像是对 rime 的 要求太严格了 中文必须能够拆分出拼音才行"
    let wide = layout(sentence)
    let first = try #require(wide.rows.first)
    #expect(wide.size.width == 760)
    #expect(wide.size.height < 170)
    #expect(first.textWidth > wide.size.width * 0.8)
    #expect(first.lineLimit == 3)
    let narrow = layout(sentence, width: 540)
    #expect(narrow.size.width == 516)
    #expect(narrow.size.height > wide.size.height)
    #expect(narrow.size.height < 210)
    let wrapping = layout(String(repeating: sentence, count: 3))
    #expect(wrapping.size.height > narrow.size.height)
    #expect(wrapping.size.height <= 200)
    #expect(FlowBarMetrics.rewriteHint == "⌃⇧Return 改写")
}

@MainActor @Test func panelGrowsOnlyWithVisibleRows() {
    let heights = (1...9).map { layout("你好", count: $0).size.height }
    #expect(heights[0] < 170)
    for index in 1..<5 {
        #expect(heights[index] > heights[index - 1])
    }
    #expect(heights[4] == heights[8])
    let long = String(repeating: "拼音输入法", count: 50)
    for count in 1...9 {
        #expect(layout(long, count: count).size.height < 380)
    }
}

@MainActor @Test func narrowScreensKeepPositiveTextAndBoundedRows() {
    for width in [0.0, 100, 320, 384] {
        let narrow = layout(String(repeating: "拼音输入法", count: 50), count: 5, width: width)
        #expect(narrow.size.width == 360)
        #expect(narrow.size.height < 380)
        #expect(narrow.rows.allSatisfy { $0.textWidth > 6 && $0.height > 0 })
    }
    #expect(layout("你好", width: 385).size.width == 361)
}
