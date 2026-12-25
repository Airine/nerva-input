import Foundation

enum FlowTargetApplication {
    static func resolve(
        accessibilityPID: pid_t?,
        frontmostPID: pid_t?,
        currentPID: pid_t = ProcessInfo.processInfo.processIdentifier
    ) -> pid_t? {
        for pid in [accessibilityPID, frontmostPID].compactMap({ $0 }) where pid != currentPID {
            return pid
        }

        return nil
    }
}
