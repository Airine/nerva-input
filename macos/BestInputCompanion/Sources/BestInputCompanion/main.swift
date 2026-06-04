import Foundation

let url = URL(string: "http://127.0.0.1:8765/health")!
let semaphore = DispatchSemaphore(value: 0)

URLSession.shared.dataTask(with: url) { data, _, error in
    defer { semaphore.signal() }

    if let error {
        print("BestInput engine offline: \(error.localizedDescription)")
        return
    }

    if let data, let text = String(data: data, encoding: .utf8) {
        print(text)
    }
}.resume()

_ = semaphore.wait(timeout: .now() + 2)
