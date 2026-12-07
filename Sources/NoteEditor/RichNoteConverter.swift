import Foundation
import AppKit
import NoteCore

// MARK: - Custom Attributed String Keys

public extension NSAttributedString.Key {
    static let noteParagraphStyle = NSAttributedString.Key("com.note.notes.paragraphStyle")
    static let noteParagraphId = NSAttributedString.Key("com.note.notes.paragraphId")
    static let noteChecklistItemId = NSAttributedString.Key("com.note.notes.checklistItemId")
    static let noteIsChecked = NSAttributedString.Key("com.note.notes.isChecked")
    static let noteIndentLevel = NSAttributedString.Key("com.note.notes.indentLevel")
    static let noteIsCollapsed = NSAttributedString.Key("com.note.notes.isCollapsed")
    static let noteCodeLanguage = NSAttributedString.Key("com.note.notes.codeLanguage")
    static let noteHighlightColor = NSAttributedString.Key("com.note.notes.highlightColor")
    static let noteInlineCode = NSAttributedString.Key("com.note.notes.inlineCode")
    static let noteNoteLink = NSAttributedString.Key("com.note.notes.noteLink")
    static let noteTagName = NSAttributedString.Key("com.note.notes.tagName")
    static let noteMathResult = NSAttributedString.Key("com.note.notes.mathResult")
    static let noteParagraphAlignment = NSAttributedString.Key("com.note.notes.paragraphAlignment")
    static let noteTextColorHex = NSAttributedString.Key("com.note.notes.textColorHex")
    static let noteFontSizeDelta = NSAttributedString.Key("com.note.notes.fontSizeDelta")
    static let noteRunIsBold = NSAttributedString.Key("com.note.notes.runIsBold")
    static let noteRunIsItalic = NSAttributedString.Key("com.note.notes.runIsItalic")
    static let noteRunIsUnderline = NSAttributedString.Key("com.note.notes.runIsUnderline")
    static let noteRunIsStrikethrough = NSAttributedString.Key("com.note.notes.runIsStrikethrough")
    static let noteMathResultOverlay = NSAttributedString.Key("com.note.notes.mathResultOverlay")
    static let noteDetectedTagName = NSAttributedString.Key("com.note.notes.detectedTagName")
    static let noteWikiLinkTitle = NSAttributedString.Key("com.note.notes.wikiLinkTitle")
    static let noteSyntaxHighlighted = NSAttributedString.Key("com.note.notes.syntaxHighlighted")
    static let noteLatexExpression = NSAttributedString.Key("com.note.notes.latexExpression")
    static let noteTaskMetadataJSON = NSAttributedString.Key("note.taskMetadataJSON")
}

/// Structural descriptor for one paragraph inside an `NSAttributedString`.
public struct ParagraphLayoutInfo: Equatable, Sendable {
    public let index: Int; public let id: UUID; public let style: ParagraphStyle; public let isChecked: Bool
    public let indentLevel: Int; public let isCollapsed: Bool; public let codeLanguage: String?
    public let alignment: ParagraphAlignment; public let taskMeta: TaskMetadata?
    public let contentRange: NSRange; public let fullRange: NSRange

    public init(
        index: Int, id: UUID, style: ParagraphStyle, isChecked: Bool, indentLevel: Int,
        isCollapsed: Bool, codeLanguage: String?, alignment: ParagraphAlignment,
        taskMeta: TaskMetadata? = nil, contentRange: NSRange, fullRange: NSRange
    ) {
        self.index = index; self.id = id; self.style = style; self.isChecked = isChecked
        self.indentLevel = indentLevel; self.isCollapsed = isCollapsed; self.codeLanguage = codeLanguage
        self.alignment = alignment; self.taskMeta = taskMeta; self.contentRange = contentRange; self.fullRange = fullRange
    }
}

/// Lossless bidirectional converter between `NoteDocument` / `[RichParagraph]` and styled `NSAttributedString`.
public enum RichNoteConverter {
    // MARK: - Color Palette

    private static func dynamicColor(_ provider: @escaping @Sendable (_ isDark: Bool) -> NSColor) -> NSColor {
        NSColor(name: nil) { provider($0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua) }
    }

    public static func accentNSColor(from settings: AppSettings) -> NSColor {
        let hex = settings.accentColorHex.trimmingCharacters(in: .whitespacesAndNewlines)
        if hex.caseInsensitiveCompare("#E5A900") == .orderedSame { return defaultGoldenNSColor }
        return nsColor(fromHex: hex) ?? defaultGoldenNSColor
    }

    public static let defaultGoldenNSColor: NSColor = dynamicColor { isDark in
        isDark ? NSColor(srgbRed: 1.0, green: 0.839, blue: 0.039, alpha: 1.0)
               : NSColor(srgbRed: 0.835, green: 0.592, blue: 0.0, alpha: 1.0)
    }

    public static let mathResultNSColor: NSColor = dynamicColor { isDark in
        isDark ? NSColor(srgbRed: 1.0, green: 0.80, blue: 0.16, alpha: 0.95)
               : NSColor(srgbRed: 0.78, green: 0.54, blue: 0.0, alpha: 0.95)
    }

    public static func highlightForegroundNSColor(for highlight: HighlightColor) -> NSColor {
        dynamicColor { isDark in
            let c = highlight.rgbComponents
            return isDark
                ? NSColor(srgbRed: min(1, c.red * 0.65 + 0.35), green: min(1, c.green * 0.65 + 0.35), blue: min(1, c.blue * 0.65 + 0.35), alpha: 1)
                : NSColor(srgbRed: max(0, c.red * 0.78), green: max(0, c.green * 0.78), blue: max(0, c.blue * 0.78), alpha: 1)
        }
    }

    public static func highlightBackgroundNSColor(for highlight: HighlightColor) -> NSColor {
        dynamicColor { isDark in
            let c = highlight.rgbComponents
            return NSColor(srgbRed: c.red, green: c.green, blue: c.blue, alpha: isDark ? 0.28 : 0.22)
        }
    }

    private static func cleanedHexDigits(_ hex: String) -> String? {
        var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        return (s.count == 6 || s.count == 8) && UInt64(s, radix: 16) != nil ? s : nil
    }

    public static func nsColor(fromHex hex: String) -> NSColor? {
        guard let cleaned = cleanedHexDigits(hex), let v = UInt64(cleaned, radix: 16) else { return nil }
        let shift = cleaned.count == 8 ? 8 : 0
        let r = CGFloat((v >> (16 + shift)) & 0xFF) / 255.0
        let g = CGFloat((v >> (8 + shift)) & 0xFF) / 255.0
        let b = CGFloat((v >> shift) & 0xFF) / 255.0
        let a = cleaned.count == 8 ? CGFloat(v & 0xFF) / 255.0 : 1.0
        return NSColor(srgbRed: r, green: g, blue: b, alpha: a)
    }

    public static func normalizeHex(_ hex: String) -> String? {
        cleanedHexDigits(hex).map { "#\($0.uppercased())" }
    }

    public static func hexString(from color: NSColor) -> String? {
        guard let srgb = color.usingColorSpace(.sRGB) else { return nil }
        let c: (CGFloat) -> Int = { Int(round(max(0, min(1, $0)) * 255.0)) }
        return String(format: "#%02X%02X%02X", c(srgb.redComponent), c(srgb.greenComponent), c(srgb.blueComponent))
    }

    public static func textNSColor(forHex hex: String) -> NSColor? {
        if let preset = TextColorPreset.preset(matchingHex: hex),
           let lHex = preset.lightHex, let dHex = preset.darkHex,
           let lCol = nsColor(fromHex: lHex), let dCol = nsColor(fromHex: dHex) {
            return dynamicColor { $0 ? dCol : lCol }
        }
        return nsColor(fromHex: hex)
    }

    // MARK: - InlineLink Encoding

    public static func encodeInlineLink(_ link: InlineLink) -> String {
        switch link {
        case .url(let urlString): return "url:\(urlString)"
        case .note(let noteId, let title): return "note:\(noteId.uuidString)|\(title)"
        }
    }

    public static func decodeInlineLink(_ raw: String) -> InlineLink? {
        if raw.hasPrefix("url:") { return .url(String(raw.dropFirst(4))) }
        if raw.hasPrefix("note:") {
            let payload = String(raw.dropFirst(5))
            if let sep = payload.firstIndex(of: "|"),
               let uuid = UUID(uuidString: String(payload[..<sep])) {
                return .note(noteId: uuid, title: String(payload[payload.index(after: sep)...]))
            }
        }
        return nil
    }

    // MARK: - Model -> NSAttributedString

    public static func toAttributedString(from document: NoteDocument, settings: AppSettings = AppSettings()) -> NSAttributedString {
        toAttributedString(from: document.segments.flatMap { if case .richText(_, let ps) = $0 { return ps }; return [] }, settings: settings)
    }

    public static func toAttributedString(from paragraphs: [RichParagraph], settings: AppSettings = AppSettings()) -> NSAttributedString {
        let result = NSMutableAttributedString()
        guard !paragraphs.isEmpty else { return result }
        for (pIndex, p) in paragraphs.enumerated() {
            let start = result.length
            let base = baseAttributes(for: p.style, settings: settings, paragraphId: p.id, isChecked: p.isChecked, indentLevel: p.indentLevel, isCollapsed: p.isCollapsed, codeLanguage: p.codeLanguage, alignment: p.alignment, taskMeta: p.style == .checklist ? p.taskMeta : nil)
            for run in (p.runs.isEmpty ? [TextRun(text: "")] : p.runs) {
                if let latex = run.latexExpression, !latex.isEmpty, p.style != .monostyled {
                    result.append(makeInlineLaTeXAttributedString(expression: latex, paragraphStyle: p.style, paragraphBase: base, settings: settings)); continue
                }
                guard !run.text.isEmpty else { continue }
                let attrs = runAttributes(for: run, paragraphStyle: p.style, paragraphBase: base, isChecked: p.isChecked, settings: settings)
                if let mathResult = run.mathResult, !mathResult.isEmpty, run.text.trimmingCharacters(in: .whitespaces).hasSuffix("=") {
                    var exprAttrs = attrs; exprAttrs.removeValue(forKey: .noteMathResult)
                    result.append(NSAttributedString(string: run.text, attributes: exprAttrs))
                    result.append(NSAttributedString(string: " \(mathResult)", attributes: mathOverlayAttributes(result: mathResult, paragraphBase: base, paragraphStyle: p.style, settings: settings)))
                } else {
                    result.append(NSAttributedString(string: run.text, attributes: attrs))
                }
            }
            let contentRange = NSRange(location: start, length: result.length - start)
            if contentRange.length > 0 {
                if p.style == .monostyled { applySyntaxHighlighting(to: result, range: contentRange, language: p.codeLanguage) }
                else { applyInlinePatternDecorations(to: result, range: contentRange, isChecked: p.style == .checklist && p.isChecked, settings: settings) }
            }
            if pIndex < paragraphs.count - 1 { result.append(NSAttributedString(string: "\n", attributes: base)) }
        }
        return result
    }

    public static func mathOverlayAttributes(result: String, paragraphBase: [NSAttributedString.Key: Any], paragraphStyle: ParagraphStyle, settings: AppSettings) -> [NSAttributedString.Key: Any] {
        var attrs = paragraphBase
        attrs[.font] = NSFont.systemFont(ofSize: baseFont(for: paragraphStyle, settings: settings).pointSize, weight: .semibold)
        attrs[.foregroundColor] = mathResultNSColor; attrs[.noteMathResult] = result; attrs[.noteMathResultOverlay] = true
        attrs.removeValue(forKey: .strikethroughStyle); attrs.removeValue(forKey: .underlineStyle); attrs.removeValue(forKey: .link)
        return attrs
    }

    // MARK: - NSAttributedString -> Model

    private static func enumerateParagraphRanges(in nsString: NSString, _ body: (Int, NSRange, NSRange) -> Void) {
        let total = nsString.length
        var loc = 0, idx = 0
        while loc <= total {
            let nl = nsString.range(of: "\n", options: [], range: NSRange(location: loc, length: total - loc))
            let hasNL = nl.location != NSNotFound
            let contentLen = hasNL ? nl.location - loc : total - loc
            let contentRange = NSRange(location: loc, length: contentLen)
            let fullRange = NSRange(location: loc, length: contentLen + (hasNL ? 1 : 0))
            body(idx, contentRange, fullRange)
            idx += 1
            if !hasNL { break }
            loc = nl.location + 1
        }
    }

    public static func toParagraphs(
        from attributedString: NSAttributedString,
        trailingParagraphAttributes: [NSAttributedString.Key: Any]? = nil
    ) -> [RichParagraph] {
        let nsString = attributedString.string as NSString
        let totalLength = nsString.length
        if totalLength == 0 {
            return [makeParagraph(meta: paragraphMetadata(from: trailingParagraphAttributes ?? [:]), runs: [TextRun(text: "")])]
        }

        var paragraphs: [RichParagraph] = []
        enumerateParagraphRanges(in: nsString) { _, contentRange, fullRange in
            let metaAttrs: [NSAttributedString.Key: Any]
            if fullRange.length > 0 {
                metaAttrs = attributedString.attributes(at: fullRange.location, effectiveRange: nil)
            } else if let trailingParagraphAttributes {
                metaAttrs = trailingParagraphAttributes
            } else {
                var fallback = attributedString.attributes(at: totalLength - 1, effectiveRange: nil)
                fallback[.noteParagraphId] = UUID().uuidString
                metaAttrs = fallback
            }
            let meta = paragraphMetadata(from: metaAttrs)
            var runs: [TextRun] = []
            if contentRange.length > 0 {
                attributedString.enumerateAttributes(in: contentRange, options: []) { attrs, spanRange, _ in
                    let text = nsString.substring(with: spanRange)
                    guard !text.isEmpty else { return }
                    if (attrs[.noteMathResultOverlay] as? Bool) == true {
                        if let mathResult = attrs[.noteMathResult] as? String, !mathResult.isEmpty {
                            if !runs.isEmpty { runs[runs.count - 1].mathResult = mathResult }
                            else { runs.append(TextRun(text: text)) }
                        }
                        return
                    }
                    if let latexExpr = (attrs[.noteLatexExpression] as? String)
                        ?? (attrs[.attachment] as? LaTeXInlineAttachment)?.expression, !latexExpr.isEmpty {
                        runs.append(TextRun(text: latexExpr, latexExpression: latexExpr))
                        return
                    }
                    let run = makeTextRun(text: text, attrs: attrs, paragraphStyle: meta.style, isChecked: meta.isChecked)
                    if let last = runs.last, canMergeRuns(last, run) { runs[runs.count - 1].text += run.text }
                    else { runs.append(run) }
                }
            }
            paragraphs.append(makeParagraph(meta: meta, runs: runs.isEmpty ? [TextRun(text: "")] : runs))
        }

        var seenIds = Set<UUID>()
        for i in paragraphs.indices where !seenIds.insert(paragraphs[i].id).inserted {
            paragraphs[i].id = UUID()
        }
        return paragraphs
    }

    public static func toDocument(
        from attributedString: NSAttributedString, segmentId: UUID = UUID(),
        trailingParagraphAttributes: [NSAttributedString.Key: Any]? = nil
    ) -> NoteDocument {
        NoteDocument(
            schemaVersion: NoteDocument.currentSchemaVersion,
            segments: [.richText(id: segmentId, paragraphs: toParagraphs(from: attributedString, trailingParagraphAttributes: trailingParagraphAttributes))]
        )
    }

    // MARK: - Paragraph Layout Inspection

    static func paragraphInfo(in attributedString: NSAttributedString, at location: Int, trailingParagraphAttributes: [NSAttributedString.Key: Any]? = nil) -> ParagraphLayoutInfo {
        let text = attributedString.string as NSString, length = text.length, caret = min(location, length)
        let prevNL = text.range(of: "\n", options: .backwards, range: NSRange(location: 0, length: caret))
        let start = prevNL.location == NSNotFound ? 0 : NSMaxRange(prevNL)
        let nextNL = text.range(of: "\n", range: NSRange(location: caret, length: length - caret))
        let end = nextNL.location == NSNotFound ? length : nextNL.location
        let fullEnd = nextNL.location == NSNotFound ? end : NSMaxRange(nextNL)
        let index = text.substring(to: start).utf8.reduce(into: 0) { if $1 == 10 { $0 += 1 } }
        return paragraphInfo(in: attributedString, index: index, contentRange: NSRange(location: start, length: end - start), fullRange: NSRange(location: start, length: fullEnd - start), trailingParagraphAttributes: trailingParagraphAttributes)
    }

    public static func paragraphInfos(in attributedString: NSAttributedString, trailingParagraphAttributes: [NSAttributedString.Key: Any]? = nil) -> [ParagraphLayoutInfo] {
        var result: [ParagraphLayoutInfo] = []
        enumerateParagraphRanges(in: attributedString.string as NSString) { result.append(paragraphInfo(in: attributedString, index: $0, contentRange: $1, fullRange: $2, trailingParagraphAttributes: trailingParagraphAttributes)) }
        return result
    }

    private static func paragraphInfo(in attributedString: NSAttributedString, index: Int, contentRange: NSRange, fullRange: NSRange, trailingParagraphAttributes: [NSAttributedString.Key: Any]?) -> ParagraphLayoutInfo {
        let attrs: [NSAttributedString.Key: Any] = fullRange.length > 0
            ? attributedString.attributes(at: fullRange.location, effectiveRange: nil)
            : (trailingParagraphAttributes ?? (attributedString.length > 0 ? attributedString.attributes(at: attributedString.length - 1, effectiveRange: nil) : [:]))
        let m = paragraphMetadata(from: attrs)
        return ParagraphLayoutInfo(index: index, id: m.id, style: m.style, isChecked: m.style == .checklist && m.isChecked, indentLevel: m.indentLevel, isCollapsed: (m.style == .heading || m.style == .subheading) && m.isCollapsed, codeLanguage: m.style == .monostyled ? m.codeLanguage : nil, alignment: m.alignment, taskMeta: m.style == .checklist ? m.taskMeta : nil, contentRange: contentRange, fullRange: fullRange)
    }

    // MARK: - Collapsible Heading Folding & Checklist Auto-Sort

    public static func headingLevel(for style: ParagraphStyle) -> Int? {
        switch style {
        case .title: return 1
        case .heading: return 2
        case .subheading: return 3
        default: return nil
        }
    }

    private static func computeHiddenIndices<T>(_ items: [T], style: (T) -> ParagraphStyle, isCollapsed: (T) -> Bool) -> Set<Int> {
        var hidden = Set<Int>()
        var collapsedLevel: Int?
        for (i, item) in items.enumerated() {
            let s = style(item)
            if let level = headingLevel(for: s) {
                if let active = collapsedLevel, level <= active { collapsedLevel = nil }
                if collapsedLevel != nil { hidden.insert(i) }
                else if isCollapsed(item) && (s == .heading || s == .subheading) { collapsedLevel = level }
            } else if collapsedLevel != nil {
                hidden.insert(i)
            }
        }
        return hidden
    }

    public static func hiddenParagraphIndices(in paragraphs: [RichParagraph]) -> Set<Int> {
        computeHiddenIndices(paragraphs, style: \.style, isCollapsed: \.isCollapsed)
    }

    public static func hiddenCharacterRanges(in attributedString: NSAttributedString) -> [NSRange] {
        var hasCollapsed = false
        attributedString.enumerateAttribute(.noteIsCollapsed, in: NSRange(location: 0, length: attributedString.length)) { val, _, stop in
            if (val as? Bool) == true { hasCollapsed = true; stop.pointee = true }
        }
        guard hasCollapsed else { return [] }
        let infos = paragraphInfos(in: attributedString)
        let hiddenIndices = computeHiddenIndices(infos, style: \.style, isCollapsed: \.isCollapsed)
        var hiddenRanges: [NSRange] = []
        for info in infos where hiddenIndices.contains(info.index) && info.fullRange.length > 0 {
            if let last = hiddenRanges.last, NSMaxRange(last) == info.fullRange.location {
                hiddenRanges[hiddenRanges.count - 1] = NSRange(location: last.location, length: last.length + info.fullRange.length)
            } else {
                hiddenRanges.append(info.fullRange)
            }
        }
        return hiddenRanges
    }

    public static func sortCheckedItemsToBottom(in paragraphs: [RichParagraph], around index: Int? = nil) -> [RichParagraph] {
        guard !paragraphs.isEmpty else { return paragraphs }
        var result = paragraphs
        func sortRange(_ range: Range<Int>) {
            let slice = result[range]
            result.replaceSubrange(range, with: slice.filter { !$0.isChecked } + slice.filter { $0.isChecked })
        }
        if let index {
            guard paragraphs.indices.contains(index), paragraphs[index].style == .checklist else { return result }
            var start = index, end = index + 1
            while start > 0 && result[start - 1].style == .checklist { start -= 1 }
            while end < result.count && result[end].style == .checklist { end += 1 }
            sortRange(start..<end)
            return result
        }
        var cursor = 0
        while cursor < result.count {
            if result[cursor].style == .checklist {
                let start = cursor
                while cursor < result.count && result[cursor].style == .checklist { cursor += 1 }
                sortRange(start..<cursor)
            } else {
                cursor += 1
            }
        }
        return result
    }

    // MARK: - Private Helpers

    private struct ExtractedParagraphMeta {
        let id: UUID; let style: ParagraphStyle; let isChecked: Bool; let indentLevel: Int
        let isCollapsed: Bool; let codeLanguage: String?; let alignment: ParagraphAlignment; let taskMeta: TaskMetadata?
    }

    private static func makeParagraph(meta m: ExtractedParagraphMeta, runs: [TextRun]) -> RichParagraph {
        RichParagraph(id: m.id, style: m.style, runs: runs, isChecked: m.style == .checklist ? m.isChecked : false, indentLevel: m.indentLevel, isCollapsed: (m.style == .heading || m.style == .subheading) ? m.isCollapsed : false, codeLanguage: m.style == .monostyled ? m.codeLanguage : nil, alignment: m.alignment, taskMeta: m.style == .checklist ? m.taskMeta : nil)
    }

    private static func paragraphMetadata(from attrs: [NSAttributedString.Key: Any]) -> ExtractedParagraphMeta {
        let id = (attrs[.noteParagraphId] as? String).flatMap(UUID.init(uuidString:)) ?? (attrs[.noteChecklistItemId] as? String).flatMap(UUID.init(uuidString:)) ?? UUID()
        let style = (attrs[.noteParagraphStyle] as? String).flatMap(ParagraphStyle.init(rawValue:)) ?? .body
        let alignment: ParagraphAlignment = (attrs[.noteParagraphAlignment] as? String).flatMap(ParagraphAlignment.init(rawValue:))
            ?? (attrs[.paragraphStyle] as? NSParagraphStyle).map { $0.alignment == .center ? .center : ($0.alignment == .right ? .trailing : .leading) } ?? .leading
        return ExtractedParagraphMeta(id: id, style: style, isChecked: (attrs[.noteIsChecked] as? Bool) ?? false, indentLevel: max(0, min((attrs[.noteIndentLevel] as? Int) ?? 0, 6)), isCollapsed: (attrs[.noteIsCollapsed] as? Bool) ?? false, codeLanguage: attrs[.noteCodeLanguage] as? String, alignment: alignment, taskMeta: style == .checklist ? decodeTaskMetadata(attrs[.noteTaskMetadataJSON] as? String) : nil)
    }

    private static func makeTextRun(
        text: String, attrs: [NSAttributedString.Key: Any],
        paragraphStyle: ParagraphStyle, isChecked: Bool
    ) -> TextRun {
        let traits = (attrs[.font] as? NSFont).map { NSFontManager.shared.traits(of: $0) } ?? []
        let isBold = (attrs[.noteRunIsBold] as? Bool) ?? (traits.contains(.boldFontMask) && !defaultIsBold(for: paragraphStyle))
        let isItalic = (attrs[.noteRunIsItalic] as? Bool) ?? (traits.contains(.italicFontMask) && !defaultIsItalic(for: paragraphStyle))
        let link: InlineLink? = (attrs[.noteNoteLink] as? String).flatMap(decodeInlineLink) ?? {
            if let url = attrs[.link] as? URL, url.scheme != "note-wiki", url.scheme != "note" { return .url(url.absoluteString) }
            if let s = attrs[.link] as? String, !s.isEmpty, !s.hasPrefix("note-wiki:"), !s.hasPrefix("note:") { return .url(s) }
            return nil
        }()
        let isUnderline = (attrs[.noteRunIsUnderline] as? Bool)
            ?? ((((attrs[.underlineStyle] as? Int) ?? 0) != 0) && link == nil && attrs[.noteWikiLinkTitle] == nil)
        let isStrikethrough = (attrs[.noteRunIsStrikethrough] as? Bool)
            ?? ((((attrs[.strikethroughStyle] as? Int) ?? 0) != 0) && !(paragraphStyle == .checklist && isChecked))
        let rawHex = attrs[.noteTextColorHex] as? String
        let delta: CGFloat = (attrs[.noteFontSizeDelta] as? Double).map { CGFloat($0) } ?? (attrs[.noteFontSizeDelta] as? CGFloat) ?? 0
        return TextRun(
            text: text, isBold: isBold, isItalic: isItalic, isUnderline: isUnderline, isStrikethrough: isStrikethrough,
            isInlineCode: (attrs[.noteInlineCode] as? Bool) ?? false,
            highlight: (attrs[.noteHighlightColor] as? String).flatMap(HighlightColor.init(rawValue:)),
            textColorHex: (rawHex?.isEmpty == false) ? rawHex : nil,
            fontSizeDelta: delta, link: link,
            tagName: attrs[.noteTagName] as? String,
            mathResult: attrs[.noteMathResult] as? String
        )
    }

    private static func canMergeRuns(_ l: TextRun, _ r: TextRun) -> Bool {
        l.latexExpression == nil && r.latexExpression == nil
            && l.isBold == r.isBold && l.isItalic == r.isItalic && l.isUnderline == r.isUnderline
            && l.isStrikethrough == r.isStrikethrough && l.isInlineCode == r.isInlineCode
            && l.highlight == r.highlight && l.textColorHex == r.textColorHex && l.fontSizeDelta == r.fontSizeDelta
            && l.link == r.link && l.tagName == r.tagName && l.mathResult == r.mathResult
    }
}
