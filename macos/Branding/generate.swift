// From the repository root, run: swift macos/Branding/generate.swift
// The same vector mark is rendered directly at each output size. No fonts or GUI.
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let rgb = CGColorSpace(name: CGColorSpace.sRGB)!

func color(_ hex: Int, alpha: CGFloat = 1) -> CGColor {
    let channels = [16, 8, 0].map { CGFloat((hex >> $0) & 255) / 255 }
    return CGColor(colorSpace: rgb, components: channels + [alpha])!
}

// A continuous folded N, with a detached insertion point on the rising stroke.
// Coordinates are in a 16-unit square, measured from the lower left.
func mark(_ ctx: CGContext, template: Bool) {
    let ribbon = CGMutablePath()
    ribbon.move(to: CGPoint(x: 1, y: 1))
    ribbon.addLine(to: CGPoint(x: 1, y: 13))
    ribbon.addQuadCurve(to: CGPoint(x: 3, y: 15), control: CGPoint(x: 1, y: 15))
    ribbon.addLine(to: CGPoint(x: 4.5, y: 15))
    ribbon.addLine(to: CGPoint(x: 12, y: 6))
    ribbon.addLine(to: CGPoint(x: 12, y: 9))
    ribbon.addLine(to: CGPoint(x: 15, y: 10.5))
    ribbon.addLine(to: CGPoint(x: 15, y: 3))
    ribbon.addQuadCurve(to: CGPoint(x: 13, y: 1), control: CGPoint(x: 15, y: 1))
    ribbon.addLine(to: CGPoint(x: 11.5, y: 1))
    ribbon.addLine(to: CGPoint(x: 4, y: 10))
    ribbon.addLine(to: CGPoint(x: 4, y: 2.5))
    ribbon.closeSubpath()

    ctx.saveGState()
    ctx.addPath(ribbon)
    ctx.clip()
    if template {
        ctx.setFillColor(color(0))
        ctx.fill(CGRect(x: 0, y: 0, width: 16, height: 16))
    } else {
        let colors = [0xA2BCD9, 0xFFFFFF, 0xF5FCFF, 0x8BDDDC].map { color($0) }
        let gradient = CGGradient(colorsSpace: rgb, colors: colors as CFArray,
                                  locations: [0, 0.29, 0.72, 1])!
        ctx.drawLinearGradient(gradient, start: CGPoint(x: 1, y: 8), end: CGPoint(x: 15, y: 8), options: [])
    }
    ctx.restoreGState()

    ctx.move(to: CGPoint(x: 12, y: 10.75))
    ctx.addLine(to: CGPoint(x: 12, y: 13.75))
    ctx.addLine(to: CGPoint(x: 15, y: 15.25))
    ctx.addLine(to: CGPoint(x: 15, y: 12.25))
    ctx.closePath()
    ctx.setFillColor(color(template ? 0 : 0x4CFFCA))
    ctx.fillPath()
}

func appIcon(_ ctx: CGContext) {
    // 824-unit plate inside the 1024-unit macOS icon canvas.
    let plate = CGMutablePath()
    plate.move(to: CGPoint(x: 512, y: 924))
    for index in 0..<4 {
        let turn = CGAffineTransform(translationX: 512, y: 512)
            .rotated(by: -.pi / 2 * CGFloat(index)).translatedBy(x: -512, y: -512)
        plate.addLine(to: CGPoint(x: 620, y: 924), transform: turn)
        plate.addCurve(to: CGPoint(x: 924, y: 620), control1: CGPoint(x: 854, y: 924),
                       control2: CGPoint(x: 924, y: 854), transform: turn)
    }
    plate.closeSubpath()
    ctx.saveGState()
    let scale = ctx.ctm.a
    ctx.setShadow(offset: CGSize(width: 0, height: -12 * scale), blur: 26 * scale,
                  color: color(0x041225, alpha: 0.32))
    ctx.setFillColor(color(0x101A31))
    ctx.addPath(plate)
    ctx.fillPath()
    ctx.restoreGState()

    ctx.addPath(plate)
    ctx.clip()
    let colors = [0x35476D, 0x172643, 0x0B1227, 0x102D3E].map { color($0) }
    let gradient = CGGradient(colorsSpace: rgb, colors: colors as CFArray, locations: [0, 0.35, 0.73, 1])!
    ctx.drawLinearGradient(gradient, start: CGPoint(x: 300, y: 924), end: CGPoint(x: 724, y: 100),
                           options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    let glow = CGGradient(colorsSpace: rgb, colors: [color(0x00EAC9, alpha: 0.32),
                          color(0x00EAC9, alpha: 0)] as CFArray, locations: nil)!
    let center = CGPoint(x: 850, y: 820)
    ctx.drawRadialGradient(glow, startCenter: center, startRadius: 0,
                           endCenter: center, endRadius: 495, options: [])
    ctx.addPath(plate)
    ctx.setStrokeColor(color(0xDEFBFF, alpha: 0.22))
    ctx.setLineWidth(9)
    ctx.strokePath()
    ctx.translateBy(x: 224, y: 224)
    ctx.scaleBy(x: 36, y: 36)
    mark(ctx, template: false)
}

func render(_ pixels: Int, template: Bool) -> CGImage {
    let ctx = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8,
                        bytesPerRow: 4 * pixels, space: rgb,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let scale = CGFloat(pixels) / (template ? 16 : 1024)
    ctx.scaleBy(x: scale, y: scale)
    if template { mark(ctx, template: true) } else { appIcon(ctx) }
    return ctx.makeImage()!
}

func write(_ url: URL, type: UTType, points: Int, scales: [Int]) {
    let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, scales.count, nil)!
    for scale in scales {
        let image = render(points * scale, template: type == .tiff)
        let properties = [kCGImagePropertyDPIWidth: 72 * scale, kCGImagePropertyDPIHeight: 72 * scale]
        CGImageDestinationAddImage(dest, image, properties as CFDictionary)
    }
    precondition(CGImageDestinationFinalize(dest))
}

let iconset = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).iconset")
try FileManager.default.createDirectory(at: iconset, withIntermediateDirectories: false)
defer { try? FileManager.default.removeItem(at: iconset) }
for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let name = "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"
        write(iconset.appendingPathComponent(name), type: .png, points: points, scales: [scale])
    }
}
let tool = Process()
tool.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
tool.arguments = ["-c", "icns", iconset.path, "-o", root.appendingPathComponent("macos/Branding/AppIcon.icns").path]
try tool.run()
tool.waitUntilExit()
guard tool.terminationStatus == 0 else { exit(1) }
write(root.appendingPathComponent("macos/BestInputIME/Sources/BestInputIME/BestInputTemplate.tiff"),
      type: .tiff, points: 16, scales: [1, 2])
