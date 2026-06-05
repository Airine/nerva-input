import ApplicationServices
import CoreGraphics

struct FocusSnapshot {
    let appPID: pid_t?
    let focusedFrame: CGRect?
}

final class AccessibilityFocusReader {
    func hasPermission() -> Bool {
        AXIsProcessTrusted()
    }

    func requestPermission() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }

    func capture() -> FocusSnapshot {
        guard hasPermission() else {
            requestPermission()
            return FocusSnapshot(appPID: nil, focusedFrame: nil)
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
            let focusedElement = focusedValue,
            CFGetTypeID(focusedElement) == AXUIElementGetTypeID()
        else {
            return FocusSnapshot(appPID: nil, focusedFrame: nil)
        }

        let element = focusedElement as! AXUIElement
        let pid = readPID(from: element)
        let frame = readFocusedFrame(from: element)

        return FocusSnapshot(appPID: pid, focusedFrame: frame)
    }

    private func readPID(from element: AXUIElement) -> pid_t? {
        var pid = pid_t()
        let result = AXUIElementGetPid(element, &pid)
        guard result == .success else {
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

}
