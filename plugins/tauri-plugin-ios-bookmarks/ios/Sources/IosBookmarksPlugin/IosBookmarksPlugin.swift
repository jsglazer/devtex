import BookmarkCore
import SwiftRs
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

class PathArgs: Decodable {
  let path: String
}

class WriteArgs: Decodable {
  let path: String
  let data: String
}

class PrintPdfArgs: Decodable {
  let data: String
  let name: String
}

/// DevTex vault access on iOS/iPadOS.
class IosBookmarksPlugin: Plugin, UIDocumentPickerDelegate {
  private let vault = VaultBookmarks(storage: UserDefaultsBookmarkStorage(), resolver: SystemBookmarkResolver())
  private var pendingPick: Invoke?
  private weak var webView: WKWebView?

  /// Called when the plugin is registered at app start: restore and start access
  /// to the saved vault BEFORE any filesystem command can run.
  override func load(webview: WKWebView) {
    webView = webview
    _ = vault.restore()
  }

  @objc public func restore(_ invoke: Invoke) {
    if let r = vault.restore() {
      invoke.resolve(["path": r.url.path, "refreshed": r.refreshed])
    } else {
      invoke.resolve(["path": NSNull(), "refreshed": false])
    }
  }

  @objc public func pickFolder(_ invoke: Invoke) {
    DispatchQueue.main.async {
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder], asCopy: false)
      picker.allowsMultipleSelection = false
      picker.delegate = self
      self.pendingPick = invoke
      self.manager.viewController?.present(picker, animated: true)
    }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    guard let invoke = pendingPick else { return }
    pendingPick = nil
    guard let url = urls.first else { invoke.resolve(["path": NSNull(), "refreshed": false]); return }
    do {
      let u = try vault.adopt(url)
      invoke.resolve(["path": u.path, "refreshed": false])
    } catch {
      invoke.reject("Could not access the folder: \(error)")
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    pendingPick?.resolve(["path": NSNull(), "refreshed": false])
    pendingPick = nil
  }

  private func checked(_ path: String, _ invoke: Invoke) -> URL? {
    guard vault.contains(path) else {
      invoke.reject("Path is outside the vault folder")
      return nil
    }
    return URL(fileURLWithPath: path)
  }

  @objc public func readFile(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PathArgs.self)
    guard let url = checked(args.path, invoke) else { return }
    do {
      let data = try CoordinatedIO.read(url)
      invoke.resolve(["data": data.map { $0.base64EncodedString() } as Any? ?? NSNull()])
    } catch { invoke.reject("\(error)") }
  }

  @objc public func writeFile(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WriteArgs.self)
    guard let url = checked(args.path, invoke) else { return }
    guard let data = Data(base64Encoded: args.data) else { invoke.reject("invalid base64"); return }
    do {
      try CoordinatedIO.write(data, to: url)
      invoke.resolve()
    } catch { invoke.reject("\(error)") }
  }

  @objc public func stat(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PathArgs.self)
    guard let url = checked(args.path, invoke) else { return }
    do {
      let m = try CoordinatedIO.mtimeMs(url)
      invoke.resolve(["mtimeMs": m as Any? ?? NSNull()])
    } catch { invoke.reject("\(error)") }
  }

  @objc public func list(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PathArgs.self)
    guard let url = checked(args.path, invoke) else { return }
    do {
      invoke.resolve(["files": try CoordinatedIO.list(url)])
    } catch { invoke.reject("\(error)") }
  }
}

// MARK: - Printing (Update011)

extension IosBookmarksPlugin {
  /// Show the system print sheet; resolves once it is on screen (not when printing ends).
  private func presentPrint(_ configure: (UIPrintInteractionController) -> Void, _ invoke: Invoke) {
    let pc = UIPrintInteractionController.shared
    let info = UIPrintInfo(dictionary: nil)
    info.outputType = .general
    info.jobName = "DevTex"
    pc.printInfo = info
    pc.printFormatter = nil
    pc.printingItem = nil
    configure(pc)
    if UIDevice.current.userInterfaceIdiom == .pad, let wv = webView {
      // iPad: a popover anchored at the top centre of the window
      let r = CGRect(x: wv.bounds.midX, y: wv.bounds.minY + 44, width: 1, height: 1)
      pc.present(from: r, in: wv, animated: true, completionHandler: nil)
    } else {
      pc.present(animated: true, completionHandler: nil)
    }
    invoke.resolve()
  }

  /// Print what the webview shows (the page's print stylesheet decides what that is).
  @objc public func printView(_ invoke: Invoke) {
    DispatchQueue.main.async {
      guard let wv = self.webView else { invoke.reject("No webview to print"); return }
      self.presentPrint({ pc in
        let f = wv.viewPrintFormatter()
        f.perPageContentInsets = UIEdgeInsets(top: 36, left: 36, bottom: 36, right: 36)
        pc.printFormatter = f
      }, invoke)
    }
  }

  /// Print a PDF (base64), as the system prints PDFs.
  @objc public func printPdf(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PrintPdfArgs.self)
    guard let data = Data(base64Encoded: args.data) else { invoke.reject("invalid base64"); return }
    guard UIPrintInteractionController.canPrint(data) else { invoke.reject("This PDF can't be printed"); return }
    DispatchQueue.main.async {
      self.presentPrint({ pc in
        pc.printInfo?.jobName = args.name
        pc.printingItem = data
      }, invoke)
    }
  }
}

@_cdecl("init_plugin_ios_bookmarks")
public func initPlugin() -> Plugin {
  return IosBookmarksPlugin()
}
