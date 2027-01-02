import SwiftUI
import WebKit
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        KiyoViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class KiyoViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(KiyoNativePlugin())
    }
}

/// In tài liệu bằng AirPrint, việc WKWebView không tự làm được.
@objc(KiyoNativePlugin)
final class KiyoNativePlugin: CAPInstancePlugin, CAPBridgedPlugin, WKNavigationDelegate {
    let identifier = "KiyoNativePlugin"
    let jsName = "KiyoNative"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    private var printView: WKWebView?
    private var pending: (call: CAPPluginCall, title: String)?

    @objc func print(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? "KIYO ERP"
        let html = call.getString("html")
        DispatchQueue.main.async {
            guard let html else {
                if let webView = self.bridge?.webView { self.present(webView, title: title, call: call) } else { call.reject("Không có nội dung để in.") }
                return
            }
            let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 794, height: 1123))
            view.navigationDelegate = self
            self.printView = view
            self.pending = (call, title)
            view.loadHTMLString(html, baseURL: nil)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let job = pending else { return }
        pending = nil
        present(webView, title: job.title, call: job.call)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        pending?.call.reject(error.localizedDescription)
        pending = nil
        printView = nil
    }

    private func present(_ view: WKWebView, title: String, call: CAPPluginCall) {
        let controller = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = title
        info.outputType = .general
        controller.printInfo = info
        controller.printFormatter = view.viewPrintFormatter()
        let done: UIPrintInteractionController.CompletionHandler = { [weak self] _, _, error in
            self?.printView = nil
            if let error { call.reject(error.localizedDescription) } else { call.resolve() }
        }
        if UIDevice.current.userInterfaceIdiom == .pad, let host = bridge?.viewController?.view {
            controller.present(from: CGRect(x: host.bounds.midX, y: host.bounds.midY, width: 1, height: 1), in: host, animated: true, completionHandler: done)
        } else {
            controller.present(animated: true, completionHandler: done)
        }
    }
}
