import SwiftUI

struct AdminMenuView: View {
    @State private var search = ""

    private var results: [AdminSection] {
        let needle = AdminValue.fold(search)
        guard !needle.isEmpty else { return AdminCatalog.sections }
        return AdminCatalog.sections.compactMap { section in
            let modules = AdminValue.fold(section.title).contains(needle)
                ? section.modules
                : section.modules.filter { AdminValue.fold($0.title).contains(needle) }
            return modules.isEmpty ? nil : AdminSection(title: section.title, icon: section.icon, modules: modules)
        }
    }

    var body: some View {
        List {
            if search.isEmpty {
                ForEach(results) { section in
                    NavigationLink {
                        AdminSectionView(section: section)
                    } label: {
                        Label(section.title, systemImage: section.icon)
                    }
                }
            } else {
                ForEach(results) { section in
                    Section(section.title) { AdminModuleLinks(modules: section.modules) }
                }
            }
        }
        .overlay { if results.isEmpty { ContentUnavailableView.search(text: search) } }
        .navigationTitle("Quản lý")
        .searchable(text: $search, prompt: "Tìm chức năng")
    }
}

private struct AdminSectionView: View {
    let section: AdminSection

    var body: some View {
        List { AdminModuleLinks(modules: section.modules) }
            .navigationTitle(section.title)
            .navigationBarTitleDisplayMode(.inline)
    }
}

private struct AdminModuleLinks: View {
    let modules: [AdminModule]

    var body: some View {
        ForEach(modules) { module in
            NavigationLink(module.title) { AdminListView(module: module) }
        }
    }
}

struct AdminListView: View {
    let module: AdminModule
    @Environment(AppStore.self) private var store
    @State private var records: [AdminRecord] = []
    @State private var search = ""
    @State private var status = ""
    @State private var page = 1
    @State private var hasMore = false
    @State private var loaded = false
    @State private var error: String?
    @State private var showForm = false

    private let pageSize = 50

    private var visible: [AdminRecord] {
        records.filter {
            (status.isEmpty || $0.status == status) && (module.paging == .server || $0.matches(search))
        }
    }

    private var statuses: [String] { Array(Set(records.map(\.status).filter { !$0.isEmpty })).sorted() }

    private var canCreate: Bool {
        guard let form = module.form else { return false }
        return form != .user
    }

    var body: some View {
        List {
            ForEach(visible) { record in
                NavigationLink {
                    AdminDetailView(module: module, record: record) { await load(reset: true) }
                } label: {
                    AdminRow(record: record)
                }
            }
            if hasMore {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .task(id: page) { await load(reset: false) }
            }
        }
        .overlay { placeholder }
        .navigationTitle(module.title)
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, prompt: "Tìm kiếm")
        .toolbar {
            if statuses.count > 1 {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Picker("Trạng thái", selection: $status) {
                            Text("Tất cả").tag("")
                            ForEach(statuses, id: \.self) { Text($0).tag($0) }
                        }
                    } label: {
                        Label("Lọc trạng thái", systemImage: status.isEmpty ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                    }
                }
            }
            if canCreate {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showForm = true } label: { Label("Thêm mới", systemImage: "plus") }
                }
            }
        }
        .sheet(isPresented: $showForm) {
            if let kind = module.form {
                AdminFormView(form: AdminForm(kind: kind)) { await load(reset: true) }
            }
        }
        .refreshable { await load(reset: true) }
        .task(id: module.paging == .server ? search : "") {
            if loaded {
                try? await Task.sleep(for: .milliseconds(350))
                if Task.isCancelled { return }
            }
            await load(reset: true)
        }
    }

    @ViewBuilder
    private var placeholder: some View {
        if !loaded {
            ProgressView()
        } else if let error, records.isEmpty {
            ContentUnavailableView {
                Label("Không tải được dữ liệu", systemImage: "exclamationmark.triangle")
            } description: {
                Text(error)
            } actions: {
                Button("Thử lại") { Task { await load(reset: true) } }
                    .nativeGlassButton()
            }
        } else if visible.isEmpty && !hasMore {
            if search.isEmpty && status.isEmpty {
                ContentUnavailableView("Chưa có dữ liệu", systemImage: "tray")
            } else {
                ContentUnavailableView("Không tìm thấy kết quả", systemImage: "magnifyingglass")
            }
        }
    }

    private func load(reset: Bool) async {
        let target = reset ? 1 : page
        let asked = search
        var query: [String: String?] = module.query.mapValues { $0 }
        if module.paging == .server {
            query["page"] = "\(target)"
            query["limit"] = "\(pageSize)"
            query["q"] = asked
        }
        do {
            let body: [String: AnyCodableValue] = try await store.api.request("GET", path: "/api/v1" + module.path, query: query)
            guard asked == search else { return }
            let rows = (body[module.listKey]?.arrayValue ?? []).compactMap(\.objectValue)
            let start = reset ? 0 : records.count
            let fresh = rows.enumerated()
                .map { AdminRecord($0.element, index: start + $0.offset) }
                .filter { $0.matches(filter: module.filter) }
            records = reset ? fresh : records + fresh
            hasMore = module.paging == .server && rows.count == pageSize
            page = target + 1
            error = nil
            loaded = true
        } catch is CancellationError {
            return
        } catch {
            loaded = true
            hasMore = false
            self.error = (error as? APIError)?.message ?? "Dữ liệu máy chủ trả về không đúng định dạng."
            let failure = error
            // Mã PIN, OTP và phiên hết hạn đi qua luồng chung của ứng dụng.
            await store.run(silent: records.isEmpty, retry: { await load(reset: true) }) { throw failure }
        }
    }
}

struct AdminRow: View {
    let record: AdminRecord

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(record.title).font(.body).lineLimit(2)
                Spacer(minLength: 8)
                if let amount = record.amount {
                    Text(amount).font(.subheadline.weight(.medium)).monospacedDigit().lineLimit(1)
                }
            }
            HStack(alignment: .firstTextBaseline) {
                Text(record.subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                Spacer(minLength: 8)
                if !record.status.isEmpty { StatusPill(status: record.status) }
            }
        }
        .padding(.vertical, 2)
    }
}

struct AdminDetailView: View {
    let module: AdminModule
    let record: AdminRecord
    let onChange: () async -> Void
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var showForm = false
    @State private var confirmToggle = false

    private var isActive: Bool { record.fields["isActive"]?.boolValue == true }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(record.title).font(.title3.weight(.semibold))
                    if let amount = record.amount { Text(amount).font(.title2.weight(.semibold)).foregroundStyle(.tint) }
                    if !record.status.isEmpty { StatusPill(status: record.status) }
                }
                .padding(.vertical, 4)
            }
            AdminFieldsSections(fields: record.fields)
            if module.form == .user, record.key != store.currentUser?.id {
                Section {
                    Button(isActive ? "Khóa tài khoản" : "Mở khóa tài khoản", role: isActive ? .destructive : nil) { confirmToggle = true }
                }
            }
        }
        .navigationTitle(module.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if module.form?.canEdit == true {
                ToolbarItem(placement: .topBarTrailing) { Button("Sửa") { showForm = true } }
            }
        }
        .sheet(isPresented: $showForm) {
            if let kind = module.form {
                AdminFormView(form: AdminForm(kind: kind, record: record)) {
                    await onChange()
                    dismiss()
                }
            }
        }
        .confirmationDialog(isActive ? "Khóa tài khoản này?" : "Mở khóa tài khoản này?", isPresented: $confirmToggle, titleVisibility: .visible) {
            Button(isActive ? "Khóa" : "Mở khóa", role: isActive ? .destructive : nil) { Task { await toggleActive() } }
            Button("Hủy", role: .cancel) {}
        } message: {
            Text(record.title)
        }
    }

    private func toggleActive() async {
        let active = !isActive
        await store.run(retry: { await toggleActive() }) {
            _ = try await store.api.requestRaw("PATCH", path: "/api/v1/users/\(record.key)", jsonBody: ["isActive": active])
            store.showToast(active ? "Đã mở khóa tài khoản." : "Đã khóa tài khoản.")
            await onChange()
            dismiss()
        }
    }
}

/// Hiển thị các trường có nhãn tiếng Việt; trường chưa có nhãn vẫn xem được ở mục cuối.
struct AdminFieldsSections: View {
    let fields: [String: AnyCodableValue]

    private struct Row: Identifiable {
        let id: String
        let label: String
        let value: String
        /// Mã nội bộ không có ý nghĩa với người dùng, xếp vào mục kỹ thuật.
        var isTechnical: Bool { AdminLabels.label(id) == nil || UUID(uuidString: value) != nil }
    }

    private var rows: [Row] {
        fields.sorted { (AdminLabels.order($0.key), $0.key) < (AdminLabels.order($1.key), $1.key) }.compactMap { key, value in
            let text = AdminValue.display(key, value)
            guard !text.isEmpty, !key.lowercased().contains("avatar"), !text.hasPrefix("data:") else { return nil }
            return Row(id: key, label: AdminLabels.label(key) ?? key, value: text)
        }
    }

    private var nested: [(key: String, items: [[String: AnyCodableValue]])] {
        fields.sorted { $0.key < $1.key }.compactMap { key, value in
            let items = value.objectValue.map { [$0] } ?? (value.arrayValue ?? []).compactMap(\.objectValue)
            return items.allSatisfy(\.isEmpty) ? nil : (key, items)
        }
    }

    var body: some View {
        let known = rows.filter { !$0.isTechnical }
        let other = rows.filter(\.isTechnical)
        if !known.isEmpty {
            Section("Thông tin") {
                ForEach(known) { InfoRow(label: $0.label, value: $0.value).textSelection(.enabled) }
            }
        }
        if !nested.isEmpty {
            Section("Danh sách kèm theo") {
                ForEach(nested, id: \.key) { group in
                    NavigationLink {
                        AdminNestedView(title: AdminLabels.label(group.key) ?? group.key, items: group.items)
                    } label: {
                        LabeledContent(AdminLabels.label(group.key) ?? group.key, value: "\(group.items.count)")
                    }
                }
            }
        }
        if !other.isEmpty {
            Section {
                DisclosureGroup("Dữ liệu kỹ thuật") {
                    ForEach(other) { InfoRow(label: $0.label, value: $0.value).textSelection(.enabled) }
                }
            }
        }
    }
}

private struct AdminNestedView: View {
    let title: String
    let items: [[String: AnyCodableValue]]

    var body: some View {
        List {
            if items.count == 1 {
                AdminFieldsSections(fields: items[0])
            } else {
                ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                    let record = AdminRecord(item, index: index)
                    NavigationLink {
                        List { AdminFieldsSections(fields: item) }
                            .navigationTitle(record.title)
                            .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        AdminRow(record: record)
                    }
                }
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}
