import SwiftUI

private let officialLeaveTypes = [
    "Nghỉ phép năm",
    "Nghỉ ốm BHXH",
    "Nghỉ kết hôn",
    "Nghỉ khi con kết hôn",
    "Nghỉ tang cha mẹ, vợ chồng, con",
    "Nghỉ việc riêng 1 ngày không lương",
    "Nghỉ thai sản",
    "Nghỉ chăm vợ sinh con",
    "Nghỉ không lương",
    "Nghỉ việc riêng có lương"
]

private let paternityBirthCases: [(key: String, label: String)] = [
    ("standard", "Sinh một con thông thường • 5 ngày"),
    ("special", "Sinh một con phẫu thuật hoặc dưới 32 tuần • 7 ngày"),
    ("second", "Sinh con thứ hai từ 01/07/2026 • 10 ngày"),
    ("multiple", "Sinh từ hai con không phẫu thuật"),
    ("multipleSurgery", "Sinh từ hai con phải phẫu thuật")
]

private let explanationReasons = [
    "Quên quẹt thẻ vào ca",
    "Quên quẹt thẻ ra ca",
    "Máy chấm công lỗi",
    "Công tác ngoài hiện trường",
    "Lý do khác"
]

struct AttendanceView: View {
    @Environment(AppStore.self) private var store
    @State private var segment = 0
    @State private var confirmClockType: String?
    @State private var tsFilter = "all"

    @State private var showExplainSheet = false
    @State private var editingExplanation: AttendanceExplanation?
    @State private var showLeaveSheet = false
    @State private var editingLeave: LeaveRequestItem?
    @State private var showOtSheet = false
    @State private var editingOt: OvertimeRequestItem?

    private var todayIso: String { Formatters.todayIso() }
    private var todayRecord: TimesheetRecord? { store.timesheets.first { $0.date.hasPrefix(todayIso) } }
    private var hasCheckedIn: Bool { !(todayRecord?.checkIn ?? "").isEmpty && todayRecord?.checkIn != "Chưa quẹt" }
    private var hasCheckedOut: Bool { !(todayRecord?.checkOut ?? "").isEmpty && todayRecord?.checkOut != "Chưa quẹt" }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Phân mục", selection: $segment) {
                    Text("Chấm công").tag(0)
                    Text("Nghỉ phép").tag(1)
                    Text("Làm thêm").tag(2)
                    Text("Nghỉ lễ").tag(3)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)

                ScrollView {
                    VStack(spacing: 14) {
                        switch segment {
                        case 0: timesheetSection
                        case 1: leavesSection
                        case 2: overtimeSection
                        default: holidaysSection
                        }
                    }
                    .padding(16)
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Chấm công")
            .refreshable { await store.loadAttendanceAll() }
            .task { await store.loadAttendanceAll() }
            .toolbar {
                if segment <= 2 {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            if segment == 0 { editingExplanation = nil; showExplainSheet = true }
                            else if segment == 1 { editingLeave = nil; showLeaveSheet = true }
                            else { editingOt = nil; showOtSheet = true }
                        } label: {
                            Label("Tạo mới", systemImage: "plus").labelStyle(.iconOnly)
                        }
                    }
                }
            }
            .confirmationDialog(
                confirmClockType == "in" ? "Xác nhận vào ca" : "Xác nhận ra ca",
                isPresented: Binding(get: { confirmClockType != nil }, set: { if !$0 { confirmClockType = nil } }),
                titleVisibility: .visible
            ) {
                if let type = confirmClockType {
                    Button(type == "in" ? "Vào ca ngay" : "Ra ca ngay") {
                        Task { await store.checkIn(type: type) }
                        confirmClockType = nil
                    }
                }
                Button("Hủy", role: .cancel) { confirmClockType = nil }
            }
            .sheet(isPresented: $showExplainSheet) {
                ExplanationFormSheet(initial: editingExplanation)
            }
            .sheet(isPresented: $showLeaveSheet) {
                LeaveFormSheet(initial: editingLeave)
            }
            .sheet(isPresented: $showOtSheet) {
                OvertimeFormSheet(initial: editingOt)
            }
        }
    }

    @ViewBuilder
    private var timesheetSection: some View {
        // Safe Clock Card
        VStack(spacing: 12) {
            HStack {
                Text("Vào: \(hasCheckedIn ? (todayRecord?.checkIn ?? "") : "Chưa vào")")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.tint)
                Spacer()
                Text("Ra: \(hasCheckedOut ? (todayRecord?.checkOut ?? "") : "Chưa ra")")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            if !hasCheckedIn {
                Button { confirmClockType = "in" } label: {
                    Label("Chấm công vào ca", systemImage: "arrow.right.circle.fill").frame(maxWidth: .infinity)
                }
                .nativeGlassProminentButton()
                .controlSize(.large)
            } else if !hasCheckedOut {
                Button { confirmClockType = "out" } label: {
                    Label("Chấm công ra ca", systemImage: "arrow.left.circle.fill").frame(maxWidth: .infinity)
                }
                .nativeGlassButton()
                .controlSize(.large)
            } else {
                Label("Đã hoàn tất chấm công hôm nay", systemImage: "checkmark.circle.fill")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.green)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(16)
        .nativeGlassCard(cornerRadius: 20)

        // Monthly Summary
        let ym = String(todayIso.prefix(7))
        let monthRows = store.timesheets.filter { $0.date.hasPrefix(ym) }
        let onTime = monthRows.filter { $0.status.localizedCaseInsensitiveContains("Đúng giờ") }.count
        let late = monthRows.filter { $0.status.localizedCaseInsensitiveContains("Đi muộn") }.count
        MetricCard(
            label: "Ngày công tháng này",
            value: "\(monthRows.count) ngày",
            subtitle: "Đúng giờ \(onTime) • Đi muộn \(late)"
        )

        // Filter Chips
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach([("all", "Tất cả"), ("ontime", "Đúng giờ"), ("late", "Đi muộn")], id: \.0) { k, lbl in
                    Button(lbl) { tsFilter = k }
                        .font(.subheadline.weight(tsFilter == k ? .semibold : .regular))
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(tsFilter == k ? Color.accentColor.opacity(0.18) : Color(.secondarySystemGroupedBackground), in: Capsule())
                        .foregroundStyle(tsFilter == k ? Color.accentColor : Color.primary)
                }
            }
        }

        let filtered = store.timesheets.filter {
            switch tsFilter {
            case "ontime": return $0.status.localizedCaseInsensitiveContains("Đúng giờ")
            case "late": return $0.status.localizedCaseInsensitiveContains("Đi muộn") || $0.status.localizedCaseInsensitiveContains("Chưa quẹt")
            default: return true
            }
        }

        HStack {
            Text("Lịch sử chấm công").font(.headline)
            Spacer()
        }

        if filtered.isEmpty {
            EmptyStateCard(systemImage: "clock", title: "Chưa có dữ liệu chấm công", subtitle: "Nhấn Chấm công vào ca để bắt đầu ghi nhận giờ làm việc.")
        } else {
            ForEach(filtered) { item in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(Formatters.formatIsoDate(item.date)).font(.subheadline.weight(.semibold))
                        Spacer()
                        StatusPill(status: item.status.isEmpty ? "Đã ghi nhận" : item.status)
                    }
                    HStack {
                        Text("Vào: \(item.checkIn.isEmpty ? "—" : item.checkIn)")
                        Spacer()
                        Text("Ra: \(item.checkOut.isEmpty ? "—" : item.checkOut)")
                        Spacer()
                        Text(item.duration.isEmpty ? "—" : item.duration).foregroundStyle(.tint)
                    }
                    .font(.caption)
                    if !item.note.isEmpty {
                        Text(item.note).font(.caption).foregroundStyle(.secondary)
                    }
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 16)
            }
        }

        HStack {
            Text("Giải trình công").font(.headline)
            Spacer()
            Button("Gửi mới") { editingExplanation = nil; showExplainSheet = true }
                .font(.subheadline)
        }
        .padding(.top, 6)

        ForEach(store.explanations) { exp in
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(Formatters.formatIsoDate(exp.date)).font(.subheadline.weight(.semibold))
                    Spacer()
                    StatusPill(status: exp.status)
                }
                Text(exp.reason).font(.subheadline)
                if !exp.note.isEmpty { Text(exp.note).font(.caption).foregroundStyle(.secondary) }
                if exp.status == "Chờ duyệt" && !exp.key.isEmpty {
                    HStack {
                        Spacer()
                        Button("Sửa") { editingExplanation = exp; showExplainSheet = true }
                        Button("Hủy", role: .destructive) { Task { await store.deleteExplanation(key: exp.key) } }
                    }
                    .font(.subheadline)
                }
            }
            .padding(14)
            .nativeGlassCard(cornerRadius: 16)
        }
    }

    @ViewBuilder
    private var leavesSection: some View {
        if let bal = store.leaveBalance {
            HStack(spacing: 10) {
                MetricCard(
                    label: "Quỹ phép \(bal.year)",
                    value: "\(Formatters.formatCleanNumber(bal.entitled)) ngày",
                    subtitle: "Tiêu chuẩn \(Formatters.formatCleanNumber(bal.standardQuota)) • Thâm niên \(Formatters.formatCleanNumber(bal.seniorityQuota))"
                )
                MetricCard(
                    label: "Còn lại",
                    value: "\(Formatters.formatCleanNumber(bal.remaining)) ngày",
                    subtitle: "Đã nghỉ \(Formatters.formatCleanNumber(bal.used)) • Chờ duyệt \(Formatters.formatCleanNumber(bal.pendingDays))"
                )
            }
        }

        if store.leaveRequests.isEmpty {
            EmptyStateCard(systemImage: "calendar.badge.minus", title: "Chưa có đơn nghỉ phép", subtitle: "Nhấn dấu cộng ở góc trên để tạo đơn nghỉ mới.")
        } else {
            ForEach(store.leaveRequests) { item in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(item.resolvedType).font(.subheadline.weight(.semibold))
                        Spacer()
                        StatusPill(status: item.status)
                    }
                    Text("\(item.code) • \(Formatters.formatIsoDate(item.resolvedFrom)) → \(Formatters.formatIsoDate(item.resolvedTo)) • \(Formatters.formatCleanNumber(item.resolvedDays)) ngày")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(.tint)
                    if !item.reason.isEmpty { Text(item.reason).font(.caption).foregroundStyle(.secondary) }
                    if item.status == "Chờ duyệt" && !item.key.isEmpty {
                        HStack {
                            Spacer()
                            Button("Sửa đơn") { editingLeave = item; showLeaveSheet = true }
                            Button("Hủy đơn", role: .destructive) { Task { await store.deleteLeaveRequest(key: item.key) } }
                        }
                        .font(.subheadline)
                    }
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 16)
            }
        }
    }

    @ViewBuilder
    private var overtimeSection: some View {
        let approvedHours = store.overtimeRequests
            .filter { $0.status == "Đã duyệt" || $0.status == "Đã duyệt OT" }
            .reduce(0.0) { $0 + $1.resolvedHours }
        MetricCard(
            label: "Tổng giờ làm thêm đã duyệt",
            value: "\(Formatters.formatCleanNumber(approvedHours)) giờ",
            subtitle: "Ngày thường 150% • Cuối tuần 200% • Lễ Tết 300%"
        )

        if store.overtimeRequests.isEmpty {
            EmptyStateCard(systemImage: "clock.badge.plus", title: "Chưa có đăng ký làm thêm", subtitle: "Nhấn dấu cộng ở góc trên để gửi yêu cầu mới.")
        } else {
            ForEach(store.overtimeRequests) { item in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("\(item.code) • \(Formatters.formatIsoDate(item.resolvedDate))").font(.subheadline.weight(.semibold))
                        Spacer()
                        StatusPill(status: item.status)
                    }
                    Text("\(item.resolvedTimeRange) • \(Formatters.formatCleanNumber(item.resolvedHours)) giờ • Hệ số \(item.multiplierLabel)")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(.tint)
                    if let p = item.project, !p.isEmpty { Text("Dự án: \(p)").font(.caption) }
                    if !item.reason.isEmpty { Text(item.reason).font(.caption).foregroundStyle(.secondary) }
                    if (item.status == "Chờ duyệt" || item.status == "Chờ phê duyệt") && !item.key.isEmpty {
                        HStack {
                            Spacer()
                            Button("Sửa đơn") { editingOt = item; showOtSheet = true }
                            Button("Hủy đơn", role: .destructive) { Task { await store.deleteOvertimeRequest(key: item.key) } }
                        }
                        .font(.subheadline)
                    }
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 16)
            }
        }
    }

    @ViewBuilder
    private var holidaysSection: some View {
        HStack {
            Text("Lịch nghỉ lễ năm \(store.holidays.year)").font(.headline)
            Spacer()
        }
        if store.holidays.holidays.isEmpty {
            EmptyStateCard(systemImage: "calendar", title: "Chưa có dữ liệu lịch nghỉ lễ", subtitle: "Các ngày nghỉ lễ nhà nước sẽ hiển thị tại đây.")
        } else {
            ForEach(store.holidays.holidays) { h in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(h.name).font(.subheadline.weight(.medium))
                        Text(Formatters.formatIsoDate(h.date)).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    StatusPill(status: h.kind == "statutory" ? "Luật định" : (h.kind == "compensation" ? "Nghỉ bù" : "Thông báo"))
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 16)
            }
        }
    }
}

// MARK: - Forms with Native iOS DatePicker
private struct ExplanationFormSheet: View {
    let initial: AttendanceExplanation?
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var date: Date
    @State private var reason: String
    @State private var note: String

    init(initial: AttendanceExplanation?) {
        self.initial = initial
        _date = State(initialValue: Formatters.isoToDate(initial?.date ?? Formatters.todayIso()))
        _reason = State(initialValue: initial?.reason.isEmpty == false ? (initial?.reason ?? explanationReasons[0]) : explanationReasons[0])
        _note = State(initialValue: initial?.note ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("Ngày giải trình", selection: $date, displayedComponents: .date)
                Picker("Lý do", selection: $reason) {
                    ForEach(explanationReasons, id: \.self) { Text($0).tag($0) }
                }
                Section("Ghi chú chi tiết") {
                    TextField("Nhập nội dung", text: $note, axis: .vertical).lineLimit(3...6)
                }
            }
            .navigationTitle(initial != nil ? "Sửa giải trình công" : "Gửi giải trình công")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi") {
                        Task {
                            if await store.saveExplanation(editingKey: initial?.key, date: Formatters.dateToIso(date), reason: reason, note: note) {
                                dismiss()
                            }
                        }
                    }
                }
            }
        }
    }
}

private struct LeaveFormSheet: View {
    let initial: LeaveRequestItem?
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var leaveType: String
    @State private var startDate: Date
    @State private var endDate: Date
    @State private var daysStr: String
    @State private var reason: String
    @State private var birthDate: Date
    @State private var childrenCount: Int
    @State private var birthCase: String

    init(initial: LeaveRequestItem?) {
        self.initial = initial
        _leaveType = State(initialValue: initial?.resolvedType ?? officialLeaveTypes[0])
        _startDate = State(initialValue: Formatters.isoToDate(initial?.resolvedFrom ?? Formatters.todayIso()))
        _endDate = State(initialValue: Formatters.isoToDate(initial?.resolvedTo ?? Formatters.todayIso()))
        _daysStr = State(initialValue: initial.map { Formatters.formatCleanNumber($0.resolvedDays) } ?? "1")
        _reason = State(initialValue: initial?.reason ?? "")
        _birthDate = State(initialValue: Formatters.isoToDate(initial?.birthDate ?? Formatters.todayIso()))
        _childrenCount = State(initialValue: initial?.childrenCount ?? 1)
        _birthCase = State(initialValue: initial?.birthCase ?? "standard")
    }

    var body: some View {
        NavigationStack {
            Form {
                Picker("Loại nghỉ phép", selection: $leaveType) {
                    ForEach(officialLeaveTypes, id: \.self) { Text($0).tag($0) }
                }
                DatePicker("Từ ngày", selection: $startDate, displayedComponents: .date)
                    .onChange(of: startDate) { _, _ in syncDays() }
                DatePicker("Đến ngày", selection: $endDate, displayedComponents: .date)
                    .onChange(of: endDate) { _, _ in syncDays() }
                TextField("Số ngày nghỉ", text: $daysStr).keyboardType(.decimalPad)

                if leaveType == "Nghỉ chăm vợ sinh con" {
                    Section("Thông tin chăm vợ sinh con") {
                        DatePicker("Ngày sinh con", selection: $birthDate, displayedComponents: .date)
                        Stepper("Số con sinh: \(childrenCount)", value: $childrenCount, in: 1...5)
                        Picker("Trường hợp sinh", selection: $birthCase) {
                            ForEach(paternityBirthCases, id: \.key) { Text($0.label).tag($0.key) }
                        }
                    }
                }

                Section("Lý do xin nghỉ") {
                    TextField("Nhập lý do", text: $reason, axis: .vertical).lineLimit(3...6)
                }
            }
            .navigationTitle(initial != nil ? "Sửa đơn nghỉ phép" : "Tạo đơn nghỉ phép")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi đơn") {
                        let days = Double(daysStr.replacingOccurrences(of: ",", with: ".")) ?? 1.0
                        let isPat = leaveType == "Nghỉ chăm vợ sinh con"
                        Task {
                            if await store.saveLeaveRequest(
                                editingKey: initial?.key,
                                leaveType: leaveType,
                                startDate: Formatters.dateToIso(startDate),
                                endDate: Formatters.dateToIso(endDate),
                                daysCount: days,
                                reason: reason.trimmingCharacters(in: .whitespacesAndNewlines),
                                birthDate: isPat ? Formatters.dateToIso(birthDate) : nil,
                                childrenCount: isPat ? childrenCount : nil,
                                birthCase: isPat ? birthCase : nil
                            ) {
                                dismiss()
                            }
                        }
                    }
                    .disabled(reason.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }

    private func syncDays() {
        let d = Formatters.calculateDaysBetween(startIso: Formatters.dateToIso(startDate), endIso: Formatters.dateToIso(endDate))
        daysStr = Formatters.formatCleanNumber(d)
    }
}

private struct OvertimeFormSheet: View {
    let initial: OvertimeRequestItem?
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var date: Date
    @State private var timeRange: String
    @State private var hoursStr: String
    @State private var multiplier: Double = 1.5
    @State private var project: String
    @State private var reason: String

    init(initial: OvertimeRequestItem?) {
        self.initial = initial
        _date = State(initialValue: Formatters.isoToDate(initial?.resolvedDate ?? Formatters.todayIso()))
        _timeRange = State(initialValue: initial?.resolvedTimeRange.isEmpty == false ? (initial?.resolvedTimeRange ?? "18:00 - 20:00") : "18:00 - 20:00")
        _hoursStr = State(initialValue: initial.map { Formatters.formatCleanNumber($0.resolvedHours) } ?? "2")
        _project = State(initialValue: initial?.project ?? "")
        _reason = State(initialValue: initial?.reason ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("Ngày làm thêm", selection: $date, displayedComponents: .date)
                TextField("Khung giờ VD 18:00 - 20:00", text: $timeRange)
                    .onChange(of: timeRange) { _, val in
                        if let h = Formatters.parseHoursFromTimeRange(val) {
                            hoursStr = Formatters.formatCleanNumber(h)
                        }
                    }
                TextField("Số giờ làm thêm", text: $hoursStr).keyboardType(.decimalPad)
                Picker("Hệ số lương", selection: $multiplier) {
                    Text("Ngày thường 150%").tag(1.5)
                    Text("Cuối tuần 200%").tag(2.0)
                    Text("Ngày lễ Tết 300%").tag(3.0)
                }
                TextField("Dự án", text: $project)
                Section("Lý do làm thêm") {
                    TextField("Nhập lý do", text: $reason, axis: .vertical).lineLimit(2...5)
                }
            }
            .navigationTitle(initial != nil ? "Sửa đơn làm thêm" : "Đăng ký làm thêm")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi") {
                        let hrs = Double(hoursStr.replacingOccurrences(of: ",", with: ".")) ?? 2.0
                        Task {
                            if await store.saveOvertimeRequest(
                                editingKey: initial?.key,
                                date: Formatters.dateToIso(date),
                                timeRange: timeRange.trimmingCharacters(in: .whitespaces),
                                hours: hrs,
                                multiplier: multiplier,
                                project: project.trimmingCharacters(in: .whitespaces),
                                reason: reason.trimmingCharacters(in: .whitespaces)
                            ) {
                                dismiss()
                            }
                        }
                    }
                    .disabled(reason.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}
