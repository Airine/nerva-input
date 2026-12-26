import Foundation
import Security
import XCTest
@testable import BestInputTransport

final class FlowBarTransportTests: XCTestCase {
    func testMissingOrMalformedIdentityFailsClosed() {
        XCTAssertNil(FlowBarPeer.requirement(for: FlowBarPeer.ime, team: nil))
        XCTAssertNil(FlowBarPeer.requirement(for: FlowBarPeer.companion, team: "bad"))
        XCTAssertNil(FlowBarPeer.requirement(for: "wrong", team: "ABCDEF1234"))
        XCTAssertTrue(FlowBarPeer.requirement(for: FlowBarPeer.ime, team: "ABCDEF1234")?.contains("anchor apple generic") == true)
    }

    func testMacOSAcceptsCompiledPeerRequirements() throws {
        for identifier in [FlowBarPeer.ime, FlowBarPeer.companion] {
            let source = try XCTUnwrap(FlowBarPeer.requirement(for: identifier, team: "ABCDEF1234"))
            var requirement: SecRequirement?
            XCTAssertEqual(SecRequirementCreateWithString(source as CFString, [], &requirement), errSecSuccess)
            XCTAssertNotNil(requirement)
        }
    }

    @MainActor
    func testAnonymousXPCPreservesOrderAndClearsWithoutOpeningAnApp() async {
        let listener = NSXPCListener.anonymous()
        let delivered = expectation(description: "received two snapshots followed by clear")
        var snapshots: [Data?] = []
        let receiver = FlowBarReceiver(listener: listener) { payload in
            snapshots.append(payload)
            if snapshots.count == 3 { delivered.fulfill() }
        }
        let sender = FlowBarSender { NSXPCConnection(listenerEndpoint: listener.endpoint) }
        let first = Data("first".utf8)
        let latest = Data("latest".utf8)
        sender.send(nil)
        sender.send(first)
        sender.send(Data(repeating: 1, count: 130 * 1024))
        sender.send(latest)
        sender.send(nil)
        await fulfillment(of: [delivered], timeout: 3)
        XCTAssertEqual(snapshots, [first, latest, nil])
        withExtendedLifetime((sender, receiver)) {}
    }

    @MainActor
    func testAnonymousDecodeRepliesAndRejectsMultipleFrames() async {
        let listener = NSXPCListener.anonymous()
        let receiver = FlowBarReceiver(listener: listener, decode: { data, reply in reply(data) }) { _ in }
        let sender = FlowBarSender { NSXPCConnection(listenerEndpoint: listener.endpoint) }
        let response = expectation(description: "only one frame per message")
        response.expectedFulfillmentCount = 3
        let data = Data(#"{"raw":"wo"}"#.utf8)
        sender.decode(data) { value in
            XCTAssertEqual(value, data)
            response.fulfill()
        }
        for invalid in [Data("one\ntwo".utf8), Data(repeating: 0, count: 64 * 1024)] {
            sender.decode(invalid) { value in
                XCTAssertNil(value)
                response.fulfill()
            }
        }
        await fulfillment(of: [response], timeout: 3)
        withExtendedLifetime((sender, receiver)) {}
    }
}
