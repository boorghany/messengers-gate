// messengers-gate-approve: asks the person at this Mac to approve one chat read request.
// Usage: messengers-gate-approve --messenger <name> --chat <hint> --candidates <json array>
//        --reason <text> [--timeout <sec>]
//        read:      [--action read] --minutes <n> [--photos 1]
//        draft/send: --action draft|send --text <exact message text>
//        readdraft:  --action readdraft
//        sendfile:   --action sendfile --file-name <n> --file-path <real path> --file-size <text> --file-sha <hex>
//                    --file-kind photo|video|document [--preview <image path>] [--text <caption>]
//        sendfiles:  --action sendfiles --files <json array of {name,path,size,sha,kind,caption}> --total-size <text>
//                    (one approval for all files, shown as a numbered read-only list in sending order)
// Prints one JSON line: {"approved":true,"minutes":N,"candidate":i,"photos":bool} (minutes/photos only for
// read) or {"approved":false,"why":"..."}. For draft/send the text is shown read-only: it cannot be edited here,
// so what is approved is exactly what the gate writes. A banner on top shows Claude and the messenger with
// the data flowing the way the request goes (to the messenger for send/draft, to Claude for reads).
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
let totalSize = arg("--total-size") ?? ""
struct BatchFile { let name, path, size, sha, caption: String }
let batch: [BatchFile] = {
    guard let raw = arg("--files"), let d = raw.data(using: .utf8),
          let arr = try? JSONSerialization.jsonObject(with: d) as? [[String: Any]] else { return [] }
    return arr.compactMap { o in
        guard let n = o["name"] as? String, let p = o["path"] as? String, let s = o["sha"] as? String,
              !n.isEmpty, !p.isEmpty, s.count == 64 else { return nil }
        return BatchFile(name: n, path: p, size: o["size"] as? String ?? "", sha: s, caption: o["caption"] as? String ?? "")
    }
}()
guard let hint = arg("--chat"), ["read", "draft", "send", "readdraft", "sendfile", "sendfiles"].contains(action),
      action != "read" || requested > 0, !["draft", "send"].contains(action) || !messageText.isEmpty,
      action != "sendfile" || (!fileName.isEmpty && !filePath.isEmpty && fileSha.count == 64),
      action != "sendfiles" || batch.count >= 2 else {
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

// --- banner: Claude on one side, the messenger on the other, data flowing the way the request goes ---
// Both tiles are drawn here (brand colour + a symbol); no logo files are shipped.
func hex(_ v: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255,
            blue: CGFloat(v & 0xff) / 255, alpha: 1)
}
let claudeColor = hex(0xD97757)
let brands: [String: (color: NSColor, symbol: String)] = [
    "تلگرام": (hex(0x2AABEE), "paperplane.fill"),
    "واتس‌اپ": (hex(0x25D366), "phone.bubble.left.fill"),
    "بله": (hex(0x00A98F), "bubble.left.fill"),
    "پیامک": (hex(0x1A73E8), "message.fill"),
]
// When the real app is installed, its own icon is shown (read from the system at run time).
let appIDs: [String: [String]] = [
    "Claude": ["com.anthropic.claudefordesktop"],
    "تلگرام": ["ru.keepcoder.Telegram", "com.tdesktop.Telegram"],
    "واتس‌اپ": ["net.whatsapp.WhatsApp", "desktop.WhatsApp"],
]
func installedIcon(_ key: String) -> NSImage? {
    for id in appIDs[key] ?? [] {
        if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) {
            return NSWorkspace.shared.icon(forFile: url.path)
        }
    }
    return nil
}
// Development aid: MG_PHASE=0..1 freezes the animation (used with MG_SNAPSHOT).
let frozenPhase = ProcessInfo.processInfo.environment["MG_PHASE"].flatMap { Double($0) }

final class FlowBanner: NSView {
    let brand: (color: NSColor, symbol: String)
    let name: String
    let payload: String
    let toMessenger: Bool
    let started = Date()
    let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    let claudeIcon = ProcessInfo.processInfo.environment["MG_NO_APP_ICONS"] == nil ? installedIcon("Claude") : nil
    lazy var messengerIcon = ProcessInfo.processInfo.environment["MG_NO_APP_ICONS"] == nil ? installedIcon(name) : nil
    static let height: CGFloat = 116
    static let tile: CGFloat = 60

    init(messenger: String, action: String, fileKind: String) {
        brand = brands[messenger] ?? (NSColor.systemGray, "bubble.left.fill")
        name = messenger
        toMessenger = ["send", "draft", "sendfile", "sendfiles"].contains(action)
        let files = ["photo": "photo.fill", "video": "video.fill"]
        payload = action == "sendfiles" ? "doc.on.doc.fill" : action == "sendfile" ? files[fileKind] ?? "doc.fill"
            : action.hasSuffix("draft") ? "square.and.pencil" : "text.bubble.fill"
        super.init(frame: NSRect(x: 0, y: 0, width: width, height: FlowBanner.height))
        translatesAutoresizingMaskIntoConstraints = false
        widthAnchor.constraint(equalToConstant: width).isActive = true
        heightAnchor.constraint(equalToConstant: FlowBanner.height).isActive = true
        setAccessibilityElement(true)
        setAccessibilityRole(.image)
        setAccessibilityLabel(toMessenger ? "Claude به \(messenger)" : "\(messenger) به Claude")
        if frozenPhase == nil && !still {
            let t = Timer(timeInterval: 1.0 / 30, repeats: true) { [weak self] _ in self?.needsDisplay = true }
            RunLoop.main.add(t, forMode: .common)   // .common includes the modal panel mode
        }
    }
    required init?(coder: NSCoder) { fatalError() }
    override var isFlipped: Bool { true }

    func symbol(_ name: String, size: CGFloat, colors: [NSColor]) -> NSImage? {
        let cfg = NSImage.SymbolConfiguration(pointSize: size, weight: .semibold)
            .applying(NSImage.SymbolConfiguration(paletteColors: colors))
        return NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(cfg)
    }

    func drawCentered(_ img: NSImage?, at c: NSPoint, alpha: CGFloat = 1) {
        guard let img else { return }
        img.draw(in: NSRect(x: c.x - img.size.width / 2, y: c.y - img.size.height / 2,
                            width: img.size.width, height: img.size.height),
                 from: .zero, operation: .sourceOver, fraction: alpha, respectFlipped: true, hints: nil)
    }

    func drawTile(center c: NSPoint, color: NSColor, caption: String, icon: NSImage?, glyph: (NSRect) -> Void) {
        let s = FlowBanner.tile
        let r = NSRect(x: c.x - s / 2, y: c.y - s / 2, width: s, height: s)
        if let icon {
            // macOS app icons leave ~10% transparent margin around the rounded square.
            let big = r.insetBy(dx: -s * 0.125, dy: -s * 0.125)
            icon.draw(in: big, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true,
                      hints: [.interpolation: NSImageInterpolation.high])
        } else {
        NSGraphicsContext.saveGraphicsState()
        let shadow = NSShadow()
        shadow.shadowBlurRadius = 6
        shadow.shadowOffset = NSSize(width: 0, height: -2)
        shadow.shadowColor = NSColor.black.withAlphaComponent(0.18)
        shadow.set()
        color.setFill()
        NSBezierPath(roundedRect: r, xRadius: 15, yRadius: 15).fill()
        NSGraphicsContext.restoreGraphicsState()
        glyph(r)
        }
        let para = NSMutableParagraphStyle()
        para.alignment = .center
        let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 13, weight: .medium),
                                                    .foregroundColor: NSColor.secondaryLabelColor, .paragraphStyle: para]
        (caption as NSString).draw(in: NSRect(x: c.x - 60, y: r.maxY + 7, width: 120, height: 18), withAttributes: attrs)
    }

    override func draw(_ dirty: NSRect) {
        let b = bounds.insetBy(dx: 1, dy: 1)
        NSColor.labelColor.withAlphaComponent(0.05).setFill()
        NSBezierPath(roundedRect: b, xRadius: 16, yRadius: 16).fill()

        // Right-to-left window: Claude on the right, the messenger on the left.
        let y: CGFloat = 46
        let claudeC = NSPoint(x: b.maxX - 64, y: y)
        let msgC = NSPoint(x: b.minX + 64, y: y)
        drawTile(center: claudeC, color: claudeColor, caption: "Claude", icon: claudeIcon) { r in
            // Fallback when Claude's app isn't installed: an uneven twelve-ray spark, tapered rays.
            let c = NSPoint(x: r.midX, y: r.midY)
            let tips: [(CGFloat, CGFloat)] = [(-9.6, -20.9), (3.5, -20.2), (14.1, -16.2), (20.2, -3.8), (20.2, 4.2),
                (16.6, 14.1), (10.0, 17.3), (-0.9, 20.6), (-11.1, 17.0), (-16.2, 10.8), (-20.9, -0.5), (-17.3, -12.5)]
            let path = NSBezierPath()
            for (dx, dy) in tips {
                let len = (dx * dx + dy * dy).squareRoot()
                let (ux, uy) = (dx / len, dy / len)
                let (px, py) = (-uy, ux)
                let tip = NSPoint(x: c.x + dx, y: c.y + dy)
                path.move(to: NSPoint(x: c.x + px * 1.5, y: c.y + py * 1.5))
                path.line(to: NSPoint(x: tip.x + px * 2.2 - ux * 1.2, y: tip.y + py * 2.2 - uy * 1.2))
                path.line(to: NSPoint(x: tip.x + px * 0.8, y: tip.y + py * 0.8))
                path.line(to: NSPoint(x: tip.x - px * 0.8, y: tip.y - py * 0.8))
                path.line(to: NSPoint(x: tip.x - px * 2.2 - ux * 1.2, y: tip.y - py * 2.2 - uy * 1.2))
                path.line(to: NSPoint(x: c.x - px * 1.5, y: c.y - py * 1.5))
                path.close()
            }
            NSColor.white.setFill()
            path.fill()
            NSBezierPath(ovalIn: NSRect(x: c.x - 4.5, y: c.y - 4.5, width: 9, height: 9)).fill()
        }
        drawTile(center: msgC, color: brand.color, caption: name, icon: messengerIcon) { r in
            // Two-layer symbols (phone in a bubble) need the inner layer in the tile colour to show.
            let colors: [NSColor] = self.brand.symbol.contains(".bubble.") ? [self.brand.color, .white] : [.white]
            self.drawCentered(self.symbol(self.brand.symbol, size: 27, colors: colors), at: NSPoint(x: r.midX, y: r.midY))
        }

        // Flow line from the source tile to the destination tile.
        let gap = FlowBanner.tile / 2 + 14
        let src = toMessenger ? NSPoint(x: claudeC.x - gap, y: y) : NSPoint(x: msgC.x + gap, y: y)
        let dst = toMessenger ? NSPoint(x: msgC.x + gap, y: y) : NSPoint(x: claudeC.x - gap, y: y)
        let elapsed = frozenPhase.map { $0 * 1.8 } ?? (still ? 0.9 : Date().timeIntervalSince(started))
        let line = NSBezierPath()
        line.move(to: src)
        line.line(to: dst)
        line.lineWidth = 3
        line.lineCapStyle = .round
        let pattern: [CGFloat] = [0.5, 9]
        line.setLineDash(pattern, count: 2, phase: CGFloat(9.5 - fmod(elapsed * 22, 9.5)))
        NSColor.secondaryLabelColor.withAlphaComponent(0.55).setStroke()
        line.stroke()

        // Arrow head at the destination.
        let dir: CGFloat = dst.x < src.x ? -1 : 1
        let head = NSBezierPath()
        head.move(to: NSPoint(x: dst.x - dir * 9, y: y - 8))
        head.line(to: NSPoint(x: dst.x + dir * 2, y: y))
        head.line(to: NSPoint(x: dst.x - dir * 9, y: y + 8))
        head.lineWidth = 3.5
        head.lineCapStyle = .round
        head.lineJoinStyle = .round
        NSColor.controlAccentColor.setStroke()
        head.stroke()

        // The payload travels along the line, eased, fading in and out.
        let u = fmod(elapsed, 1.8) / 1.8
        let s = u < 0.85 ? u / 0.85 : 1
        let eased = s * s * (3 - 2 * s)
        let alpha = CGFloat(min(1, min(u / 0.1, (1 - u) / 0.15)))
        let p = NSPoint(x: src.x + (dst.x - src.x - dir * 14) * CGFloat(eased), y: y)
        let chip = NSRect(x: p.x - 17, y: p.y - 17, width: 34, height: 34)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current?.cgContext.setAlpha(alpha)
        NSColor.controlBackgroundColor.setFill()
        let chipPath = NSBezierPath(roundedRect: chip, xRadius: 10, yRadius: 10)
        chipPath.fill()
        NSColor.separatorColor.setStroke()
        chipPath.lineWidth = 1
        chipPath.stroke()
        drawCentered(symbol(payload, size: 16, colors: [toMessenger ? brand.color : claudeColor]), at: p)
        NSGraphicsContext.restoreGraphicsState()
    }
}

// Keeps the "from now on" checkbox and scope menu worded for the recipient currently picked.
final class AlwaysWiring: NSObject {
    let chat: NSPopUpButton, box: NSButton, text: NSTextField, scope: NSPopUpButton, kind: String, messenger: String
    init(chat: NSPopUpButton, box: NSButton, text: NSTextField, scope: NSPopUpButton, kind: String, messenger: String) {
        self.chat = chat; self.box = box; self.text = text; self.scope = scope; self.kind = kind; self.messenger = messenger
        super.init()
        text.addGestureRecognizer(NSClickGestureRecognizer(target: self, action: #selector(toggle)))
        chat.target = self; chat.action = #selector(update)
        scope.target = self; scope.action = #selector(update)
        update()
    }
    @objc func update() {
        let i = chat.indexOfSelectedItem
        let picked = i >= 0 && i < candidates.count
        // First-strong isolate keeps a Latin chat name from reordering the Persian sentence around it.
        // The picker shows "name  (note)"; the sentence uses the name alone.
        let bare = picked ? candidates[i].components(separatedBy: "  (").first ?? candidates[i] : ""
        let name = picked ? "\u{2068}\(bare)\u{2069}" : ""
        scope.item(at: 0)?.title = picked ? "\u{200F}فقط به «\(name)»" : "فقط به گیرنده‌ی انتخاب‌شده"
        text.stringValue = scope.indexOfSelectedItem == 1
            ? "\u{200F}از این به بعد ارسال \(kind) در \(messenger) را بدون پرسیدن انجام بده"
            : "\u{200F}همیشه ارسال \(kind) به «\(name)» را بدون پرسیدن انجام بده"
        box.isEnabled = picked
        if !picked { box.state = .off }
        scope.isEnabled = picked
        text.textColor = picked ? .labelColor : .disabledControlTextColor
    }
    @objc func toggle() { if box.isEnabled { box.state = box.state == .on ? .off : .on } }
}
var alwaysWiring: AlwaysWiring?

DispatchQueue.main.async {
    app.activate(ignoringOtherApps: true)

    let chatPopup = popup(candidates + ["هیچ‌کدام"])
    // The person may shorten or lengthen the window, up to maxMinutes; the requested one is preselected.
    let standard = [5, 15, 30, 60, 120, 360, 720, 1440, 2880, 4320, 10080, 43200, 129600, 259200, 388800, 525600]
    let choices = Array(Set(standard.filter { $0 <= maxMinutes } + [requested])).sorted(by: >)
    let windowPopup = popup(choices.map { fmtMinutes($0) + " اخیر" })
    windowPopup.selectItem(at: choices.firstIndex(of: requested) ?? 0)

    let titles = ["read": "خواندن پیام‌های", "readdraft": "خواندن پیش‌نویس در", "draft": "نوشتن پیش‌نویس در", "send": "ارسال پیام در",
                  "sendfile": "ارسال فایل در", "sendfiles": "ارسال \(fa(batch.count)) فایل در"]
    var rows: [NSView] = [FlowBanner(messenger: messenger, action: action, fileKind: fileKind), label("\u{200F}درخواست Claude برای \(titles[action]!) \(messenger)", font: .boldSystemFont(ofSize: 18))]
    if !reason.isEmpty { rows.append(label(reason, color: .secondaryLabelColor)) }
    let sending = ["send", "sendfile", "sendfiles"].contains(action)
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
    if action == "sendfiles" {
        rows.append(label("\u{200F}\(fa(batch.count)) فایلی که به همین ترتیب ارسال می‌شوند:", font: .boldSystemFont(ofSize: 15)))
        rows.append(label("\u{200F}جمع حجم: \u{2066}\(totalSize)\u{2069}"))
        // One read-only list: number, name and size, then the real path, SHA-256 start and caption of each file.
        let list = NSMutableAttributedString()
        let ltr = NSMutableParagraphStyle()
        ltr.baseWritingDirection = .leftToRight
        ltr.alignment = .left
        ltr.paragraphSpacing = 8
        let rtl = NSMutableParagraphStyle()
        rtl.baseWritingDirection = .rightToLeft
        rtl.alignment = .right
        rtl.paragraphSpacing = 10
        let small = NSFont.systemFont(ofSize: 12), mono = NSFont.monospacedSystemFont(ofSize: 11, weight: .regular)
        for (i, f) in batch.enumerated() {
            list.append(NSAttributedString(string: "\(i + 1). \(f.name)  (\(f.size))\n",
                attributes: [.font: NSFont.boldSystemFont(ofSize: 14), .foregroundColor: NSColor.labelColor, .paragraphStyle: ltr]))
            list.append(NSAttributedString(string: "\(f.path)\nSHA-256: \(f.sha.prefix(16))…\n",
                attributes: [.font: mono, .foregroundColor: NSColor.secondaryLabelColor, .paragraphStyle: ltr]))
            if !f.caption.isEmpty {
                list.append(NSAttributedString(string: "\u{200F}توضیح: \(f.caption)\n",
                    attributes: [.font: small, .foregroundColor: NSColor.labelColor, .paragraphStyle: rtl]))
            }
        }
        let tv = NSTextView(frame: NSRect(x: 0, y: 0, width: width - 4, height: 10))
        tv.textStorage?.setAttributedString(list)
        tv.isEditable = false
        tv.isSelectable = true
        tv.drawsBackground = false
        tv.textContainerInset = NSSize(width: 6, height: 6)
        tv.isVerticallyResizable = true
        tv.textContainer?.widthTracksTextView = true
        tv.layoutManager?.ensureLayout(for: tv.textContainer!)
        let used = tv.layoutManager?.usedRect(for: tv.textContainer!).height ?? 80
        let h = min(320, used + 16)
        let sv = NSScrollView(frame: NSRect(x: 0, y: 0, width: width, height: h))
        sv.documentView = tv
        sv.hasVerticalScroller = used + 16 > 320
        sv.borderType = .bezelBorder
        sv.widthAnchor.constraint(equalToConstant: width).isActive = true
        sv.heightAnchor.constraint(equalToConstant: h).isActive = true
        rows.append(sv)
    }
    if action == "send" || action == "draft" || (action == "sendfile" && !messageText.isEmpty) {
        rows.append(label(action == "send" ? "متنی که ارسال می‌شود:" : action == "sendfile" ? "توضیح همراه فایل:" : "متن پیش‌نویس:",
                          font: .boldSystemFont(ofSize: 15)))
        let inner = NSScrollView.contentSize(forFrameSize: NSSize(width: width, height: 100), horizontalScrollerClass: nil,
            verticalScrollerClass: NSScroller.self, borderType: .bezelBorder, controlSize: .regular, scrollerStyle: .overlay).width
        let tv = NSTextView(frame: NSRect(x: 0, y: 0, width: inner, height: 10))
        tv.minSize = NSSize(width: inner, height: 0)
        tv.maxSize = NSSize(width: inner, height: .greatestFiniteMagnitude)
        tv.isHorizontallyResizable = false
        tv.autoresizingMask = [.width]
        tv.textContainer?.lineFragmentPadding = 10   // mixed Persian/Latin lines can measure a little short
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

    // Standing permission: from now on, sends of this kind go out without this window (until revoked from the app's menu).
    let sendKind = action == "send" ? "پیام" : "فایل"
    let alwaysBox = NSButton(checkboxWithTitle: "", target: nil, action: nil)
    alwaysBox.state = .off
    alwaysBox.setContentHuggingPriority(.required, for: .horizontal)
    let alwaysText = label("", font: bodyFont)
    alwaysText.removeConstraints(alwaysText.constraints)
    alwaysText.preferredMaxLayoutWidth = width - 28
    alwaysText.widthAnchor.constraint(equalToConstant: width - 28).isActive = true
    let alwaysRow = NSStackView(views: [alwaysBox, alwaysText])
    alwaysRow.orientation = .horizontal
    alwaysRow.alignment = .firstBaseline
    alwaysRow.spacing = 6
    alwaysRow.userInterfaceLayoutDirection = .rightToLeft
    alwaysRow.widthAnchor.constraint(equalToConstant: width).isActive = true
    let scopePopup = NSPopUpButton(frame: .zero, pullsDown: false)
    scopePopup.addItems(withTitles: ["", "به هر گفتگوی \(messenger) (فقط وقتی نام دقیقاً یکی باشد)"])
    scopePopup.font = bodyFont
    scopePopup.userInterfaceLayoutDirection = .rightToLeft
    alwaysWiring = AlwaysWiring(chat: chatPopup, box: alwaysBox, text: alwaysText, scope: scopePopup, kind: sendKind, messenger: messenger)
    let scopeNote = label("لغو این اجازه: برنامه‌ی Messengers Gate ← «اجازه‌های دائمی ارسال».", font: .systemFont(ofSize: 12))
    scopeNote.textColor = .secondaryLabelColor
    if sending {
        rows.append(alwaysRow)
        rows.append(scopePopup)
        rows.append(scopeNote)
    }

    let stack = NSStackView(views: rows)
    stack.orientation = .vertical
    stack.alignment = .trailing
    stack.spacing = 12
    stack.userInterfaceLayoutDirection = .rightToLeft
    stack.translatesAutoresizingMaskIntoConstraints = false
    let fit = stack.fittingSize
    // NSAlert puts a right-to-left accessory flush against the window's left edge; keep a margin there.
    let margin: CGFloat = 20
    stack.edgeInsets = NSEdgeInsets(top: 0, left: margin, bottom: 0, right: 0)
    stack.frame = NSRect(x: 0, y: 0, width: width + margin, height: fit.height)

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
    let approve = alert.addButton(withTitle: action == "sendfiles" ? "ارسال هر \(fa(batch.count)) فایل"
        : sending ? "ارسال" : action == "draft" ? "ذخیره‌ی پیش‌نویس" : "تأیید")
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
        view.layoutSubtreeIfNeeded()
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
    if sending && alwaysBox.state == .on {
        emit(["approved": true, "candidate": pick, "always": scopePopup.indexOfSelectedItem == 0 ? "chat" : "messenger"])
    }
    if action != "read" { emit(["approved": true, "candidate": pick]) }
    emit(["approved": true, "minutes": choices[windowPopup.indexOfSelectedItem], "candidate": pick,
          "photos": photosRequested && photosBox.state == .on])
}

app.run()
