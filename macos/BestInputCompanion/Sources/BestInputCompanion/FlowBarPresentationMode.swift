struct FlowBarPresentationMode: Equatable {
    let canBecomeKey: Bool
    let activatesApplication: Bool
    let acceptsRawInput: Bool

    static let candidateDisplay = FlowBarPresentationMode(
        canBecomeKey: false,
        activatesApplication: false,
        acceptsRawInput: false
    )

    static let inputPrototype = FlowBarPresentationMode(
        canBecomeKey: true,
        activatesApplication: true,
        acceptsRawInput: true
    )
}
