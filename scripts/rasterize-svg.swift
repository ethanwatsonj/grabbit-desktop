import AppKit

let args = CommandLine.arguments
guard args.count >= 4,
      let size = Int(args[3]),
      size > 0
else {
    FileHandle.standardError.write(Data("usage: rasterize-svg.swift input.svg output.png size\n".utf8))
    exit(2)
}

let src = URL(fileURLWithPath: args[1])
let dst = URL(fileURLWithPath: args[2])

guard let image = NSImage(contentsOf: src) else {
    FileHandle.standardError.write(Data("failed to load \(src.path)\n".utf8))
    exit(1)
}

guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
) else {
    FileHandle.standardError.write(Data("failed to allocate bitmap\n".utf8))
    exit(1)
}

rep.size = NSSize(width: size, height: size)
NSGraphicsContext.saveGraphicsState()
guard let ctx = NSGraphicsContext(bitmapImageRep: rep) else {
    FileHandle.standardError.write(Data("failed to create graphics context\n".utf8))
    exit(1)
}
NSGraphicsContext.current = ctx
ctx.imageInterpolation = .high
NSColor.clear.setFill()
NSRect(x: 0, y: 0, width: size, height: size).fill()
image.draw(
    in: NSRect(x: 0, y: 0, width: CGFloat(size), height: CGFloat(size)),
    from: .zero,
    operation: .sourceOver,
    fraction: 1,
    respectFlipped: true,
    hints: [.interpolation: NSImageInterpolation.high]
)
NSGraphicsContext.restoreGraphicsState()

guard let png = rep.representation(using: .png, properties: [:]) else {
    FileHandle.standardError.write(Data("failed to encode png\n".utf8))
    exit(1)
}
try png.write(to: dst)
print("wrote \(dst.path) \(size)x\(size)")
