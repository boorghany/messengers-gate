// Draws the app icon (1024x1024 PNG): two chat bubbles behind a padlock.
// Usage: swift mac/make-icon.swift out.png
import AppKit

let size: CGFloat = 1024
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()

// Rounded-square background with a teal-to-blue gradient.
let bg = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
NSGradient(colors: [NSColor(red: 0.05, green: 0.62, blue: 0.60, alpha: 1),
                    NSColor(red: 0.10, green: 0.33, blue: 0.70, alpha: 1)])!.draw(in: bg, angle: -90)

func bubble(_ rect: NSRect, tailLeft: Bool, color: NSColor) {
    let p = NSBezierPath(roundedRect: rect, xRadius: 70, yRadius: 70)
    let tx = tailLeft ? rect.minX + 80 : rect.maxX - 80
    let tail = NSBezierPath()
    tail.move(to: NSPoint(x: tx - 35, y: rect.minY + 10))
    tail.line(to: NSPoint(x: tx + (tailLeft ? -60 : 60), y: rect.minY - 70))
    tail.line(to: NSPoint(x: tx + 35, y: rect.minY + 10))
    tail.close()
    color.setFill(); p.fill(); tail.fill()
}
bubble(NSRect(x: 190, y: 520, width: 420, height: 250), tailLeft: true, color: NSColor(white: 1, alpha: 0.55))
bubble(NSRect(x: 410, y: 380, width: 420, height: 250), tailLeft: false, color: NSColor(white: 1, alpha: 0.85))

// Padlock in front.
let body = NSBezierPath(roundedRect: NSRect(x: 392, y: 190, width: 240, height: 190), xRadius: 34, yRadius: 34)
NSColor(red: 0.98, green: 0.76, blue: 0.20, alpha: 1).setFill(); body.fill()
let shackle = NSBezierPath()
shackle.appendArc(withCenter: NSPoint(x: 512, y: 380), radius: 82, startAngle: 0, endAngle: 180)
shackle.lineWidth = 34
NSColor(red: 0.98, green: 0.76, blue: 0.20, alpha: 1).setStroke(); shackle.stroke()
let hole = NSBezierPath(ovalIn: NSRect(x: 492, y: 270, width: 40, height: 40))
NSColor(red: 0.45, green: 0.30, blue: 0.05, alpha: 1).setFill(); hole.fill()

img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
