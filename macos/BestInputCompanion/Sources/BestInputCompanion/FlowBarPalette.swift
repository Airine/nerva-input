import AppKit

enum FlowBarPalette {
    static let text1 = NSColor.white.withAlphaComponent(0.92)
    static let text2 = NSColor.white.withAlphaComponent(0.58)
    static let text3 = NSColor.white.withAlphaComponent(0.34)
    static let text4 = NSColor.white.withAlphaComponent(0.20)
    static let hairline = NSColor.white.withAlphaComponent(0.09)
    static let field = NSColor.white.withAlphaComponent(0.06)
    static let fieldStroke = NSColor.white.withAlphaComponent(0.12)
    static let accent = NSColor(calibratedRed: 0.91, green: 0.91, blue: 0.92, alpha: 1)
    static let accentOn = NSColor(calibratedRed: 0.10, green: 0.10, blue: 0.11, alpha: 1)
    static let accentSoft = NSColor.white.withAlphaComponent(0.14)
    static let accentRing = NSColor.white.withAlphaComponent(0.55)
    static let panelBackdrop = NSColor(
        calibratedRed: 38.0 / 255.0,
        green: 38.0 / 255.0,
        blue: 42.0 / 255.0,
        alpha: FlowBarMetrics.panelBackdropAlpha
    )
}
