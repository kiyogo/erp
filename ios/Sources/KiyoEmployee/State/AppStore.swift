import Foundation
import SwiftUI
import Observation

enum AuthState: Equatable {
    case checking
    case unauthenticated
    case mfaChallenge(challengeToken: String, user: AuthUser)
    case authenticated(AuthUser)
}

struct SecurityChallengeItem: Identifiable {
    enum Kind { case securityPin, workflowOtp }
    let id = UUID()
    let kind: Kind
    let message: String
    let retryAction: @MainActor () async -> Void
}

@MainActor
@Observable
final class AppStore {
    let api = APIClient.shared
    let store = KeychainStore.shared

    var authState: AuthState = .checking
    var isLoading: Bool = false
    var toastMessage: String?
    var loginError: String?
    var activeChallenge: SecurityChallengeItem?

    var serverUrl: String
    var appearance: AppearancePreference
    var biometricEnabled: Bool

    // Core Data
    var companyIdentity = CompanyIdentity()
    var profile = EmployeeProfile()
    var directory: [EmployeeProfile] = []

    // Attendance & Leaves & OT
    var timesheets: [TimesheetRecord] = []
    var explanations: [AttendanceExplanation] = []
    var holidays = HolidayCalendar()
    var leaveBalance: LeaveBalance?
    var leaveRequests: [LeaveRequestItem] = []
    var overtimeRequests: [OvertimeRequestItem] = []

    // Finance & Legal
    var payslips: [PayslipItem] = []
    var pitVouchers: [PitVoucherItem] = []
    var pitFinalization: PitFinalizationRow?
    var bankAccounts: [EmployeeBankAccount] = []
    var contracts: [ContractItem] = []
    var digisig: EmployeeDigisig?
    var signingLogs: [EmployeeSigningLog] = []

    // Work
    var tasks: [EnterpriseTask] = []
    var selectedTaskDetail: EnterpriseTask?
    var taskAssignees: [TaskAssignee] = []
    var proposals: [EmployeeProposal] = []
    var workflowRequests: [WorkflowRequestItem] = []
    var workflowBlueprints: [WorkflowBlueprintItem] = []
    var assets: [EmployeeAssetItem] = []
    var assetTodos: [AssetTodoItem] = []

    // Services
    var meetingRooms: [MeetingRoomItem] = []
    var roomBookings: [RoomBookingItem] = []
    var businessTravels: [BusinessTravelItem] = []

    // Files & Notifications
    var files: [StoredFileNode] = []
    var fileBreadcrumbs: [(id: String?, title: String)] = [(nil, "Thư mục của tôi")]
    var currentFileParentId: String?
    var storageQuota: StorageQuotaResponse?
    var notifications: [NotificationItem] = []

    // Quản trị
    var approvals: [ApprovalItem] = []

    // Security & eKYC
    var accountOverview: AccountOverview?
    var twoFactorStatus: TwoFactorStatus?
    var twoFactorEnrollment: TwoFactorEnrollmentResponse?
    var latestBackupCodes: [String] = []
    var securityPinStatus: SecurityPinStatus?
    var sessions: [UserSessionItem] = []
    var activities: [AccountActivity] = []
    var passkeys: PasskeysListResponse?
    var ekycToken: String?
    var ekycStatus: EkycStatusResponse?

    var currentUser: AuthUser? {
        if case .authenticated(let u) = authState { return u }
        return nil
    }

    var unreadNotificationsCount: Int {
        notifications.filter(\.isUnread).count
    }

    init() {
        self.serverUrl = KeychainStore.shared.getServerBaseUrl()
        self.appearance = KeychainStore.shared.appearance
        self.biometricEnabled = KeychainStore.shared.biometricEnabled
    }

    func showToast(_ msg: String) {
        toastMessage = msg
        Task {
            try? await Task.sleep(for: .seconds(3.2))
            if self.toastMessage == msg { self.toastMessage = nil }
        }
    }

    func setAppearance(_ pref: AppearancePreference) {
        appearance = pref
        store.appearance = pref
    }

    func setBiometric(_ enabled: Bool) {
        biometricEnabled = enabled
        store.biometricEnabled = enabled
    }

    @discardableResult
    func saveServerUrl(_ raw: String) -> String {
        let saved = store.saveServerBaseUrl(raw)
        serverUrl = saved
        return saved
    }

    func testServerConnection(_ raw: String) async -> (Bool, String) {
        let saved = saveServerUrl(raw)
        do {
            let _: HealthResponse = try await api.request("GET", path: "/api/v1/health")
            return (true, "Kết nối thành công tới \(saved)")
        } catch let err as APIError {
            return (false, err.message)
        } catch {
            return (false, "Không thể kết nối tới máy chủ.")
        }
    }

    // MARK: - Unified Error & PIN/OTP Challenge Runner
    func run(
        silent: Bool = false,
        retry: (@MainActor () async -> Void)? = nil,
        _ block: @MainActor () async throws -> Void
    ) async {
        do {
            try await block()
        } catch let err as APIError {
            switch err {
            case .securityPinRequired(let msg):
                if let retry {
                    activeChallenge = SecurityChallengeItem(kind: .securityPin, message: msg, retryAction: retry)
                } else if !silent {
                    showToast(msg)
                }
            case .workflowOtpRequired(let msg):
                if let retry {
                    activeChallenge = SecurityChallengeItem(kind: .workflowOtp, message: msg, retryAction: retry)
                } else if !silent {
                    showToast(msg)
                }
            case .unauthorized:
                store.clearSession()
                authState = .unauthenticated
                loginError = "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            default:
                if !silent { showToast(err.message) }
            }
        } catch is CancellationError {
            return
        } catch {
            if !silent { showToast(error.localizedDescription) }
        }
    }

    func submitChallenge(secret: String) {
        guard let ch = activeChallenge else { return }
        activeChallenge = nil
        switch ch.kind {
        case .securityPin: api.transientSecurityPin = secret.trimmingCharacters(in: .whitespacesAndNewlines)
        case .workflowOtp: api.transientWorkflowOtp = secret.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        Task { await ch.retryAction() }
    }

    // MARK: - Auth
    func restoreSession() async {
        guard let token = store.getToken(), !token.isEmpty else {
            authState = .unauthenticated
            return
        }
        do {
            let res: ProfileResponse = try await api.request("GET", path: "/api/v1/auth/profile")
            if let user = res.resolvedUser {
                if let encoded = try? JSONEncoder().encode(user) { store.saveCachedUserData(encoded) }
                authState = .authenticated(user)
                await refreshHomeData()
            } else {
                authState = .unauthenticated
            }
        } catch let err as APIError {
            if case .unauthorized = err {
                store.clearSession()
                authState = .unauthenticated
            } else if let data = store.getCachedUserData(),
                      let cached = try? JSONDecoder().decode(AuthUser.self, from: data) {
                authState = .authenticated(cached)
                showToast("Đang dùng dữ liệu ngoại tuyến đã lưu.")
            } else {
                authState = .unauthenticated
            }
        } catch {
            authState = .unauthenticated
        }
    }

    func login(email: String, password: String) async {
        isLoading = true
        loginError = nil
        defer { isLoading = false }
        do {
            let res: LoginResponse = try await api.request(
                "POST",
                path: "/api/v1/auth/login",
                jsonBody: ["email": email.trimmingCharacters(in: .whitespacesAndNewlines), "password": password]
            )
            store.saveLastEmail(email)
            if res.mfaRequired == true, let token = res.challengeToken, let user = res.resolvedUser {
                authState = .mfaChallenge(challengeToken: token, user: user)
            } else if let token = res.resolvedToken, let user = res.resolvedUser {
                store.saveToken(token)
                if let encoded = try? JSONEncoder().encode(user) { store.saveCachedUserData(encoded) }
                Haptics.notify(.success)
                authState = .authenticated(user)
                showToast("Đăng nhập thành công")
                await refreshHomeData()
            } else {
                loginError = "Phản hồi đăng nhập không hợp lệ."
            }
        } catch let err as APIError {
            Haptics.notify(.error)
            loginError = err.message
        } catch {
            loginError = "Đăng nhập thất bại."
        }
    }

    func verifyMfa(code: String) async {
        guard case .mfaChallenge(let token, let pendingUser) = authState else { return }
        isLoading = true
        loginError = nil
        defer { isLoading = false }
        do {
            let res: LoginResponse = try await api.request(
                "POST",
                path: "/api/v1/auth/2fa/login",
                jsonBody: ["challengeToken": token, "code": code.trimmingCharacters(in: .whitespacesAndNewlines)]
            )
            if let jwt = res.resolvedToken {
                let user = res.resolvedUser ?? pendingUser
                store.saveToken(jwt)
                if let encoded = try? JSONEncoder().encode(user) { store.saveCachedUserData(encoded) }
                Haptics.notify(.success)
                authState = .authenticated(user)
                showToast("Xác minh 2 bước thành công")
                await refreshHomeData()
            } else {
                loginError = "Mã xác minh không hợp lệ."
            }
        } catch let err as APIError {
            Haptics.notify(.error)
            loginError = err.message
        } catch {
            loginError = "Xác minh thất bại."
        }
    }

    func cancelMfa() {
        authState = .unauthenticated
        loginError = nil
    }

    func activateAccount(token: String, password: String) async -> String? {
        isLoading = true
        defer { isLoading = false }
        do {
            let authRes: ActivationAuthorizeResponse = try await api.request(
                "POST",
                path: "/api/v1/auth/activation/authorize",
                jsonBody: ["token": token.trimmingCharacters(in: .whitespacesAndNewlines)]
            )
            guard let actToken = authRes.activation_token, !actToken.isEmpty else {
                return "Mã kích hoạt không hợp lệ."
            }
            let setRes: LoginResponse = try await api.request(
                "POST",
                path: "/api/v1/auth/activation/set-password",
                jsonBody: ["activationToken": actToken, "password": password]
            )
            if let jwt = setRes.resolvedToken, let user = setRes.resolvedUser {
                store.saveToken(jwt)
                if let encoded = try? JSONEncoder().encode(user) { store.saveCachedUserData(encoded) }
                Haptics.notify(.success)
                authState = .authenticated(user)
                showToast("Kích hoạt tài khoản thành công")
                await refreshHomeData()
                return nil
            }
            return "Không thể kích hoạt tài khoản."
        } catch let err as APIError {
            return err.message
        } catch {
            return "Không thể kích hoạt tài khoản."
        }
    }

    func logout() async {
        _ = try? await api.requestRaw("POST", path: "/api/v1/auth/logout", jsonBody: [:])
        api.transientSecurityPin = nil
        api.transientWorkflowOtp = nil
        store.clearSession()
        approvals = []
        authState = .unauthenticated
        showToast("Đã đăng xuất.")
    }

    // MARK: - Home Dashboard
    func refreshHomeData() async {
        let year = Calendar.current.component(.year, from: Date())
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.loadCompanyIdentity() }
            group.addTask { await self.loadProfile(silent: true) }
            group.addTask { await self.loadTimesheets() }
            group.addTask { await self.loadLeaveBalance(year: year) }
            group.addTask { await self.loadTasks() }
            group.addTask { await self.loadNotifications() }
            group.addTask { await self.loadContracts() }
        }
    }

    func loadCompanyIdentity() async {
        await run(silent: true) {
            self.companyIdentity = try await api.request("GET", path: "/api/v1/system/company-identity")
        }
    }

    // MARK: - Profile & Directory
    func loadProfile(silent: Bool = false) async {
        await run(silent: silent) {
            let env: [String: AnyCodableValue] = try await api.request("GET", path: "/api/v1/employees/me")
            if let emp = env["employee"]?.objectValue {
                self.profile = EmployeeProfile.parse(from: emp)
            }
        }
    }

    func updateProfileFull(phone: String, fields: [String: Any]) async -> Bool {
        var ok = false
        await run {
            var merged = self.profile.rawDetails.mapValues { $0.toFoundation() }
            for (k, v) in fields { merged[k] = v }
            if let cur = fields["currentAddress"] as? String, !cur.isEmpty { merged["address"] = cur }
            let bName = (fields["bankName"] as? String) ?? ""
            let bAcc = (fields["bankAccount"] as? String) ?? ""
            let bHolder = (fields["accountHolder"] as? String) ?? self.profile.resolvedName.uppercased()
            if !bName.isEmpty || !bAcc.isEmpty {
                merged["bankStatus"] = "Chờ duyệt"
                merged["bankAccounts"] = [[
                    "id": "ba-\(UUID().uuidString)",
                    "bankName": bName,
                    "accountNumber": bAcc,
                    "accountHolder": bHolder,
                    "branch": "",
                    "isPrimary": true,
                    "status": "Chờ duyệt",
                    "employeeCode": self.profile.resolvedCode,
                    "employeeName": self.profile.resolvedName
                ]]
            }
            let env: [String: AnyCodableValue] = try await api.request(
                "PATCH",
                path: "/api/v1/employees/me",
                jsonBody: ["phone": phone, "details": merged]
            )
            if let emp = env["employee"]?.objectValue {
                self.profile = EmployeeProfile.parse(from: emp)
            }
            Haptics.notify(.success)
            self.showToast("Đã cập nhật hồ sơ cá nhân.")
            ok = true
        }
        return ok
    }

    func updateAvatar(base64DataUri: String) async {
        await run {
            let env: [String: AnyCodableValue] = try await api.request(
                "PATCH",
                path: "/api/v1/employees/me",
                jsonBody: ["avatar": base64DataUri]
            )
            if let emp = env["employee"]?.objectValue {
                self.profile = EmployeeProfile.parse(from: emp)
            }
            Haptics.notify(.success)
            self.showToast("Đã cập nhật ảnh đại diện.")
        }
    }

    func loadDirectory(query: String = "") async {
        await run(silent: true) {
            let env: [String: AnyCodableValue] = try await api.request(
                "GET",
                path: "/api/v1/employees",
                query: ["page": "1", "limit": "100", "q": query.isEmpty ? nil : query]
            )
            let arr = env["data"]?.arrayValue ?? []
            self.directory = arr.compactMap { $0.objectValue }.map { EmployeeProfile.parse(from: $0) }
        }
    }

    // MARK: - Attendance, Leaves, Overtime, Holidays
    func loadAttendanceAll() async {
        let year = Calendar.current.component(.year, from: Date())
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.loadTimesheets() }
            group.addTask { await self.loadExplanations() }
            group.addTask { await self.loadLeaveBalance(year: year) }
            group.addTask { await self.loadLeaveRequests() }
            group.addTask { await self.loadOvertimeRequests() }
            group.addTask { await self.loadHolidays(year: year) }
        }
    }

    func loadTimesheets() async {
        await run(silent: true) { self.timesheets = try await api.getCollection("employee_timesheets") }
    }

    func loadExplanations() async {
        await run(silent: true) { self.explanations = try await api.getCollection("attendance_explanations") }
    }

    func loadLeaveBalance(year: Int) async {
        await run(silent: true) {
            self.leaveBalance = try await api.request("GET", path: "/api/v1/employees/me/leave-balance", query: ["year": "\(year)"])
        }
    }

    func loadLeaveRequests() async {
        await run(silent: true) { self.leaveRequests = try await api.getCollection("leave_requests") }
    }

    func loadOvertimeRequests() async {
        await run(silent: true) { self.overtimeRequests = try await api.getCollection("attendance_overtime") }
    }

    func loadHolidays(year: Int) async {
        await run(silent: true) {
            self.holidays = try await api.request("GET", path: "/api/v1/attendance/holidays", query: ["year": "\(year)"])
        }
    }

    func checkIn(type: String) async {
        isLoading = true
        defer { isLoading = false }
        await run {
            _ = try await api.requestRaw("POST", path: "/api/v1/attendance/check-in", jsonBody: ["type": type])
            Haptics.notify(.success)
            self.showToast(type == "in" ? "Đã ghi nhận giờ vào ca thành công" : "Đã ghi nhận giờ ra ca thành công")
            await self.loadAttendanceAll()
        }
    }

    func saveExplanation(editingKey: String?, date: String, reason: String, note: String) async -> Bool {
        var ok = false
        await run {
            if let key = editingKey, !key.isEmpty {
                try await api.patchCollection("attendance_explanations", key: key, patch: ["date": date, "reason": reason, "note": note])
                self.showToast("Đã cập nhật giải trình công.")
            } else {
                try await api.createCollection("attendance_explanations", record: [
                    "key": UUID().uuidString,
                    "date": date,
                    "reason": reason,
                    "note": note,
                    "status": "Chờ duyệt"
                ])
                self.showToast("Đã gửi giải trình công.")
            }
            Haptics.notify(.success)
            await self.loadExplanations()
            ok = true
        }
        return ok
    }

    func deleteExplanation(key: String) async {
        await run {
            try await api.deleteCollection("attendance_explanations", key: key)
            self.showToast("Đã hủy giải trình công.")
            await self.loadExplanations()
        }
    }

    func saveLeaveRequest(
        editingKey: String?,
        leaveType: String,
        startDate: String,
        endDate: String,
        daysCount: Double,
        reason: String,
        birthDate: String?,
        childrenCount: Int?,
        birthCase: String?
    ) async -> Bool {
        var ok = false
        let empId = currentUser?.id ?? ""
        await run {
            var payload: [String: Any] = [
                "leaveType": leaveType,
                "type": leaveType,
                "startDate": startDate,
                "fromDate": startDate,
                "endDate": endDate,
                "toDate": endDate,
                "daysCount": daysCount,
                "days": daysCount,
                "reason": reason
            ]
            if leaveType == "Nghỉ chăm vợ sinh con" {
                payload["birthDate"] = birthDate ?? startDate
                payload["childrenCount"] = childrenCount ?? 1
                payload["birthCase"] = birthCase ?? "standard"
            }
            if let key = editingKey, !key.isEmpty {
                try await api.patchCollection("leave_requests", key: key, patch: payload)
                self.showToast("Đã cập nhật đơn nghỉ phép.")
            } else {
                let short = String(UUID().uuidString.prefix(8)).uppercased()
                payload["key"] = UUID().uuidString
                payload["code"] = "NP-\(short)"
                payload["employeeId"] = empId
                payload["status"] = "Chờ duyệt"
                try await api.createCollection("leave_requests", record: payload)
                self.showToast("Đã gửi đơn xin nghỉ phép thành công")
            }
            Haptics.notify(.success)
            await self.loadAttendanceAll()
            ok = true
        }
        return ok
    }

    func deleteLeaveRequest(key: String) async {
        await run {
            try await api.deleteCollection("leave_requests", key: key)
            self.showToast("Đã hủy đơn nghỉ phép.")
            await self.loadAttendanceAll()
        }
    }

    func saveOvertimeRequest(
        editingKey: String?,
        date: String,
        timeRange: String,
        hours: Double,
        multiplier: Double,
        project: String,
        reason: String
    ) async -> Bool {
        var ok = false
        let empId = currentUser?.id ?? ""
        await run {
            var payload: [String: Any] = [
                "date": date,
                "otDate": date,
                "timeRange": timeRange,
                "hours": hours,
                "totalHours": hours,
                "requestedMultiplier": multiplier,
                "project": project,
                "reason": reason
            ]
            if let key = editingKey, !key.isEmpty {
                try await api.patchCollection("attendance_overtime", key: key, patch: payload)
                self.showToast("Đã cập nhật đơn làm thêm giờ.")
            } else {
                let short = String(UUID().uuidString.prefix(8)).uppercased()
                payload["key"] = UUID().uuidString
                payload["code"] = "OT-\(short)"
                payload["employeeId"] = empId
                payload["baseHourlyRate"] = 0
                payload["status"] = "Chờ phê duyệt"
                try await api.createCollection("attendance_overtime", record: payload)
                self.showToast("Đã gửi đăng ký làm thêm giờ thành công")
            }
            Haptics.notify(.success)
            await self.loadOvertimeRequests()
            ok = true
        }
        return ok
    }

    func deleteOvertimeRequest(key: String) async {
        await run {
            try await api.deleteCollection("attendance_overtime", key: key)
            self.showToast("Đã hủy đơn làm thêm giờ.")
            await self.loadOvertimeRequests()
        }
    }

    // MARK: - Work: Tasks, Proposals, Workflows, Asset Todos
    func loadWorkAll() async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.loadTasks() }
            group.addTask { await self.loadTaskAssignees() }
            group.addTask { await self.loadProposals() }
            group.addTask { await self.loadWorkflows() }
            group.addTask { await self.loadAssetTodos() }
        }
    }

    func loadTasks() async {
        await run(silent: true) {
            let env: DataListEnvelope<EnterpriseTask> = try await api.request("GET", path: "/api/v1/tasks")
            self.tasks = env.data
        }
    }

    func loadTaskAssignees() async {
        await run(silent: true) {
            let env: DataListEnvelope<TaskAssignee> = try await api.request("GET", path: "/api/v1/tasks/assignees")
            self.taskAssignees = env.data
        }
    }

    func loadTaskDetail(id: String) async {
        await run {
            let env: TaskSingleEnvelope = try await api.request("GET", path: "/api/v1/tasks/\(id)")
            self.selectedTaskDetail = env.task
        }
    }

    func createTask(title: String, desc: String, project: String, assigneeId: String, priority: String, dueDate: String) async -> Bool {
        var ok = false
        await run {
            var body: [String: Any] = [
                "taskTitle": title,
                "description": desc,
                "projectName": project,
                "priority": priority,
                "dueDate": dueDate
            ]
            if !assigneeId.isEmpty { body["assigneeId"] = assigneeId }
            _ = try await api.requestRaw("POST", path: "/api/v1/tasks", jsonBody: body)
            Haptics.notify(.success)
            self.showToast("Đã tạo nhiệm vụ mới.")
            await self.loadTasks()
            ok = true
        }
        return ok
    }

    func updateTaskStatus(taskId: String, progress: Int, status: String) async {
        await run {
            let env: TaskSingleEnvelope = try await api.request(
                "PATCH",
                path: "/api/v1/tasks/\(taskId)",
                jsonBody: ["progress": progress, "status": status]
            )
            if let t = env.task { self.selectedTaskDetail = t }
            Haptics.notify(.success)
            self.showToast("Đã cập nhật tiến độ nhiệm vụ.")
            await self.loadTasks()
        }
    }

    func toggleTaskChecklist(taskId: String, itemId: String, completed: Bool) async {
        await run {
            let env: TaskSingleEnvelope = try await api.request(
                "PATCH",
                path: "/api/v1/tasks/\(taskId)/checklists/\(itemId)",
                jsonBody: ["completed": completed]
            )
            if let t = env.task { self.selectedTaskDetail = t }
            Haptics.selection()
            await self.loadTasks()
        }
    }

    func addTaskComment(taskId: String, content: String) async -> Bool {
        var ok = false
        await run {
            let env: TaskSingleEnvelope = try await api.request(
                "POST",
                path: "/api/v1/tasks/\(taskId)/comments",
                jsonBody: ["content": content]
            )
            if let t = env.task { self.selectedTaskDetail = t }
            ok = true
        }
        return ok
    }

    func addTaskReport(taskId: String, content: String, progress: Int, status: String) async -> Bool {
        var ok = false
        await run {
            let env: TaskSingleEnvelope = try await api.request(
                "POST",
                path: "/api/v1/tasks/\(taskId)/reports",
                jsonBody: ["content": content, "progress": progress, "status": status, "attachments": []]
            )
            if let t = env.task { self.selectedTaskDetail = t }
            Haptics.notify(.success)
            self.showToast("Đã gửi báo cáo tiến độ.")
            await self.loadTasks()
            ok = true
        }
        return ok
    }

    func loadProposals() async {
        await run(silent: true) {
            let env: DataListEnvelope<EmployeeProposal> = try await api.request("GET", path: "/api/v1/employee-proposals")
            self.proposals = env.data
        }
    }

    func createProposal(title: String, type: String, amount: Double, content: String) async -> Bool {
        var ok = false
        await run {
            _ = try await api.requestRaw(
                "POST",
                path: "/api/v1/employee-proposals",
                jsonBody: ["title": title, "type": type, "amount": amount, "content": content]
            )
            Haptics.notify(.success)
            self.showToast("Đã gửi kiến nghị thành công")
            await self.loadProposals()
            ok = true
        }
        return ok
    }

    func loadWorkflows() async {
        await run(silent: true) {
            self.workflowRequests = try await api.getCollection("workflow_requests")
            self.workflowBlueprints = try await api.getCollection("workflow_blueprints")
        }
    }

    func createWorkflowRequest(blueprint: WorkflowBlueprintItem, department: String, priority: String, budget: Double, summary: String) async -> Bool {
        var ok = false
        await run {
            let short = String(UUID().uuidString.prefix(8)).uppercased()
            try await api.createCollection("workflow_requests", record: [
                "key": UUID().uuidString,
                "code": "WF-\(short)",
                "workflowCode": blueprint.workflowCode,
                "workflowName": blueprint.workflowName,
                "category": blueprint.category.isEmpty ? "Văn phòng & Hành chính" : blueprint.category,
                "department": department,
                "priority": priority,
                "budgetAmount": budget,
                "summaryDetails": summary
            ])
            Haptics.notify(.success)
            self.showToast("Đã gửi yêu cầu phê duyệt.")
            await self.loadWorkflows()
            ok = true
        }
        return ok
    }

    func decideWorkflowRequest(key: String, decision: String, note: String) async {
        await run(retry: { await self.decideWorkflowRequest(key: key, decision: decision, note: note) }) {
            try await api.patchCollection("workflow_requests", key: key, patch: ["decision": decision, "approvalNote": note])
            Haptics.notify(.success)
            self.showToast("Đã cập nhật kết quả phê duyệt: \(decision)")
            await self.loadWorkflows()
        }
    }

    func deleteWorkflowRequest(key: String) async {
        await run {
            try await api.deleteCollection("workflow_requests", key: key)
            self.showToast("Đã hủy yêu cầu phê duyệt.")
            await self.loadWorkflows()
        }
    }

    func loadAssetTodos() async {
        await run(silent: true) { self.assetTodos = try await api.getCollection("asset_todos") }
    }

    func updateAssetTodo(key: String, patch: [String: Any], message: String) async {
        await run {
            try await api.patchCollection("asset_todos", key: key, patch: patch)
            Haptics.selection()
            self.showToast(message)
            await self.loadAssetTodos()
        }
    }

    // MARK: - Finance, Payslips, PIT, Bank, Contracts, Signature
    func loadPayslips() async {
        await run(retry: { await self.loadPayslips() }) {
            let env: DataListEnvelope<PayslipItem> = try await api.request("GET", path: "/api/v1/employees/me/payslips")
            self.payslips = env.data
        }
    }

    func confirmPayslip(key: String) async {
        await run(retry: { await self.confirmPayslip(key: key) }) {
            _ = try await api.requestRaw("POST", path: "/api/v1/employees/me/payslips/\(key)/confirm", jsonBody: [:])
            Haptics.notify(.success)
            self.showToast("Đã xác nhận phiếu lương thành công")
            await self.loadPayslips()
        }
    }

    func loadPitVouchers() async {
        await run(retry: { await self.loadPitVouchers() }) {
            let env: DataListEnvelope<PitVoucherItem> = try await api.request("GET", path: "/api/v1/employees/me/pit-vouchers")
            self.pitVouchers = env.data
        }
    }

    func loadPitFinalization(year: Int) async {
        await run(retry: { await self.loadPitFinalization(year: year) }) {
            let env: FinalizationEnvelope = try await api.request("GET", path: "/api/v1/employees/me/pit-finalization", query: ["year": "\(year)"])
            self.pitFinalization = env.finalization
        }
    }

    func authorizePitFinalization(year: Int, onlyIncome: Bool) async {
        await run(retry: { await self.authorizePitFinalization(year: year, onlyIncome: onlyIncome) }) {
            let env: FinalizationEnvelope = try await api.request(
                "POST",
                path: "/api/v1/finance/pit-finalization/authorizations",
                jsonBody: ["year": year, "authorized": true, "onlyIncomeConfirmed": onlyIncome, "otherIncomeMonthlyAverage": 0]
            )
            self.pitFinalization = env.finalization
            Haptics.notify(.success)
            self.showToast("Đã ghi nhận ủy quyền quyết toán thuế năm \(year).")
        }
    }

    func loadBankAccounts() async {
        await run(silent: true) { self.bankAccounts = try await api.getCollection("employee_bank_accounts") }
    }

    func saveBankAccount(editingKey: String?, bankName: String, accountNumber: String, accountHolder: String, branch: String, reason: String) async -> Bool {
        var ok = false
        await run {
            let payload: [String: Any] = [
                "bankName": bankName,
                "accountNumber": accountNumber,
                "accountHolder": accountHolder.uppercased(),
                "branch": branch,
                "reason": reason,
                "isPrimary": true
            ]
            if let key = editingKey, !key.isEmpty {
                try await api.patchCollection("employee_bank_accounts", key: key, patch: payload)
                self.showToast("Đã cập nhật tài khoản ngân hàng.")
            } else {
                var rec = payload
                rec["key"] = "ba-\(UUID().uuidString)"
                rec["status"] = "Chờ duyệt"
                try await api.createCollection("employee_bank_accounts", record: rec)
                self.showToast("Đã gửi yêu cầu tài khoản ngân hàng, đang chờ duyệt.")
            }
            Haptics.notify(.success)
            await self.loadBankAccounts()
            ok = true
        }
        return ok
    }

    func deleteBankAccount(key: String) async {
        await run {
            try await api.deleteCollection("employee_bank_accounts", key: key)
            self.showToast("Đã xóa tài khoản ngân hàng.")
            await self.loadBankAccounts()
        }
    }

    func loadContracts() async {
        await run(silent: true) {
            let env: DataListEnvelope<ContractItem> = try await api.request("GET", path: "/api/v1/contracts")
            self.contracts = env.data
        }
    }

    func signContract(_ contract: ContractItem, certName: String) async -> Bool {
        var ok = false
        let safeUser = (currentUser?.displayName ?? "NhanVien").replacingOccurrences(of: " ", with: "_")
        let fileName = "\(contract.code)_Signed_\(safeUser).pdf"
        await run(retry: { _ = await self.signContract(contract, certName: certName) }) {
            _ = try await api.requestRaw(
                "POST",
                path: "/api/v1/contracts/\(contract.resolvedId)/sign",
                jsonBody: [
                    "signMethod": "digital",
                    "certName": certName,
                    "signedFileName": fileName,
                    "signAs": "employee"
                ]
            )
            Haptics.notify(.success)
            self.showToast("Đã ký xác nhận hợp đồng \(contract.code) thành công")
            await self.loadContracts()
            ok = true
        }
        return ok
    }

    func loadDigitalSignature() async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask {
                await self.run(silent: true) {
                    let list: [EmployeeDigisig] = try await self.api.getCollection("employee_digisigs", limit: 20)
                    self.digisig = list.first
                }
            }
            group.addTask {
                await self.run(silent: true) {
                    self.signingLogs = try await self.api.getCollection("employee_signing_logs", limit: 100)
                }
            }
            group.addTask {
                await self.run(silent: true) {
                    self.passkeys = try await self.api.request("GET", path: "/api/v1/auth/passkeys")
                }
            }
        }
    }

    func savePersonalSignature(signatureText: String, signatureType: String, imageBase64: String) async -> Bool {
        guard let user = currentUser else { return false }
        var ok = false
        await run {
            let patch: [String: Any] = [
                "employeeId": user.id,
                "employeeCode": user.resolvedCode,
                "signatureText": signatureText,
                "signatureType": signatureType,
                "signatureImage": imageBase64
            ]
            if let existing = self.digisig?.key, !existing.isEmpty {
                try await api.patchCollection("employee_digisigs", key: existing, patch: patch)
            } else {
                var rec = patch
                rec["key"] = user.id.isEmpty ? UUID().uuidString : user.id
                try await api.createCollection("employee_digisigs", record: rec)
            }
            Haptics.notify(.success)
            self.showToast("Đã lưu mẫu chữ ký số cá nhân.")
            await self.loadDigitalSignature()
            ok = true
        }
        return ok
    }

    // MARK: - Services: Meeting Rooms, Business Travel, Support Tickets, Assets
    func loadMeetingRooms() async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.run(silent: true) { self.meetingRooms = try await self.api.getCollection("meeting_rooms") } }
            group.addTask { await self.run(silent: true) { self.roomBookings = try await self.api.getCollection("room_bookings", limit: 300) } }
        }
    }

    func createRoomBooking(roomKey: String, title: String, participants: Int, date: String, timeSlot: String) async -> Bool {
        var ok = false
        await run {
            try await api.createCollection("room_bookings", record: [
                "key": UUID().uuidString,
                "roomKey": roomKey,
                "meetingTitle": title,
                "participantsCount": participants,
                "date": date,
                "timeSlot": timeSlot
            ])
            Haptics.notify(.success)
            self.showToast("Đã đặt phòng họp thành công")
            await self.loadMeetingRooms()
            ok = true
        }
        return ok
    }

    func cancelRoomBooking(key: String) async {
        await run {
            try await api.patchCollection("room_bookings", key: key, patch: ["status": "Đã hủy"])
            self.showToast("Đã hủy lịch đặt phòng họp.")
            await self.loadMeetingRooms()
        }
    }

    func loadBusinessTravels() async {
        await run(silent: true) { self.businessTravels = try await api.getCollection("business_travels") }
    }

    func createBusinessTravel(
        tripType: String,
        destination: String,
        startDate: String,
        endDate: String,
        daysCount: Int,
        purpose: String,
        flightTicket: String,
        hotelName: String,
        budgetEstimated: Double,
        advanceAmount: Double
    ) async -> Bool {
        var ok = false
        await run {
            let short = String(UUID().uuidString.prefix(8)).uppercased()
            try await api.createCollection("business_travels", record: [
                "key": UUID().uuidString,
                "travelCode": "CT-\(short)",
                "employeeId": self.currentUser?.id ?? "",
                "employeeName": self.profile.resolvedName,
                "empCode": self.profile.resolvedCode,
                "department": self.profile.resolvedDept,
                "position": self.profile.position.isEmpty ? "Nhân viên" : self.profile.position,
                "tripType": tripType,
                "destination": destination,
                "startDate": startDate,
                "endDate": endDate,
                "daysCount": daysCount,
                "purpose": purpose,
                "flightTicket": flightTicket,
                "hotelName": hotelName,
                "budgetEstimated": budgetEstimated,
                "advanceAmount": advanceAmount,
                "actualExpense": 0,
                "settlementStatus": "Chưa quyết toán",
                "status": "Chờ lãnh đạo duyệt"
            ])
            Haptics.notify(.success)
            self.showToast("Đã gửi đề xuất công tác thành công")
            await self.loadBusinessTravels()
            ok = true
        }
        return ok
    }

    func submitTravelSettlement(key: String, actualExpense: Double, invoiceRef: String, note: String) async -> Bool {
        var ok = false
        await run {
            try await api.patchCollection("business_travels", key: key, patch: [
                "actualExpense": actualExpense,
                "invoiceReference": invoiceRef,
                "settlementNote": note
            ])
            Haptics.notify(.success)
            self.showToast("Đã gửi hồ sơ quyết toán công tác.")
            await self.loadBusinessTravels()
            ok = true
        }
        return ok
    }

    func deleteBusinessTravel(key: String) async {
        await run {
            try await api.deleteCollection("business_travels", key: key)
            self.showToast("Đã hủy đề xuất công tác.")
            await self.loadBusinessTravels()
        }
    }

    func loadAssets() async {
        await run(silent: true) {
            let env: DataListEnvelope<EmployeeAssetItem> = try await api.request("GET", path: "/api/v1/employees/me/assets")
            self.assets = env.data
        }
    }

    func createSupportTicket(title: String, category: String, priority: String, description: String) async -> Bool {
        var ok = false
        await run {
            let short = String(UUID().uuidString.prefix(8)).uppercased()
            let code = "TK-\(short)"
            try await api.createCollection("tickets", record: [
                "key": code,
                "code": code,
                "title": title,
                "category": category,
                "description": description,
                "department": self.profile.resolvedDept,
                "priority": priority
            ])
            Haptics.notify(.success)
            self.showToast("Đã gửi phiếu yêu cầu hỗ trợ thành công")
            ok = true
        }
        return ok
    }

    // MARK: - Files & Cloud Drive
    func loadFiles(parentId: String? = nil) async {
        let target = parentId ?? currentFileParentId
        await withTaskGroup(of: Void.self) { group in
            group.addTask {
                await self.run {
                    let res: FilesListResponse = try await self.api.request(
                        "GET",
                        path: "/api/v1/files",
                        query: ["parentId": target, "scope": "employee"]
                    )
                    self.files = res.data.sorted {
                        if $0.isDir != $1.isDir { return $0.isDir }
                        return $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending
                    }
                    if let ctxParent = res.context?.parentId, !ctxParent.isEmpty {
                        self.currentFileParentId = ctxParent
                    } else {
                        self.currentFileParentId = target
                    }
                }
            }
            group.addTask {
                await self.run(silent: true) {
                    self.storageQuota = try await self.api.request("GET", path: "/api/v1/employees/me/storage-quota")
                }
            }
        }
    }

    func openFolder(_ folder: StoredFileNode) async {
        fileBreadcrumbs.append((folder.id, folder.name))
        currentFileParentId = folder.id
        await loadFiles(parentId: folder.id)
    }

    func navigateBreadcrumb(index: Int) async {
        let next = Array(fileBreadcrumbs.prefix(index + 1))
        fileBreadcrumbs = next
        let target = next.last?.id
        currentFileParentId = target
        await loadFiles(parentId: target)
    }

    func createFolder(name: String) async -> Bool {
        var ok = false
        await run {
            var body: [String: Any] = ["name": name, "originModule": "files"]
            if let pid = self.currentFileParentId { body["parentId"] = pid }
            _ = try await api.requestRaw("POST", path: "/api/v1/files/folders", jsonBody: body)
            self.showToast("Đã tạo thư mục \(name).")
            await self.loadFiles()
            ok = true
        }
        return ok
    }

    func uploadFile(data: Data, fileName: String, mimeType: String) async {
        isLoading = true
        defer { isLoading = false }
        await run {
            let encoded = fileName.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? fileName
            var headers: [String: String] = [
                "X-File-Name": encoded,
                "X-Origin-Module": "employee-files"
            ]
            if let pid = self.currentFileParentId { headers["X-Parent-Id"] = pid }
            _ = try await api.requestRaw(
                "POST",
                path: "/api/v1/files/upload",
                rawBody: data,
                contentType: mimeType,
                extraHeaders: headers
            )
            Haptics.notify(.success)
            self.showToast("Đã tải lên \(fileName).")
            await self.loadFiles()
        }
    }

    func downloadFileData(id: String) async -> Data? {
        var result: Data?
        await run {
            result = try await api.requestRaw("GET", path: "/api/v1/files/\(id)/download")
        }
        return result
    }

    func renameFile(id: String, newName: String) async -> Bool {
        var ok = false
        await run {
            _ = try await api.requestRaw("PATCH", path: "/api/v1/files/\(id)", jsonBody: ["name": newName])
            self.showToast("Đã đổi tên thành \(newName).")
            await self.loadFiles()
            ok = true
        }
        return ok
    }

    func deleteFile(id: String) async {
        await run {
            _ = try await api.requestRaw("DELETE", path: "/api/v1/files/\(id)")
            self.showToast("Đã xóa mục đã chọn.")
            await self.loadFiles()
        }
    }

    func getFileShare(id: String) async -> FileShareInfo? {
        var share: FileShareInfo?
        await run(silent: true) {
            let env: FileShareEnvelope = try await api.request("GET", path: "/api/v1/files/\(id)/share")
            share = env.share
        }
        return share
    }

    func toggleFileShare(id: String, active: Bool, regenerate: Bool = false) async -> FileShareInfo? {
        var share: FileShareInfo?
        await run {
            let env: FileShareEnvelope = try await api.request(
                "POST",
                path: "/api/v1/files/\(id)/share",
                jsonBody: ["isActive": active, "regenerate": regenerate]
            )
            share = env.share
            self.showToast(active ? "Đã cập nhật liên kết chia sẻ." : "Đã tắt liên kết chia sẻ.")
        }
        return share
    }

    // MARK: - Notifications
    func loadNotifications() async {
        await run(silent: true) {
            let env: DataListEnvelope<NotificationItem> = try await api.request("GET", path: "/api/v1/notifications")
            self.notifications = env.data
        }
    }

    func markNotificationRead(id: String) async {
        await run(silent: true) {
            _ = try await api.requestRaw("PATCH", path: "/api/v1/notifications/\(id)/read")
            await self.loadNotifications()
        }
    }

    func markAllNotificationsRead() async {
        await run {
            _ = try await api.requestRaw("POST", path: "/api/v1/notifications/mark-all-read", jsonBody: [:])
            self.showToast("Đã đánh dấu tất cả thông báo là đã đọc.")
            await self.loadNotifications()
        }
    }

    func deleteNotification(id: String) async {
        await run {
            _ = try await api.requestRaw("DELETE", path: "/api/v1/notifications/\(id)")
            await self.loadNotifications()
        }
    }

    // MARK: - Security, 2FA, PIN, Passkeys, Sessions, Logs, eKYC
    func loadAccountSecurity() async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await self.run(silent: true) { self.accountOverview = try await self.api.request("GET", path: "/api/v1/auth/account-overview") } }
            group.addTask { await self.run(silent: true) { self.twoFactorStatus = try await self.api.request("GET", path: "/api/v1/auth/2fa") } }
            group.addTask { await self.run(silent: true) { self.securityPinStatus = try await self.api.request("GET", path: "/api/v1/auth/security-pin") } }
            group.addTask { await self.run(silent: true) {
                let env: DataListEnvelope<UserSessionItem> = try await self.api.request("GET", path: "/api/v1/auth/sessions")
                self.sessions = env.data
            } }
            group.addTask { await self.run(silent: true) { self.passkeys = try await self.api.request("GET", path: "/api/v1/auth/passkeys") } }
            group.addTask { await self.run(silent: true) {
                let env: DataListEnvelope<AccountActivity> = try await self.api.request("GET", path: "/api/v1/auth/activity", query: ["limit": "150"])
                self.activities = env.data
            } }
        }
    }

    func changePassword(oldPass: String, newPass: String, confirmPass: String) async -> Bool {
        var ok = false
        await run {
            let res: SuccessMessageResponse = try await api.request(
                "POST",
                path: "/api/v1/auth/change-password",
                jsonBody: ["oldPassword": oldPass, "currentPassword": oldPass, "newPassword": newPass, "confirmPassword": confirmPass]
            )
            Haptics.notify(.success)
            self.showToast(res.message ?? "Đã đổi mật khẩu thành công")
            ok = true
        }
        return ok
    }

    func saveSecurityPin(pin: String, confirmPin: String, currentPin: String?, currentPassword: String?) async -> Bool {
        var ok = false
        await run {
            var body: [String: Any] = ["pin": pin, "confirmPin": confirmPin]
            if let cp = currentPin, !cp.isEmpty { body["currentPin"] = cp }
            if let pw = currentPassword, !pw.isEmpty { body["currentPassword"] = pw }
            self.securityPinStatus = try await api.request("POST", path: "/api/v1/auth/security-pin", jsonBody: body)
            Haptics.notify(.success)
            self.showToast("Đã lưu mã PIN bảo mật 6 chữ số.")
            ok = true
        }
        return ok
    }

    func startTwoFactorEnrollment() async {
        await run {
            self.twoFactorEnrollment = try await api.request("POST", path: "/api/v1/auth/2fa/enrollment", jsonBody: [:])
        }
    }

    func verifyTwoFactorEnrollment(code: String) async {
        await run {
            let res: TwoFactorVerifyResponse = try await api.request("POST", path: "/api/v1/auth/2fa/enrollment/verify", jsonBody: ["code": code])
            self.twoFactorEnrollment = nil
            self.latestBackupCodes = res.backupCodes
            Haptics.notify(.success)
            self.showToast("Đã bật xác minh 2 bước thành công")
            await self.loadAccountSecurity()
        }
    }

    func disableTwoFactor(code: String) async -> Bool {
        var ok = false
        await run {
            _ = try await api.requestRaw("POST", path: "/api/v1/auth/2fa/disable", jsonBody: ["code": code])
            self.showToast("Đã tắt xác minh 2 bước.")
            await self.loadAccountSecurity()
            ok = true
        }
        return ok
    }

    func rotateBackupCodes(code: String) async -> Bool {
        var ok = false
        await run {
            let res: RecoveryCodesResponse = try await api.request("POST", path: "/api/v1/auth/2fa/recovery-codes", jsonBody: ["code": code])
            self.latestBackupCodes = res.backupCodes
            Haptics.notify(.success)
            self.showToast("Đã tạo bộ mã dự phòng mới.")
            await self.loadAccountSecurity()
            ok = true
        }
        return ok
    }

    func setPasskeySigningPolicy(_ require: Bool) async {
        await run(retry: { await self.setPasskeySigningPolicy(require) }) {
            _ = try await api.requestRaw("PUT", path: "/api/v1/auth/passkeys/policy", jsonBody: ["requireForSigning": require])
            self.showToast(require ? "Đã bật yêu cầu khóa truy cập khi ký số." : "Đã tắt yêu cầu khóa truy cập khi ký số.")
            await self.loadAccountSecurity()
            await self.loadDigitalSignature()
        }
    }

    func deletePasskey(id: String) async {
        await run(retry: { await self.deletePasskey(id: id) }) {
            _ = try await api.requestRaw("DELETE", path: "/api/v1/auth/passkeys/\(id)")
            self.showToast("Đã xóa khóa truy cập.")
            await self.loadAccountSecurity()
        }
    }

    func revokeSession(key: String) async {
        await run {
            _ = try await api.requestRaw("POST", path: "/api/v1/auth/sessions/\(key)/revoke", jsonBody: [:])
            self.showToast("Đã thu hồi phiên đăng nhập.")
            await self.loadAccountSecurity()
        }
    }

    func verifyEkycDirect(idNumber: String, fullName: String, birthDate: String, gender: String, residence: String) async {
        await run {
            let token: String
            if let existing = self.ekycToken, !existing.isEmpty {
                token = existing
            } else {
                let sess: EkycSessionResponse = try await api.request("POST", path: "/api/v1/ekyc/session", jsonBody: ["userId": self.currentUser?.id ?? ""])
                self.ekycToken = sess.token
                token = sess.token
            }
            let payload: [String: Any] = [
                "data": [
                    "biometricConsent": true,
                    "biometricConsentAt": ISO8601DateFormatter().string(from: Date()),
                    "idNumber": idNumber,
                    "name": fullName,
                    "birthDate": birthDate,
                    "gender": gender,
                    "residencePlace": residence,
                    "nationality": "Việt Nam"
                ]
            ]
            _ = try await api.requestRaw("POST", path: "/api/v1/ekyc/session/\(token)/verify", jsonBody: payload)
            self.ekycStatus = try? await api.request("GET", path: "/api/v1/ekyc/session/\(token)/status")
            Haptics.notify(.success)
            self.showToast("Đã gửi xác thực danh tính eKYC thành công")
            await self.loadProfile(silent: true)
        }
    }

    func withdrawEkyc(reason: String) async {
        await run {
            let res: EkycWithdrawResponse = try await api.request("POST", path: "/api/v1/ekyc/withdraw", jsonBody: ["reason": reason])
            self.showToast("Đã rút đồng ý sinh trắc học, đã xóa \(res.removedItems) mục.")
            await self.loadProfile(silent: true)
        }
    }
}
