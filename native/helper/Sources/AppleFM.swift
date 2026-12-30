import Foundation
import ImageIO

#if canImport(FoundationModels)
import FoundationModels
#endif

func appleFMAvailable() -> Bool {
    #if canImport(FoundationModels)
    if #available(macOS 26.0, *) {
        switch SystemLanguageModel(useCase: .general).availability {
        case .available:
            return true
        case .unavailable:
            return false
        @unknown default:
            return false
        }
    }
    #endif
    return false
}

/// Runs on-device Foundation Models. Returns `{}` when unavailable or empty so Electron can fall back.
func appleFMRun(mode: String, prompt: String) async throws -> [String: String] {
    #if canImport(FoundationModels)
    if #available(macOS 26.0, *) {
        switch mode {
        case "describe":
            return try await appleFMDescribe(prompt: prompt)
        case "suggest":
            return try await appleFMSuggest(prompt: prompt)
        case "title":
            return try await appleFMTitle(prompt: prompt)
        default:
            throw HelperError.usage
        }
    }
    #endif
    _ = mode
    _ = prompt
    return [:]
}

#if canImport(FoundationModels)

@available(macOS 26.0, *)
@Generable
struct FMChatTitle {
    @Guide(description: """
        A very short, plain sidebar label (3–6 words, under 44 characters) summarizing \
        the chat outcome or specific projects discussed. Only use "Merged" if a merge \
        was actually completed/accepted; for pending suggestions use "Suggesting". \
        Examples: "Suggesting 6 projects to merge", "Suggesting Art and Artwork to merge", \
        "Merged Grabbit Mobile into Grabbit", "No projects to merge". \
        No trailing period, no quotes, no bullets, no markdown, no emojis.
        """)
    var title: String
}

@available(macOS 26.0, *)
@Generable
struct FMStyleDescription {
    @Guide(description: """
        2–4 sentences describing THIS user's organizing style for screenshots \
        and screen recordings. Cover primary axis (project/app/flat/date/type/mixed), \
        naming habits, and consistency. Ground every claim in the provided library \
        data — do not invent folders.
        """)
    var styleSummary: String
}

@available(macOS 26.0, *)
@Generable
struct FMOrganizeSuggestion {
    @Guide(description: """
        3–7 word filename describing what the capture shows (visible brand/screen, \
        or for fine art a scene description). Empty only when truly \
        unusable. Never output filename/name/title alone, catalog IDs, or \
        prompt-echo phrases like Auto Organize, Product Workspace, or Capture Signals.
        """)
    var name: String

    @Guide(description: """
        Project or folder name for organizing this capture. Prefer a clear \
        in-image product/brand when present; otherwise the active app/tab. \
        Use People ONLY for real faces/calls; Artwork ONLY for paintings, \
        drawings, sculptures, or other fine art. Match an existing project \
        ONLY when it clearly names the same product/workspace. Never use \
        OCR accession/catalog IDs. Empty only when truly unusable.
        """)
    var project: String

    @Guide(description: "One short sentence explaining the suggestion.")
    var rationale: String
}

@available(macOS 26.0, *)
private func appleFMTitle(prompt: String) async throws -> [String: String] {
    let model = SystemLanguageModel(useCase: .general)
    guard case .available = model.availability else { return [:] }

    let session = LanguageModelSession(
        model: model,
        instructions: """
            You write ultra-short sidebar chat labels for a macOS screenshot library app. \
            Summarize the actual outcome or specific project folders discussed in 3–6 words \
            (under 44 characters). Prefer concrete details like the count of projects or \
            specific folder names over generic echoes like "Suggest projects to merge". \
            Only say "Merged" if a merge was actually accepted or completed; for pending \
            suggestions say "Suggesting". Never exaggerate counts. \
            Plain text only: no trailing period, no quotes, no markdown, no bullets or \
            leading numbers.
            """
    )

    let response = try await session.respond(generating: FMChatTitle.self) {
        prompt
    }
    let text = sanitizeChatTitle(response.content.title)
    guard !text.isEmpty, !isPlaceholder(text) else { return [:] }
    return ["title": String(text.prefix(64))]
}

private func sanitizeChatTitle(_ raw: String) -> String {
    var text = raw
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    var previous = ""
    let leadingNumber = try? NSRegularExpression(pattern: #"^(?:[-*•·]+|\d+[.)])\s+"#)
    while !text.isEmpty, text != previous {
        previous = text
        if let leadingNumber {
            let range = NSRange(text.startIndex..., in: text)
            text = leadingNumber.stringByReplacingMatches(in: text, range: range, withTemplate: "")
        }
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while let first = text.first, first == "\"" || first == "'" || first == "`" || first == "\u{201C}" || first == "\u{2018}" {
            text.removeFirst()
        }
        while let last = text.last, last == "\"" || last == "'" || last == "`" || last == "\u{201D}" || last == "\u{2019}" || last == "." || last == "\u{2026}" {
            text.removeLast()
        }
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    return text
}

@available(macOS 26.0, *)
private func appleFMDescribe(prompt: String) async throws -> [String: String] {
    let model = SystemLanguageModel(useCase: .general)
    guard case .available = model.availability else { return [:] }

    let session = LanguageModelSession(
        model: model,
        instructions: """
            You analyze how a macOS user organizes screenshots and screen recordings \
            in a single destination folder. Write a concrete organizing-style summary \
            grounded only in the data the user provides.
            """
    )

    let response = try await session.respond(generating: FMStyleDescription.self) {
        prompt
    }
    let text = response.content.styleSummary.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return [:] }
    return ["description": text]
}

@available(macOS 26.0, *)
private func appleFMSuggest(prompt: String) async throws -> [String: String] {
    let payload = (try? JSONSerialization.jsonObject(with: Data(prompt.utf8))) as? [String: Any]

    // macOS 27 can look at the capture itself. Anything that goes wrong there
    // (no vision support, unreadable file, too much context) falls back to text.
    #if compiler(>=6.4)
    if #available(macOS 27.0, *),
       let path = payload?["imagePath"] as? String,
       let image = downsizedImage(path: path)
    {
        let model = SystemLanguageModel(useCase: .general)
        if case .available = model.availability, model.capabilities.contains(.vision) {
            let session = LanguageModelSession(
                model: model,
                instructions: "Look at the attached image first; OCR text is only a hint. " + suggestInstructions
            )
            let text = suggestPrompt(from: prompt)
            if let response = try? await session.respond(generating: FMOrganizeSuggestion.self, prompt: {
                Attachment(image)
                text
            }) {
                let result = suggestResult(response.content)
                if !result.isEmpty { return result }
            }
        }
    }
    #endif

    let model = SystemLanguageModel(useCase: .contentTagging)
    guard case .available = model.availability else { return [:] }
    let session = LanguageModelSession(model: model, instructions: suggestInstructions)
    let userPrompt = suggestPrompt(from: prompt)
    let response = try await session.respond(generating: FMOrganizeSuggestion.self) {
        userPrompt
    }
    return suggestResult(response.content)
}

private let suggestInstructions = """
    You name images and choose a folder for each one, based on what they show. \
    Suggest a filename and a project folder from the details given. \
    Folder and file names are plain words only — no bullets, degree signs, \
    quotes, or other leading symbols. \
    Prefer visible product/brand content over host IDE chrome. \
    Use People ONLY for real faces or video calls; Artwork ONLY for \
    paintings, drawings, sculptures, or other fine art (filename = \
    short scene description). Never use OCR accession/catalog IDs \
    (e.g. DP233702) as project or name. Leave fields empty only when \
    the capture is truly unusable.
    """

/// Small enough for the on-device context window; also applies EXIF rotation.
private func downsizedImage(path: String) -> CGImage? {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil) else { return nil }
    return CGImageSourceCreateThumbnailAtIndex(source, 0, [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1024
    ] as CFDictionary)
}

@available(macOS 26.0, *)
private func suggestResult(_ content: FMOrganizeSuggestion) -> [String: String] {
    var result: [String: String] = [:]
    let name = stripLabelJunk(content.name)
    let project = stripLabelJunk(content.project)
    let rationale = content.rationale.trimmingCharacters(in: .whitespacesAndNewlines)
    if !name.isEmpty, !isPlaceholder(name) { result["name"] = String(name.prefix(120)) }
    if !project.isEmpty, !isPlaceholder(project) { result["project"] = String(project.prefix(120)) }
    if !rationale.isEmpty { result["rationale"] = String(rationale.prefix(240)) }
    return result
}

@available(macOS 26.0, *)
private func suggestPrompt(from raw: String) -> String {
    guard let data = raw.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else {
        return raw
    }

    var lines: [String] = ["Capture signals:"]
    if let app = obj["appName"] as? String, !app.isEmpty {
        lines.append("Captured app: \(app)")
    }
    if let bid = obj["bundleID"] as? String, !bid.isEmpty {
        lines.append("Bundle ID: \(bid)")
    }
    if let title = obj["windowTitle"] as? String, !title.isEmpty {
        lines.append("Window title: \(title)")
    }
    if let url = obj["url"] as? String, !url.isEmpty {
        lines.append("URL: \(url)")
    }
    if let projects = obj["existingProjects"] as? [String], !projects.isEmpty {
        lines.append(
            "Existing project folders (match ONLY if same product/workspace; never pick People or Artwork just because listed): " +
                projects.prefix(40).joined(separator: ", ")
        )
    }
    if let preferences = obj["preferences"] as? [String] {
        lines.append(contentsOf: preferences)
    }
    if let ocr = obj["ocr"] as? String, !ocr.isEmpty {
        lines.append("OCR text:\n\(ocr.prefix(3000))")
    } else {
        lines.append("OCR text: (none)")
    }
    lines.append(
        """
        Suggest a filename (3–7 words describing the scene) and a project folder. \
        Prefer in-image brand over host IDE chrome. People ONLY for real faces/calls; \
        Artwork ONLY for fine art (painting, drawing, sculpture) with a scene \
        description as the filename. Never use OCR accession/catalog IDs. Match \
        an existing project ONLY when it clearly names the same product/workspace.
        """
    )
    return lines.joined(separator: "\n")
}

private func isCatalogId(_ raw: String) -> Bool {
    let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !token.isEmpty, !token.contains(where: { $0.isWhitespace }) else { return false }
    guard token.count >= 5, token.count <= 24 else { return false }
    let hasLetter = token.contains { $0.isLetter }
    let hasDigit = token.contains { $0.isNumber }
    guard hasLetter, hasDigit else { return false }
    let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "._-"))
    guard token.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return false }
    let digits = token.filter { $0.isNumber }.count
    return digits >= 3
}

/// Drop bullets, degree signs, and other leading/trailing symbols from a label.
private func stripLabelJunk(_ raw: String) -> String {
    var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    var previous = ""
    let numbered = try? NSRegularExpression(pattern: #"^\d+[.)]\s*"#)
    while !text.isEmpty, text != previous {
        previous = text
        if let numbered {
            let range = NSRange(text.startIndex..., in: text)
            text = numbered.stringByReplacingMatches(in: text, range: range, withTemplate: "")
        }
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while let first = text.unicodeScalars.first, isLabelJunk(first) {
            text.removeFirst()
            text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        while let last = text.unicodeScalars.last, isLabelJunk(last), last != "+", last != "#" {
            text.removeLast()
            text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        }
    }
    return text
}

private func isLabelJunk(_ scalar: Unicode.Scalar) -> Bool {
    let punctuation = CharacterSet.punctuationCharacters
    let symbols = CharacterSet.symbols
    return punctuation.contains(scalar) || symbols.contains(scalar)
}

private func isPlaceholder(_ raw: String) -> Bool {
    let placeholders: Set<String> = [
        "filename", "file name", "name", "title", "suggestedname", "suggested name",
        "project", "suggestedproject", "suggested project", "folder", "product",
        "none", "null", "nil", "n/a", "na", "unknown", "untitled", "empty",
        "string", "undefined", "screenshot", "screen recording", "grabbit",
        "auto organize", "auto organize capture", "capture signals", "product workspace",
        "tidy"
    ]
    let lowered = raw.lowercased()
    if placeholders.contains(lowered) { return true }
    // Substring prompt-echo (e.g. "Auto Organize - Product Workspace").
    let echoes = ["auto organize", "product workspace", "capture signals", "suggested name", "suggested project"]
    if echoes.contains(where: { lowered.contains($0) }) { return true }
    return isCatalogId(raw)
}

#endif
