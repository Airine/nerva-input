@preconcurrency import ApplicationServices
import Foundation

struct AccessibilityTextInserter {
    func insert(_ text: String, into element: AXUIElement) -> Bool {
        let selectedTextResult = AXUIElementSetAttributeValue(
            element,
            kAXSelectedTextAttribute as CFString,
            text as CFTypeRef
        )
        if selectedTextResult == .success {
            return true
        }

        return replaceSelectedRange(in: element, with: text)
    }

    private func replaceSelectedRange(in element: AXUIElement, with text: String) -> Bool {
        guard
            let currentValue = copyStringAttribute(kAXValueAttribute, from: element),
            let selectedRange = copyCFRangeAttribute(kAXSelectedTextRangeAttribute, from: element)
        else {
            return false
        }

        let nsValue = currentValue as NSString
        let clampedLocation = max(0, min(selectedRange.location, nsValue.length))
        let clampedLength = max(0, min(selectedRange.length, nsValue.length - clampedLocation))
        let updated = nsValue.replacingCharacters(
            in: NSRange(location: clampedLocation, length: clampedLength),
            with: text
        )

        let valueResult = AXUIElementSetAttributeValue(
            element,
            kAXValueAttribute as CFString,
            updated as CFTypeRef
        )
        guard valueResult == .success else {
            return false
        }

        var insertionPoint = CFRange(location: clampedLocation + (text as NSString).length, length: 0)
        guard let axRange = AXValueCreate(.cfRange, &insertionPoint) else {
            return true
        }

        _ = AXUIElementSetAttributeValue(
            element,
            kAXSelectedTextRangeAttribute as CFString,
            axRange
        )
        return true
    }

    private func copyStringAttribute(_ attribute: String, from element: AXUIElement) -> String? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard result == .success, let value else {
            return nil
        }

        return value as? String
    }

    private func copyCFRangeAttribute(_ attribute: String, from element: AXUIElement) -> CFRange? {
        var value: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
        guard
            result == .success,
            let value,
            CFGetTypeID(value) == AXValueGetTypeID()
        else {
            return nil
        }

        var range = CFRange()
        guard AXValueGetValue((value as! AXValue), .cfRange, &range) else {
            return nil
        }
        return range
    }
}
