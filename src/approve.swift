// messengers-gate-approve: asks the person at this Mac to approve one chat read request.
// Usage: messengers-gate-approve --messenger <name> --chat <hint> --candidates <json array> --minutes <n> --reason <text> [--timeout <sec>]
// Prints one JSON line: {"approved":true,"minutes":N,"candidate":i} or {"approved":false,"why":"..."}
// Approval needs Touch ID (or the login password as fallback), so no other
// process can approve on the person's behalf.

import AppKit
import LocalAuthentication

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

func fmtMinutes(_ m: Int) -> String {
    if m < 60 { return "\(m) دقیقه" }
    if m % 60 == 0 { return "\(m / 60) ساعت" }
    return "\(m / 60) ساعت و \(m % 60) دقیقه"
}

guard let chat = arg("--chat"), let minStr = arg("--minutes"), let requested = Int(minStr), requested > 0 else {
    emit(["approved": false, "why": "bad arguments"])
}
let reason = arg("--reason") ?? "(بدون دلیل)"
let messenger = arg("--messenger") ?? "پیام‌رسان"
let timeout = Double(arg("--timeout") ?? "120") ?? 120
// --candidates: JSON array of chat titles; if absent, the hint itself is the only candidate.
var candidates: [String] = [chat]
if let raw = arg("--candidates"), let d = raw.data(using: .utf8),
   let arr = try? JSONSerialization.jsonObject(with: d) as? [String] {
    candidates = arr
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

// Auto-deny if nobody answers in time.
DispatchQueue.main.asyncAfter(deadline: .now() + timeout) {
    emit(["approved": false, "why": "timeout"])
}

DispatchQueue.main.async {
    app.activate(ignoringOtherApps: true)

    let alert = NSAlert()
    alert.alertStyle = .warning
    alert.messageText = "درخواست Claude برای خواندن پیام‌های \(messenger)"
    alert.informativeText = """
    نامی که Claude گفته است: «\(chat)»
    بازه‌ی درخواستی: \(fmtMinutes(requested)) اخیر
    دلیل: \(reason)

    گفتگوی درست و بازه‌ی مجاز را انتخاب کنید. تأیید با Touch ID انجام می‌شود.
    """

    // Candidate chats found locally by fuzzy matching; Claude never sees this list.
    let chatPopup = NSPopUpButton(frame: NSRect(x: 0, y: 34, width: 320, height: 26), pullsDown: false)
    for c in candidates { chatPopup.addItem(withTitle: c) }
    chatPopup.addItem(withTitle: "هیچ‌کدام از این‌ها (رد درخواست)")
    chatPopup.selectItem(at: candidates.isEmpty ? 0 : 0)

    // Window choices: the requested value plus shorter standard values.
    var choices = [5, 15, 30, 60, 120, 360, 720, 1440].filter { $0 < requested }
    choices.append(requested)
    choices.reverse()
    let popup = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 320, height: 26), pullsDown: false)
    for c in choices { popup.addItem(withTitle: fmtMinutes(c) + " اخیر") }
    popup.selectItem(at: 0)

    let box = NSView(frame: NSRect(x: 0, y: 0, width: 320, height: 60))
    box.addSubview(chatPopup)
    box.addSubview(popup)
    alert.accessoryView = box

    alert.addButton(withTitle: "رد")              // first = default (Return) = safe choice
    alert.addButton(withTitle: "تأیید با Touch ID")
    alert.window.level = .floating

    let resp = alert.runModal()
    if resp != .alertSecondButtonReturn {
        emit(["approved": false, "why": "denied"])
    }
    let granted = choices[popup.indexOfSelectedItem]
    let pick = chatPopup.indexOfSelectedItem
    if pick >= candidates.count {
        emit(["approved": false, "why": "no matching chat chosen"])
    }
    let chosen = candidates[pick]

    let ctx = LAContext()
    var err: NSError?
    guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
        emit(["approved": false, "why": "auth unavailable: \(err?.localizedDescription ?? "")"])
    }
    ctx.evaluatePolicy(.deviceOwnerAuthentication,
                       localizedReason: "خواندن «\(chosen)» برای \(fmtMinutes(granted)) اخیر") { ok, e in
        if ok { emit(["approved": true, "minutes": granted, "candidate": pick]) }
        emit(["approved": false, "why": "auth failed: \(e?.localizedDescription ?? "")"])
    }
}

app.run()
