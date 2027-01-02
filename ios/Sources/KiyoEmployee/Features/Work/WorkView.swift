import SwiftUI

private let proposalTypes: [(apiValue: String, label: String)] = [
    ("Cải tiến quy trình", "Cải tiến quy trình"),
    ("Trang thiết bị & cơ sở vật chất", "Trang thiết bị và cơ sở vật chất"),
    ("Chi phí & công tác", "Chi phí và công tác"),
    ("Đào tạo & phát triển", "Đào tạo và phát triển"),
    ("Đề xuất nhân sự", "Đề xuất nhân sự"),
    ("Phúc lợi & môi trường làm việc", "Phúc lợi và môi trường làm việc")
]

private let workflowPriorities: [(apiValue: String, label: String)] = [
    ("Khẩn cấp (P1)", "Khẩn cấp"),
    ("Cao (P2)", "Cao"),
    ("Bình thường (P3)", "Bình thường")
]

private let taskStatuses = ["Chưa bắt đầu", "Đang thực hiện", "Chờ nghiệm thu", "Tạm dừng"]
private let taskPriorities = ["Thấp", "Trung bình", "Cao", "Khẩn cấp"]

struct WorkView: View {
    @Environment(AppStore.self) private var store
    @State private var segment = 0
    @State private var taskFilter = "all"
    @State private var taskSearch = ""

    @State private var showCreateTask = false
    @State private var showCreateProposal = false
    @State private var showCreateWorkflow = false
    @State private var selectedProposal: EmployeeProposal?
    @State private var decidingWorkflow: (WorkflowRequestItem, String)?
    @State private var decisionNote = ""

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Mục", selection: $segment) {
                    Text("Nhiệm vụ").tag(0)
                    Text("Kiến nghị").tag(1)
                    Text("Phê duyệt").tag(2)
                    Text("Tài sản").tag(3)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)

                ScrollView {
                    VStack(spacing: 12) {
                        switch segment {
                        case 0: tasksSection
                        case 1: proposalsSection
                        case 2: workflowsSection
                        default: assetTodosSection
                        }
                    }
                    .padding(16)
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Công việc")
            .searchable(text: $taskSearch, prompt: "Tìm nhiệm vụ theo tên, mã hoặc dự án")
            .refreshable { await store.loadWorkAll() }
            .task { await store.loadWorkAll() }
            .toolbar {
                if segment <= 2 {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            if segment == 0 { showCreateTask = true }
                            else if segment == 1 { showCreateProposal = true }
                            else { showCreateWorkflow = true }
                        } label: {
                            Label("Tạo mới", systemImage: "plus").labelStyle(.iconOnly)
                        }
                    }
                }
            }
            .sheet(isPresented: $showCreateTask) { CreateTaskSheet() }
            .sheet(isPresented: $showCreateProposal) { CreateProposalSheet() }
            .sheet(isPresented: $showCreateWorkflow) { CreateWorkflowSheet() }
            .sheet(item: Binding(get: { store.selectedTaskDetail }, set: { store.selectedTaskDetail = $0 })) { task in
                TaskDetailSheet(task: task)
            }
            .sheet(item: $selectedProposal) { p in
                NavigationStack {
                    List {
                        Section {
                            InfoRow(label: "Mã kiến nghị", value: p.code)
                            InfoRow(label: "Trạng thái", value: p.status)
                            InfoRow(label: "Hạng mục", value: p.type.replacingOccurrences(of: "&", with: "và"))
                            InfoRow(label: "Ngày gửi", value: Formatters.formatIsoDate(p.date))
                            InfoRow(label: "Dự toán", value: p.amount > 0 ? Formatters.formatVnd(p.amount) : "Không yêu cầu")
                        }
                        Section("Nội dung") {
                            Text(p.content)
                        }
                        if !p.reviewNote.isEmpty {
                            Section("Phản hồi phê duyệt") {
                                Text(p.reviewNote)
                            }
                        }
                    }
                    .navigationTitle(p.title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { selectedProposal = nil } } }
                }
            }
            .alert(
                decidingWorkflow?.1 ?? "Phê duyệt",
                isPresented: Binding(get: { decidingWorkflow != nil }, set: { if !$0 { decidingWorkflow = nil } })
            ) {
                TextField("Ghi chú phê duyệt", text: $decisionNote)
                Button("Xác nhận") {
                    if let (req, dec) = decidingWorkflow {
                        Task { await store.decideWorkflowRequest(key: req.key, decision: dec, note: decisionNote) }
                    }
                    decisionNote = ""
                    decidingWorkflow = nil
                }
                Button("Hủy", role: .cancel) { decisionNote = ""; decidingWorkflow = nil }
            } message: {
                if let (req, _) = decidingWorkflow {
                    Text("\(req.code) • \(req.workflowName)")
                }
            }
        }
    }

    @ViewBuilder
    private var tasksSection: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach([("all", "Tất cả"), ("active", "Đang làm"), ("review", "Chờ duyệt"), ("done", "Hoàn thành")], id: \.0) { k, lbl in
                    Button(lbl) { taskFilter = k }
                        .font(.subheadline.weight(taskFilter == k ? .semibold : .regular))
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(taskFilter == k ? Color.accentColor.opacity(0.18) : Color(.secondarySystemGroupedBackground), in: Capsule())
                        .foregroundStyle(taskFilter == k ? Color.accentColor : Color.primary)
                }
            }
        }

        let filtered = store.tasks.filter { t in
            let matchStatus: Bool = switch taskFilter {
            case "active": t.status == "Đang thực hiện" || t.status == "Chưa bắt đầu"
            case "review": t.status == "Chờ nghiệm thu"
            case "done": t.status == "Hoàn thành"
            default: true
            }
            let q = taskSearch.trimmingCharacters(in: .whitespaces)
            let matchQuery = q.isEmpty ||
                t.taskTitle.localizedCaseInsensitiveContains(q) ||
                t.taskCode.localizedCaseInsensitiveContains(q) ||
                t.projectName.localizedCaseInsensitiveContains(q)
            return matchStatus && matchQuery
        }

        if filtered.isEmpty {
            EmptyStateCard(systemImage: "checklist", title: "Không có nhiệm vụ nào", subtitle: "Các nhiệm vụ được giao cho bạn sẽ hiển thị tại đây.")
        } else {
            ForEach(filtered) { task in
                Button {
                    Task { await store.loadTaskDetail(id: task.resolvedId) }
                } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(task.taskCode).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                            Spacer()
                            StatusPill(status: task.priority)
                            StatusPill(status: task.status)
                        }
                        Text(task.taskTitle).font(.headline).foregroundStyle(.primary).multilineTextAlignment(.leading)
                        if !task.projectName.isEmpty {
                            Text("Dự án: \(task.projectName)").font(.caption).foregroundStyle(.secondary)
                        }
                        ProgressView(value: Double(min(max(task.progress, 0), 100)), total: 100)
                        HStack {
                            Text("Tiến độ: \(task.progress)%")
                            Spacer()
                            Text("Hạn: \(Formatters.formatIsoDate(task.dueDate))").foregroundStyle(.secondary)
                        }
                        .font(.caption)
                    }
                    .padding(14)
                    .nativeGlassCard(cornerRadius: 18, interactive: true)
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private var proposalsSection: some View {
        if store.proposals.isEmpty {
            EmptyStateCard(systemImage: "lightbulb", title: "Chưa có kiến nghị nào", subtitle: "Gửi đề xuất cải tiến, trang thiết bị hoặc phúc lợi tới quản trị.")
        } else {
            ForEach(store.proposals) { p in
                Button { selectedProposal = p } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(p.code).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                            Spacer()
                            StatusPill(status: p.status)
                        }
                        Text(p.title).font(.headline).foregroundStyle(.primary)
                        Text("\(p.type.replacingOccurrences(of: "&", with: "và")) • \(Formatters.formatIsoDate(p.date))")
                            .font(.caption).foregroundStyle(.secondary)
                        if p.amount > 0 {
                            Text("Dự toán: \(Formatters.formatVnd(p.amount))").font(.caption.weight(.medium)).foregroundStyle(.tint)
                        }
                    }
                    .padding(14)
                    .nativeGlassCard(cornerRadius: 18, interactive: true)
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private var workflowsSection: some View {
        if store.workflowRequests.isEmpty {
            EmptyStateCard(systemImage: "arrow.triangle.branch", title: "Chưa có yêu cầu phê duyệt", subtitle: "Các yêu cầu quy trình bạn gửi hoặc cần ký duyệt sẽ hiển thị tại đây.")
        } else {
            ForEach(store.workflowRequests) { req in
                let cleanPrio = workflowPriorities.first { $0.apiValue == req.priority }?.label ?? req.priority
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(req.code).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                        Spacer()
                        StatusPill(status: req.status)
                    }
                    Text(req.workflowName).font(.headline)
                    Text("\(req.category.replacingOccurrences(of: "&", with: "và")) • Cấp \(req.currentLevel)/\(req.totalLevels) • \(cleanPrio)")
                        .font(.caption).foregroundStyle(.secondary)
                    if req.budgetAmount > 0 {
                        Text("Ngân sách: \(Formatters.formatVnd(req.budgetAmount))").font(.caption.weight(.medium))
                    }
                    if !req.summaryDetails.isEmpty {
                        Text(req.summaryDetails).font(.subheadline)
                    }
                    if req.canDecide && req.status == "Chờ bạn ký duyệt" {
                        HStack(spacing: 8) {
                            Button("Duyệt") { decidingWorkflow = (req, "Đã phê duyệt") }
                                .nativeGlassProminentButton()
                            Button("Bổ sung") { decidingWorkflow = (req, "Yêu cầu bổ sung") }
                                .nativeGlassButton()
                            Button("Từ chối", role: .destructive) { decidingWorkflow = (req, "Từ chối") }
                                .nativeGlassButton()
                        }
                    } else if req.status.contains("Chờ") && !req.key.isEmpty &&
                                (req.requesterId == nil || req.requesterId == store.currentUser?.id) {
                        HStack {
                            Spacer()
                            Button("Hủy yêu cầu", role: .destructive) {
                                Task { await store.deleteWorkflowRequest(key: req.key) }
                            }
                            .font(.subheadline)
                        }
                    }
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 18)
            }
        }
    }

    @ViewBuilder
    private var assetTodosSection: some View {
        if store.assetTodos.isEmpty {
            EmptyStateCard(systemImage: "wrench.and.screwdriver", title: "Không có nhiệm vụ tài sản", subtitle: "Các công việc kiểm kê, bàn giao hoặc bảo dưỡng tài sản sẽ hiện tại đây.")
        } else {
            ForEach(store.assetTodos) { todo in
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(todo.taskCode).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                        Spacer()
                        StatusPill(status: todo.status)
                    }
                    Text(todo.taskTitle).font(.headline)
                    Text("\(todo.taskCategory.replacingOccurrences(of: "&", with: "và")) • Tài sản: \(todo.relatedAssetCode) • Hạn: \(Formatters.formatIsoDate(todo.deadline))")
                        .font(.caption).foregroundStyle(.secondary)

                    ForEach(Array(todo.checklist.enumerated()), id: \.offset) { idx, chk in
                        Button {
                            guard todo.status == "Đang thực hiện" else { return }
                            let updated: [[String: Any]] = todo.checklist.enumerated().map { i, c in
                                ["item": c.item, "done": i == idx ? !c.done : c.done]
                            }
                            Task { await store.updateAssetTodo(key: todo.key, patch: ["checklist": updated], message: "Đã cập nhật danh mục kiểm tra.") }
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: chk.done ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(chk.done ? Color.accentColor : Color.secondary)
                                Text(chk.item).font(.subheadline).foregroundStyle(.primary)
                                Spacer()
                            }
                        }
                        .buttonStyle(.plain)
                    }

                    HStack {
                        Spacer()
                        if todo.status == "Chờ xử lý" {
                            Button("Bắt đầu thực hiện") {
                                Task { await store.updateAssetTodo(key: todo.key, patch: ["status": "Đang thực hiện"], message: "Đã bắt đầu nhiệm vụ tài sản.") }
                            }
                            .nativeGlassButton()
                        } else if todo.status == "Đang thực hiện" {
                            Button("Gửi duyệt hoàn thành") {
                                Task { await store.updateAssetTodo(key: todo.key, patch: ["status": "Chờ phê duyệt cấp trên"], message: "Đã gửi nghiệm thu nhiệm vụ tài sản.") }
                            }
                            .nativeGlassProminentButton()
                            .disabled(!todo.checklist.allSatisfy(\.done))
                        }
                    }
                }
                .padding(14)
                .nativeGlassCard(cornerRadius: 18)
            }
        }
    }
}

private struct TaskDetailSheet: View {
    let task: EnterpriseTask
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var progress: Double
    @State private var status: String
    @State private var reportText = ""
    @State private var commentText = ""

    init(task: EnterpriseTask) {
        self.task = task
        _progress = State(initialValue: Double(task.progress))
        _status = State(initialValue: task.status)
    }

    var body: some View {
        NavigationStack {
            List {
                Section("Thông tin chung") {
                    HStack {
                        StatusPill(status: task.priority)
                        StatusPill(status: task.status)
                    }
                    if !task.description.isEmpty { Text(task.description) }
                    InfoRow(label: "Người thực hiện", value: task.assignee)
                    InfoRow(label: "Người giao", value: task.createdBy)
                    InfoRow(label: "Hạn hoàn thành", value: Formatters.formatIsoDate(task.dueDate))
                }

                if !task.subtasks.isEmpty {
                    Section("Danh mục kiểm tra • \(task.subtasks.filter(\.completed).count)/\(task.subtasks.count)") {
                        ForEach(task.subtasks) { item in
                            Button {
                                Task { await store.toggleTaskChecklist(taskId: task.resolvedId, itemId: item.key, completed: !item.completed) }
                            } label: {
                                HStack {
                                    Image(systemName: item.completed ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(item.completed ? Color.accentColor : Color.secondary)
                                    Text(item.title).foregroundStyle(.primary)
                                }
                            }
                        }
                    }
                }

                Section("Cập nhật tiến độ • \(Int(progress))%") {
                    Slider(value: $progress, in: 0...100, step: 5)
                    Picker("Trạng thái", selection: $status) {
                        ForEach(taskStatuses, id: \.self) { Text($0).tag($0) }
                    }
                    TextField("Nội dung báo cáo tiến độ", text: $reportText, axis: .vertical).lineLimit(2...4)
                    Button(reportText.trimmingCharacters(in: .whitespaces).isEmpty ? "Cập nhật tiến độ" : "Gửi báo cáo tiến độ") {
                        let p = Int(progress)
                        let eff = (p >= 100 && status != "Tạm dừng") ? "Chờ nghiệm thu" : status
                        Task {
                            if !reportText.trimmingCharacters(in: .whitespaces).isEmpty {
                                if await store.addTaskReport(taskId: task.resolvedId, content: reportText.trimmingCharacters(in: .whitespaces), progress: p, status: eff) {
                                    reportText = ""
                                }
                            } else {
                                await store.updateTaskStatus(taskId: task.resolvedId, progress: p, status: eff)
                            }
                        }
                    }
                }

                if !task.reports.isEmpty {
                    Section("Báo cáo tiến độ đã gửi") {
                        ForEach(task.reports) { rep in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(rep.author.isEmpty ? "Nhân sự" : rep.author).font(.caption.weight(.semibold))
                                    Spacer()
                                    Text("\(rep.progress)% • \(rep.status)").font(.caption).foregroundStyle(.tint)
                                }
                                Text(rep.content).font(.subheadline)
                                Text(Formatters.formatIsoTimestamp(rep.createdAt)).font(.caption2).foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                Section("Trao đổi") {
                    ForEach(task.comments) { c in
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(c.author) • \(Formatters.formatIsoTimestamp(c.createdAt))")
                                .font(.caption2).foregroundStyle(.secondary)
                            Text(c.content).font(.subheadline)
                        }
                    }
                    HStack {
                        TextField("Viết bình luận...", text: $commentText)
                        Button {
                            let text = commentText.trimmingCharacters(in: .whitespaces)
                            guard !text.isEmpty else { return }
                            Task {
                                if await store.addTaskComment(taskId: task.resolvedId, content: text) {
                                    commentText = ""
                                }
                            }
                        } label: {
                            Image(systemName: "paperplane.fill")
                        }
                        .disabled(commentText.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }

                if !task.activities.isEmpty {
                    Section("Lịch sử hoạt động") {
                        ForEach(task.activities.prefix(10)) { act in
                            Text("\(act.actor.isEmpty ? "Hệ thống" : act.actor): \(act.content) • \(Formatters.formatIsoTimestamp(act.createdAt))")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle(task.taskTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } } }
        }
    }
}

private struct CreateTaskSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var project = ""
    @State private var priority = "Trung bình"
    @State private var dueDate = Date()
    @State private var assigneeId = ""
    @State private var desc = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Tên nhiệm vụ", text: $title)
                TextField("Dự án hoặc hạng mục", text: $project)
                if !store.taskAssignees.isEmpty {
                    Picker("Người thực hiện", selection: $assigneeId) {
                        Text("Chính tôi").tag("")
                        ForEach(store.taskAssignees) { a in
                            Text("\(a.name) • \(a.employeeCode)").tag(a.id)
                        }
                    }
                }
                Picker("Độ ưu tiên", selection: $priority) {
                    ForEach(taskPriorities, id: \.self) { Text($0).tag($0) }
                }
                DatePicker("Hạn hoàn thành", selection: $dueDate, displayedComponents: .date)
                Section("Mô tả chi tiết") {
                    TextField("Nhập mô tả", text: $desc, axis: .vertical).lineLimit(3...6)
                }
            }
            .navigationTitle("Tạo nhiệm vụ mới")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Tạo") {
                        Task {
                            if await store.createTask(
                                title: title.trimmingCharacters(in: .whitespaces),
                                desc: desc.trimmingCharacters(in: .whitespaces),
                                project: project.trimmingCharacters(in: .whitespaces),
                                assigneeId: assigneeId,
                                priority: priority,
                                dueDate: Formatters.dateToIso(dueDate)
                            ) { dismiss() }
                        }
                    }
                    .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

private struct CreateProposalSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var typeApi = proposalTypes[0].apiValue
    @State private var amount = ""
    @State private var content = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Tiêu đề kiến nghị", text: $title)
                Picker("Hạng mục", selection: $typeApi) {
                    ForEach(proposalTypes, id: \.apiValue) { Text($0.label).tag($0.apiValue) }
                }
                TextField("Dự toán kinh phí VNĐ", text: $amount).keyboardType(.numberPad)
                Section("Nội dung và hiệu quả mong đợi") {
                    TextField("Nhập nội dung", text: $content, axis: .vertical).lineLimit(3...6)
                }
            }
            .navigationTitle("Gửi kiến nghị mới")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi") {
                        Task {
                            if await store.createProposal(
                                title: title.trimmingCharacters(in: .whitespaces),
                                type: typeApi,
                                amount: Double(amount) ?? 0,
                                content: content.trimmingCharacters(in: .whitespaces)
                            ) { dismiss() }
                        }
                    }
                    .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || content.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

private struct CreateWorkflowSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var selectedBpCode = ""
    @State private var department = ""
    @State private var priorityApi = workflowPriorities.last!.apiValue
    @State private var budget = ""
    @State private var summary = ""

    private var availableBlueprints: [WorkflowBlueprintItem] {
        if !store.workflowBlueprints.isEmpty { return store.workflowBlueprints }
        return [WorkflowBlueprintItem(key: "default", workflowCode: "WF-GENERAL", workflowName: "Yêu cầu phê duyệt chung", category: "Văn phòng & Hành chính", status: "Hoạt động")]
    }

    var body: some View {
        NavigationStack {
            Form {
                Picker("Quy trình", selection: $selectedBpCode) {
                    ForEach(availableBlueprints) { bp in
                        Text(bp.workflowName).tag(bp.workflowCode)
                    }
                }
                TextField("Phòng ban", text: $department)
                Picker("Mức ưu tiên", selection: $priorityApi) {
                    ForEach(workflowPriorities, id: \.apiValue) { Text($0.label).tag($0.apiValue) }
                }
                TextField("Ngân sách đề xuất VNĐ", text: $budget).keyboardType(.numberPad)
                Section("Nội dung chi tiết") {
                    TextField("Nhập nội dung", text: $summary, axis: .vertical).lineLimit(3...6)
                }
            }
            .navigationTitle("Tạo yêu cầu phê duyệt")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                if selectedBpCode.isEmpty { selectedBpCode = availableBlueprints.first?.workflowCode ?? "" }
                if department.isEmpty && store.profile.resolvedDept != "Chưa cập nhật" { department = store.profile.resolvedDept }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi yêu cầu") {
                        let bp = availableBlueprints.first { $0.workflowCode == selectedBpCode } ?? availableBlueprints[0]
                        Task {
                            if await store.createWorkflowRequest(
                                blueprint: bp,
                                department: department.trimmingCharacters(in: .whitespaces),
                                priority: priorityApi,
                                budget: Double(budget) ?? 0,
                                summary: summary.trimmingCharacters(in: .whitespaces)
                            ) { dismiss() }
                        }
                    }
                    .disabled(department.trimmingCharacters(in: .whitespaces).isEmpty || summary.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}
