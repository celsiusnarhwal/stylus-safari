import SafariServices

/// Required by the extension point. Stylus doesn't use native messaging, so requests get no reply.
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: nil)
    }
}
