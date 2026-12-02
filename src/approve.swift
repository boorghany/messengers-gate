// messengers-gate-approve: asks the person at this Mac to approve one chat read request.
// Usage: messengers-gate-approve --messenger <name> --chat <hint> --candidates <json array>
//        --reason <text> [--timeout <sec>]
//        read:      [--action read] --minutes <n> [--photos 1]
//        draft/send: --action draft|send --text <exact message text>
//        readdraft:  --action readdraft
//        sendfile:   --action sendfile --file-name <n> --file-path <real path> --file-size <text> --file-sha <hex>
//                    --file-kind photo|video|document [--preview <image path>] [--text <caption>]
// Prints one JSON line: {"approved":true,"minutes":N,"candidate":i,"photos":bool} (minutes/photos only for
// read) or {"approved":false,"why":"..."}. For draft/send the text is shown read-only: it cannot be edited here,
// so what is approved is exactly what the gate writes.
// With --photos 1 a checkbox (on by default) lets the person decide whether photos are sent too.
// The approve button is drawn blue (accent) but has no key equivalent, so it needs a click; Return does
// nothing. Esc, the deny button, closing, "none of these" or no answer before the timeout all mean deny.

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
    if m == 525600 { return "۱ سال" }
    if m >= 43200 && m % 43200 == 0 { return "\(fa(m / 43200)) ماه" }
    if m >= 1440 && m % 1440 == 0 { return "\(fa(m / 1440)) روز" }
    if m % 60 == 0 { return "\(fa(m / 60)) ساعت" }
    return "\(fa(m / 60)) ساعت و \(fa(m % 60)) دقیقه"
}

let action = arg("--action") ?? "read"
let messageText = arg("--text") ?? ""
let requested = Int(arg("--minutes") ?? "") ?? 0
let maxMinutes = max(Int(arg("--max-minutes") ?? "") ?? requested, requested)
let fileName = arg("--file-name") ?? ""
let filePath = arg("--file-path") ?? ""
let fileSize = arg("--file-size") ?? ""
let fileSha = arg("--file-sha") ?? ""
let fileKind = arg("--file-kind") ?? "document"
let previewPath = arg("--preview")
guard let hint = arg("--chat"), ["read", "draft", "send", "readdraft", "sendfile"].contains(action),
      action != "read" || requested > 0, !["draft", "send"].contains(action) || !messageText.isEmpty,
      action != "sendfile" || (!fileName.isEmpty && !filePath.isEmpty && fileSha.count == 64) else {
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
    // The person may shorten or lengthen the window, up to maxMinutes; the requested one is preselected.
    let standard = [5, 15, 30, 60, 120, 360, 720, 1440, 2880, 4320, 10080, 43200, 129600, 259200, 388800, 525600]
    let choices = Array(Set(standard.filter { $0 <= maxMinutes } + [requested])).sorted(by: >)
    let windowPopup = popup(choices.map { fmtMinutes($0) + " اخیر" })
    windowPopup.selectItem(at: choices.firstIndex(of: requested) ?? 0)

    let titles = ["read": "خواندن پیام‌های", "readdraft": "خواندن پیش‌نویس در", "draft": "نوشتن پیش‌نویس در", "send": "ارسال پیام در",
                  "sendfile": "ارسال فایل در"]
    var rows: [NSView] = [label("\u{200F}درخواست Claude برای \(titles[action]!) \(messenger)", font: .boldSystemFont(ofSize: 18))]
    if !reason.isEmpty { rows.append(label(reason, color: .secondaryLabelColor)) }
    let sending = action == "send" || action == "sendfile"
    if sending || action == "draft" { rows.append(label(sending ? "گیرنده:" : "گفتگو:", font: .boldSystemFont(ofSize: 15))) }
    rows.append(chatPopup)
    if action == "read" { rows.append(windowPopup) }
    if action == "sendfile" {
        let kinds = ["photo": "عکسی", "video": "ویدیویی", "document": "فایلی"]
        rows.append(label("\(kinds[fileKind] ?? "فایلی") که ارسال می‌شود:", font: .boldSystemFont(ofSize: 15)))
        // File names and paths are left-to-right; show them in their own LTR labels.
        for (text, font) in [(fileName, NSFont.boldSystemFont(ofSize: 15)), (filePath, NSFont.systemFont(ofSize: 12))] {
            let l = label(text, font: font, color: font.pointSize < 13 ? .secondaryLabelColor : .labelColor)
            l.alignment = .left
            l.baseWritingDirection = .leftToRight
            l.lineBreakMode = .byCharWrapping
            rows.append(l)
        }
        rows.append(label("\u{200F}حجم: \u{2066}\(fileSize)\u{2069}"))
        let sha = label("SHA-256: " + String(fileSha.prefix(16)) + "…", font: .monospacedSystemFont(ofSize: 12, weight: .regular),
                        color: .secondaryLabelColor)
        sha.alignment = .left
        sha.baseWritingDirection = .leftToRight
        rows.append(sha)
        if let p = previewPath, let img = NSImage(contentsOfFile: p), img.size.width > 0 {
            let h = min(200, width * img.size.height / img.size.width)
            let iv = NSImageView(image: img)
            iv.imageScaling = .scaleProportionallyUpOrDown
            iv.widthAnchor.constraint(equalToConstant: width).isActive = true
            iv.heightAnchor.constraint(equalToConstant: h).isActive = true
            rows.append(iv)
        }
    }
    if action == "send" || action == "draft" || (action == "sendfile" && !messageText.isEmpty) {
        rows.append(label(action == "send" ? "متنی که ارسال می‌شود:" : action == "sendfile" ? "توضیح همراه فایل:" : "متن پیش‌نویس:",
                          font: .boldSystemFont(ofSize: 15)))
        let tv = NSTextView(frame: NSRect(x: 0, y: 0, width: width - 4, height: 10))
        tv.string = messageText
        tv.font = bodyFont
        tv.isEditable = false
        tv.isSelectable = true
        tv.baseWritingDirection = .natural
        tv.alignment = .natural
        tv.textContainerInset = NSSize(width: 6, height: 6)
        tv.isVerticallyResizable = true
        tv.textContainer?.widthTracksTextView = true
        tv.layoutManager?.ensureLayout(for: tv.textContainer!)
        let used = tv.layoutManager?.usedRect(for: tv.textContainer!).height ?? 40
        let sv = NSScrollView(frame: NSRect(x: 0, y: 0, width: width, height: min(220, used + 16)))
        sv.documentView = tv
        sv.hasVerticalScroller = used + 16 > 220
        sv.borderType = .bezelBorder
        sv.widthAnchor.constraint(equalToConstant: width).isActive = true
        sv.heightAnchor.constraint(equalToConstant: min(220, used + 16)).isActive = true
        rows.append(sv)
    }
    let photosBox = NSButton(checkboxWithTitle: "عکس‌های این بازه هم فرستاده شود", target: nil, action: nil)
    photosBox.font = bodyFont
    photosBox.state = .on
    photosBox.userInterfaceLayoutDirection = .rightToLeft
    photosBox.alignment = .right
    photosBox.widthAnchor.constraint(equalToConstant: width).isActive = true
    if photosRequested && action == "read" { rows.append(photosBox) }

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
    let deny = alert.addButton(withTitle: "رد")
    let approve = alert.addButton(withTitle: sending ? "ارسال" : action == "draft" ? "ذخیره‌ی پیش‌نویس" : "تأیید")
    for b in alert.buttons { b.font = NSFont.systemFont(ofSize: 15); b.controlSize = .large }
    // Approve looks primary (blue) but only a click triggers it; deny keeps Esc, and Return is unbound.
    deny.keyEquivalent = "\u{1b}"
    approve.keyEquivalent = ""
    approve.bezelColor = .controlAccentColor
    approve.contentTintColor = .white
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
    if action != "read" { emit(["approved": true, "candidate": pick]) }
    emit(["approved": true, "minutes": choices[windowPopup.indexOfSelectedItem], "candidate": pick,
          "photos": photosRequested && photosBox.state == .on])
}

app.run()
