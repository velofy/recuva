// Draws an SVG at each size of a Mac icon: icon.swift icon.svg out.iconset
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
    logo.draw(in: NSRect(x: 0, y: 0, width: pixels, height: pixels))
    NSGraphicsContext.restoreGraphicsState()
    try bitmap.representation(using: .png, properties: [:])!.write(to: to.appendingPathComponent(name))
}

for size in [16, 32, 128, 256, 512] {
    try draw(size, "icon_\(size)x\(size).png")
    try draw(size * 2, "icon_\(size)x\(size)@2x.png")
}
