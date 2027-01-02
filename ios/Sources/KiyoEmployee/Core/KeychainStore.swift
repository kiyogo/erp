import Foundation
import OSLog
import Security

enum AppearancePreference: String, CaseIterable, Identifiable {
    case system = "system"
    case light = "light"
    case dark = "dark"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .system: return "Theo hệ thống iPhone"
        case .light: return "Sáng"
        case .dark: return "Tối"
        }
    }
}

final class KeychainStore {
    static let shared = KeychainStore()
    private let service = "vn.kiyo.employee.keychain"
    private let defaults = UserDefaults.standard
    private let logger = Logger(subsystem: "vn.kiyo.erp", category: "keychain")

    private enum Keys {
        static let token = "jwt_access_token"
        static let cachedUser = "cached_auth_user"
        static let serverUrl = "erp_server_base_url"
        static let lastEmail = "last_login_email"
        static let biometricEnabled = "biometric_lock_enabled"
        static let appearance = "appearance_preference"
    }

    private init() {}

    /// Giữ phiên trong bộ nhớ để vẫn dùng được khi Keychain từ chối ghi; khi đó lần mở sau phải đăng nhập lại.
    private var sessionToken: String?

    func getToken() -> String? {
        sessionToken ?? readKeychain(account: Keys.token)
    }

    func saveToken(_ token: String) {
        sessionToken = token
        writeKeychain(account: Keys.token, value: token)
    }

    func clearSession() {
        sessionToken = nil
        deleteKeychain(account: Keys.token)
        defaults.removeObject(forKey: Keys.cachedUser)
    }

    func getCachedUserData() -> Data? {
        defaults.data(forKey: Keys.cachedUser)
    }

    func saveCachedUserData(_ data: Data) {
        defaults.set(data, forKey: Keys.cachedUser)
    }

    func getServerBaseUrl() -> String {
        let saved = defaults.string(forKey: Keys.serverUrl)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return saved.isEmpty ? "http://127.0.0.1:3001" : saved
    }

    var hasServerBaseUrl: Bool {
        !(defaults.string(forKey: Keys.serverUrl) ?? "").isEmpty
    }

    /// Máy chủ nội bộ (địa chỉ IP, tên máy không có dấu chấm, .local hoặc có cổng riêng) thường không có chứng chỉ nên dùng http.
    private func defaultScheme(for address: String) -> String {
        let authority = address.split(separator: "/").first.map(String.init) ?? address
        let host = authority.split(separator: ":").first.map(String.init) ?? authority
        let isIp = host.allSatisfy { $0.isNumber || $0 == "." }
        return isIp || !host.contains(".") || host.hasSuffix(".local") || authority.contains(":") ? "http" : "https"
    }

    @discardableResult
    func saveServerBaseUrl(_ raw: String) -> String {
        var clean = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty { clean = "http://127.0.0.1:3001" }
        if !clean.hasPrefix("http://") && !clean.hasPrefix("https://") {
            clean = "\(defaultScheme(for: clean))://\(clean)"
        }
        while clean.hasSuffix("/") { clean.removeLast() }
        defaults.set(clean, forKey: Keys.serverUrl)
        return clean
    }

    func getLastEmail() -> String {
        defaults.string(forKey: Keys.lastEmail) ?? ""
    }

    func saveLastEmail(_ email: String) {
        defaults.set(email.trimmingCharacters(in: .whitespacesAndNewlines), forKey: Keys.lastEmail)
    }

    var biometricEnabled: Bool {
        get { defaults.bool(forKey: Keys.biometricEnabled) }
        set { defaults.set(newValue, forKey: Keys.biometricEnabled) }
    }

    var appearance: AppearancePreference {
        get {
            AppearancePreference(rawValue: defaults.string(forKey: Keys.appearance) ?? "system") ?? .system
        }
        set {
            defaults.set(newValue.rawValue, forKey: Keys.appearance)
        }
    }

    // MARK: - iOS Security Keychain
    private func writeKeychain(account: String, value: String) {
        guard let data = value.data(using: .utf8) else { return }
        deleteKeychain(account: account)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let status = SecItemAdd(query as CFDictionary, nil)
        if status != errSecSuccess { logger.error("Không ghi được Keychain, mã \(status)") }
    }

    private func readKeychain(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private func deleteKeychain(account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
    }
}
