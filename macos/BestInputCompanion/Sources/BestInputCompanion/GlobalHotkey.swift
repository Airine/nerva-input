import Carbon
import Foundation

final class GlobalHotkey: @unchecked Sendable {
    enum RegistrationError: LocalizedError {
        case installEventHandlerFailed(OSStatus)
        case registerHotkeyFailed(OSStatus)

        var errorDescription: String? {
            switch self {
            case .installEventHandlerFailed(let status):
                return "failed to install hotkey event handler: \(status)"
            case .registerHotkeyFailed(let status):
                return "failed to register hotkey: \(status)"
            }
        }
    }

    private static let signature = OSType(0x42494D48) // BIMH
    private static let hotkeyID = UInt32(1)

    private let keyCode: UInt32
    private let modifiers: UInt32
    private let handler: @MainActor () -> Void

    private var eventHandlerRef: EventHandlerRef?
    private var hotkeyRef: EventHotKeyRef?

    init(keyCode: UInt32, modifiers: UInt32, handler: @escaping @MainActor () -> Void) {
        self.keyCode = keyCode
        self.modifiers = modifiers
        self.handler = handler
    }

    deinit {
        unregister()
    }

    func register() throws {
        unregister()

        var eventType = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let installStatus = InstallEventHandler(
            GetApplicationEventTarget(),
            Self.handleHotkeyEvent,
            1,
            &eventType,
            Unmanaged.passUnretained(self).toOpaque(),
            &eventHandlerRef
        )

        guard installStatus == noErr else {
            throw RegistrationError.installEventHandlerFailed(installStatus)
        }

        let hotkeyID = EventHotKeyID(signature: Self.signature, id: Self.hotkeyID)
        let registerStatus = RegisterEventHotKey(
            keyCode,
            modifiers,
            hotkeyID,
            GetApplicationEventTarget(),
            OptionBits(kEventHotKeyNoOptions),
            &hotkeyRef
        )

        guard registerStatus == noErr else {
            unregister()
            throw RegistrationError.registerHotkeyFailed(registerStatus)
        }
    }

    func unregister() {
        if let hotkeyRef {
            UnregisterEventHotKey(hotkeyRef)
            self.hotkeyRef = nil
        }

        if let eventHandlerRef {
            RemoveEventHandler(eventHandlerRef)
            self.eventHandlerRef = nil
        }
    }

    private static let handleHotkeyEvent: EventHandlerUPP = { _, event, userData in
        guard let event, let userData else {
            return OSStatus(eventNotHandledErr)
        }

        var hotkeyID = EventHotKeyID()
        let status = GetEventParameter(
            event,
            EventParamName(kEventParamDirectObject),
            EventParamType(typeEventHotKeyID),
            nil,
            MemoryLayout<EventHotKeyID>.size,
            nil,
            &hotkeyID
        )

        guard status == noErr,
              hotkeyID.signature == GlobalHotkey.signature,
              hotkeyID.id == GlobalHotkey.hotkeyID else {
            return OSStatus(eventNotHandledErr)
        }

        let hotkey = Unmanaged<GlobalHotkey>.fromOpaque(userData).takeUnretainedValue()
        Task { @MainActor in
            hotkey.handler()
        }
        return noErr
    }
}
