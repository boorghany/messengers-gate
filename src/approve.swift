// messengers-gate-approve: asks the person at this Mac to approve one chat read request.
// Usage: messengers-gate-approve --messenger <name> --chat <hint> --candidates <json array>
//        --minutes <n> --reason <text> [--timeout <sec>] [--photos 1]
// Prints one JSON line: {"approved":true,"minutes":N,"candidate":i,"photos":bool} or {"approved":false,"why":"..."}
// With --photos 1 a checkbox (on by default) lets the person decide whether photos are sent too.
// Return/Esc, closing, "none of these" or no answer before the timeout all mean deny.

import AppKit

func arg(_ name: String) -> String? {
    let a = CommandLine.arguments
    guard let i = a.firstIndex(of: name), i + 1 < a.count else { return nil }
    return a[i + 1]
}

func emit(_ obj: [String: Any]) -> Never {
    let data = try! JSONSerialization.data(withJSONObject: obj)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
    exit(0)
}

func fa(_ n: Int) -> String {
    String(String(n).map { c in c.wholeNumberValue.map { Character(UnicodeScalar(0x06F0 + $0)!) } ?? c })
}

func fmtMinutes(_ m: Int) -> String {
    if m < 60 { return "\(fa(m)) دقیقه" }
    if m % 60 == 0 { return "\(fa(m / 60)) ساعت" }
    return "\(fa(m / 60)) ساعت و \(fa(m % 60)) دقیقه"
}

guard let hint = arg("--chat"), let minStr = arg("--minutes"), let requested = Int(minStr), requested > 0 else {
    emit(["approved": false, "why": "bad arguments"])
}
let reason = arg("--reason") ?? ""
let messenger = arg("--messenger") ?? "پیام‌رسان"
let timeout = Double(arg("--timeout") ?? "120") ?? 120
let photosRequested = arg("--photos") == "1"
var candidates: [String] = [hint]
if let raw = arg("--candidates"), let d = raw.data(using: .utf8),
   let arr = try? JSONSerialization.jsonObject(with: d) as? [String] {
    candidates = arr
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

// Auto-deny on a background queue: the main queue is blocked while the modal window runs.
DispatchQueue.global().asyncAfter(deadline: .now() + timeout) {
    emit(["approved": false, "why": "timeout"])
}

// --- layout helpers (right-to-left, larger text) ---
let bodyFont = NSFont.systemFont(ofSize: 16)
let width: CGFloat = 380

func label(_ text: String, font: NSFont = bodyFont, color: NSColor = .labelColor) -> NSTextField {
    let l = NSTextField(wrappingLabelWithString: text)
    l.font = font
    l.textColor = color
    l.alignment = .right
    l.baseWritingDirection = .rightToLeft
    l.preferredMaxLayoutWidth = width
    l.widthAnchor.constraint(equalToConstant: width).isActive = true
    return l
}

func popup(_ items: [String]) -> NSPopUpButton {
    let p = NSPopUpButton(frame: .zero, pullsDown: false)
    p.font = NSFont.systemFont(ofSize: 15)
    p.controlSize = .large
    p.addItems(withTitles: items)
    p.userInterfaceLayoutDirection = .rightToLeft
    p.widthAnchor.constraint(equalToConstant: width).isActive = true
    return p
}

DispatchQueue.main.async {
    app.activate(ignoringOtherApps: true)

    let chatPopup = popup(candidates + ["هیچ‌کدام"])
    var choices = [5, 15, 30, 60, 120, 360, 720, 1440].filter { $0 < requested }
    choices.append(requested)
    choices.reverse()
    let windowPopup = popup(choices.map { fmtMinutes($0) + " اخیر" })

    var rows: [NSView] = [label("\u{200F}درخواست Claude برای خواندن پیام‌های \(messenger)", font: .boldSystemFont(ofSize: 18))]
    if !reason.isEmpty { rows.append(label(reason, color: .secondaryLabelColor)) }
    rows.append(chatPopup)
    rows.append(windowPopup)
    let photosBox = NSButton(checkboxWithTitle: "عکس‌های این بازه هم فرستاده شود", target: nil, action: nil)
    photosBox.font = bodyFont
    photosBox.state = .on
    photosBox.userInterfaceLayoutDirection = .rightToLeft
    photosBox.alignment = .right
    photosBox.widthAnchor.constraint(equalToConstant: width).isActive = true
    if photosRequested { rows.append(photosBox) }

    let stack = NSStackView(views: rows)
    stack.orientation = .vertical
    stack.alignment = .trailing
    stack.spacing = 12
    stack.userInterfaceLayoutDirection = .rightToLeft
    stack.translatesAutoresizingMaskIntoConstraints = false
    let fit = stack.fittingSize
    stack.frame = NSRect(x: 0, y: 0, width: width, height: fit.height)

    let alert = NSAlert()
    alert.alertStyle = .informational
    alert.messageText = ""
    alert.informativeText = ""
    // App icon from the bundle (helper lives in Contents/Resources/app/bin).
    let exe = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
    let icns = exe.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("AppIcon.icns")
    if let icon = NSImage(contentsOf: icns) { alert.icon = icon }
    alert.accessoryView = stack
    alert.addButton(withTitle: "رد")       // first = default (Return) = safe choice
    alert.addButton(withTitle: "تأیید")
    for b in alert.buttons { b.font = NSFont.systemFont(ofSize: 15); b.controlSize = .large }
    alert.window.level = .floating
    alert.window.contentView?.userInterfaceLayoutDirection = .rightToLeft

    // Development aid: MG_SNAPSHOT=/path.png renders the window to a file and denies.
    if let snap = ProcessInfo.processInfo.environment["MG_SNAPSHOT"], let view = alert.window.contentView {
        alert.layout()
        if let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
            view.cacheDisplay(in: view.bounds, to: rep)
            try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: snap))
        }
        emit(["approved": false, "why": "snapshot"])
    }

    let resp = alert.runModal()
    guard resp == .alertSecondButtonReturn else { emit(["approved": false, "why": "denied"]) }
    let pick = chatPopup.indexOfSelectedItem
    guard pick < candidates.count else { emit(["approved": false, "why": "no matching chat chosen"]) }
    emit(["approved": true, "minutes": choices[windowPopup.indexOfSelectedItem], "candidate": pick,
          "photos": photosRequested && photosBox.state == .on])
}

app.run()
