// Headless check of the installed layout. No NSApplication or input source registration.
import AppKit
import UniformTypeIdentifiers

func fail(_ reason: String) -> Never {
    FileHandle.standardError.write(Data("Invalid native icon: \(reason)\n".utf8))
    exit(1)
}

// Check the encoded DPI as well as AppKit's effective size. A missing DPI
// tag can silently default to 72, which is only correct for the 1x bitmap.
func checkResolutions(_ url: URL, type: UTType, points: [Int]) {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          CGImageSourceGetType(source) as String? == type.identifier,
          CGImageSourceGetCount(source) == points.count * 2 else {
        fail("unexpected format or image count for \(url.lastPathComponent)")
    }
    struct Resolution: Hashable {
        let pixels: Int
        let dpi: Int
    }
    var expected = Set(points.flatMap { size in
        [1, 2].map { scale in Resolution(pixels: size * scale, dpi: 72 * scale) }
    })
    for index in 0..<CGImageSourceGetCount(source) {
        guard let props = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any],
              let pixels = props[kCGImagePropertyPixelWidth] as? Int,
              props[kCGImagePropertyPixelHeight] as? Int == pixels,
              let dpi = props[kCGImagePropertyDPIWidth] as? Int,
              props[kCGImagePropertyDPIHeight] as? Int == dpi,
              props[kCGImagePropertyHasAlpha] as? Bool == true,
              expected.remove(Resolution(pixels: pixels, dpi: dpi)) != nil else {
            fail("wrong dimensions or DPI in \(url.lastPathComponent) at index \(index)")
        }
    }
}

guard CommandLine.arguments.count == 2,
      let bundle = Bundle(path: CommandLine.arguments[1]),
      let name = bundle.infoDictionary?["tsInputMethodIconFileKey"] as? String,
      let menuURL = bundle.url(forResource: name, withExtension: nil),
      let image = bundle.image(forResource: name),
      image.isTemplate, bundle.infoDictionary?["TISIconIsTemplate"] as? Bool == true else {
    fail("expected an AppKit and TIS template in the IME bundle")
}
checkResolutions(menuURL, type: .tiff, points: [16])

// The menu lays out the row in points, even when it draws a smaller bitmap.
let size = NSSize(width: 16, height: 16)
guard image.size == size, let reps = image.representations as? [NSBitmapImageRep],
      reps.map(\.pixelsWide).sorted() == [16, 32] else {
    fail("expected a 16 pt TIFF with 1x and 2x representations")
}

for rep in reps {
    guard rep.size == size, rep.pixelsHigh == rep.pixelsWide, rep.hasAlpha else {
        fail("expected square 16 pt representations with alpha")
    }
    var transparent = false
    var opaque = false
    for y in 0..<rep.pixelsHigh {
        for x in 0..<rep.pixelsWide {
            guard let color = rep.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB),
                  color.redComponent == 0, color.greenComponent == 0, color.blueComponent == 0 else {
                fail("expected black pixels only")
            }
            if color.alphaComponent == 0 { transparent = true }
            if color.alphaComponent == 1 { opaque = true }
        }
    }
    guard transparent && opaque else { fail("expected both clear and opaque pixels") }
}

// All three apps ship the same ICNS. Check each logical size at both scales.
guard let appName = bundle.infoDictionary?["CFBundleIconFile"] as? String,
      let file = bundle.url(forResource: appName, withExtension: nil) else {
    fail("missing application icon")
}
checkResolutions(file, type: .icns, points: [16, 32, 128, 256, 512])
