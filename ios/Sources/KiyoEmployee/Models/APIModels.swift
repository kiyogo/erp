import Foundation

// MARK: - Flexible JSON Value for Dynamic Backend Fields
enum AnyCodableValue: Codable, Hashable {
    case string(String)
    case double(Double)
    case int(Int)
    case bool(Bool)
    case object([String: AnyCodableValue])
    case array([AnyCodableValue])
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let b = try? container.decode(Bool.self) { self = .bool(b) }
        else if let i = try? container.decode(Int.self) { self = .int(i) }
        else if let d = try? container.decode(Double.self) { self = .double(d) }
        else if let s = try? container.decode(String.self) { self = .string(s) }
        else if let arr = try? container.decode([AnyCodableValue].self) { self = .array(arr) }
        else if let obj = try? container.decode([String: AnyCodableValue].self) { self = .object(obj) }
        else { self = .null }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let v): try container.encode(v)
        case .double(let v): try container.encode(v)
        case .int(let v): try container.encode(v)
        case .bool(let v): try container.encode(v)
        case .object(let v): try container.encode(v)
        case .array(let v): try container.encode(v)
        case .null: try container.encodeNil()
        }
    }

    var stringValue: String {
        switch self {
        case .string(let s): return s
        case .int(let i): return String(i)
        case .double(let d): return Formatters.formatCleanNumber(d)
        case .bool(let b): return b ? "true" : "false"
        default: return ""
        }
    }

    var doubleValue: Double? {
        switch self {
        case .double(let d): return d
        case .int(let i): return Double(i)
        case .string(let s): return Double(s)
        default: return nil
        }
    }

    var boolValue: Bool? {
        if case .bool(let b) = self { return b }
        return nil
    }

    var objectValue: [String: AnyCodableValue]? {
        if case .object(let o) = self { return o }
        return nil
    }

    var arrayValue: [AnyCodableValue]? {
        if case .array(let a) = self { return a }
        return nil
    }

    func toFoundation() -> Any {
        switch self {
        case .string(let s): return s
        case .double(let d): return d
        case .int(let i): return i
        case .bool(let b): return b
        case .object(let o): return o.mapValues { $0.toFoundation() }
        case .array(let a): return a.map { $0.toFoundation() }
        case .null: return NSNull()
        }
    }
}

// MARK: - System & Auth
struct HealthResponse: Codable {
    var status: String?
    var ok: Bool?
}

struct CompanyIdentity: Codable {
    var companyName: String = ""
    var taxCode: String = ""
    var address: String = ""
    var representative: String = ""
    var representativeTitle: String = ""

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        companyName = (try? c.decode(String.self, forKey: .companyName)) ?? ""
        taxCode = (try? c.decode(String.self, forKey: .taxCode)) ?? ""
        address = (try? c.decode(String.self, forKey: .address)) ?? ""
        representative = (try? c.decode(String.self, forKey: .representative)) ?? ""
        representativeTitle = (try? c.decode(String.self, forKey: .representativeTitle)) ?? ""
    }
}

struct ApiErrorBody: Codable {
    var message: String?
    var error: String?
    var code: String?
}

struct AuthUser: Codable, Identifiable, Equatable {
    var id: String = ""
    var email: String = ""
    var name: String = ""
    var fullName: String?
    var role: String = "USER"
    var roleCode: String?
    var employeeCode: String?
    var code: String?
    var phone: String?
    var department: String?
    var position: String?

    var displayName: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { return trimmed }
        return fullName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    var resolvedCode: String {
        if let e = employeeCode, !e.isEmpty { return e }
        return code ?? ""
    }

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? ""
        email = (try? c.decode(String.self, forKey: .email)) ?? ""
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        fullName = try? c.decode(String.self, forKey: .fullName)
        role = (try? c.decode(String.self, forKey: .role)) ?? "USER"
        roleCode = try? c.decode(String.self, forKey: .roleCode)
        employeeCode = try? c.decode(String.self, forKey: .employeeCode)
        code = try? c.decode(String.self, forKey: .code)
        phone = try? c.decode(String.self, forKey: .phone)
        department = try? c.decode(String.self, forKey: .department)
        position = try? c.decode(String.self, forKey: .position)
    }

    var isAdmin: Bool { role == "ADMIN" }
    /// Tài khoản nhân viên được giao vai trò nghiệp vụ; máy chủ quyết định từng quyền cụ thể.
    var isDelegated: Bool { !isAdmin && !(roleCode ?? "").isEmpty }
}

struct LoginResponse: Codable {
    var access_token: String?
    var token: String?
    var mfaRequired: Bool?
    var challengeToken: String?
    var user: AuthUser?
    var profile: AuthUser?

    var resolvedToken: String? { access_token ?? token }
    var resolvedUser: AuthUser? { user ?? profile }
}

struct ProfileResponse: Codable {
    var user: AuthUser?
    var profile: AuthUser?
    var resolvedUser: AuthUser? { user ?? profile }
}

struct ActivationAuthorizeResponse: Codable {
    var activation_token: String?
    var expires_at: String?
    var user: AuthUser?
}

struct AccountSessionInfo: Codable {
    var loginTime: String?
    var ip: String?
    var userAgent: String?
    var method: String?
    var mfaVerified: Bool?
}

struct AccountOverview: Codable {
    var role: String = "USER"
    var roleName: String = ""
    var twoFactorEnabled: Bool = false
    var passkeyCount: Int = 0
    var securityPinConfigured: Bool = false
    var currentSession: AccountSessionInfo?
    var previousLogin: AccountSessionInfo?
    var activeSessions: Int = 0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        role = (try? c.decode(String.self, forKey: .role)) ?? "USER"
        roleName = (try? c.decode(String.self, forKey: .roleName)) ?? ""
        twoFactorEnabled = (try? c.decode(Bool.self, forKey: .twoFactorEnabled)) ?? false
        passkeyCount = (try? c.decode(Int.self, forKey: .passkeyCount)) ?? 0
        securityPinConfigured = (try? c.decode(Bool.self, forKey: .securityPinConfigured)) ?? false
        currentSession = try? c.decode(AccountSessionInfo.self, forKey: .currentSession)
        previousLogin = try? c.decode(AccountSessionInfo.self, forKey: .previousLogin)
        activeSessions = (try? c.decode(Int.self, forKey: .activeSessions)) ?? 0
    }
}

struct AccountActivity: Codable, Identifiable {
    var key: String = ""
    var timestamp: String = ""
    var action: String = ""
    var module: String = ""
    var resourceId: String = ""
    var detail: String = ""

    var id: String { key.isEmpty ? "\(timestamp)-\(action)" : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        timestamp = (try? c.decode(String.self, forKey: .timestamp)) ?? ""
        action = (try? c.decode(String.self, forKey: .action)) ?? ""
        module = (try? c.decode(String.self, forKey: .module)) ?? ""
        resourceId = (try? c.decode(String.self, forKey: .resourceId)) ?? ""
        detail = (try? c.decode(String.self, forKey: .detail)) ?? ""
    }
}

struct UserSessionItem: Codable, Identifiable {
    var key: String = ""
    var device: String = ""
    var browser: String = ""
    var ip: String = ""
    var loginTime: String = ""
    var lastActive: String = ""
    var status: String = ""
    var current: Bool = false

    var id: String { key.isEmpty ? "\(ip)-\(loginTime)" : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        device = (try? c.decode(String.self, forKey: .device)) ?? ""
        browser = (try? c.decode(String.self, forKey: .browser)) ?? ""
        ip = (try? c.decode(String.self, forKey: .ip)) ?? ""
        loginTime = (try? c.decode(String.self, forKey: .loginTime)) ?? ""
        lastActive = (try? c.decode(String.self, forKey: .lastActive)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
        current = (try? c.decode(Bool.self, forKey: .current)) ?? false
    }
}

struct TwoFactorStatus: Codable {
    var enabled: Bool = false
    var authenticatorConfigured: Bool = false
    var backupCodeCount: Int = 0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        enabled = (try? c.decode(Bool.self, forKey: .enabled)) ?? false
        authenticatorConfigured = (try? c.decode(Bool.self, forKey: .authenticatorConfigured)) ?? false
        backupCodeCount = (try? c.decode(Int.self, forKey: .backupCodeCount)) ?? 0
    }
}

struct TwoFactorEnrollmentResponse: Codable {
    var secret: String = ""
    var otpauthUrl: String = ""
    var expiresAt: String = ""
}

struct TwoFactorVerifyResponse: Codable {
    var enabled: Bool = false
    var backupCodes: [String] = []
}

struct RecoveryCodesResponse: Codable {
    var backupCodes: [String] = []
}

struct SecurityPinStatus: Codable {
    var configured: Bool = false
    var updatedAt: String = ""

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        configured = (try? c.decode(Bool.self, forKey: .configured)) ?? false
        updatedAt = (try? c.decode(String.self, forKey: .updatedAt)) ?? ""
    }
}

struct PasskeyItem: Codable, Identifiable {
    var id: String = ""
    var name: String = ""
    var createdAt: String = ""
    var lastUsedAt: String = ""

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? UUID().uuidString
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
        lastUsedAt = (try? c.decode(String.self, forKey: .lastUsedAt)) ?? ""
    }
}

struct PasskeyPolicy: Codable {
    var requireForSigning: Bool = false
}

struct PasskeysListResponse: Codable {
    var passkeys: [PasskeyItem] = []
    var policy: PasskeyPolicy = PasskeyPolicy()

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        passkeys = (try? c.decode([PasskeyItem].self, forKey: .passkeys)) ?? []
        policy = (try? c.decode(PasskeyPolicy.self, forKey: .policy)) ?? PasskeyPolicy()
    }
}

// MARK: - Employee Profile
struct EmployeeProfile: Identifiable {
    var id: String = ""
    var code: String = ""
    var employeeCode: String = ""
    var name: String = ""
    var fullName: String = ""
    var email: String = ""
    var phone: String = ""
    var department: String = ""
    var unit: String = ""
    var position: String = ""
    var status: String = ""
    var joinDate: String = ""
    var avatar: String = ""
    var manager: String = ""
    var idNumber: String = ""
    var idIssueDate: String = ""
    var idIssuePlace: String = ""
    var taxCode: String = ""
    var insuranceNumber: String = ""
    var bankName: String = ""
    var bankAccount: String = ""
    var accountHolder: String = ""
    var address: String = ""
    var permanentAddress: String = ""
    var gender: String = ""
    var birthDate: String = ""
    var nationality: String = "Việt Nam"
    var ethnicity: String = ""
    var religion: String = ""
    var maritalStatus: String = ""
    var educationLevel: String = ""
    var major: String = ""
    var emergencyName: String = ""
    var emergencyRelation: String = ""
    var emergencyPhone: String = ""
    var dependentsCount: Int = 0
    var rawDetails: [String: AnyCodableValue] = [:]

    var resolvedName: String {
        if !name.isEmpty { return name }
        if !fullName.isEmpty { return fullName }
        return "Chưa cập nhật"
    }

    var resolvedCode: String {
        if !employeeCode.isEmpty { return employeeCode }
        if !code.isEmpty { return code }
        return "Chưa cập nhật"
    }

    var resolvedDept: String {
        if !department.isEmpty { return department }
        if !unit.isEmpty { return unit }
        return "Chưa cập nhật"
    }

    static func parse(from obj: [String: AnyCodableValue]) -> EmployeeProfile {
        let details = obj["details"]?.objectValue ?? [:]
        func str(_ dict: [String: AnyCodableValue], _ keys: String...) -> String {
            for k in keys {
                let v = dict[k]?.stringValue.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if !v.isEmpty { return v }
            }
            return ""
        }
        func both(_ keys: String...) -> String {
            for k in keys {
                let a = obj[k]?.stringValue.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if !a.isEmpty { return a }
                let b = details[k]?.stringValue.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if !b.isEmpty { return b }
            }
            return ""
        }

        let bankArr = details["bankAccounts"]?.arrayValue ?? []
        let primaryBank = bankArr.first(where: { $0.objectValue?["isPrimary"]?.boolValue == true })?.objectValue
            ?? bankArr.first?.objectValue

        var p = EmployeeProfile()
        p.id = str(obj, "id", "userId", "key")
        p.code = both("code", "employeeCode")
        p.employeeCode = both("employeeCode", "code")
        p.name = both("name", "fullName")
        p.fullName = both("fullName", "name")
        p.email = both("email", "workEmail")
        p.phone = both("phone")
        p.department = both("department", "unit")
        p.unit = both("unit", "department")
        p.position = both("position", "title")
        p.status = both("status").isEmpty ? "Chính thức" : both("status")
        p.joinDate = both("joinDate")
        p.avatar = both("avatar", "avatarUrl", "cardAvatarUrl")
        p.manager = both("manager", "directManager")
        p.idNumber = both("idNumber", "docNumber", "passportNumber")
        p.idIssueDate = str(details, "docIssueDate", "idIssueDate")
        p.idIssuePlace = str(details, "docIssuePlace", "idIssuePlace")
        p.taxCode = both("taxCode")
        p.insuranceNumber = both("insuranceNumber")
        p.bankName = (primaryBank?["bankName"]?.stringValue ?? "").isEmpty ? both("bankName") : (primaryBank?["bankName"]?.stringValue ?? "")
        p.bankAccount = (primaryBank?["accountNumber"]?.stringValue ?? "").isEmpty ? both("bankAccount") : (primaryBank?["accountNumber"]?.stringValue ?? "")
        p.accountHolder = (primaryBank?["accountHolder"]?.stringValue ?? "").isEmpty ? both("accountHolder") : (primaryBank?["accountHolder"]?.stringValue ?? "")
        p.address = both("address", "currentAddress", "hkttAddress")
        p.permanentAddress = str(details, "hkttAddress", "permanentAddress", "residencePlace")
        p.gender = both("gender")
        p.birthDate = both("birthDate")
        let nat = both("nationality")
        p.nationality = nat.isEmpty ? "Việt Nam" : nat
        p.ethnicity = str(details, "ethnicity", "ethnic")
        p.religion = str(details, "religion")
        p.maritalStatus = str(details, "maritalStatus")
        p.educationLevel = str(details, "educationLevel", "education")
        p.major = str(details, "major", "specialization")
        p.emergencyName = str(details, "emergencyName", "emergencyContactName")
        p.emergencyRelation = str(details, "emergencyRelation", "emergencyContactRelation")
        p.emergencyPhone = str(details, "emergencyPhone", "emergencyContactPhone")
        p.dependentsCount = Int(details["dependentsCount"]?.doubleValue ?? 0)
        p.rawDetails = details
        return p
    }
}

// MARK: - Attendance, Leaves, Overtime, Holidays
struct TimesheetRecord: Codable, Identifiable {
    var key: String = ""
    var date: String = ""
    var checkIn: String = ""
    var checkOut: String = ""
    var duration: String = ""
    var status: String = ""
    var note: String = ""

    var id: String { key.isEmpty ? date : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        date = (try? c.decode(String.self, forKey: .date)) ?? ""
        checkIn = (try? c.decode(String.self, forKey: .checkIn)) ?? ""
        checkOut = (try? c.decode(String.self, forKey: .checkOut)) ?? ""
        duration = (try? c.decode(String.self, forKey: .duration)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
        note = (try? c.decode(String.self, forKey: .note)) ?? ""
    }
}

struct AttendanceExplanation: Codable, Identifiable {
    var key: String = ""
    var date: String = ""
    var reason: String = ""
    var note: String = ""
    var status: String = "Chờ duyệt"

    var id: String { key.isEmpty ? "\(date)-\(reason)" : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        date = (try? c.decode(String.self, forKey: .date)) ?? ""
        reason = (try? c.decode(String.self, forKey: .reason)) ?? ""
        note = (try? c.decode(String.self, forKey: .note)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chờ duyệt"
    }
}

struct HolidayItem: Codable, Identifiable {
    var date: String = ""
    var name: String = ""
    var kind: String = "statutory"
    var id: String { "\(date)-\(name)" }
}

struct HolidayCalendar: Codable {
    var year: Int = Calendar.current.component(.year, from: Date())
    var holidays: [HolidayItem] = []

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        year = (try? c.decode(Int.self, forKey: .year)) ?? Calendar.current.component(.year, from: Date())
        holidays = (try? c.decode([HolidayItem].self, forKey: .holidays)) ?? []
    }
}

struct LeaveBalance: Codable {
    var year: Int = Calendar.current.component(.year, from: Date())
    var standardQuota: Double = 12
    var seniorityQuota: Double = 0
    var entitled: Double = 12
    var used: Double = 0
    var remaining: Double = 12
    var pendingDays: Double = 0

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        year = (try? c.decode(Int.self, forKey: .year)) ?? Calendar.current.component(.year, from: Date())
        standardQuota = (try? c.decode(Double.self, forKey: .standardQuota)) ?? 12
        seniorityQuota = (try? c.decode(Double.self, forKey: .seniorityQuota)) ?? 0
        entitled = (try? c.decode(Double.self, forKey: .entitled)) ?? 12
        used = (try? c.decode(Double.self, forKey: .used)) ?? 0
        remaining = (try? c.decode(Double.self, forKey: .remaining)) ?? 12
        pendingDays = (try? c.decode(Double.self, forKey: .pendingDays)) ?? 0
    }
}

struct LeaveRequestItem: Codable, Identifiable {
    var key: String = ""
    var code: String = ""
    var leaveType: String?
    var type: String?
    var startDate: String?
    var fromDate: String?
    var endDate: String?
    var toDate: String?
    var daysCount: Double?
    var days: Double?
    var reason: String = ""
    var status: String = "Chờ duyệt"
    var birthDate: String?
    var childrenCount: Int?
    var birthCase: String?

    var id: String { key.isEmpty ? code : key }
    var resolvedType: String { (leaveType?.isEmpty == false ? leaveType : type) ?? "Nghỉ phép năm" }
    var resolvedFrom: String { (startDate?.isEmpty == false ? startDate : fromDate) ?? "" }
    var resolvedTo: String { (endDate?.isEmpty == false ? endDate : toDate) ?? "" }
    var resolvedDays: Double { daysCount ?? days ?? 1.0 }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        code = (try? c.decode(String.self, forKey: .code)) ?? ""
        leaveType = try? c.decode(String.self, forKey: .leaveType)
        type = try? c.decode(String.self, forKey: .type)
        startDate = try? c.decode(String.self, forKey: .startDate)
        fromDate = try? c.decode(String.self, forKey: .fromDate)
        endDate = try? c.decode(String.self, forKey: .endDate)
        toDate = try? c.decode(String.self, forKey: .toDate)
        daysCount = try? c.decode(Double.self, forKey: .daysCount)
        days = try? c.decode(Double.self, forKey: .days)
        reason = (try? c.decode(String.self, forKey: .reason)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chờ duyệt"
        birthDate = try? c.decode(String.self, forKey: .birthDate)
        childrenCount = try? c.decode(Int.self, forKey: .childrenCount)
        birthCase = try? c.decode(String.self, forKey: .birthCase)
    }
}

struct OvertimeRequestItem: Codable, Identifiable {
    var key: String = ""
    var code: String = ""
    var date: String?
    var otDate: String?
    var timeRange: String?
    var hours: Double?
    var totalHours: Double?
    var multiplier: AnyCodableValue?
    var requestedMultiplier: AnyCodableValue?
    var project: String?
    var reason: String = ""
    var status: String = "Chờ phê duyệt"

    var id: String { key.isEmpty ? code : key }
    var resolvedDate: String { (otDate?.isEmpty == false ? otDate : date) ?? "" }
    var resolvedHours: Double { totalHours ?? hours ?? 0.0 }
    var resolvedTimeRange: String { timeRange ?? "" }

    var multiplierLabel: String {
        let raw = requestedMultiplier ?? multiplier
        if let d = raw?.doubleValue {
            return d <= 10 ? "\(Int(d * 100))%" : "\(Int(d))%"
        }
        return raw?.stringValue.isEmpty == false ? (raw?.stringValue ?? "150%") : "150%"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        code = (try? c.decode(String.self, forKey: .code)) ?? ""
        date = try? c.decode(String.self, forKey: .date)
        otDate = try? c.decode(String.self, forKey: .otDate)
        timeRange = try? c.decode(String.self, forKey: .timeRange)
        hours = try? c.decode(Double.self, forKey: .hours)
        totalHours = try? c.decode(Double.self, forKey: .totalHours)
        multiplier = try? c.decode(AnyCodableValue.self, forKey: .multiplier)
        requestedMultiplier = try? c.decode(AnyCodableValue.self, forKey: .requestedMultiplier)
        project = try? c.decode(String.self, forKey: .project)
        reason = (try? c.decode(String.self, forKey: .reason)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chờ phê duyệt"
    }
}

// MARK: - Finance, Payslips, PIT, Bank, Contracts, Digital Signature
struct PayslipItem: Codable, Identifiable {
    var key: String = ""
    var idRaw: String?
    var month: String = ""
    var basicSalary: Double = 0
    var baseSalary: Double?
    var allowance: Double = 0
    var bonusKPI: Double = 0
    var bonus: Double?
    var overtimePay: Double = 0
    var insuranceDeduction: Double = 0
    var personalTax: Double = 0
    var taxDeduction: Double?
    var netSalary: Double = 0
    var workDays: Double?
    var status: String = ""
    var signedDate: String?

    enum CodingKeys: String, CodingKey {
        case key, idRaw = "id", month, basicSalary, baseSalary, allowance, bonusKPI, bonus, overtimePay, insuranceDeduction, personalTax, taxDeduction, netSalary, workDays, status, signedDate
    }

    var id: String { key.isEmpty ? (idRaw ?? month) : key }
    var resolvedBasic: Double { basicSalary > 0 ? basicSalary : (baseSalary ?? 0) }
    var resolvedBonus: Double { bonusKPI > 0 ? bonusKPI : (bonus ?? 0) }
    var resolvedTax: Double { personalTax > 0 ? personalTax : (taxDeduction ?? 0) }
    var grossIncome: Double { resolvedBasic + allowance + resolvedBonus + overtimePay }
    var isConfirmed: Bool { !(signedDate ?? "").isEmpty }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        idRaw = try? c.decode(String.self, forKey: .idRaw)
        month = (try? c.decode(String.self, forKey: .month)) ?? ""
        basicSalary = (try? c.decode(Double.self, forKey: .basicSalary)) ?? 0
        baseSalary = try? c.decode(Double.self, forKey: .baseSalary)
        allowance = (try? c.decode(Double.self, forKey: .allowance)) ?? 0
        bonusKPI = (try? c.decode(Double.self, forKey: .bonusKPI)) ?? 0
        bonus = try? c.decode(Double.self, forKey: .bonus)
        overtimePay = (try? c.decode(Double.self, forKey: .overtimePay)) ?? 0
        insuranceDeduction = (try? c.decode(Double.self, forKey: .insuranceDeduction)) ?? 0
        personalTax = (try? c.decode(Double.self, forKey: .personalTax)) ?? 0
        taxDeduction = try? c.decode(Double.self, forKey: .taxDeduction)
        netSalary = (try? c.decode(Double.self, forKey: .netSalary)) ?? 0
        workDays = try? c.decode(Double.self, forKey: .workDays)
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
        signedDate = try? c.decode(String.self, forKey: .signedDate)
    }
}

struct PitAuthorizationInfo: Codable {
    var authorized: Bool = false
    var at: String = ""
}

struct PitFinalizationRow: Codable {
    var year: Int = 2026
    var months: Int = 0
    var totalIncome: Double = 0
    var exemptIncome: Double = 0
    var insurance: Double = 0
    var personalDeduction: Double = 0
    var dependentDeduction: Double = 0
    var taxableIncome: Double = 0
    var annualTax: Double = 0
    var withheld: Double = 0
    var difference: Double = 0
    var result: String = ""
    var authorizationProblems: [String] = []
    var authorization: PitAuthorizationInfo?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        year = (try? c.decode(Int.self, forKey: .year)) ?? 2026
        months = (try? c.decode(Int.self, forKey: .months)) ?? 0
        totalIncome = (try? c.decode(Double.self, forKey: .totalIncome)) ?? 0
        exemptIncome = (try? c.decode(Double.self, forKey: .exemptIncome)) ?? 0
        insurance = (try? c.decode(Double.self, forKey: .insurance)) ?? 0
        personalDeduction = (try? c.decode(Double.self, forKey: .personalDeduction)) ?? 0
        dependentDeduction = (try? c.decode(Double.self, forKey: .dependentDeduction)) ?? 0
        taxableIncome = (try? c.decode(Double.self, forKey: .taxableIncome)) ?? 0
        annualTax = (try? c.decode(Double.self, forKey: .annualTax)) ?? 0
        withheld = (try? c.decode(Double.self, forKey: .withheld)) ?? 0
        difference = (try? c.decode(Double.self, forKey: .difference)) ?? 0
        result = (try? c.decode(String.self, forKey: .result)) ?? ""
        authorizationProblems = (try? c.decode([String].self, forKey: .authorizationProblems)) ?? []
        authorization = try? c.decode(PitAuthorizationInfo.self, forKey: .authorization)
    }
}

struct PitVoucherItem: Codable, Identifiable {
    var key: String = ""
    var series: String = ""
    var number: String = ""
    var year: Int = 2026
    var paymentPeriod: String = ""
    var totalIncome: Double = 0
    var taxableIncome: Double = 0
    var insurance: Double = 0
    var taxWithheld: Double = 0
    var issuedAt: String = ""
    var status: String = ""

    var id: String { key.isEmpty ? "\(series)-\(number)" : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        series = (try? c.decode(String.self, forKey: .series)) ?? ""
        number = (try? c.decode(String.self, forKey: .number)) ?? ""
        year = (try? c.decode(Int.self, forKey: .year)) ?? 2026
        paymentPeriod = (try? c.decode(String.self, forKey: .paymentPeriod)) ?? ""
        totalIncome = (try? c.decode(Double.self, forKey: .totalIncome)) ?? 0
        taxableIncome = (try? c.decode(Double.self, forKey: .taxableIncome)) ?? 0
        insurance = (try? c.decode(Double.self, forKey: .insurance)) ?? 0
        taxWithheld = (try? c.decode(Double.self, forKey: .taxWithheld)) ?? 0
        issuedAt = (try? c.decode(String.self, forKey: .issuedAt)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
    }
}

struct EmployeeBankAccount: Codable, Identifiable {
    var key: String = ""
    var bankName: String = ""
    var accountNumber: String = ""
    var accountHolder: String = ""
    var branch: String = ""
    var reason: String = ""
    var isPrimary: Bool = true
    var status: String = "Chờ duyệt"

    var id: String { key.isEmpty ? accountNumber : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        bankName = (try? c.decode(String.self, forKey: .bankName)) ?? ""
        accountNumber = (try? c.decode(String.self, forKey: .accountNumber)) ?? ""
        accountHolder = (try? c.decode(String.self, forKey: .accountHolder)) ?? ""
        branch = (try? c.decode(String.self, forKey: .branch)) ?? ""
        reason = (try? c.decode(String.self, forKey: .reason)) ?? ""
        isPrimary = (try? c.decode(Bool.self, forKey: .isPrimary)) ?? true
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chờ duyệt"
    }
}

struct ContractItem: Codable, Identifiable {
    var key: String = ""
    var idRaw: String?
    var code: String = ""
    var name: String = ""
    var type: String = ""
    var department: String = ""
    var position: String = ""
    var workLocation: String?
    var workingHours: String?
    var startDate: String = ""
    var endDate: String = ""
    var contractValue: Double?
    var salary: Double = 0
    var allowance: Double = 0
    var status: String = ""
    var employeeSignStatus: String?
    var employeeSignDate: String?
    var companySignStatus: String?
    var companySignDate: String?
    var note: String?

    enum CodingKeys: String, CodingKey {
        case key, idRaw = "id", code, name, type, department, position, workLocation, workingHours, startDate, endDate, contractValue, salary, allowance, status, employeeSignStatus, employeeSignDate, companySignStatus, companySignDate, note
    }

    var id: String { resolvedId.isEmpty ? code : resolvedId }
    var resolvedId: String { (idRaw?.isEmpty == false ? idRaw : nil) ?? key }
    var resolvedSalary: Double { salary > 0 ? salary : (contractValue ?? 0) }
    var companySigned: Bool { companySignStatus == "Đã ký" }
    var employeeSigned: Bool { employeeSignStatus == "Đã ký" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        idRaw = try? c.decode(String.self, forKey: .idRaw)
        code = (try? c.decode(String.self, forKey: .code)) ?? ""
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        type = (try? c.decode(String.self, forKey: .type)) ?? ""
        department = (try? c.decode(String.self, forKey: .department)) ?? ""
        position = (try? c.decode(String.self, forKey: .position)) ?? ""
        workLocation = try? c.decode(String.self, forKey: .workLocation)
        workingHours = try? c.decode(String.self, forKey: .workingHours)
        startDate = (try? c.decode(String.self, forKey: .startDate)) ?? ""
        endDate = (try? c.decode(String.self, forKey: .endDate)) ?? ""
        contractValue = try? c.decode(Double.self, forKey: .contractValue)
        salary = (try? c.decode(Double.self, forKey: .salary)) ?? 0
        allowance = (try? c.decode(Double.self, forKey: .allowance)) ?? 0
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
        employeeSignStatus = try? c.decode(String.self, forKey: .employeeSignStatus)
        employeeSignDate = try? c.decode(String.self, forKey: .employeeSignDate)
        companySignStatus = try? c.decode(String.self, forKey: .companySignStatus)
        companySignDate = try? c.decode(String.self, forKey: .companySignDate)
        note = try? c.decode(String.self, forKey: .note)
    }
}

struct EmployeeDigisig: Codable {
    var key: String = ""
    var certNumber: String?
    var provider: String?
    var status: String?
    var signatureType: String?
    var signatureText: String?
    var signatureImage: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        certNumber = try? c.decode(String.self, forKey: .certNumber)
        provider = try? c.decode(String.self, forKey: .provider)
        status = try? c.decode(String.self, forKey: .status)
        signatureType = try? c.decode(String.self, forKey: .signatureType)
        signatureText = try? c.decode(String.self, forKey: .signatureText)
        signatureImage = try? c.decode(String.self, forKey: .signatureImage)
    }
}

struct EmployeeSigningLog: Codable, Identifiable {
    var key: String = ""
    var docName: String?
    var documentName: String?
    var docType: String?
    var timestamp: String = ""
    var status: String = ""

    var id: String { key.isEmpty ? timestamp : key }
    var resolvedDocName: String { (documentName?.isEmpty == false ? documentName : docName) ?? "Văn bản" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        docName = try? c.decode(String.self, forKey: .docName)
        documentName = try? c.decode(String.self, forKey: .documentName)
        docType = try? c.decode(String.self, forKey: .docType)
        timestamp = (try? c.decode(String.self, forKey: .timestamp)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
    }
}

// MARK: - Work: Tasks, Proposals, Workflows, Asset Todos
struct TaskChecklistItem: Codable, Identifiable {
    var key: String = ""
    var title: String = ""
    var completed: Bool = false
    var id: String { key.isEmpty ? title : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        completed = (try? c.decode(Bool.self, forKey: .completed)) ?? false
    }
}

struct TaskComment: Codable, Identifiable {
    var key: String = ""
    var content: String = ""
    var author: String = ""
    var createdAt: String = ""
    var id: String { key.isEmpty ? "\(author)-\(createdAt)" : key }
}

struct TaskActivity: Codable, Identifiable {
    var key: String = ""
    var content: String = ""
    var actor: String = ""
    var createdAt: String = ""
    var id: String { key.isEmpty ? "\(actor)-\(createdAt)" : key }
}

struct TaskReport: Codable, Identifiable {
    var key: String = ""
    var content: String = ""
    var author: String = ""
    var progress: Int = 0
    var status: String = ""
    var createdAt: String = ""
    var id: String { key.isEmpty ? "\(author)-\(createdAt)" : key }
}

struct EnterpriseTask: Codable, Identifiable {
    var idRaw: String?
    var key: String = ""
    var taskCode: String = ""
    var taskTitle: String = ""
    var description: String = ""
    var projectName: String = ""
    var assignee: String = ""
    var createdBy: String = ""
    var priority: String = "Trung bình"
    var dueDate: String = ""
    var progress: Int = 0
    var status: String = "Chưa bắt đầu"
    var subtasks: [TaskChecklistItem] = []
    var comments: [TaskComment] = []
    var activities: [TaskActivity] = []
    var reports: [TaskReport] = []

    enum CodingKeys: String, CodingKey {
        case idRaw = "id", key, taskCode, taskTitle, description, projectName, assignee, createdBy, priority, dueDate, progress, status, subtasks, comments, activities, reports
    }

    var id: String { resolvedId.isEmpty ? taskCode : resolvedId }
    var resolvedId: String { (idRaw?.isEmpty == false ? idRaw : nil) ?? key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        idRaw = try? c.decode(String.self, forKey: .idRaw)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        taskCode = (try? c.decode(String.self, forKey: .taskCode)) ?? ""
        taskTitle = (try? c.decode(String.self, forKey: .taskTitle)) ?? ""
        description = (try? c.decode(String.self, forKey: .description)) ?? ""
        projectName = (try? c.decode(String.self, forKey: .projectName)) ?? ""
        assignee = (try? c.decode(String.self, forKey: .assignee)) ?? ""
        createdBy = (try? c.decode(String.self, forKey: .createdBy)) ?? ""
        priority = (try? c.decode(String.self, forKey: .priority)) ?? "Trung bình"
        dueDate = (try? c.decode(String.self, forKey: .dueDate)) ?? ""
        progress = (try? c.decode(Int.self, forKey: .progress)) ?? 0
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chưa bắt đầu"
        subtasks = (try? c.decode([TaskChecklistItem].self, forKey: .subtasks)) ?? []
        comments = (try? c.decode([TaskComment].self, forKey: .comments)) ?? []
        activities = (try? c.decode([TaskActivity].self, forKey: .activities)) ?? []
        reports = (try? c.decode([TaskReport].self, forKey: .reports)) ?? []
    }
}

struct TaskAssignee: Codable, Identifiable {
    var id: String = ""
    var name: String = ""
    var employeeCode: String = ""
    var department: String?
}

struct EmployeeProposal: Codable, Identifiable {
    var key: String = ""
    var code: String = ""
    var title: String = ""
    var type: String = ""
    var amount: Double = 0
    var content: String = ""
    var status: String = ""
    var reviewNote: String = ""
    var date: String = ""

    var id: String { key.isEmpty ? code : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        code = (try? c.decode(String.self, forKey: .code)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        type = (try? c.decode(String.self, forKey: .type)) ?? ""
        amount = (try? c.decode(Double.self, forKey: .amount)) ?? 0
        content = (try? c.decode(String.self, forKey: .content)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
        reviewNote = (try? c.decode(String.self, forKey: .reviewNote)) ?? ""
        date = (try? c.decode(String.self, forKey: .date)) ?? ""
    }
}

struct WorkflowRequestItem: Codable, Identifiable {
    var key: String = ""
    var code: String = ""
    var workflowName: String = ""
    var workflowCode: String = ""
    var category: String = ""
    var requester: String = ""
    var requesterId: String?
    var canDecide: Bool = false
    var department: String = ""
    var currentLevel: Int = 1
    var totalLevels: Int = 1
    var budgetAmount: Double = 0
    var priority: String = ""
    var status: String = ""
    var summaryDetails: String = ""
    var approvalNote: String?

    var id: String { key.isEmpty ? code : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        code = (try? c.decode(String.self, forKey: .code)) ?? ""
        workflowName = (try? c.decode(String.self, forKey: .workflowName)) ?? ""
        workflowCode = (try? c.decode(String.self, forKey: .workflowCode)) ?? ""
        category = (try? c.decode(String.self, forKey: .category)) ?? ""
        requester = (try? c.decode(String.self, forKey: .requester)) ?? ""
        requesterId = try? c.decode(String.self, forKey: .requesterId)
        canDecide = (try? c.decode(Bool.self, forKey: .canDecide)) ?? false
        department = (try? c.decode(String.self, forKey: .department)) ?? ""
        currentLevel = (try? c.decode(Int.self, forKey: .currentLevel)) ?? 1
        totalLevels = (try? c.decode(Int.self, forKey: .totalLevels)) ?? 1
        budgetAmount = (try? c.decode(Double.self, forKey: .budgetAmount)) ?? 0
        priority = (try? c.decode(String.self, forKey: .priority)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? ""
        summaryDetails = (try? c.decode(String.self, forKey: .summaryDetails)) ?? ""
        approvalNote = try? c.decode(String.self, forKey: .approvalNote)
    }
}

struct WorkflowBlueprintItem: Codable, Identifiable, Hashable {
    var key: String = ""
    var workflowCode: String = ""
    var workflowName: String = ""
    var category: String = ""
    var status: String = ""

    var id: String { key.isEmpty ? workflowCode : key }
}

struct EmployeeAssetItem: Codable, Identifiable {
    var key: String = ""
    var code: String = ""
    var name: String = ""
    var category: String = ""
    var serial: String?
    var handoverDate: String?
    var condition: String?
    var status: String?

    var id: String { key.isEmpty ? code : key }
}

struct AssetChecklistItem: Codable, Identifiable {
    var item: String = ""
    var done: Bool = false
    var id: String { item }
}

struct AssetTodoItem: Codable, Identifiable {
    var key: String = ""
    var taskCode: String = ""
    var taskTitle: String = ""
    var taskCategory: String = ""
    var deadline: String = ""
    var relatedAssetCode: String = ""
    var status: String = "Chờ xử lý"
    var checklist: [AssetChecklistItem] = []

    var id: String { key.isEmpty ? taskCode : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        taskCode = (try? c.decode(String.self, forKey: .taskCode)) ?? ""
        taskTitle = (try? c.decode(String.self, forKey: .taskTitle)) ?? ""
        taskCategory = (try? c.decode(String.self, forKey: .taskCategory)) ?? ""
        deadline = (try? c.decode(String.self, forKey: .deadline)) ?? ""
        relatedAssetCode = (try? c.decode(String.self, forKey: .relatedAssetCode)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chờ xử lý"
        checklist = (try? c.decode([AssetChecklistItem].self, forKey: .checklist)) ?? []
    }
}

// MARK: - Meeting Rooms, Business Travel, Files, Notifications, eKYC
struct MeetingRoomItem: Codable, Identifiable, Hashable {
    var key: String = ""
    var name: String = ""
    var capacity: Int = 0
    var location: String = ""
    var equipment: [String] = []
    var status: String = "Hoạt động"

    var id: String { key.isEmpty ? name : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        capacity = (try? c.decode(Int.self, forKey: .capacity)) ?? 0
        location = (try? c.decode(String.self, forKey: .location)) ?? ""
        equipment = (try? c.decode([String].self, forKey: .equipment)) ?? []
        status = (try? c.decode(String.self, forKey: .status)) ?? "Hoạt động"
    }
}

struct RoomBookingItem: Codable, Identifiable {
    var key: String = ""
    var roomKey: String = ""
    var roomName: String = ""
    var meetingTitle: String = ""
    var bookedBy: String = ""
    var bookedById: String?
    var participantsCount: Int = 1
    var date: String = ""
    var timeSlot: String = ""
    var status: String = "Đã xác nhận"

    var id: String { key.isEmpty ? "\(date)-\(timeSlot)" : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        roomKey = (try? c.decode(String.self, forKey: .roomKey)) ?? ""
        roomName = (try? c.decode(String.self, forKey: .roomName)) ?? ""
        meetingTitle = (try? c.decode(String.self, forKey: .meetingTitle)) ?? ""
        bookedBy = (try? c.decode(String.self, forKey: .bookedBy)) ?? ""
        bookedById = try? c.decode(String.self, forKey: .bookedById)
        participantsCount = (try? c.decode(Int.self, forKey: .participantsCount)) ?? 1
        date = (try? c.decode(String.self, forKey: .date)) ?? ""
        timeSlot = (try? c.decode(String.self, forKey: .timeSlot)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "Đã xác nhận"
    }
}

struct BusinessTravelItem: Codable, Identifiable {
    var key: String = ""
    var travelCode: String = ""
    var destination: String = ""
    var tripType: String = "Nội địa"
    var startDate: String = ""
    var endDate: String = ""
    var daysCount: Int = 1
    var purpose: String = ""
    var flightTicket: String = ""
    var hotelName: String = ""
    var budgetEstimated: Double = 0
    var advanceAmount: Double = 0
    var actualExpense: Double = 0
    var settlementStatus: String = "Chưa quyết toán"
    var status: String = "Chờ lãnh đạo duyệt"
    var invoiceReference: String?
    var settlementNote: String?
    var rejectionReason: String?

    var id: String { key.isEmpty ? travelCode : key }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        travelCode = (try? c.decode(String.self, forKey: .travelCode)) ?? ""
        destination = (try? c.decode(String.self, forKey: .destination)) ?? ""
        tripType = (try? c.decode(String.self, forKey: .tripType)) ?? "Nội địa"
        startDate = (try? c.decode(String.self, forKey: .startDate)) ?? ""
        endDate = (try? c.decode(String.self, forKey: .endDate)) ?? ""
        daysCount = (try? c.decode(Int.self, forKey: .daysCount)) ?? 1
        purpose = (try? c.decode(String.self, forKey: .purpose)) ?? ""
        flightTicket = (try? c.decode(String.self, forKey: .flightTicket)) ?? ""
        hotelName = (try? c.decode(String.self, forKey: .hotelName)) ?? ""
        budgetEstimated = (try? c.decode(Double.self, forKey: .budgetEstimated)) ?? 0
        advanceAmount = (try? c.decode(Double.self, forKey: .advanceAmount)) ?? 0
        actualExpense = (try? c.decode(Double.self, forKey: .actualExpense)) ?? 0
        settlementStatus = (try? c.decode(String.self, forKey: .settlementStatus)) ?? "Chưa quyết toán"
        status = (try? c.decode(String.self, forKey: .status)) ?? "Chờ lãnh đạo duyệt"
        invoiceReference = try? c.decode(String.self, forKey: .invoiceReference)
        settlementNote = try? c.decode(String.self, forKey: .settlementNote)
        rejectionReason = try? c.decode(String.self, forKey: .rejectionReason)
    }
}

struct StoredFileNode: Codable, Identifiable {
    var key: String = ""
    var idRaw: String?
    var name: String = ""
    var type: String = "file"
    var mime: String?
    var sizeBytes: Int64 = 0
    var isProtected: Bool = false
    var updatedAt: String = ""

    enum CodingKeys: String, CodingKey {
        case key, idRaw = "id", name, type, mime, sizeBytes, isProtected, updatedAt
    }

    var id: String { (idRaw?.isEmpty == false ? idRaw : nil) ?? key }
    var isDir: Bool { type == "dir" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        idRaw = try? c.decode(String.self, forKey: .idRaw)
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        type = (try? c.decode(String.self, forKey: .type)) ?? "file"
        mime = try? c.decode(String.self, forKey: .mime)
        sizeBytes = (try? c.decode(Int64.self, forKey: .sizeBytes)) ?? 0
        isProtected = (try? c.decode(Bool.self, forKey: .isProtected)) ?? false
        updatedAt = (try? c.decode(String.self, forKey: .updatedAt)) ?? ""
    }
}

struct FilesContextInfo: Codable {
    var parentId: String?
    var rootLabel: String?
}

struct FilesListResponse: Codable {
    var data: [StoredFileNode] = []
    var context: FilesContextInfo?
}

struct StorageQuotaResponse: Codable {
    var quotaGB: Double?
    var usedBytes: Int64 = 0
    var limited: Bool = true
}

struct FileShareInfo: Codable {
    var token: String = ""
    var isActive: Bool = false
    var url: String = ""
}

struct NotificationItem: Codable, Identifiable {
    var idRaw: String?
    var key: String = ""
    var title: String = ""
    var message: String = ""
    var type: String = "info"
    var read: Bool = false
    var unread: Bool = true
    var time: String = ""
    var createdAt: String = ""

    enum CodingKeys: String, CodingKey {
        case idRaw = "id", key, title, message, type, read, unread, time, createdAt
    }

    var id: String { resolvedId }
    var resolvedId: String { (idRaw?.isEmpty == false ? idRaw : nil) ?? key }
    var isUnread: Bool { unread && !read }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        idRaw = try? c.decode(String.self, forKey: .idRaw)
        key = (try? c.decode(String.self, forKey: .key)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        message = (try? c.decode(String.self, forKey: .message)) ?? ""
        type = (try? c.decode(String.self, forKey: .type)) ?? "info"
        read = (try? c.decode(Bool.self, forKey: .read)) ?? false
        unread = (try? c.decode(Bool.self, forKey: .unread)) ?? true
        time = (try? c.decode(String.self, forKey: .time)) ?? ""
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
    }
}

struct EkycSessionResponse: Codable {
    var token: String = ""
    var status: String = ""
}

struct EkycStatusResponse: Codable {
    var status: String = ""
    var verified: Bool = false
    var connected: Bool = false
    var verifiedAt: String?
}

struct EkycWithdrawResponse: Codable {
    var withdrawn: Bool = false
    var removedItems: Int = 0
}

// MARK: - Generic Envelopes
struct DataListEnvelope<T: Decodable>: Decodable {
    var data: [T] = []
}

struct FinalizationEnvelope: Decodable {
    var finalization: PitFinalizationRow?
}

struct TaskSingleEnvelope: Decodable {
    var task: EnterpriseTask?
}

struct FileShareEnvelope: Decodable {
    var share: FileShareInfo?
}

struct SuccessMessageResponse: Decodable {
    var success: Bool?
    var message: String?
}
