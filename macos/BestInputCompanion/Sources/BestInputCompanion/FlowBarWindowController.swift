import AppKit

final class FlowBarWindowController: NSWindowController, FlowInputPresenting {
    var onRawTextChanged: ((String) -> Void)?
    var onRewriteRequested: (() -> Void)?
    var onSubmitTopCandidate: (() -> Void)?
    var onSubmitCandidate: ((Int) -> Void)?
    var onToggleGroup: (() -> Void)?
    var onCancel: (() -> Void)?

    private let rawTextField = FlowRawTextField()
    private let decodeStack = NSStackView()
    private let rewriteStack = NSStackView()

    init() {
        let panel = FlowBarPanel(
            contentRect: .zero,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.hasShadow = true
        panel.hidesOnDeactivate = false

        super.init(window: panel)

        panel.onKeyDown = { [weak self] event in
            self?.handleFlowKeyDown(event) ?? false
        }
        panel.contentView = makeContentView()
        rawTextField.onCommandEnter = { [weak self] in
            self?.onRewriteRequested?()
        }
        rawTextField.onEnter = { [weak self] in
            self?.onSubmitTopCandidate?()
        }
        rawTextField.onEscape = { [weak self] in
            self?.onCancel?()
        }
        rawTextField.onNumber = { [weak self] number in
            self?.onSubmitCandidate?(number)
        }
        rawTextField.onTab = { [weak self] in
            self?.onToggleGroup?()
        }
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(rawTextDidChange(_:)),
            name: NSControl.textDidChangeNotification,
            object: rawTextField
        )
        renderCandidates([], in: decodeStack, placeholder: "No decode candidates")
        renderCandidates([], in: rewriteStack, placeholder: "No rewrite candidates")
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func show(placement: FlowPlacement) {
        guard let window else { return }

        let screenFrame = NSScreen.main?.visibleFrame ?? NSScreen.screens.first?.visibleFrame ?? .zero
        let maxWidth = max(screenFrame.width - 48, 320)
        let width = min(max(screenFrame.width * 0.52, 520), maxWidth, 760)
        let height: CGFloat = 252
        let horizontalInset = (screenFrame.width - width) / 2
        let x = screenFrame.minX + max(horizontalInset, 24)
        let y: CGFloat

        switch placement.edge {
        case .bottom:
            y = screenFrame.minY + 24
        case .top:
            y = screenFrame.maxY - height - 24
        }

        window.setFrame(NSRect(x: x, y: y, width: width, height: height), display: true)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        window.makeFirstResponder(rawTextField)
        rawTextField.currentEditor()?.selectedRange = NSRange(location: rawTextField.stringValue.count, length: 0)
    }

    func hide() {
        window?.orderOut(nil)
    }

    func updateRawText(_ text: String) {
        rawTextField.stringValue = text
    }

    func updateDecodeCandidates(_ candidates: [EngineCandidate]) {
        renderCandidates(candidates, in: decodeStack, placeholder: "No decode candidates")
    }

    func updateRewriteCandidates(_ candidates: [EngineCandidate]) {
        renderCandidates(candidates, in: rewriteStack, placeholder: "No rewrite candidates")
    }

    @objc private func rawTextDidChange(_ notification: Notification) {
        onRawTextChanged?(rawTextField.stringValue)
    }

    private func handleFlowKeyDown(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])

        if event.keyCode == 53 {
            onCancel?()
            return true
        }

        if event.keyCode == 36 {
            if flags.contains(.command) {
                onRewriteRequested?()
            } else if flags.isEmpty {
                onSubmitTopCandidate?()
            } else {
                return false
            }
            return true
        }

        if flags.isEmpty, event.keyCode == 48 {
            onToggleGroup?()
            return true
        }

        if flags.isEmpty, let characters = event.charactersIgnoringModifiers, characters.count == 1,
           let number = Int(characters), (1...5).contains(number) {
            onSubmitCandidate?(number)
            return true
        }

        return false
    }

    private func makeContentView() -> NSView {
        let visualEffectView = NSVisualEffectView()
        visualEffectView.material = .hudWindow
        visualEffectView.blendingMode = .behindWindow
        visualEffectView.state = .active
        visualEffectView.wantsLayer = true
        visualEffectView.layer?.cornerRadius = 14
        visualEffectView.layer?.cornerCurve = .continuous
        visualEffectView.layer?.borderWidth = 1
        visualEffectView.layer?.borderColor = NSColor.white.withAlphaComponent(0.16).cgColor

        let rootStack = NSStackView()
        rootStack.orientation = .vertical
        rootStack.alignment = .leading
        rootStack.spacing = 12
        rootStack.translatesAutoresizingMaskIntoConstraints = false

        rootStack.addArrangedSubview(makeRawInputRow())
        rootStack.addArrangedSubview(makeCandidateSection(title: "Decode / Rerank", stack: decodeStack))
        rootStack.addArrangedSubview(makeCandidateSection(title: "Rewrite", stack: rewriteStack))
        rootStack.addArrangedSubview(makeHintsRow())

        visualEffectView.addSubview(rootStack)
        NSLayoutConstraint.activate([
            rootStack.leadingAnchor.constraint(equalTo: visualEffectView.leadingAnchor, constant: 18),
            rootStack.trailingAnchor.constraint(equalTo: visualEffectView.trailingAnchor, constant: -18),
            rootStack.topAnchor.constraint(equalTo: visualEffectView.topAnchor, constant: 14),
            rootStack.bottomAnchor.constraint(equalTo: visualEffectView.bottomAnchor, constant: -12)
        ])

        return visualEffectView
    }

    private func makeRawInputRow() -> NSView {
        let row = NSStackView()
        row.orientation = .horizontal
        row.alignment = .centerY
        row.spacing = 10
        row.translatesAutoresizingMaskIntoConstraints = false

        let indicator = NSTextField(labelWithString: "FLOW")
        indicator.font = .systemFont(ofSize: 11, weight: .semibold)
        indicator.textColor = .secondaryLabelColor
        indicator.alignment = .center
        indicator.wantsLayer = true
        indicator.layer?.cornerRadius = 5
        indicator.layer?.backgroundColor = NSColor.controlAccentColor.withAlphaComponent(0.18).cgColor
        indicator.setContentHuggingPriority(.required, for: .horizontal)

        rawTextField.font = .monospacedSystemFont(ofSize: 18, weight: .medium)
        rawTextField.textColor = .labelColor
        rawTextField.isEditable = true
        rawTextField.isSelectable = true
        rawTextField.isBordered = false
        rawTextField.isBezeled = false
        rawTextField.drawsBackground = false
        rawTextField.focusRingType = .none
        rawTextField.lineBreakMode = .byTruncatingTail
        rawTextField.stringValue = "type to compose"

        row.addArrangedSubview(indicator)
        row.addArrangedSubview(rawTextField)

        NSLayoutConstraint.activate([
            indicator.widthAnchor.constraint(equalToConstant: 50),
            indicator.heightAnchor.constraint(equalToConstant: 24),
            row.widthAnchor.constraint(greaterThanOrEqualToConstant: 320)
        ])

        return row
    }

    private func makeCandidateSection(title: String, stack: NSStackView) -> NSView {
        let section = NSStackView()
        section.orientation = .vertical
        section.alignment = .leading
        section.spacing = 6
        section.translatesAutoresizingMaskIntoConstraints = false

        let label = NSTextField(labelWithString: title.uppercased())
        label.font = .systemFont(ofSize: 10, weight: .medium)
        label.textColor = .tertiaryLabelColor

        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 4
        stack.translatesAutoresizingMaskIntoConstraints = false

        section.addArrangedSubview(label)
        section.addArrangedSubview(stack)

        NSLayoutConstraint.activate([
            section.widthAnchor.constraint(greaterThanOrEqualToConstant: 320),
            stack.widthAnchor.constraint(equalTo: section.widthAnchor)
        ])

        return section
    }

    private func makeHintsRow() -> NSView {
        let hints = NSTextField(labelWithString: "1-5 select    Enter commit    Cmd+Enter rewrite    Tab group    Esc cancel")
        hints.font = .systemFont(ofSize: 11)
        hints.textColor = .tertiaryLabelColor
        hints.lineBreakMode = .byTruncatingTail
        return hints
    }

    private func renderCandidates(
        _ candidates: [EngineCandidate],
        in stack: NSStackView,
        placeholder: String
    ) {
        stack.arrangedSubviews.forEach { view in
            stack.removeArrangedSubview(view)
            view.removeFromSuperview()
        }

        if candidates.isEmpty {
            stack.addArrangedSubview(makePlaceholderRow(placeholder))
            return
        }

        for (index, candidate) in candidates.prefix(5).enumerated() {
            stack.addArrangedSubview(makeCandidateRow(number: index + 1, candidate: candidate))
        }
    }

    private func makeCandidateRow(number: Int, candidate: EngineCandidate) -> NSView {
        let row = NSStackView()
        row.orientation = .horizontal
        row.alignment = .centerY
        row.spacing = 8

        let numberLabel = NSTextField(labelWithString: "\(number)")
        numberLabel.font = .monospacedDigitSystemFont(ofSize: 11, weight: .semibold)
        numberLabel.textColor = .secondaryLabelColor
        numberLabel.alignment = .center
        numberLabel.wantsLayer = true
        numberLabel.layer?.cornerRadius = 4
        numberLabel.layer?.backgroundColor = NSColor.labelColor.withAlphaComponent(0.10).cgColor

        let textLabel = NSTextField(labelWithString: candidate.text)
        textLabel.font = .systemFont(ofSize: 14, weight: .medium)
        textLabel.textColor = .labelColor
        textLabel.lineBreakMode = .byTruncatingTail

        row.addArrangedSubview(numberLabel)
        row.addArrangedSubview(textLabel)

        NSLayoutConstraint.activate([
            numberLabel.widthAnchor.constraint(equalToConstant: 22),
            numberLabel.heightAnchor.constraint(equalToConstant: 20)
        ])

        return row
    }

    private func makePlaceholderRow(_ text: String) -> NSView {
        let label = NSTextField(labelWithString: text)
        label.font = .systemFont(ofSize: 13)
        label.textColor = .tertiaryLabelColor
        return label
    }
}

private final class FlowBarPanel: NSPanel {
    var onKeyDown: ((NSEvent) -> Bool)?

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, onKeyDown?(event) == true {
            return
        }

        super.sendEvent(event)
    }
}

private final class FlowRawTextField: NSTextField {
    var onCommandEnter: (() -> Void)?
    var onEnter: (() -> Void)?
    var onEscape: (() -> Void)?
    var onNumber: ((Int) -> Void)?
    var onTab: (() -> Void)?

    override func keyDown(with event: NSEvent) {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if flags.contains(.command), event.keyCode == 36 {
            onCommandEnter?()
            return
        }

        if flags.isEmpty, event.keyCode == 36 {
            onEnter?()
            return
        }

        if flags.isEmpty, event.keyCode == 53 {
            onEscape?()
            return
        }

        if flags.isEmpty, event.keyCode == 48 {
            onTab?()
            return
        }

        if flags.isEmpty, let characters = event.charactersIgnoringModifiers, characters.count == 1,
           let number = Int(characters), (1...5).contains(number) {
            onNumber?(number)
            return
        }

        super.keyDown(with: event)
    }
}
