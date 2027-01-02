import Foundation

enum APIError: Error, Equatable {
    case unauthorized(String)
    case securityPinRequired(String)
    case workflowOtpRequired(String)
    case passkeyProofRequired(String)
    case server(String)
    case network(String)

    var message: String {
        switch self {
        case .unauthorized(let m),
             .securityPinRequired(let m),
             .workflowOtpRequired(let m),
             .passkeyProofRequired(let m),
             .server(let m),
             .network(let m):
            return m
        }
    }
}

final class APIClient {
    static let shared = APIClient()

    var transientSecurityPin: String?
    var transientWorkflowOtp: String?

    private let session: URLSession
    private let decoder: JSONDecoder

    private init() {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 30
        cfg.timeoutIntervalForResource = 60
        cfg.waitsForConnectivity = false
        self.session = URLSession(configuration: cfg)
        self.decoder = JSONDecoder()
    }

    var baseURL: String {
        KeychainStore.shared.getServerBaseUrl()
    }

    func request<T: Decodable>(
        _ method: String,
        path: String,
        query: [String: String?] = [:],
        jsonBody: Any? = nil,
        extraHeaders: [String: String] = [:],
        as type: T.Type = T.self
    ) async throws -> T {
        let data = try await requestRaw(method, path: path, query: query, jsonBody: jsonBody, extraHeaders: extraHeaders)
        return try decoder.decode(T.self, from: data)
    }

    @discardableResult
    func requestRaw(
        _ method: String,
        path: String,
        query: [String: String?] = [:],
        jsonBody: Any? = nil,
        rawBody: Data? = nil,
        contentType: String? = nil,
        extraHeaders: [String: String] = [:]
    ) async throws -> Data {
        let cleanPath = path.hasPrefix("/") ? path : "/\(path)"
        guard var components = URLComponents(string: baseURL + cleanPath) else {
            throw APIError.network("Địa chỉ máy chủ không hợp lệ.")
        }
        let queryItems = query.compactMap { k, v -> URLQueryItem? in
            guard let v, !v.isEmpty else { return nil }
            return URLQueryItem(name: k, value: v)
        }
        if !queryItems.isEmpty { components.queryItems = queryItems }
        guard let url = components.url else {
            throw APIError.network("Không tạo được đường dẫn kết nối.")
        }

        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")

        if let token = KeychainStore.shared.getToken(), !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if method == "POST" || method == "PUT" || method == "PATCH" {
            req.setValue(UUID().uuidString, forHTTPHeaderField: "X-Request-Key")
        }
        if let pin = transientSecurityPin, !pin.isEmpty {
            req.setValue(pin, forHTTPHeaderField: "X-Security-Pin")
        }
        if let otp = transientWorkflowOtp, !otp.isEmpty {
            req.setValue(otp, forHTTPHeaderField: "X-Workflow-Otp")
        }
        for (k, v) in extraHeaders {
            req.setValue(v, forHTTPHeaderField: k)
        }

        if let rawBody {
            req.httpBody = rawBody
            req.setValue(contentType ?? "application/octet-stream", forHTTPHeaderField: "Content-Type")
        } else if let jsonBody {
            req.httpBody = try JSONSerialization.data(withJSONObject: jsonBody, options: [])
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }

        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: req)
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw APIError.network("Không thể kết nối đến máy chủ \(baseURL). Vui lòng kiểm tra mạng.")
        }

        guard let http = response as? HTTPURLResponse else {
            throw APIError.network("Phản hồi mạng không hợp lệ.")
        }

        if (200..<300).contains(http.statusCode) {
            return data
        }

        let parsedErr = try? decoder.decode(ApiErrorBody.self, from: data)
        let code = parsedErr?.code ?? ""
        let msg = (parsedErr?.message?.isEmpty == false ? parsedErr?.message : nil)
            ?? (parsedErr?.error?.isEmpty == false ? parsedErr?.error : nil)
            ?? "Lỗi máy chủ mã \(http.statusCode)"

        if code == "SECURITY_PIN_REQUIRED" || code == "SECURITY_PIN_INVALID" {
            transientSecurityPin = nil
            throw APIError.securityPinRequired(msg)
        }
        if code == "WORKFLOW_OTP_REQUIRED" || code == "WORKFLOW_OTP_INVALID" {
            transientWorkflowOtp = nil
            throw APIError.workflowOtpRequired(msg)
        }
        if code == "PASSKEY_PROOF_REQUIRED" {
            throw APIError.passkeyProofRequired(msg)
        }
        if http.statusCode == 401 {
            throw APIError.unauthorized(msg)
        }
        throw APIError.server(msg)
    }

    // MARK: - Collections Convenience
    func getCollection<T: Decodable>(_ scope: String, limit: Int = 200) async throws -> [T] {
        let env: DataListEnvelope<T> = try await request("GET", path: "/api/v1/collections/\(scope)", query: ["limit": "\(limit)"])
        return env.data
    }

    func createCollection(_ scope: String, record: [String: Any]) async throws {
        _ = try await requestRaw("POST", path: "/api/v1/collections/\(scope)", jsonBody: ["record": record])
    }

    func patchCollection(_ scope: String, key: String, patch: [String: Any]) async throws {
        _ = try await requestRaw("PATCH", path: "/api/v1/collections/\(scope)/\(key)", jsonBody: ["patch": patch])
    }

    func deleteCollection(_ scope: String, key: String) async throws {
        _ = try await requestRaw("DELETE", path: "/api/v1/collections/\(scope)/\(key)")
    }
}
