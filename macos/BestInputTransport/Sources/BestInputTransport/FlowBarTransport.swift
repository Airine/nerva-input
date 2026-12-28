import Foundation
import Security

/// The launch agent starts on demand. Never broadcast keystrokes in a distributed notification.
@objc(BestInputFlowBarRemote)
protocol FlowBarRemote {
    func display(_ payload: Data?)
    func decode(_ request: Data, reply: @escaping DecodeReply)
}

public typealias DecodeReply = @Sendable (Data?) -> Void
public typealias DecodeHandler = @Sendable (Data, @escaping DecodeReply) -> Void

public enum FlowBarPeer {
    public static let service = "com.bestinput.companion.flowbar"
    public static let ime = "com.bestinput.inputmethod.bestinput"
    public static let companion = "com.bestinput.companion"

    public static func signedRequirement(for identifier: String) -> String? {
        requirement(for: identifier)
    }

    static let ownTeam: String? = {
        var code: SecCode?
        var staticCode: SecStaticCode?
        var signature: CFDictionary?
        guard SecCodeCopySelf([], &code) == errSecSuccess, let code,
              SecCodeCopyStaticCode(code, [], &staticCode) == errSecSuccess, let staticCode,
              SecCodeCopySigningInformation(staticCode, SecCSFlags(rawValue: kSecCSSigningInformation), &signature) == errSecSuccess,
              let values = signature as? [String: Any] else { return nil }
        return values[kSecCodeInfoTeamIdentifier as String] as? String
    }()

    static func requirement(for identifier: String, team: String? = ownTeam) -> String? {
        guard [ime, companion].contains(identifier), let team,
              team.range(of: "^[A-Z0-9]{10}$", options: .regularExpression) != nil else {
            return nil
        }
        return #"anchor apple generic and identifier "\#(identifier)" and certificate leaf[subject.OU] = "\#(team)""#
    }
}

/// Only the IME creates this endpoint. A missing or unsigned companion leaves marked text intact.
public final class FlowBarSender {
    private let makeConnection: () -> NSXPCConnection?
    private var connection: NSXPCConnection?

    public convenience init() {
        self.init {
            guard let peer = FlowBarPeer.requirement(for: FlowBarPeer.companion) else { return nil }
            let connection = NSXPCConnection(machServiceName: FlowBarPeer.service)
            connection.setCodeSigningRequirement(peer)
            return connection
        }
    }

    init(makeConnection: @escaping () -> NSXPCConnection?) {
        self.makeConnection = makeConnection
    }

    deinit { connection?.invalidate() }

    public func send(_ data: Data?) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard data != nil || connection != nil else { return }
        proxy(onError: {})?.display(data)
    }

    public func decode(_ data: Data, reply: @escaping DecodeReply) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard data.count < 64 * 1024, let peer = proxy(onError: { reply(nil) }) else {
            reply(nil)
            return
        }
        peer.decode(data, reply: reply)
    }

    private func proxy(onError: @escaping () -> Void) -> FlowBarRemote? {
        if connection == nil, let newConnection = makeConnection() {
            newConnection.remoteObjectInterface = NSXPCInterface(with: FlowBarRemote.self)
            newConnection.invalidationHandler = { [weak self, weak newConnection] in
                DispatchQueue.main.async { [weak self, weak newConnection] in
                    if self?.connection === newConnection { self?.connection = nil }
                }
            }
            connection = newConnection
            newConnection.resume()
        }
        return connection?.remoteObjectProxyWithErrorHandler { _ in
            onError()
        } as? FlowBarRemote
    }
}

private final class ExportedDisplay: NSObject, FlowBarRemote {
    let deliver: @Sendable (Data?) -> Void

    let handler: DecodeHandler

    init(decode: @escaping DecodeHandler, deliver: @escaping @Sendable (Data?) -> Void) {
        self.handler = decode
        self.deliver = deliver
    }

    func decode(_ request: Data, reply: @escaping DecodeReply) {
        guard request.count < 64 * 1024, !request.contains(10) else {
            reply(nil)
            return
        }
        handler(request, reply)
    }

    func display(_ payload: Data?) {
        guard (payload?.count ?? 0) <= 128 * 1024 else { return }
        deliver(payload)
    }
}

@MainActor
public final class FlowBarReceiver: NSObject, NSXPCListenerDelegate {
    public typealias Handler = @MainActor @Sendable (Data?) -> Void

    private let listener: NSXPCListener
    private let handler: Handler
    private var visibleOwner: UUID?

    private nonisolated let decode: DecodeHandler

    public convenience init?(decode: @escaping DecodeHandler, handler: @escaping Handler) {
        guard let peer = FlowBarPeer.requirement(for: FlowBarPeer.ime) else { return nil }
        let listener = NSXPCListener(machServiceName: FlowBarPeer.service)
        listener.setConnectionCodeSigningRequirement(peer)
        self.init(listener: listener, decode: decode, handler: handler)
    }

    init(listener: NSXPCListener, decode: @escaping DecodeHandler = { _, reply in reply(nil) }, handler: @escaping Handler) {
        self.decode = decode
        self.listener = listener
        self.handler = handler
        super.init()
        listener.delegate = self
        listener.resume()
    }

    deinit { listener.invalidate() }

    nonisolated public func listener(_ listener: NSXPCListener, shouldAcceptNewConnection connection: NSXPCConnection) -> Bool {
        guard connection.effectiveUserIdentifier == getuid() else { return false }
        let owner = UUID()
        let display = ExportedDisplay(decode: decode) { [weak self] payload in
            // XPC orders calls on each connection. Keep display and clear in that same order.
            DispatchQueue.main.async { [weak self] in
                guard let self, payload != nil || self.visibleOwner == owner else { return }
                self.visibleOwner = payload == nil ? nil : owner
                self.handler(payload)
            }
        }
        connection.exportedInterface = NSXPCInterface(with: FlowBarRemote.self)
        connection.exportedObject = display
        connection.invalidationHandler = { display.display(nil) }
        connection.resume()
        return true
    }
}

/// The signed, length-limited XPC method carries both legacy {"raw":...} and these frames.
/// No endpoint, path on disk, API key or process argument is accepted from the IME.
public struct EngineFrame: Codable, Sendable {
    public enum Route: String, Codable, Sendable {
        case decode = "/decode", rerank = "/rerank", rewrite = "/rewrite", cancel = "/cancel"
    }

    public struct Body: Codable, Sendable {
        public var raw: String?
        public var text: String?
        public var candidates: [String]?
        public var protected_english_spans: [String]?
        public var target: UUID?
        public init() {}
    }

    public let id: UUID
    public let path: Route
    public var body: Body

    public init(_ path: Route, id: UUID = UUID(), body: Body = Body()) {
        self.id = id
        self.path = path
        self.body = body
    }
}

public enum RewriteState: String, Codable, Sendable {
    case loading, ready, unavailable, timeout, rejected, warming
}
