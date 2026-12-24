import SafariServices
import SwiftUI

@main
struct StylusApp: App {
    var body: some Scene {
        Window("Stylus", id: "main") {
            ContentView()
        }
        .windowResizability(.contentSize)
    }
}

/// Safari extensions are installed by an app that contains them, so all this one does
/// is register the extension when launched and help the user to enable it.
struct ContentView: View {
    private static let extensionID = Bundle.main.bundleIdentifier! + ".Extension"

    @Environment(\.scenePhase) private var scenePhase
    @State private var isEnabled: Bool?
    @State private var errorText: String?

    var body: some View {
        VStack(spacing: 16) {
            Image(nsImage: NSApp.applicationIconImage)
                .accessibilityHidden(true)
            Text(status)
                .font(.headline)
            Text("After enabling it, choose “Always Allow on Every Website” so that your styles can be applied.")
                .foregroundStyle(.secondary)
            if let errorText {
                Text(errorText)
                    .foregroundStyle(.red)
                    .textSelection(.enabled)
            }
            Button("Open Safari Extension Settings", action: openSettings)
                .keyboardShortcut(.defaultAction)
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(32)
        .frame(width: 420)
        .task(id: scenePhase) { await refresh() }
    }

    private var status: String {
        switch isEnabled {
        case true?: "Stylus is enabled in Safari."
        case false?: "Stylus is not enabled in Safari yet."
        case nil: "Enable Stylus in Safari’s extension settings."
        }
    }

    private func refresh() async {
        do {
            isEnabled = try await SFSafariExtensionManager
                .stateOfSafariExtension(withIdentifier: Self.extensionID).isEnabled
            errorText = nil
        } catch {
            // Safari doesn't know the extension e.g. it's unsigned and those are not allowed
            isEnabled = nil
            errorText = "Safari can’t see the extension. If this build is unsigned, turn on "
                + "“Allow unsigned extensions” in Safari’s Developer settings. "
                + "(\(error.localizedDescription))"
        }
    }

    private func openSettings() {
        Task {
            do {
                try await SFSafariApplication.showPreferencesForExtension(withIdentifier: Self.extensionID)
            } catch {
                errorText = error.localizedDescription
            }
        }
    }
}
