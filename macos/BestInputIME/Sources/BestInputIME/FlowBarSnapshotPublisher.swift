import Foundation
#if SWIFT_PACKAGE
import BestInputTransport
#endif

/// launchd queues XPC messages during cold start, so snapshots never need a delayed replay.
final class FlowBarSnapshotPublisher {
    private let send: (Data?) -> Void
    private(set) var latest: FlowBarSnapshot?

    init(send: @escaping (Data?) -> Void = FlowBarSender().send) {
        self.send = send
    }

    func publish(_ snapshot: FlowBarSnapshot) {
        guard !snapshot.requiresInputFocus, !snapshot.rawInput.isEmpty,
              let data = try? JSONEncoder().encode(snapshot) else {
            clear()
            return
        }
        latest = snapshot
        send(data)
    }

    func clear() {
        guard latest != nil else { return }
        latest = nil
        send(nil)
    }
}
