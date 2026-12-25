// A small iPhone-sized browser on Apple's own WebKit, the engine inside Safari on every iPhone. Runs a script of steps and takes pictures.
// The window sits off screen, which WebKit calls hidden, and the page rests while hidden: so we say it is visible.
// usage: iphone URL FOLDER WIDTH HEIGHT [light|dark]    (steps come from steps.js; a self-signed certificate is accepted for localhost only)
import AppKit
import WebKit
let a = CommandLine.arguments, folder = URL(fileURLWithPath: a[2]), size = NSSize(width: Double(a[3])!, height: Double(a[4])!)
final class Run: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    var view: WKWebView!, window: NSWindow!
    override init() {
        super.init()
        let c = WKWebViewConfiguration(); c.websiteDataStore = .nonPersistent()
        c.userContentController.add(self, name: "log")
        c.userContentController.addUserScript(WKUserScript(source: "Object.defineProperty(document,'hidden',{get:()=>false});addEventListener('error',e=>webkit.messageHandlers.log.postMessage('PAGE ERROR '+e.message));addEventListener('unhandledrejection',e=>webkit.messageHandlers.log.postMessage('PAGE ERROR '+e.reason))", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        view = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: c)
        view.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1"
        window = NSWindow(contentRect: NSRect(origin: NSPoint(x: -3000, y: 0), size: size), styleMask: .borderless, backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: a.count > 5 && a[5] == "dark" ? .darkAqua : .aqua); window.contentView = view; window.orderBack(nil)
        view.navigationDelegate = self; view.load(URLRequest(url: URL(string: a[1])!))
    }
    func webView(_ v: WKWebView, didReceive ch: URLAuthenticationChallenge, completionHandler done: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if ch.protectionSpace.host == "localhost", let t = ch.protectionSpace.serverTrust { done(.useCredential, URLCredential(trust: t)) } else { done(.performDefaultHandling, nil) }
    }
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) { print(m.body); fflush(stdout) }
    func webView(_ v: WKWebView, didFail n: WKNavigation!, withError e: Error) { print("LOAD FAILED \(e.localizedDescription)"); exit(1) }
    func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { print("LOAD FAILED \(e.localizedDescription)"); exit(1) }
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) { Task { @MainActor in await steps() } }
    @MainActor func steps() async {
        let js = try! String(contentsOf: folder.appendingPathComponent("steps.js"), encoding: .utf8)
        for (i, part) in js.components(separatedBy: "//---").enumerated() {
            do { if let r = try await view.callAsyncJavaScript(part, contentWorld: .page) { print("step \(i + 1):", r) } } catch { print("STEP \(i + 1) FAILED", error); await picture("failed"); exit(1) }
            await picture("\(i + 1)")
        }
        exit(0)
    }
    @MainActor func picture(_ name: String) async {
        try? await Task.sleep(nanoseconds: 300_000_000)
        if let img = try? await view.takeSnapshot(configuration: nil), let t = img.tiffRepresentation, let b = NSBitmapImageRep(data: t), let p = b.representation(using: .png, properties: [:]) { try? p.write(to: folder.appendingPathComponent(name + ".png")) }
    }
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory); let run = Run(); DispatchQueue.main.asyncAfter(deadline: .now() + 90) { print("TOO SLOW"); exit(1) }; app.run()
