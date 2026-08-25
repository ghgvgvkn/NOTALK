#!/usr/bin/env swift
//
// Regenerate the Expo QR. Run this whenever the Mac's LAN IP changes:
//
//   swift notalk/make-qr.swift                 // current IP, port 8081
//   swift notalk/make-qr.swift 8099            // different port
//   swift notalk/make-qr.swift 8081 10.0.0.4   // explicit host
//
// Writes expo-qr.png + expo-qr.svg and refreshes the QR and URL inside
// expo-qr.html. Uses Apple's own Core Image encoder, then DECODES the result
// with Vision before writing anything — a QR that doesn't scan is worthless,
// so the script refuses to emit one it can't read back.

import Foundation
import CoreImage
import Vision
import AppKit

let args = CommandLine.arguments
let port = args.count > 1 ? args[1] : "8081"

func lanAddress() -> String {
    var ptr: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&ptr) == 0, let first = ptr else { return "127.0.0.1" }
    defer { freeifaddrs(ptr) }
    for i in sequence(first: first, next: { $0.pointee.ifa_next }) {
        let flags = Int32(i.pointee.ifa_flags)
        guard flags & IFF_UP != 0, flags & IFF_LOOPBACK == 0,
              i.pointee.ifa_addr.pointee.sa_family == UInt8(AF_INET) else { continue }
        let name = String(cString: i.pointee.ifa_name)
        guard name.hasPrefix("en") else { continue }
        var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        if getnameinfo(i.pointee.ifa_addr, socklen_t(i.pointee.ifa_addr.pointee.sa_len),
                       &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
            return String(cString: host)
        }
    }
    return "127.0.0.1"
}

let host = args.count > 2 ? args[2] : lanAddress()
let url = "exp://\(host):\(port)"

/* ── encode ─────────────────────────────────────────────────────────────── */

guard let filter = CIFilter(name: "CIQRCodeGenerator") else { exit(1) }
filter.setValue(url.data(using: .utf8), forKey: "inputMessage")
filter.setValue("M", forKey: "inputCorrectionLevel")     // survives a scuffed screen
guard let base = filter.outputImage else {
    FileHandle.standardError.write("could not encode\n".data(using: .utf8)!); exit(1)
}

// Core Image gives one pixel per module (plus a quiet zone). Read that grid.
let ctx = CIContext()
let w = Int(base.extent.width), h = Int(base.extent.height)
guard let raw = ctx.createCGImage(base, from: base.extent) else { exit(1) }
let rep = NSBitmapImageRep(cgImage: raw)
var grid = [[Int]](repeating: [Int](repeating: 0, count: w), count: h)
for y in 0..<h {
    for x in 0..<w {
        // CI draws dark modules black; flip y so row 0 is the top
        let c = rep.colorAt(x: x, y: y)
        grid[y][x] = (c?.brightnessComponent ?? 1) < 0.5 ? 1 : 0
    }
}

/* ── render ─────────────────────────────────────────────────────────────── */

let scale = 14, quiet = 4
let side = (w + quiet * 2) * scale
guard let out = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
                                 bitsPerSample: 8, samplesPerPixel: 1, hasAlpha: false,
                                 isPlanar: false, colorSpaceName: .deviceWhite,
                                 bytesPerRow: side, bitsPerPixel: 8) else { exit(1) }
let buf = out.bitmapData!
memset(buf, 0xff, side * side)
for y in 0..<side {
    let r = y / scale - quiet
    guard r >= 0, r < h else { continue }
    for x in 0..<side {
        let c = x / scale - quiet
        if c >= 0, c < w, grid[r][c] == 1 { buf[y * side + x] = 0 }
    }
}
guard let pngData = out.representation(using: .png, properties: [:]) else { exit(1) }

/* ── prove it scans, before writing a single file ───────────────────────── */

guard let check = NSImage(data: pngData)?.cgImage(forProposedRect: nil, context: nil, hints: nil)
else { exit(1) }
let req = VNDetectBarcodesRequest()
try VNImageRequestHandler(cgImage: check).perform([req])
let payloads = (req.results ?? []).compactMap { $0.payloadStringValue }
guard payloads.contains(url) else {
    FileHandle.standardError.write(
        "refusing to write: the generated code decodes to \(payloads) — expected \(url)\n"
            .data(using: .utf8)!)
    exit(2)
}

/* ── write ──────────────────────────────────────────────────────────────── */

let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent()

var d = ""
for r in 0..<h {
    var c = 0
    while c < w {
        if grid[r][c] == 0 { c += 1; continue }
        var run = 0
        while c + run < w, grid[r][c + run] == 1 { run += 1 }
        d += "M\(c) \(r).5h\(run)"
        c += run
    }
}
let span = w
let svg = """
<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420" viewBox="0 0 \(span) \(span)" \
shape-rendering="crispEdges"><path fill="#FFFFFF" d="M0 0h\(span)v\(span)H0z"/>\
<path stroke="#0B0B0F" d="\(d)"/></svg>
"""

try pngData.write(to: here.appendingPathComponent("expo-qr.png"))
try svg.write(to: here.appendingPathComponent("expo-qr.svg"), atomically: true, encoding: .utf8)

let pageURL = here.appendingPathComponent("expo-qr.html")
if var page = try? String(contentsOf: pageURL, encoding: .utf8) {
    let svgRe = try NSRegularExpression(pattern: "<svg xmlns=\"http://www\\.w3\\.org/2000/svg\".*?</svg>",
                                        options: [.dotMatchesLineSeparators])
    page = svgRe.stringByReplacingMatches(in: page, range: NSRange(page.startIndex..., in: page),
                                          withTemplate: NSRegularExpression.escapedTemplate(for: svg))
    let urlRe = try NSRegularExpression(pattern: "exp://[0-9.]+:[0-9]+")
    page = urlRe.stringByReplacingMatches(in: page, range: NSRange(page.startIndex..., in: page),
                                          withTemplate: NSRegularExpression.escapedTemplate(for: url))
    try page.write(to: pageURL, atomically: true, encoding: .utf8)
}

print("QR → \(url)   (decoded back as \(payloads[0]))")
print("wrote expo-qr.png, expo-qr.svg, refreshed expo-qr.html")
