import CoreGraphics

enum FlowEdge: Equatable {
    case top
    case bottom
}

enum FlowExpansion: Equatable {
    case up
    case down
}

struct FlowPlacement: Equatable {
    let edge: FlowEdge
    let expansion: FlowExpansion

    static func decide(screenFrame: CGRect, focusedFrame: CGRect?) -> FlowPlacement {
        guard let focusedFrame else {
            return FlowPlacement(edge: .bottom, expansion: .up)
        }

        if focusedFrame.midY > screenFrame.midY {
            return FlowPlacement(edge: .top, expansion: .down)
        }

        return FlowPlacement(edge: .bottom, expansion: .up)
    }
}
