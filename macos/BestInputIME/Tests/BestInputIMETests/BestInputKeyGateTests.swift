import XCTest
@testable import BestInputIME

final class BestInputKeyGateTests: XCTestCase {
    func testPrintableLetterFeedsComposition() {
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: "a", keyCode: 0, hasShortcutModifier: false))
    }

    func testDigitFeedsComposition() {
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: "2", keyCode: 19, hasShortcutModifier: false))
    }

    func testHandledControlKeysFeedCompositionDespiteNonPrintableCharacters() {
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: "\r", keyCode: BestInputKeyCode.return, hasShortcutModifier: false))
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: " ", keyCode: BestInputKeyCode.space, hasShortcutModifier: false))
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: "\u{7F}", keyCode: BestInputKeyCode.delete, hasShortcutModifier: false))
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: "\u{1B}", keyCode: BestInputKeyCode.escape, hasShortcutModifier: false))
        XCTAssertTrue(BestInputKeyGate.feedsComposition(characters: "\t", keyCode: BestInputKeyCode.tab, hasShortcutModifier: false))
    }

    func testCommandOrControlShortcutNeverFeedsComposition() {
        // ⌘C / ⌃A must pass through so the host app keeps its shortcuts.
        XCTAssertFalse(BestInputKeyGate.feedsComposition(characters: "c", keyCode: 8, hasShortcutModifier: true))
        XCTAssertFalse(BestInputKeyGate.feedsComposition(characters: "a", keyCode: 0, hasShortcutModifier: true))
    }

    func testArrowAndFunctionKeysDoNotFeedComposition() {
        // AppKit encodes arrow/function keys in the 0xF700–0xF8FF private-use range.
        let leftArrow = String(UnicodeScalar(0xF702)!)
        let f5 = String(UnicodeScalar(0xF708)!)
        XCTAssertFalse(BestInputKeyGate.feedsComposition(characters: leftArrow, keyCode: 123, hasShortcutModifier: false))
        XCTAssertFalse(BestInputKeyGate.feedsComposition(characters: f5, keyCode: 96, hasShortcutModifier: false))
    }

    func testEmptyOrNilCharactersDoNotFeedComposition() {
        XCTAssertFalse(BestInputKeyGate.feedsComposition(characters: nil, keyCode: 999, hasShortcutModifier: false))
        XCTAssertFalse(BestInputKeyGate.feedsComposition(characters: "", keyCode: 999, hasShortcutModifier: false))
    }
}
