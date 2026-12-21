// Draws an SVG on the rounded square of a Mac icon, once for each size: icon.swift logo.svg out.iconset
import AppKit

let from = URL(fileURLWithPath: CommandLine.arguments[1])
let to = URL(fileURLWithPath: CommandLine.arguments[2])
guard let logo = NSImage(contentsOf: from) else { fatalError("can't read \(from.path)") }
try FileManager.default.createDirectory(at: to, withIntermediateDirectories: true)

func draw(_ pixels: Int, _ name: String) throws {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    // Apple's grid: a square of 824 in 1024, with corners of 185.
    let unit = CGFloat(pixels) / 1024
    let square = NSRect(x: 100 * unit, y: 100 * unit, width: 824 * unit, height: 824 * unit)
    NSColor(srgbRed: 0.965, green: 0.969, blue: 0.976, alpha: 1).setFill()
    NSBezierPath(roundedRect: square, xRadius: 185 * unit, yRadius: 185 * unit).fill()
    logo.draw(in: square.insetBy(dx: 132 * unit, dy: 132 * unit))
    NSGraphicsContext.restoreGraphicsState()
    try bitmap.representation(using: .png, properties: [:])!.write(to: to.appendingPathComponent(name))
}

for size in [16, 32, 128, 256, 512] {
    try draw(size, "icon_\(size)x\(size).png")
    try draw(size * 2, "icon_\(size)x\(size)@2x.png")
}
