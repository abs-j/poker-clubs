import SwiftUI
import Capacitor
import WebKit

/// The bridge view controller with the web-view behaviour tuned to feel like an app, not a browser tab.
final class PokerClubsViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView = webView else { return }
        // Make the page draw edge to edge and report safe-area insets, even if the deployed site predates
        // its own viewport-fit=cover (index.html does the same once deployed).
        let viewport = """
        (function () {
          var m = document.querySelector('meta[name="viewport"]');
          if (!m) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
          m.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');
          document.documentElement.classList.add('native-app');
          // Scroll inside #root, not the web view, so fixed bars stay put (index.css has the same rules).
          var style = document.createElement('style');
          style.textContent = 'html.native-app, html.native-app body { height: 100%; overflow: hidden; }' +
            ' html.native-app #root { height: 100%; overflow-y: auto; overscroll-behavior: none; }';
          document.head.appendChild(style);
        })();
        """
        webView.configuration.userContentController.addUserScript(
            WKUserScript(source: viewport, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        webView.allowsBackForwardNavigationGestures = true   // edge swipe goes back, like a native nav stack
        webView.allowsLinkPreview = false                     // no long-press link previews
        webView.scrollView.bounces = false                    // no rubber-band past the top and bottom
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0x09 / 255, green: 0x10 / 255, blue: 0x0d / 255, alpha: 1)
        webView.scrollView.backgroundColor = webView.backgroundColor
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        PokerClubsViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
