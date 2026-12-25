@preconcurrency import ApplicationServices
import CoreGraphics

struct FocusSnapshot {
    let appPID: pid_t?
    let focusedFrame: CGRect?
    let focusedElement: AXUIElement?
}

final class AccessibilityFocusReader {
    func hasPermission() -> Bool {
        AXIsProcessTrusted()
    }

    func requestPermission() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }

    func capture(promptIfNeeded: Bool = false) -> FocusSnapshot {
        guard hasPermission() else {
            if promptIfNeeded {
                requestPermission()
            }
            return FocusSnapshot(appPID: nil, focusedFrame: nil, focusedElement: nil)
        }

        let systemWideElement = AXUIElementCreateSystemWide()
        var focusedValue: CFTypeRef?
        let focusResult = AXUIElementCopyAttributeValue(
            systemWideElement,
            kAXFocusedUIElementAttribute as CFString,
            &focusedValue
        )

        guard
            focusResult == .success,
            let focusedValue,
            CFGetTypeID(focusedValue) == AXUIElementGetTypeID()
        else {
            return FocusSnapshot(appPID: nil, focusedFrame: nil, focusedElement: nil)
        }

        let focusedElement = focusedValue as! AXUIElement
        return FocusSnapshot(
            appPID: readPID(from: focusedElement),
            focusedFrame: readFocusedFrame(from: focusedElement),
            focusedElement: focusedElement
        )
    }

    func focusedTextElement(in processIdentifier: pid_t?) -> AXUIElement? {
        guard hasPermission(), let processIdentifier else {
            return nil
        }

        let application = AXUIElementCreateApplication(processIdentifier)
        guard
            let root = copyElementAttribute(kAXFocusedWindowAttribute, from: application)
                ?? copyElementAttribute(kAXMainWindowAttribute, from: application)
        else {
            return nil
        }

        return firstTextInput(in: root)
    }

    private func readPID(from element: AXUIElement) -> pid_t? {
        var pid = pid_t()
        guard AXUIElementGetPid(element, &pid) == .success else {
            return nil
        }
        return pid
    }

    private func readFocusedFrame(from element: AXUIElement) -> CGRect? {
        guard
            let position = copyCGPointAttribute(kAXPositionAttribute, from: element),
            let size = copyCGSizeAttribute(kAXSizeAttribute, from: element)
        else {
            return nil
        }

        return CGRect(origin: position, size: size)
    }

    private func copyCGPointAttribute(_ attribute: String, from element: AXUIElement) -> CGPoint? {
        guard let axValue = copyAXValueAttribute(attribute, from: element) else {
            return nil
        }

        var point = CGPoint.zero
        guard AXValueGetValue(axValue, .cgPoint, &point) else {
            return nil
        }
        return point
    }

    private func copyCGSizeAttribute(_ attribute: String, from element: AXUIElement) -> CGSize? {
        guard let axValue = copyAXValueAttribute(attribute, from: element) else {
            return nil
        }

        var size = CGSize.zero
        guard AXValueGetValue(axValue, .cgSize, &size) else {
            return nil
        }
        return size
    }

    private func copyAXValueAttribute(_ attribute: String, from element: AXUIElement) -> AXValue? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard
            result == .success,
            let value,
            CFGetTypeID(value) == AXValueGetTypeID()
        else {
            return nil
        }

        return (value as! AXValue)
    }

    private func copyElementAttribute(_ attribute: String, from element: AXUIElement) -> AXUIElement? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard
            result == .success,
            let value,
            CFGetTypeID(value) == AXUIElementGetTypeID()
        else {
            return nil
        }

        return (value as! AXUIElement)
    }

    private func firstTextInput(in element: AXUIElement, depth: Int = 0) -> AXUIElement? {
        guard depth <= 8 else {
            return nil
        }

        if let role = copyStringAttribute(kAXRoleAttribute, from: element),
           role == kAXTextAreaRole || role == kAXTextFieldRole {
            return element
        }

        for child in copyChildren(from: element) {
            if let textInput = firstTextInput(in: child, depth: depth + 1) {
                return textInput
            }
        }

        return nil
    }

    private func copyStringAttribute(_ attribute: String, from element: AXUIElement) -> String? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard result == .success, let value else {
            return nil
        }

        return value as? String
    }

    private func copyChildren(from element: AXUIElement) -> [AXUIElement] {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value)
        guard result == .success, let children = value as? [AXUIElement] else {
            return []
        }

        return children
    }
}
