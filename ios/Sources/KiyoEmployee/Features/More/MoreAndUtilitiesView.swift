import SwiftUI
import PhotosUI
import UniformTypeIdentifiers
import UIKit

// MARK: - More Hub (Native iOS Inset Grouped List)
struct MoreHubView: View {
    @Environment(AppStore.self) private var store
    @State private var confirmLogout = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink(destination: ProfileDetailView()) {
                        HStack(spacing: 12) {
                            ZStack {
                                Circle().fill(Color.accentColor.opacity(0.16))
                                Text(String(store.profile.resolvedName.prefix(1)).uppercased())
                                    .font(.headline)
                                    .foregroundStyle(.tint)
                            }
                            .frame(width: 44, height: 44)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(store.profile.resolvedName).font(.headline)
                                Text("\(store.profile.resolvedCode) • \(store.currentUser?.email ?? "")")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }

                if store.currentUser?.isDelegated == true {
                    Section("Quản lý") {
                        NavigationLink(destination: AdminMenuView()) {
                            Label("Chức năng quản lý", systemImage: "square.stack.3d.up")
                        }
                        NavigationLink(destination: ApprovalsView()) {
                            Label("Duyệt yêu cầu", systemImage: "checkmark.seal")
                        }
                    }
                }

                Section("Tiện ích") {
                    NavigationLink(destination: ProfileDetailView()) {
                        Label("Hồ sơ cá nhân", systemImage: "person.text.rectangle")
                    }
                    NavigationLink(destination: MeetingRoomsView()) {
                        Label("Đặt phòng họp", systemImage: "door.left.hand.open")
                    }
                    NavigationLink(destination: BusinessTravelView()) {
                        Label("Đề xuất công tác", systemImage: "airplane.departure")
                    }
                    NavigationLink(destination: SupportTicketView()) {
                        Label("Hỗ trợ kỹ thuật IT", systemImage: "wrench.and.screwdriver")
                    }
                    NavigationLink(destination: AssetsView()) {
                        Label("Tài sản được giao", systemImage: "laptopcomputer")
                    }
                    NavigationLink(destination: FilesView()) {
                        Label("Kho tài liệu cá nhân", systemImage: "folder")
                    }
                    NavigationLink(destination: NotificationsView()) {
                        HStack {
                            Label("Thông báo", systemImage: "bell")
                            Spacer()
                            if store.unreadNotificationsCount > 0 {
                                Text("\(store.unreadNotificationsCount)")
                                    .font(.caption2.weight(.bold))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 7).padding(.vertical, 2)
                                    .background(.red, in: Capsule())
                            }
                        }
                    }
                    NavigationLink(destination: DirectoryView()) {
                        Label("Danh bạ nhân viên", systemImage: "person.2")
                    }
                    NavigationLink(destination: EkycView()) {
                        Label("Xác thực danh tính eKYC", systemImage: "checkmark.shield")
                    }
                }

                Section("Tài khoản và hệ thống") {
                    NavigationLink(destination: SecurityAccountView()) {
                        Label("Bảo mật tài khoản", systemImage: "lock.shield")
                    }
                    NavigationLink(destination: ActivityLogsView()) {
                        Label("Nhật ký hoạt động tài khoản", systemImage: "clock.arrow.circlepath")
                    }
                    NavigationLink(destination: AppearanceServerView()) {
                        Label("Giao diện và máy chủ", systemImage: "gearshape")
                    }
                }

                Section {
                    Button(role: .destructive) {
                        confirmLogout = true
                    } label: {
                        Label("Đăng xuất", systemImage: "rectangle.portrait.and.arrow.right")
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Thêm")
            .confirmationDialog("Đăng xuất tài khoản?", isPresented: $confirmLogout, titleVisibility: .visible) {
                Button("Đăng xuất", role: .destructive) { Task { await store.logout() } }
                Button("Hủy", role: .cancel) {}
            } message: {
                Text("Phiên đăng nhập trên thiết bị này sẽ kết thúc và xóa dữ liệu phiên cục bộ.")
            }
        }
    }
}

// MARK: - Full Employee Profile
struct ProfileDetailView: View {
    @Environment(AppStore.self) private var store
    @State private var showEdit = false
    @State private var selectedPhoto: PhotosPickerItem?

    var body: some View {
        let p = store.profile
        List {
            Section {
                VStack(spacing: 10) {
                    ZStack {
                        Circle().fill(Color.accentColor.opacity(0.16))
                        Text(String(p.resolvedName.prefix(1)).uppercased())
                            .font(.largeTitle.weight(.semibold))
                            .foregroundStyle(.tint)
                    }
                    .frame(width: 80, height: 80)

                    Text(p.resolvedName).font(.title3.weight(.semibold))
                    Text("\(p.resolvedCode) • \(p.position.isEmpty ? "Nhân viên" : p.position)")
                        .font(.subheadline).foregroundStyle(.secondary)
                    StatusPill(status: p.status.isEmpty ? "Chính thức" : p.status)

                    HStack(spacing: 12) {
                        PhotosPicker(selection: $selectedPhoto, matching: .images) {
                            Label("Đổi ảnh", systemImage: "camera")
                        }
                        .nativeGlassButton()
                        .onChange(of: selectedPhoto) { _, item in
                            Task {
                                if let data = try? await item?.loadTransferable(type: Data.self) {
                                    await store.updateAvatar(base64DataUri: "data:image/jpeg;base64,\(data.base64EncodedString())")
                                }
                            }
                        }

                        Button { showEdit = true } label: {
                            Label("Cập nhật", systemImage: "pencil")
                        }
                        .nativeGlassProminentButton()
                    }
                    .padding(.top, 4)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
            }

            Section("Thông tin công việc") {
                InfoRow(label: "Mã nhân viên", value: p.resolvedCode)
                InfoRow(label: "Phòng ban", value: p.resolvedDept)
                InfoRow(label: "Chức danh", value: p.position)
                InfoRow(label: "Ngày vào làm", value: Formatters.formatIsoDate(p.joinDate))
                InfoRow(label: "Quản lý trực tiếp", value: p.manager)
            }

            Section("Thông tin cá nhân") {
                InfoRow(label: "Ngày sinh", value: Formatters.formatIsoDate(p.birthDate))
                InfoRow(label: "Giới tính", value: p.gender)
                InfoRow(label: "Quốc tịch", value: p.nationality)
                InfoRow(label: "Dân tộc", value: p.ethnicity)
                InfoRow(label: "Tôn giáo", value: p.religion)
                InfoRow(label: "Tình trạng hôn nhân", value: p.maritalStatus)
                InfoRow(label: "Số người phụ thuộc", value: "\(p.dependentsCount)")
            }

            Section("Liên hệ và pháp lý") {
                InfoRow(label: "Email", value: p.email)
                InfoRow(label: "Số điện thoại", value: p.phone)
                InfoRow(label: "Địa chỉ hiện tại", value: p.address)
                InfoRow(label: "Địa chỉ thường trú", value: p.permanentAddress)
                InfoRow(label: "CCCD / Hộ chiếu", value: p.idNumber)
                InfoRow(label: "Ngày cấp CCCD", value: Formatters.formatIsoDate(p.idIssueDate))
                InfoRow(label: "Nơi cấp CCCD", value: p.idIssuePlace)
                InfoRow(label: "Mã số thuế TNCN", value: p.taxCode)
                InfoRow(label: "Số sổ BHXH", value: p.insuranceNumber)
            }

            Section("Học vấn và liên hệ khẩn cấp") {
                InfoRow(label: "Trình độ học vấn", value: p.educationLevel)
                InfoRow(label: "Chuyên ngành", value: p.major)
                InfoRow(label: "Người liên hệ khẩn cấp", value: p.emergencyName)
                InfoRow(label: "Quan hệ", value: p.emergencyRelation)
                InfoRow(label: "SĐT khẩn cấp", value: p.emergencyPhone)
            }

            Section("Tài khoản nhận lương") {
                InfoRow(label: "Ngân hàng", value: p.bankName)
                InfoRow(label: "Số tài khoản", value: p.bankAccount)
                InfoRow(label: "Chủ tài khoản", value: p.accountHolder)
            }
        }
        .navigationTitle("Hồ sơ cá nhân")
        .refreshable { await store.loadProfile() }
        .task { await store.loadProfile(silent: true) }
        .sheet(isPresented: $showEdit) { EditProfileFullSheet(profile: p) }
    }
}

private struct EditProfileFullSheet: View {
    let profile: EmployeeProfile
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var phone: String
    @State private var birthDate: Date
    @State private var gender: String
    @State private var nationality: String
    @State private var ethnicity: String
    @State private var religion: String
    @State private var maritalStatus: String
    @State private var dependents: Int
    @State private var address: String
    @State private var permAddress: String
    @State private var idNumber: String
    @State private var idIssueDate: Date
    @State private var idIssuePlace: String
    @State private var taxCode: String
    @State private var insuranceNum: String
    @State private var education: String
    @State private var major: String
    @State private var emergName: String
    @State private var emergRel: String
    @State private var emergPhone: String
    @State private var bankName: String
    @State private var bankAcc: String
    @State private var bankHolder: String

    init(profile: EmployeeProfile) {
        self.profile = profile
        _phone = State(initialValue: profile.phone)
        _birthDate = State(initialValue: Formatters.isoToDate(profile.birthDate))
        _gender = State(initialValue: profile.gender.isEmpty ? "Nam" : profile.gender)
        _nationality = State(initialValue: profile.nationality)
        _ethnicity = State(initialValue: profile.ethnicity)
        _religion = State(initialValue: profile.religion)
        _maritalStatus = State(initialValue: profile.maritalStatus)
        _dependents = State(initialValue: profile.dependentsCount)
        _address = State(initialValue: profile.address)
        _permAddress = State(initialValue: profile.permanentAddress)
        _idNumber = State(initialValue: profile.idNumber)
        _idIssueDate = State(initialValue: Formatters.isoToDate(profile.idIssueDate))
        _idIssuePlace = State(initialValue: profile.idIssuePlace)
        _taxCode = State(initialValue: profile.taxCode)
        _insuranceNum = State(initialValue: profile.insuranceNumber)
        _education = State(initialValue: profile.educationLevel)
        _major = State(initialValue: profile.major)
        _emergName = State(initialValue: profile.emergencyName)
        _emergRel = State(initialValue: profile.emergencyRelation)
        _emergPhone = State(initialValue: profile.emergencyPhone)
        _bankName = State(initialValue: profile.bankName)
        _bankAcc = State(initialValue: profile.bankAccount)
        _bankHolder = State(initialValue: profile.accountHolder.isEmpty ? profile.resolvedName.uppercased() : profile.accountHolder)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Thông tin cơ bản") {
                    TextField("Số điện thoại", text: $phone).keyboardType(.phonePad)
                    DatePicker("Ngày sinh", selection: $birthDate, displayedComponents: .date)
                    Picker("Giới tính", selection: $gender) {
                        Text("Nam").tag("Nam")
                        Text("Nữ").tag("Nữ")
                        Text("Khác").tag("Khác")
                    }
                    TextField("Quốc tịch", text: $nationality)
                    TextField("Dân tộc", text: $ethnicity)
                    TextField("Tôn giáo", text: $religion)
                    TextField("Tình trạng hôn nhân", text: $maritalStatus)
                    Stepper("Người phụ thuộc: \(dependents)", value: $dependents, in: 0...20)
                }
                Section("Địa chỉ và giấy tờ") {
                    TextField("Địa chỉ hiện tại", text: $address)
                    TextField("Địa chỉ thường trú", text: $permAddress)
                    TextField("Số CCCD", text: $idNumber)
                    DatePicker("Ngày cấp CCCD", selection: $idIssueDate, displayedComponents: .date)
                    TextField("Nơi cấp CCCD", text: $idIssuePlace)
                    TextField("Mã số thuế TNCN", text: $taxCode)
                    TextField("Số sổ BHXH", text: $insuranceNum)
                }
                Section("Học vấn và khẩn cấp") {
                    TextField("Trình độ học vấn", text: $education)
                    TextField("Chuyên ngành", text: $major)
                    TextField("Người liên hệ khẩn cấp", text: $emergName)
                    TextField("Quan hệ", text: $emergRel)
                    TextField("SĐT khẩn cấp", text: $emergPhone).keyboardType(.phonePad)
                }
                Section("Tài khoản nhận lương") {
                    TextField("Ngân hàng", text: $bankName)
                    TextField("Số tài khoản", text: $bankAcc)
                    TextField("Chủ tài khoản", text: $bankHolder)
                }
            }
            .navigationTitle("Cập nhật hồ sơ")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Lưu") {
                        let fields: [String: Any] = [
                            "birthDate": Formatters.dateToIso(birthDate),
                            "gender": gender,
                            "nationality": nationality,
                            "ethnicity": ethnicity,
                            "religion": religion,
                            "maritalStatus": maritalStatus,
                            "dependentsCount": dependents,
                            "currentAddress": address,
                            "hkttAddress": permAddress,
                            "docNumber": idNumber,
                            "idNumber": idNumber,
                            "docIssueDate": Formatters.dateToIso(idIssueDate),
                            "docIssuePlace": idIssuePlace,
                            "taxCode": taxCode,
                            "insuranceNumber": insuranceNum,
                            "educationLevel": education,
                            "major": major,
                            "emergencyName": emergName,
                            "emergencyRelation": emergRel,
                            "emergencyPhone": emergPhone,
                            "bankName": bankName,
                            "bankAccount": bankAcc,
                            "accountHolder": bankHolder
                        ]
                        Task {
                            if await store.updateProfileFull(phone: phone, fields: fields) { dismiss() }
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Assets
struct AssetsView: View {
    @Environment(AppStore.self) private var store
    @State private var reportingAsset: EmployeeAssetItem?
    @State private var issueAction = "Bảo trì sửa chữa"
    @State private var issueNote = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                if store.assets.isEmpty {
                    EmptyStateCard(systemImage: "laptopcomputer", title: "Chưa có tài sản nào được bàn giao", subtitle: "Thiết bị công ty cấp phát cho bạn sẽ hiển thị tại đây.")
                } else {
                    ForEach(store.assets) { asset in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(asset.code).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                                Spacer()
                                StatusPill(status: asset.status ?? "Đang sử dụng")
                            }
                            Text(asset.name).font(.headline)
                            Text("Loại: \(asset.category) • Serial: \(asset.serial ?? "—")").font(.caption).foregroundStyle(.secondary)
                            Text("Ngày bàn giao: \(Formatters.formatIsoDate(asset.handoverDate)) • Tình trạng: \(asset.condition ?? "Tốt")").font(.caption)
                            HStack {
                                Spacer()
                                Button("Báo lỗi IT") {
                                    reportingAsset = asset
                                    issueNote = ""
                                }
                                .nativeGlassButton()
                            }
                        }
                        .padding(14)
                        .nativeGlassCard(cornerRadius: 18)
                    }
                }
            }
            .padding(16)
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle("Tài sản được giao")
        .refreshable { await store.loadAssets() }
        .task { await store.loadAssets() }
        .sheet(item: $reportingAsset) { asset in
            NavigationStack {
                Form {
                    Text(asset.name).font(.headline)
                    Picker("Loại yêu cầu", selection: $issueAction) {
                        ForEach(["Bảo trì sửa chữa", "Đổi mới thiết bị", "Nâng cấp cấu hình", "Hoàn trả lại công ty"], id: \.self) {
                            Text($0).tag($0)
                        }
                    }
                    TextField("Mô tả sự cố", text: $issueNote, axis: .vertical).lineLimit(3...6)
                }
                .navigationTitle("Hỗ trợ tài sản \(asset.code)")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Hủy") { reportingAsset = nil } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Gửi") {
                            Task {
                                let ok = await store.createSupportTicket(
                                    title: "\(issueAction) tài sản \(asset.code)",
                                    category: "Thiết bị phần cứng",
                                    priority: "Trung bình",
                                    description: "\(issueNote)\nTài sản: \(asset.code) - \(asset.name)"
                                )
                                if ok { reportingAsset = nil }
                            }
                        }
                        .disabled(issueNote.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
        }
    }
}

// MARK: - Personal Cloud Drive
struct FilesView: View {
    @Environment(AppStore.self) private var store
    @State private var search = ""
    @State private var showCreateFolder = false
    @State private var newFolderName = ""
    @State private var showFileImporter = false
    @State private var renamingNode: StoredFileNode?
    @State private var renameInput = ""
    @State private var previewImageData: (String, Data)?
    @State private var shareNode: StoredFileNode?
    @State private var shareInfo: FileShareInfo?

    var body: some View {
        let visible = store.files.filter {
            search.trimmingCharacters(in: .whitespaces).isEmpty ||
            $0.name.localizedCaseInsensitiveContains(search.trimmingCharacters(in: .whitespaces))
        }

        List {
            if let q = store.storageQuota {
                Section("Dung lượng lưu trữ") {
                    let limit = Int64((q.quotaGB ?? 2.0) * 1024 * 1024 * 1024)
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("Đã dùng")
                            Spacer()
                            Text(q.limited ? "\(Formatters.formatBytes(q.usedBytes)) / \(Formatters.formatCleanNumber(q.quotaGB ?? 2.0)) GB" : "\(Formatters.formatBytes(q.usedBytes)) • Không giới hạn")
                                .font(.caption.weight(.medium))
                        }
                        if q.limited && limit > 0 {
                            ProgressView(value: Double(q.usedBytes), total: Double(limit))
                        }
                    }
                }
            }

            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(Array(store.fileBreadcrumbs.enumerated()), id: \.offset) { idx, crumb in
                            Button(crumb.title) {
                                Task { await store.navigateBreadcrumb(index: idx) }
                            }
                            .font(.caption.weight(.medium))
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .background(.quaternary, in: Capsule())
                        }
                    }
                }
            }

            Section("Tệp và thư mục") {
                if visible.isEmpty {
                    Text("Thư mục trống").foregroundStyle(.secondary)
                } else {
                    ForEach(visible) { node in
                        Button {
                            Task {
                                if node.isDir {
                                    await store.openFolder(node)
                                } else if let data = await store.downloadFileData(id: node.id) {
                                    if node.mime?.hasPrefix("image/") == true {
                                        previewImageData = (node.name, data)
                                    } else {
                                        store.showToast("Đã tải xong \(node.name).")
                                    }
                                }
                            }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: node.isDir ? "folder.fill" : (node.mime?.hasPrefix("image/") == true ? "photo" : "doc.fill"))
                                    .foregroundStyle(node.isDir ? Color.accentColor : Color.secondary)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(node.name).foregroundStyle(.primary).lineLimit(1)
                                    Text(node.isDir ? "Thư mục" : "\(Formatters.formatBytes(node.sizeBytes)) • \(Formatters.formatIsoDate(node.updatedAt))")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                            }
                        }
                        .contextMenu {
                            if !node.isDir {
                                Button("Quản lý chia sẻ", systemImage: "link") {
                                    Task {
                                        shareInfo = await store.getFileShare(id: node.id)
                                        shareNode = node
                                    }
                                }
                            }
                            if !node.isProtected {
                                Button("Đổi tên", systemImage: "pencil") {
                                    renameInput = node.name
                                    renamingNode = node
                                }
                                Button("Xóa", systemImage: "trash", role: .destructive) {
                                    Task { await store.deleteFile(id: node.id) }
                                }
                            }
                        }
                    }
                }
            }
        }
        .searchable(text: $search, prompt: "Tìm tệp hoặc thư mục")
        .navigationTitle("Kho tài liệu")
        .refreshable { await store.loadFiles() }
        .task { await store.loadFiles() }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { showCreateFolder = true } label: { Image(systemName: "folder.badge.plus") }
                Button { showFileImporter = true } label: { Image(systemName: "arrow.up.doc") }
            }
        }
        .fileImporter(isPresented: $showFileImporter, allowedContentTypes: [.item]) { result in
            if case .success(let url) = result {
                let accessed = url.startAccessingSecurityScopedResource()
                defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                if let data = try? Data(contentsOf: url) {
                    Task { await store.uploadFile(data: data, fileName: url.lastPathComponent, mimeType: "application/octet-stream") }
                }
            }
        }
        .alert("Tạo thư mục mới", isPresented: $showCreateFolder) {
            TextField("Tên thư mục", text: $newFolderName)
            Button("Tạo") {
                let name = newFolderName.trimmingCharacters(in: .whitespaces)
                newFolderName = ""
                if !name.isEmpty { Task { _ = await store.createFolder(name: name) } }
            }
            Button("Hủy", role: .cancel) { newFolderName = "" }
        }
        .alert("Đổi tên", isPresented: Binding(get: { renamingNode != nil }, set: { if !$0 { renamingNode = nil } })) {
            TextField("Tên mới", text: $renameInput)
            Button("Lưu") {
                if let n = renamingNode {
                    Task { _ = await store.renameFile(id: n.id, newName: renameInput) }
                }
                renamingNode = nil
            }
            Button("Hủy", role: .cancel) { renamingNode = nil }
        }
        .sheet(isPresented: Binding(get: { previewImageData != nil }, set: { if !$0 { previewImageData = nil } })) {
            if let (name, data) = previewImageData, let uiImg = UIImage(data: data) {
                NavigationStack {
                    Image(uiImage: uiImg)
                        .resizable()
                        .scaledToFit()
                        .padding()
                        .navigationTitle(name)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { previewImageData = nil } } }
                }
            }
        }
        .sheet(item: $shareNode) { node in
            NavigationStack {
                Form {
                    Section("Trạng thái chia sẻ") {
                        Text(node.name).font(.headline)
                        StatusPill(status: shareInfo?.isActive == true ? "Đang bật chia sẻ" : "Đang tắt chia sẻ")
                        if let s = shareInfo, s.isActive, !s.url.isEmpty {
                            let fullUrl = "\(store.serverUrl)\(s.url)"
                            Text(fullUrl).font(.caption).textSelection(.enabled)
                            Button("Sao chép liên kết") {
                                UIPasteboard.general.string = fullUrl
                                store.showToast("Đã sao chép liên kết chia sẻ.")
                            }
                            Button("Đổi liên kết mới") {
                                Task { shareInfo = await store.toggleFileShare(id: node.id, active: true, regenerate: true) }
                            }
                        }
                    }
                    Section {
                        Button(shareInfo?.isActive == true ? "Tắt chia sẻ" : "Bật chia sẻ") {
                            Task {
                                shareInfo = await store.toggleFileShare(id: node.id, active: !(shareInfo?.isActive == true))
                            }
                        }
                    }
                }
                .navigationTitle("Chia sẻ tệp")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { shareNode = nil } } }
            }
        }
    }
}

// MARK: - Notifications & Directory
struct NotificationsView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        List {
            if store.notifications.isEmpty {
                Text("Không có thông báo nào.").foregroundStyle(.secondary)
            } else {
                ForEach(store.notifications) { item in
                    Button {
                        if item.isUnread { Task { await store.markNotificationRead(id: item.resolvedId) } }
                    } label: {
                        HStack(alignment: .top, spacing: 12) {
                            Image(systemName: item.isUnread ? "bell.badge.fill" : "bell")
                                .foregroundStyle(item.isUnread ? Color.accentColor : Color.secondary)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.title).font(.subheadline.weight(item.isUnread ? .semibold : .regular)).foregroundStyle(.primary)
                                Text(item.message).font(.caption).foregroundStyle(.secondary)
                                Text(item.time.isEmpty ? Formatters.formatIsoTimestamp(item.createdAt) : item.time)
                                    .font(.caption2).foregroundStyle(.tertiary)
                            }
                        }
                    }
                    .swipeActions {
                        Button("Xóa", role: .destructive) {
                            Task { await store.deleteNotification(id: item.resolvedId) }
                        }
                    }
                }
            }
        }
        .navigationTitle("Thông báo")
        .refreshable { await store.loadNotifications() }
        .task { await store.loadNotifications() }
        .toolbar {
            if store.unreadNotificationsCount > 0 {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Đọc tất cả") { Task { await store.markAllNotificationsRead() } }
                }
            }
        }
    }
}

struct DirectoryView: View {
    @Environment(AppStore.self) private var store
    @State private var query = ""

    var body: some View {
        List(store.directory) { emp in
            HStack(spacing: 12) {
                ZStack {
                    Circle().fill(Color.accentColor.opacity(0.16))
                    Text(String(emp.resolvedName.prefix(1)).uppercased())
                        .font(.subheadline.weight(.semibold)).foregroundStyle(.tint)
                }
                .frame(width: 40, height: 40)

                VStack(alignment: .leading, spacing: 2) {
                    Text(emp.resolvedName).font(.subheadline.weight(.semibold))
                    Text("\(emp.resolvedCode) • \(emp.position.isEmpty ? "Nhân viên" : emp.position) • \(emp.resolvedDept)")
                        .font(.caption).foregroundStyle(.secondary)
                    Text(emp.email).font(.caption2).foregroundStyle(.tertiary)
                }
                Spacer()
                StatusPill(status: emp.status.isEmpty ? "Chính thức" : emp.status)
            }
        }
        .searchable(text: $query, prompt: "Tìm đồng nghiệp theo tên, mã NV, phòng ban")
        .onChange(of: query) { _, val in Task { await store.loadDirectory(query: val) } }
        .navigationTitle("Danh bạ nhân viên")
        .task { await store.loadDirectory() }
    }
}
