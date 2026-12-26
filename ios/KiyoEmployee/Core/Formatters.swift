import Foundation

enum Formatters {
    private static let vndFormatter: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "vi_VN")
        f.maximumFractionDigits = 0
        return f
    }()

    private static let isoDateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static let displayDateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "vi_VN")
        f.dateFormat = "dd/MM/yyyy"
        return f
    }()

    private static let timeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "HH:mm:ss"
        return f
    }()

    static func todayIso() -> String {
        isoDateFormatter.string(from: Date())
    }

    static func currentTime() -> String {
        timeFormatter.string(from: Date())
    }

    static func dateToIso(_ date: Date) -> String {
        isoDateFormatter.string(from: date)
    }

    static func isoToDate(_ iso: String) -> Date {
        let prefix = String(iso.prefix(10))
        return isoDateFormatter.date(from: prefix) ?? Date()
    }

    static func formatVnd(_ amount: Double) -> String {
        let rounded = amount.rounded()
        let str = vndFormatter.string(from: NSNumber(value: rounded)) ?? "\(Int64(rounded))"
        return "\(str) đ"
    }

    static func formatCleanNumber(_ value: Double?) -> String {
        guard let v = value else { return "0" }
        if v.truncatingRemainder(dividingBy: 1) == 0 {
            return String(Int64(v))
        }
        return String(format: "%.1f", v)
    }

    static func formatIsoDate(_ raw: String?) -> String {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return "—"
        }
        let prefix = String(raw.prefix(10))
        if let d = isoDateFormatter.date(from: prefix) {
            return displayDateFormatter.string(from: d)
        }
        return raw
    }

    static func formatIsoTimestamp(_ raw: String?) -> String {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return "—"
        }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let parsed = iso.date(from: raw) ?? ISO8601DateFormatter().date(from: raw)
        if let date = parsed {
            let out = DateFormatter()
            out.locale = Locale(identifier: "vi_VN")
            out.dateFormat = "HH:mm dd/MM/yyyy"
            return out.string(from: date)
        }
        return formatIsoDate(raw)
    }

    static func formatBytes(_ bytes: Int64) -> String {
        let formatter = ByteCountFormatter()
        formatter.allowedUnits = [.useBytes, .useKB, .useMB, .useGB]
        formatter.countStyle = .file
        return formatter.string(fromByteCount: max(0, bytes))
    }

    static func calculateDaysBetween(startIso: String, endIso: String) -> Double {
        guard let s = isoDateFormatter.date(from: String(startIso.prefix(10))),
              let e = isoDateFormatter.date(from: String(endIso.prefix(10))) else { return 1.0 }
        let days = Calendar.current.dateComponents([.day], from: s, to: e).day ?? 0
        return Double(max(1, days + 1))
    }

    static func parseHoursFromTimeRange(_ range: String) -> Double? {
        let parts = range.replacingOccurrences(of: "–", with: "-").split(separator: "-")
        guard parts.count == 2 else { return nil }
        func toMinutes(_ s: Substring) -> Int? {
            let comps = s.trimmingCharacters(in: .whitespaces).split(separator: ":")
            guard comps.count == 2, let h = Int(comps[0]), let m = Int(comps[1]) else { return nil }
            return h * 60 + m
        }
        guard let start = toMinutes(parts[0]), let end = toMinutes(parts[1]), end > start else { return nil }
        return Double(end - start) / 60.0
    }
}
