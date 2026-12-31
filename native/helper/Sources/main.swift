import AVFoundation
import Darwin
import Foundation
import Vision

@main
struct GrabbitHelperMain {
    static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        guard let command = args.first else {
            fputs(
                "usage: grabbit-helper <status|ocr|read-image|trim|apple-fm|cloud-status|start-download|trash> ...\n",
                stderr
            )
            exit(2)
        }

        do {
            switch command {
            case "status":
                try printJSON([
                    "version": "0.1.0",
                    "appleFMAvailable": appleFMAvailable()
                ])
            case "ocr":
                guard args.count >= 2 else { throw HelperError.usage }
                let text = try await ocr(path: args[1])
                try printJSON(["text": text])
            case "read-image":
                guard args.count >= 2 else { throw HelperError.usage }
                try printJSON(try readImage(path: args[1]))
            case "trim":
                guard args.count >= 5, let start = Double(args[3]), let end = Double(args[4]) else {
                    throw HelperError.usage
                }
                try await trim(input: args[1], output: args[2], start: start, end: end)
                try printJSON(["ok": true])
            case "apple-fm":
                let rest = Array(args.dropFirst())
                guard let first = rest.first else { throw HelperError.usage }
                let mode: String
                let prompt: String
                if first == "describe" || first == "suggest" || first == "title" {
                    mode = first
                    prompt = rest.dropFirst().joined(separator: " ")
                } else {
                    // Legacy: treat remaining args as suggest prompt
                    mode = "suggest"
                    prompt = rest.joined(separator: " ")
                }
                let result = try await appleFMRun(mode: mode, prompt: prompt)
                try printJSON(result)
            case "cloud-status":
                guard args.count >= 2 else { throw HelperError.usage }
                try printJSON(cloudStatus(path: args[1]))
            case "start-download":
                guard args.count >= 2 else { throw HelperError.usage }
                try printJSON(await startDownload(path: args[1]))
            case "trash":
                guard args.count >= 2 else { throw HelperError.usage }
                try printJSON(["path": trash(path: args[1])])
            default:
                throw HelperError.unknownCommand(command)
            }
        } catch {
            fputs("error: \(error)\n", stderr)
            exit(1)
        }
    }
}

enum HelperError: Error, CustomStringConvertible {
    case usage
    case unknownCommand(String)
    case trimFailed
    case downloadFailed
    case downloadTimeout

    var description: String {
        switch self {
        case .usage: return "invalid arguments"
        case .unknownCommand(let c): return "unknown command \(c)"
        case .trimFailed: return "trim failed"
        case .downloadFailed: return "download failed"
        case .downloadTimeout: return "download timed out"
        }
    }
}

func printJSON(_ value: Any) throws {
    let data = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
    if let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}

func ocr(path: String) async throws -> String {
    let url = URL(fileURLWithPath: path)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    let handler = VNImageRequestHandler(url: url, options: [:])
    try handler.perform([request])
    let observations = request.results ?? []
    return observations.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
}

/// The text in an image and what it pictures, both worked out on this Mac.
func readImage(path: String) throws -> [String: Any] {
    let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path), options: [:])
    let textRequest = VNRecognizeTextRequest()
    textRequest.recognitionLevel = .accurate
    textRequest.automaticallyDetectsLanguage = true
    try handler.perform([textRequest])
    let lines = (textRequest.results ?? []).compactMap { $0.topCandidates(1).first?.string }

    // The text is still worth having if this part fails.
    let classifyRequest = VNClassifyImageRequest()
    try? handler.perform([classifyRequest])
    let labels = (classifyRequest.results ?? [])
        .filter { $0.hasMinimumRecall(0.01, forPrecision: 0.9) }
        .map(\.identifier)
    return ["text": lines.joined(separator: "\n"), "labels": labels]
}

/// Metadata-only iCloud / APFS dataless probe — does not open file contents (TN3150).
func cloudStatus(path: String) -> [String: Any] {
    let url = URL(fileURLWithPath: path)
    let fm = FileManager.default
    let isUbiquitous = fm.isUbiquitousItem(at: url)

    var downloadingStatus = "unknown"
    var isDownloading = false
    var fileSize: Int64 = 0
    var fileAllocatedSize: Int64 = 0

    let keys: Set<URLResourceKey> = [
        .ubiquitousItemDownloadingStatusKey,
        .ubiquitousItemIsDownloadingKey,
        .fileSizeKey,
        .fileAllocatedSizeKey
    ]
    if let values = try? url.resourceValues(forKeys: keys) {
        if let status = values.ubiquitousItemDownloadingStatus {
            switch status {
            case .notDownloaded: downloadingStatus = "notDownloaded"
            case .downloaded: downloadingStatus = "downloaded"
            case .current: downloadingStatus = "current"
            default: downloadingStatus = "unknown"
            }
        }
        isDownloading = values.ubiquitousItemIsDownloading ?? false
        if let size = values.fileSize { fileSize = Int64(size) }
        if let allocated = values.fileAllocatedSize { fileAllocatedSize = Int64(allocated) }
    }

    var isDataless = false
    // APFS SF_DATALESS (0x40000000) — works for File Provider / Desktop&Documents too.
    var st = stat()
    if stat(path, &st) == 0 {
        let sfDataless: UInt32 = 0x4000_0000
        if (st.st_flags & sfDataless) != 0 {
            isDataless = true
        }
    }
    if downloadingStatus == "notDownloaded" {
        isDataless = true
    }
    if fileSize > 0, fileAllocatedSize == 0 {
        isDataless = true
    }

    return [
        "isUbiquitous": isUbiquitous,
        "downloadingStatus": downloadingStatus,
        "isDataless": isDataless,
        "isDownloading": isDownloading,
        "fileSize": fileSize,
        "fileAllocatedSize": fileAllocatedSize
    ]
}

/// Move an item to the Trash and return where it landed. Needs no Automation access.
func trash(path: String) throws -> String {
    var landed: NSURL?
    try FileManager.default.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: &landed)
    return landed?.path ?? ""
}

func startDownload(path: String) async throws -> [String: Any] {
    let url = URL(fileURLWithPath: path)
    let fm = FileManager.default
    var status = cloudStatus(path: path)

    if !(status["isDataless"] as? Bool ?? false),
       !(status["isDownloading"] as? Bool ?? false) {
        return status
    }

    if fm.isUbiquitousItem(at: url) {
        do {
            try fm.startDownloadingUbiquitousItem(at: url)
        } catch {
            throw HelperError.downloadFailed
        }
    }

    // Poll until materialized or timeout (~60s). APFS extents jump to full size on completion.
    let deadline = Date().addingTimeInterval(60)
    while Date() < deadline {
        try await Task.sleep(nanoseconds: 250_000_000)
        status = cloudStatus(path: path)
        let dataless = status["isDataless"] as? Bool ?? false
        let downloading = status["isDownloading"] as? Bool ?? false
        if !dataless, !downloading {
            return status
        }
    }

    status = cloudStatus(path: path)
    if status["isDataless"] as? Bool ?? false {
        throw HelperError.downloadTimeout
    }
    return status
}

/// Copy part of a video to a new file without re-encoding, so nothing loses quality.
func trim(input: String, output: String, start: Double, end: Double) async throws {
    let asset = AVURLAsset(url: URL(fileURLWithPath: input))
    let duration = try await asset.load(.duration)
    let from = CMTime(seconds: max(0, start), preferredTimescale: 600)
    let to = min(CMTime(seconds: end, preferredTimescale: 600), duration)
    guard from < to else { throw HelperError.usage }

    let destination = URL(fileURLWithPath: output)
    let types: [String: AVFileType] = ["mov": .mov, "mp4": .mp4, "m4v": .m4v]
    guard let type = types[destination.pathExtension.lowercased()],
          let session = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough),
          session.supportedFileTypes.contains(type)
    else { throw HelperError.trimFailed }
    session.outputURL = destination
    session.outputFileType = type
    session.timeRange = CMTimeRange(start: from, end: to)
    await session.export()
    guard session.status == .completed else { throw session.error ?? HelperError.trimFailed }
}
