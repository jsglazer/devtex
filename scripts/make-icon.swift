// make-icon.swift: draws the DevTex app icon with CoreGraphics, in the style of PDF Markup's.
//
//   swift scripts/make-icon.swift <out-dir>     writes mac-1024.png and ios-1024.png
//
// Then scripts/make-icon.sh turns those into the Tauri and iOS icon sets.
// Design: deep-indigo tile with a faint grid, a glowing violet page with circuit traces, and a
// bright Σ typed onto it, with a cyan text cursor beside it. iOS gets a full-bleed opaque square
// (the system masks it); macOS gets the rounded tile inside the 1024 grid, with a shadow.
import AppKit

guard CommandLine.arguments.count == 2 else {
    FileHandle.standardError.write(Data("usage: swift make-icon.swift <out-dir>\n".utf8))
    exit(1)
}
let outDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let space = CGColorSpace(name: CGColorSpace.sRGB)!

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
}
func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }

let violet: UInt32 = 0xA78BFF
let violetDeep: UInt32 = 0x7357E8
let cyan: UInt32 = 0x22E5FF
let top: UInt32 = 0x2A1F6B
let bottom: UInt32 = 0x090618

func draw(_ ctx: CGContext, mac: Bool) {
    // top-left origin, 1024 × 1024 design space
    ctx.translateBy(x: 0, y: 1024)
    ctx.scaleBy(x: 1, y: -1)
    let tile = mac ? CGRect(x: 100, y: 100, width: 824, height: 824) : CGRect(x: 0, y: 0, width: 1024, height: 1024)
    let tilePath = mac ? CGPath(roundedRect: tile, cornerWidth: 185, cornerHeight: 185, transform: nil) : CGPath(rect: tile, transform: nil)
    if mac {
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: color(0x000000, 0.45))
        ctx.addPath(tilePath)
        ctx.setFillColor(color(bottom))
        ctx.fillPath()
        ctx.restoreGState()
    }
    ctx.addPath(tilePath)
    ctx.clip()
    let bg = CGGradient(colorsSpace: space, colors: [color(top), color(bottom)] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(bg, start: pt(0, tile.minY), end: pt(0, tile.maxY), options: [])
    let glow = CGGradient(colorsSpace: space, colors: [color(violet, 0.38), color(violet, 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(glow, startCenter: pt(512, 500), startRadius: 0, endCenter: pt(512, 500), endRadius: 450, options: [])

    ctx.setStrokeColor(color(violet, 0.08))
    ctx.setLineWidth(2)
    for g in stride(from: tile.minX, through: tile.maxX, by: 64) {
        ctx.move(to: pt(g, tile.minY)); ctx.addLine(to: pt(g, tile.maxY))
        ctx.move(to: pt(tile.minX, g)); ctx.addLine(to: pt(tile.maxX, g))
    }
    ctx.strokePath()

    // circuit traces, ending in nodes
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    let traces: [[CGPoint]] = [
        [pt(300, 370), pt(235, 370), pt(195, 330)],
        [pt(300, 512), pt(185, 512)],
        [pt(300, 655), pt(235, 655), pt(195, 695)],
        [pt(724, 440), pt(789, 440), pt(829, 400)],
        [pt(724, 600), pt(789, 600), pt(829, 640)],
    ]
    for t in traces {
        ctx.addLines(between: t)
        ctx.setStrokeColor(color(violetDeep))
        ctx.setLineWidth(11)
        ctx.strokePath()
        let node = CGRect(x: t.last!.x - 18, y: t.last!.y - 18, width: 36, height: 36)
        ctx.setFillColor(color(bottom))
        ctx.fillEllipse(in: node)
        ctx.setStrokeColor(color(violet))
        ctx.setLineWidth(9)
        ctx.strokeEllipse(in: node)
    }

    // the page, with a folded corner
    let page = CGRect(x: 300, y: 205, width: 424, height: 614)
    let fold: CGFloat = 100
    let r: CGFloat = 32
    let p = CGMutablePath()
    p.move(to: pt(page.minX + r, page.minY))
    p.addLine(to: pt(page.maxX - fold, page.minY))
    p.addLine(to: pt(page.maxX, page.minY + fold))
    p.addArc(tangent1End: pt(page.maxX, page.maxY), tangent2End: pt(page.minX, page.maxY), radius: r)
    p.addArc(tangent1End: pt(page.minX, page.maxY), tangent2End: pt(page.minX, page.minY), radius: r)
    p.addArc(tangent1End: pt(page.minX, page.minY), tangent2End: pt(page.maxX, page.minY), radius: r)
    p.closeSubpath()
    ctx.addPath(p)
    ctx.setFillColor(color(0x140D38, 0.94))
    ctx.fillPath()
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: 26, color: color(violet, 0.9))
    ctx.addPath(p)
    ctx.setStrokeColor(color(violet))
    ctx.setLineWidth(13)
    ctx.strokePath()
    ctx.restoreGState()
    ctx.addLines(between: [pt(page.maxX - fold, page.minY), pt(page.maxX - fold, page.minY + fold), pt(page.maxX, page.minY + fold)])
    ctx.setStrokeColor(color(violet))
    ctx.setLineWidth(11)
    ctx.strokePath()

    // source lines above and below the Σ
    for (y, x2, a) in [(285, 540, 0.9), (735, 640, 0.4)] as [(CGFloat, CGFloat, CGFloat)] {
        ctx.addLines(between: [pt(365, y), pt(x2, y)])
        ctx.setStrokeColor(color(violet, a))
        ctx.setLineWidth(22)
        ctx.strokePath()
    }

    // Σ
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: 46, color: color(violet, 1))
    ctx.addLines(between: [pt(586, 432), pt(586, 390), pt(376, 390), pt(490, 520), pt(376, 650), pt(586, 650), pt(586, 608)])
    ctx.setStrokeColor(color(0xF7F3FF))
    ctx.setLineWidth(44)
    ctx.strokePath()
    ctx.restoreGState()

    // text cursor
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: 34, color: color(cyan, 1))
    ctx.addLines(between: [pt(658, 390), pt(658, 650)])
    ctx.setStrokeColor(color(cyan))
    ctx.setLineWidth(24)
    ctx.strokePath()
    ctx.restoreGState()
}

for (name, mac) in [("mac-1024.png", true), ("ios-1024.png", false)] {
    let alpha: CGImageAlphaInfo = mac ? .premultipliedLast : .noneSkipLast
    let ctx = CGContext(data: nil, width: 1024, height: 1024, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: alpha.rawValue)!
    draw(ctx, mac: mac)
    let png = NSBitmapImageRep(cgImage: ctx.makeImage()!).representation(using: .png, properties: [:])!
    try png.write(to: outDir.appendingPathComponent(name))
}
