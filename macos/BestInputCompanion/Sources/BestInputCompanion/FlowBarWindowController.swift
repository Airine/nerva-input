import AppKit
@preconcurrency import ApplicationServices

@MainActor
final class FlowBarWindowController: NSWindowController, NSTextFieldDelegate {
    private var state = FlowBarState()
    private let inputField = FlowInputField()
    private var placement = FlowPlacement(edge: .bottom, expansion: .up)
    private let tabHint = NSTextField(labelWithString: "切换")
    private let escapeHint = NSTextField(labelWithString: "取消")
    private let groupTitle = NSTextField(labelWithString: "候选")
    private let groupHint = NSTextField(labelWithString: "Tab 切换")
    private let candidateStack = NSStackView()
    private let statusLabel = NSTextField(labelWithString: "READY")
    private let engineLabel = NSTextField(labelWithString: "Local")
    private let textCommitter: TextCommitting
    private let accessibilityTextInserter = AccessibilityTextInserter()
    private let presentationMode: FlowBarPresentationMode
    private var targetApplicationPID: pid_t?
    private var targetFocusedElement: AXUIElement?
    private var requiresAccessibilityPermission = false
    private var inputSession: FlowInputSession!

    init(
        textCommitter: TextCommitting = TextCommitter(),
        presentationMode: FlowBarPresentationMode = .candidateDisplay
    ) {
        self.textCommitter = textCommitter
        self.presentationMode = presentationMode

        let panel = FlowBarPanel(
            contentRect: NSRect(origin: .zero, size: FlowBarMetrics.Layout(state: state, screenWidth: 1440).size),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        panel.flowController = nil
        panel.presentationMode = presentationMode

        super.init(window: panel)

        inputSession = FlowInputSession(engine: EngineClient()) { [weak self] candidates, status in
            self?.applyDecode(candidates: candidates, status: status)
        }
        panel.flowController = self
        configurePanel(panel)
        panel.contentView = makeGlassRootView()
        setRawInput("")
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func show(
        placement: FlowPlacement = FlowPlacement(edge: .bottom, expansion: .up),
        rawInput: String? = nil,
        targetApplicationPID: pid_t? = nil,
        targetFocusedElement: AXUIElement? = nil,
        requiresAccessibilityPermission: Bool = false
    ) {
        guard let panel = window as? NSPanel else { return }
        self.placement = placement
        self.targetApplicationPID = targetApplicationPID
        self.targetFocusedElement = targetFocusedElement
        self.requiresAccessibilityPermission = requiresAccessibilityPermission
        if let rawInput {
            setRawInput(rawInput)
        } else {
            position(panel, size: panel.frame.size)
        }
        if requiresAccessibilityPermission {
            statusLabel.stringValue = "AX REQUIRED"
        }
        present(panel)
    }

    private func present(_ panel: NSPanel) {
        panel.orderFront(nil)
        panel.orderFrontRegardless()
        if presentationMode.activatesApplication {
            panel.initialFirstResponder = inputField
            panel.makeKey()
            NSApp.activate(ignoringOtherApps: true)
            panel.makeFirstResponder(inputField)
            placeInputCaretAtEnd()
        }
    }

    func show(
        snapshot: FlowBarSnapshotMessage,
        placement: FlowPlacement = FlowPlacement(edge: .bottom, expansion: .up)
    ) {
        guard let panel = window as? NSPanel else { return }
        self.placement = placement
        targetApplicationPID = nil
        targetFocusedElement = nil
        requiresAccessibilityPermission = false
        apply(snapshot)
        present(panel)
    }

    func clearSnapshot() {
        state = FlowBarState()
        inputField.stringValue = ""
        updateCandidates()
        window?.orderOut(nil)
    }

    func apply(_ snapshot: FlowBarSnapshotMessage) {
        state.apply(snapshot)
        if inputField.stringValue != state.rawInput {
            inputField.stringValue = state.rawInput
        }
        statusLabel.stringValue = snapshot.candidates.isEmpty ? "RAW" : "IME"
        engineLabel.stringValue = switch snapshot.ai {
        case "deepseek": "DeepSeek · 云端"
        case "local": "本地 AI"
        default: "Rime"
        }
        tabHint.stringValue = snapshot.rewriteState == nil ? "切换" : "返回"
        escapeHint.stringValue = snapshot.rewriteState == nil ? "取消" : "返回"
        groupTitle.stringValue = snapshot.groupTitle
        groupTitle.textColor = state.activeGroup == .rewrite ? FlowBarPalette.accent : FlowBarPalette.text1
        groupHint.stringValue = snapshot.rewriteState == nil ? FlowBarMetrics.rewriteHint : "Esc / Tab 返回原候选"
        updateCandidates()
    }

    func submitDefault() {
        guard presentationMode.acceptsRawInput else { return }
        state.submitDefault()
        statusLabel.stringValue = state.selection.map { "SELECTED: \($0)" } ?? "NO SELECTION"

        guard let selection = state.selection, !selection.isEmpty else {
            return
        }

        if requiresAccessibilityPermission {
            statusLabel.stringValue = "AX REQUIRED"
            AccessibilityFocusReader().requestPermission()
            return
        }

        if let targetFocusedElement, accessibilityTextInserter.insert(selection, into: targetFocusedElement) {
            statusLabel.stringValue = "INSERTED"
            window?.orderOut(nil)
            return
        }

        guard
            let targetApplicationPID,
            targetApplicationPID != ProcessInfo.processInfo.processIdentifier
        else {
            statusLabel.stringValue = "NO TARGET"
            return
        }

        statusLabel.stringValue = "PASTING"
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self, textCommitter] in
            let result = textCommitter.commit(selection, to: targetApplicationPID)
            switch result {
            case .pastedWithKeyboardShortcut:
                self?.statusLabel.stringValue = "PASTED"
                self?.window?.orderOut(nil)
            case .keyboardShortcutFailed:
                self?.statusLabel.stringValue = "PASTE FAILED"
            }
        }
    }

    func selectNextCandidate() {
        state.selectNextCandidate()
        statusLabel.stringValue = state.activeGroup == .baseline ? "BASELINE" : "REWRITE"
        updateCandidates()
    }

    func appendRawInput(_ text: String) {
        guard !text.isEmpty else { return }
        setRawInput(state.rawInput + text)
        placeInputCaretAtEnd()
    }

    func replaceRawInput(_ text: String) {
        setRawInput(text)
        placeInputCaretAtEnd()
    }

    func deleteBackward() {
        guard !state.rawInput.isEmpty else { return }
        var rawInput = state.rawInput
        rawInput.removeLast()
        setRawInput(rawInput)
        placeInputCaretAtEnd()
    }

    func cancel() {
        state.cancel()
        statusLabel.stringValue = "CANCELLED"
        window?.orderOut(nil)
    }

    func controlTextDidChange(_ obj: Notification) {
        setRawInput(inputField.stringValue)
    }

    func control(
        _ control: NSControl,
        textView: NSTextView,
        doCommandBy commandSelector: Selector
    ) -> Bool {
        switch commandSelector {
        case #selector(NSResponder.insertNewline(_:)):
            submitDefault()
            return true
        case #selector(NSResponder.insertTab(_:)):
            selectNextCandidate()
            return true
        case #selector(NSResponder.cancelOperation(_:)):
            cancel()
            return true
        default:
            return false
        }
    }

    private func configurePanel(_ panel: NSPanel) {
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = false
        panel.isMovableByWindowBackground = presentationMode.acceptsRawInput
        panel.ignoresMouseEvents = !presentationMode.acceptsRawInput
        panel.titleVisibility = .hidden
        panel.appearance = NSAppearance(named: .darkAqua)
    }

    private func makeGlassRootView() -> NSView {
        let glass = NSGlassEffectView()
        glass.translatesAutoresizingMaskIntoConstraints = false
        glass.cornerRadius = FlowBarMetrics.panelCornerRadius
        glass.style = .clear
        glass.tintColor = NSColor.white.withAlphaComponent(0.01)
        glass.contentView = makePanelContentView()

        let container = NSView()
        container.wantsLayer = true
        container.layer?.cornerRadius = FlowBarMetrics.panelCornerRadius
        container.layer?.masksToBounds = true
        container.layer?.borderWidth = 0.5
        container.layer?.borderColor = NSColor.white.withAlphaComponent(0.16).cgColor
        container.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.02).cgColor
        container.addSubview(glass)

        NSLayoutConstraint.activate([
            glass.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            glass.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            glass.topAnchor.constraint(equalTo: container.topAnchor),
            glass.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        ])

        return container
    }

    private func makePanelContentView() -> NSView {
        let root = NSStackView()
        root.orientation = .vertical
        root.alignment = .leading
        root.spacing = 0
        root.translatesAutoresizingMaskIntoConstraints = false
        root.wantsLayer = true
        root.layer?.backgroundColor = FlowBarPalette.panelBackdrop.cgColor

        let header = makeHeaderView()
        let decodeGroup = makeCandidateGroupView()
        let footer = makeFooterView()

        for view in [header, separator(), decodeGroup, separator(), footer] {
            root.addArrangedSubview(view)
            view.widthAnchor.constraint(equalTo: root.widthAnchor).isActive = true
        }

        NSLayoutConstraint.activate([
            header.heightAnchor.constraint(equalToConstant: FlowBarMetrics.headerHeight),
            footer.heightAnchor.constraint(equalToConstant: FlowBarMetrics.footerHeight)
        ])

        return root
    }

    private func makeHeaderView() -> NSView {
        let header = NSStackView()
        header.orientation = .horizontal
        header.alignment = .centerY
        header.distribution = .fill
        header.spacing = FlowBarMetrics.headerGap
        header.edgeInsets = NSEdgeInsets(
            top: FlowBarMetrics.headerTopBottomPadding,
            left: FlowBarMetrics.headerLeftRightPadding,
            bottom: FlowBarMetrics.headerTopBottomPadding,
            right: FlowBarMetrics.headerLeftRightPadding
        )
        header.translatesAutoresizingMaskIntoConstraints = false

        let glyph = ComposeGlyphView()
        glyph.translatesAutoresizingMaskIntoConstraints = false
        glyph.widthAnchor.constraint(equalToConstant: 18).isActive = true
        glyph.heightAnchor.constraint(equalToConstant: 18).isActive = true

        inputField.delegate = self
        inputField.onTextChanged = { [weak self] text in
            self?.setRawInput(text)
        }
        inputField.font = .monospacedSystemFont(ofSize: 12.5, weight: .medium)
        inputField.textColor = FlowBarPalette.text1
        inputField.placeholderString = "raw input"
        inputField.isEditable = presentationMode.acceptsRawInput
        inputField.isSelectable = presentationMode.acceptsRawInput
        inputField.isBordered = false
        inputField.drawsBackground = false
        inputField.focusRingType = .none
        inputField.usesSingleLineMode = true
        inputField.lineBreakMode = .byTruncatingHead
        inputField.setContentHuggingPriority(.defaultLow, for: .horizontal)
        inputField.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        inputField.translatesAutoresizingMaskIntoConstraints = false

        statusLabel.font = .systemFont(ofSize: 10, weight: .bold)
        statusLabel.textColor = FlowBarPalette.text3

        let engineDot = NSView()
        engineDot.wantsLayer = true
        engineDot.layer?.backgroundColor = NSColor.systemGreen.cgColor
        engineDot.layer?.cornerRadius = 3
        engineDot.translatesAutoresizingMaskIntoConstraints = false
        engineDot.widthAnchor.constraint(equalToConstant: 6).isActive = true
        engineDot.heightAnchor.constraint(equalToConstant: 6).isActive = true

        engineLabel.font = .systemFont(ofSize: 11, weight: .regular)
        engineLabel.textColor = FlowBarPalette.text3

        let engine = NSStackView(views: [engineDot, engineLabel])
        engine.orientation = .horizontal
        engine.alignment = .centerY
        engine.spacing = 5

        for view in [statusLabel, engineLabel, engine] {
            view.setContentCompressionResistancePriority(.required, for: .horizontal)
            view.setContentHuggingPriority(.required, for: .horizontal)
        }
        header.addArrangedSubview(glyph)
        header.addArrangedSubview(inputField)
        header.addArrangedSubview(statusLabel)
        header.addArrangedSubview(engine)

        NSLayoutConstraint.activate([
            inputField.heightAnchor.constraint(equalToConstant: 22),
            inputField.widthAnchor.constraint(greaterThanOrEqualToConstant: 40)
        ])

        return header
    }

    private func makeCandidateGroupView() -> NSView {
        let group = NSStackView()
        group.orientation = .vertical
        group.alignment = .leading
        group.spacing = 0
        group.edgeInsets = NSEdgeInsets(
            top: FlowBarMetrics.groupTopBottomPadding,
            left: FlowBarMetrics.groupLeftRightPadding,
            bottom: FlowBarMetrics.groupTopBottomPadding + 1,
            right: FlowBarMetrics.groupLeftRightPadding
        )
        group.translatesAutoresizingMaskIntoConstraints = false

        let head = NSStackView()
        head.orientation = .horizontal
        head.alignment = .centerY
        head.spacing = 8
        head.edgeInsets = NSEdgeInsets(top: 5, left: 8, bottom: 7, right: 8)

        let title = groupTitle
        title.font = .systemFont(ofSize: 10.5, weight: .bold)
        title.textColor = FlowBarPalette.text1

        let active = groupHint
        active.font = .monospacedSystemFont(ofSize: 10, weight: .regular)
        active.textColor = FlowBarPalette.accent

        head.addArrangedSubview(title)
        head.addArrangedSubview(NSView())
        head.addArrangedSubview(active)

        candidateStack.orientation = .vertical
        candidateStack.alignment = .leading
        candidateStack.spacing = 0
        candidateStack.translatesAutoresizingMaskIntoConstraints = false

        group.addArrangedSubview(head)
        group.addArrangedSubview(candidateStack)

        NSLayoutConstraint.activate([
            head.heightAnchor.constraint(equalToConstant: FlowBarMetrics.groupHeadingHeight),
            head.widthAnchor.constraint(equalTo: group.widthAnchor, constant: -2 * FlowBarMetrics.groupLeftRightPadding),
            candidateStack.widthAnchor.constraint(equalTo: head.widthAnchor)
        ])

        return group
    }

    private func makeFooterView() -> NSView {
        let footer = NSStackView()
        footer.orientation = .horizontal
        footer.alignment = .centerY
        footer.spacing = FlowBarMetrics.footerGap
        footer.edgeInsets = NSEdgeInsets(
            top: FlowBarMetrics.footerTopBottomPadding,
            left: FlowBarMetrics.footerLeftRightPadding,
            bottom: FlowBarMetrics.footerTopBottomPadding,
            right: FlowBarMetrics.footerLeftRightPadding
        )
        footer.translatesAutoresizingMaskIntoConstraints = false
        footer.wantsLayer = true
        footer.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.16).cgColor

        footer.addArrangedSubview(makeHint(keys: "Return", text: NSTextField(labelWithString: "上屏")))
        footer.addArrangedSubview(makeHint(keys: "1–9", text: NSTextField(labelWithString: "选择")))
        footer.addArrangedSubview(makeHint(keys: "Tab", text: tabHint))
        footer.addArrangedSubview(makeHint(keys: "Esc", text: escapeHint))

        return footer
    }

    private func makeHint(keys: String, text: NSTextField) -> NSView {
        let row = NSStackView()
        row.orientation = .horizontal
        row.alignment = .centerY
        row.spacing = 6

        let key = NSTextField(labelWithString: keys)
        key.font = .monospacedSystemFont(ofSize: 11, weight: .semibold)
        key.textColor = FlowBarPalette.text2

        text.font = .systemFont(ofSize: 11.5, weight: .regular)
        text.textColor = FlowBarPalette.text3

        row.addArrangedSubview(key)
        row.addArrangedSubview(text)
        return row
    }

    private func updateCandidates() {
        candidateStack.arrangedSubviews.forEach { view in
            candidateStack.removeArrangedSubview(view)
            view.removeFromSuperview()
        }

        guard let panel = window as? NSPanel else { return }
        let width = NSScreen.main?.visibleFrame.width ?? 1440
        let layout = FlowBarMetrics.Layout(state: state, screenWidth: width)
        let rows = zip(state.visibleCandidates, layout.rows).map { makeCandidateRow($0, layout: $1) }
        for row in rows.isEmpty ? [makeEmptyCandidateRow()] : rows {
            candidateStack.addArrangedSubview(row)
            row.widthAnchor.constraint(equalTo: candidateStack.widthAnchor).isActive = true
        }
        position(panel, size: layout.size)
    }

    private func setRawInput(_ text: String) {
        state.setRawInput(text, placeholderHint: inputField.placeholderString)
        if inputField.stringValue != state.rawInput {
            inputField.stringValue = state.rawInput
        }
        statusLabel.stringValue = state.rawInput.isEmpty ? "READY" : "RAW"
        updateCandidates()
        inputSession.updateRawInput(state.rawInput)
    }

    private func applyDecode(candidates: [EngineCandidate], status: FlowInputSession.DecodeStatus) {
        switch status {
        case .online:
            engineLabel.stringValue = "Local"
            state.setEngineCandidates(candidates)
        case .offline:
            engineLabel.stringValue = "Offline"
        }

        updateCandidates()
    }

    private func placeInputCaretAtEnd() {
        let end = inputField.stringValue.utf16.count
        inputField.currentEditor()?.selectedRange = NSRange(location: end, length: 0)
    }

    private func makeEmptyCandidateRow() -> NSView {
        let row = NSStackView()
        row.orientation = .horizontal
        row.alignment = .centerY
        row.edgeInsets = NSEdgeInsets(
            top: FlowBarMetrics.rowTopBottomPadding,
            left: FlowBarMetrics.rowLeftRightPadding,
            bottom: FlowBarMetrics.rowTopBottomPadding,
            right: FlowBarMetrics.rowLeftRightPadding
        )
        row.translatesAutoresizingMaskIntoConstraints = false

        let empty = NSTextField(labelWithString: "No candidates")
        empty.font = .systemFont(ofSize: 12.5, weight: .regular)
        empty.textColor = FlowBarPalette.text3
        row.addArrangedSubview(empty)
        return row
    }

    private func makeCandidateRow(_ candidate: FlowCandidate, layout: FlowBarMetrics.Row) -> NSView {
        let isSelected = candidate.index == state.selectedCandidateIndex
        let row = NSStackView()
        row.orientation = .horizontal
        row.alignment = .centerY
        row.distribution = .fill
        row.spacing = FlowBarMetrics.rowGap
        row.edgeInsets = NSEdgeInsets(
            top: FlowBarMetrics.rowTopBottomPadding,
            left: FlowBarMetrics.rowLeftRightPadding,
            bottom: FlowBarMetrics.rowTopBottomPadding,
            right: FlowBarMetrics.rowLeftRightPadding
        )
        row.translatesAutoresizingMaskIntoConstraints = false
        row.wantsLayer = true
        row.layer?.cornerRadius = FlowBarMetrics.rowCornerRadius
        if isSelected {
            row.layer?.backgroundColor = FlowBarPalette.accentSoft.cgColor
            row.layer?.borderWidth = 0.5
            row.layer?.borderColor = FlowBarPalette.accentRing.cgColor
        }

        let badge = NSTextField(labelWithString: "\(candidate.index)")
        badge.alignment = .center
        badge.font = .monospacedDigitSystemFont(ofSize: 11, weight: .bold)
        badge.textColor = isSelected ? FlowBarPalette.accentOn : FlowBarPalette.text2
        badge.wantsLayer = true
        badge.layer?.cornerRadius = 6
        badge.layer?.backgroundColor = (
            isSelected
            ? FlowBarPalette.accent
            : FlowBarPalette.field
        ).cgColor
        badge.layer?.borderWidth = isSelected ? 0 : 0.5
        badge.layer?.borderColor = FlowBarPalette.fieldStroke.cgColor
        badge.translatesAutoresizingMaskIntoConstraints = false
        badge.widthAnchor.constraint(equalToConstant: FlowBarMetrics.badgeWidth).isActive = true
        badge.heightAnchor.constraint(equalToConstant: FlowBarMetrics.badgeWidth).isActive = true

        let text = NSTextField(wrappingLabelWithString: candidate.text)
        text.font = .systemFont(ofSize: 14.5, weight: isSelected ? .semibold : .regular)
        text.textColor = FlowBarPalette.text1
        text.maximumNumberOfLines = layout.lineLimit
        text.preferredMaxLayoutWidth = layout.textWidth
        text.lineBreakMode = .byWordWrapping
        text.cell?.truncatesLastVisibleLine = true
        text.setContentHuggingPriority(.defaultLow, for: .horizontal)
        text.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let detail = NSTextField(labelWithString: isSelected ? "首选" : candidate.detail)
        detail.font = .systemFont(ofSize: 11, weight: .regular)
        detail.textColor = isSelected ? FlowBarPalette.accent : FlowBarPalette.text4
        detail.alignment = .right

        row.addArrangedSubview(badge)
        row.addArrangedSubview(text)
        row.addArrangedSubview(detail)
        NSLayoutConstraint.activate([
            detail.widthAnchor.constraint(equalToConstant: layout.detailWidth),
            row.heightAnchor.constraint(equalToConstant: layout.height)
        ])

        return row
    }

    private func separator() -> NSView {
        let view = NSView()
        view.wantsLayer = true
        view.layer?.backgroundColor = FlowBarPalette.hairline.cgColor
        view.translatesAutoresizingMaskIntoConstraints = false
        view.heightAnchor.constraint(equalToConstant: FlowBarMetrics.separatorHeight).isActive = true
        return view
    }

    private func position(_ panel: NSPanel, size: CGSize) {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let y: CGFloat
        switch placement.edge {
        case .top:
            y = screenFrame.maxY - size.height - FlowBarMetrics.panelTopMargin
        case .bottom:
            y = screenFrame.minY + FlowBarMetrics.panelBottomMargin
        }

        let origin = NSPoint(
            x: screenFrame.midX - size.width / 2,
            y: y
        )
        let frame = NSRect(origin: origin, size: size)
        if panel.frame != frame {
            panel.setFrame(frame, display: panel.isVisible)
        }
    }
}

private final class ComposeGlyphView: NSView {
    override func draw(_ dirtyRect: NSRect) {
        FlowBarPalette.accent.setFill()

        let widths: CGFloat = 2.5
        let heights: [CGFloat] = [6, 13, 9, 15]
        for (index, height) in heights.enumerated() {
            let x = CGFloat(index) * 4
            let rect = NSRect(x: x, y: 1, width: widths, height: height)
            NSBezierPath(roundedRect: rect, xRadius: 1.25, yRadius: 1.25).fill()
        }
    }
}

private final class FlowInputField: NSTextField {
    var onTextChanged: ((String) -> Void)?

    override var acceptsFirstResponder: Bool { true }

    override func textDidChange(_ notification: Notification) {
        super.textDidChange(notification)
        onTextChanged?(stringValue)
    }
}

private final class FlowBarPanel: NSPanel {
    weak var flowController: FlowBarWindowController?
    var presentationMode: FlowBarPresentationMode = .candidateDisplay

    override var canBecomeKey: Bool { presentationMode.canBecomeKey }
    override var canBecomeMain: Bool { presentationMode.canBecomeKey }

    override func cancelOperation(_ sender: Any?) {
        flowController?.cancel()
    }

    override func keyDown(with event: NSEvent) {
        guard presentationMode.acceptsRawInput else {
            super.keyDown(with: event)
            return
        }

        if event.keyCode == 36 {
            flowController?.submitDefault()
            return
        }

        if event.keyCode == 48 {
            flowController?.selectNextCandidate()
            return
        }

        if event.keyCode == 53 {
            flowController?.cancel()
            return
        }

        if event.keyCode == 51 {
            flowController?.deleteBackward()
            return
        }

        if event.modifierFlags.intersection(.deviceIndependentFlagsMask).contains(.command) {
            super.keyDown(with: event)
            return
        }

        if let characters = event.characters, !characters.isEmpty {
            flowController?.appendRawInput(characters)
            return
        }

        super.keyDown(with: event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if presentationMode.acceptsRawInput, flags == .command, event.charactersIgnoringModifiers?.lowercased() == "v" {
            let text = NSPasteboard.general.string(forType: .string) ?? ""
            flowController?.replaceRawInput(text)
            return true
        }

        return super.performKeyEquivalent(with: event)
    }
}
