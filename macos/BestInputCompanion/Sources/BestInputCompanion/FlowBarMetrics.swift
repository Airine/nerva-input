import AppKit

enum FlowBarMetrics {
    static let panelWidth: CGFloat = 540
    static let panelCornerRadius: CGFloat = 14
    static let panelBackdropAlpha: CGFloat = 0.62
    static let panelTopMargin: CGFloat = 34
    static let panelBottomMargin: CGFloat = 18

    static let headerTopBottomPadding: CGFloat = 11
    static let headerLeftRightPadding: CGFloat = 14
    static let headerGap: CGFloat = 10

    static let groupTopBottomPadding: CGFloat = 7
    static let groupLeftRightPadding: CGFloat = 7

    static let rowCornerRadius: CGFloat = 8
    static let rowTopBottomPadding: CGFloat = 9
    static let rowLeftRightPadding: CGFloat = 10
    static let rowGap: CGFloat = 11
    static let badgeWidth: CGFloat = 19

    static let footerTopBottomPadding: CGFloat = 8
    static let footerLeftRightPadding: CGFloat = 13
    static let footerGap: CGFloat = 13

    static let separatorHeight: CGFloat = 0.5
    static let headerHeight = 22 + 2 * headerTopBottomPadding
    static let groupHeadingHeight: CGFloat = 27
    static let footerHeight = 16 + 2 * footerTopBottomPadding
    static let maxVisibleRows = 5
    static let rowLineHeight: CGFloat = 20
    static let rewriteHint = "⌃⇧Return 改写"
    static let expandedWidth: CGFloat = 760

    struct Row {
        let textWidth: CGFloat
        let detailWidth: CGFloat
        let lineLimit: Int
        let height: CGFloat
    }

    struct Layout {
        let size: CGSize
        let rows: [Row]

        @MainActor
        init(state: FlowBarState, screenWidth: CGFloat) {
            let visible = state.visibleCandidates
            let expanded = visible.contains { candidate in
                let width = (candidate.text as NSString).size(withAttributes: [
                    .font: NSFont.systemFont(ofSize: 14.5, weight: .semibold)
                ]).width
                return width > panelWidth - 120
            }
            let width = max(360, min(expanded ? expandedWidth : panelWidth, screenWidth - 24))
            rows = visible.map { candidate in
                let selected = candidate.index == state.selectedCandidateIndex
                let limit = visible.count <= 2 || selected ? 3 : (visible.count <= 4 ? 2 : 1)
                let detail = selected ? "首选" : candidate.detail
                let detailWidth = min(94, ceil((detail as NSString).size(withAttributes: [
                    .font: NSFont.systemFont(ofSize: 11)
                ]).width) + 6)
                let textWidth = width - 2 * (groupLeftRightPadding + rowLeftRightPadding + rowGap)
                    - badgeWidth - detailWidth
                let bounds = (candidate.text as NSString).boundingRect(
                    with: NSSize(width: max(1, textWidth - 6), height: .greatestFiniteMagnitude),
                    options: [.usesLineFragmentOrigin, .usesFontLeading],
                    attributes: [.font: NSFont.systemFont(ofSize: 14.5, weight: selected ? .semibold : .regular)]
                )
                let height = min(CGFloat(limit) * rowLineHeight, max(rowLineHeight, ceil(bounds.height) + 2))
                return Row(textWidth: textWidth, detailWidth: detailWidth, lineLimit: limit,
                           height: height + 2 * rowTopBottomPadding)
            }
            let body = rows.isEmpty ? badgeWidth + 2 * rowTopBottomPadding : rows.reduce(0) { $0 + $1.height }
            let chrome = headerHeight + groupHeadingHeight + 2 * groupTopBottomPadding
                + 1 + 2 * separatorHeight + footerHeight
            size = CGSize(width: width, height: chrome + body)
        }
    }
}
