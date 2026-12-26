import SwiftUI
import UIKit

// MARK: - Account Security, 2FA, Security PIN, Passkeys, Sessions
struct SecurityAccountView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    @State private var showChangePass = false
    @State private var showPinSheet = false
    @State private var showDisable2fa = false
    @State private var showRotateBackup = false
    @State private var totpVerifyCode = ""
    @State private var modal2faCode = ""

    var body: some View {
        List {
            if let ov = store.accountOverview {
                Section("Tổng quan bảo mật") {
                    let layers = [
                        ov.twoFactorEnabled ? "2FA" : nil,
                        ov.passkeyCount > 0 ? "Passkey" : nil,
                        ov.securityPinConfigured ? "PIN" : nil
                    ].compactMap { $0 }
                    InfoRow(label: "Mức bảo mật", value: layers.count >= 2 ? "Cao" : (layers.count == 1 ? "Trung bình" : "Cơ bản"))
                    InfoRow(label: "Lớp đã bật", value: layers.isEmpty ? "Chỉ mật khẩu" : layers.joined(separator: ", "))
                    InfoRow(label: "Phiên đang hoạt động", value: "\(ov.activeSessions)")
                    if let cur = ov.currentSession {
                        InfoRow(label: "Phiên hiện tại", value: "\(cur.ip ?? "Nội bộ") • \(Formatters.formatIsoTimestamp(cur.loginTime))")
                    }
                    if let prev = ov.previousLogin {
                        InfoRow(label: "Đăng nhập trước", value: "\(prev.ip ?? "Nội bộ") • \(Formatters.formatIsoTimestamp(prev.loginTime))")
                    }
                }
            }

            Section("Bảo vệ trên iPhone") {
                Toggle(isOn: Binding(
                    get: { store.biometricEnabled },
                    set: { store.setBiometric($0) }
                )) {
                    Label("Khóa ứng dụng bằng \(BiometricAuth.biometryLabel)", systemImage: BiometricAuth.biometrySystemImage)
                }
            }

            Section("Xác thực và bảo vệ tài khoản") {
                Button("Đổi mật khẩu đăng nhập") { showChangePass = true }

                Button {
                    showPinSheet = true
                } label: {
                    HStack {
                        Text("Mã PIN bảo mật 6 chữ số").foregroundStyle(.primary)
                        Spacer()
                        Text(store.securityPinStatus?.configured == true ? "Đã thiết lập" : "Chưa thiết lập")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }

                if store.twoFactorStatus?.enabled == true {
                    HStack {
                        Text("Xác minh 2 bước")
                        Spacer()
                        Text("Đang bật • \(store.twoFactorStatus?.backupCodeCount ?? 0) mã dự phòng")
                            .font(.caption).foregroundStyle(.green)
                    }
                    Button("Tạo lại bộ mã dự phòng") { modal2faCode = ""; showRotateBackup = true }
                    Button("Tắt xác minh 2 bước", role: .destructive) { modal2faCode = ""; showDisable2fa = true }
                } else {
                    Button("Bật xác minh 2 bước") {
                        Task { await store.startTwoFactorEnrollment() }
                    }
                }
            }

            if let enroll = store.twoFactorEnrollment {
                Section("Thiết lập ứng dụng xác thực") {
                    Text("Khóa bí mật: \(enroll.secret)").font(.caption).textSelection(.enabled)
                    Button("Sao chép khóa bí mật") {
                        UIPasteboard.general.string = enroll.secret
                        store.showToast("Đã sao chép khóa bí mật 2FA.")
                    }
                    if let url = URL(string: enroll.otpauthUrl), !enroll.otpauthUrl.isEmpty {
                        Button("Mở ứng dụng xác thực") { openURL(url) }
                    }
                    TextField("Nhập mã 6 số để kích hoạt", text: $totpVerifyCode)
                        .keyboardType(.numberPad)
                        .onChange(of: totpVerifyCode) { _, val in
                            totpVerifyCode = String(val.filter(\.isNumber).prefix(6))
                        }
                    Button("Xác nhận kích hoạt 2FA") {
                        let code = totpVerifyCode
                        totpVerifyCode = ""
                        Task { await store.verifyTwoFactorEnrollment(code: code) }
                    }
                    .disabled(totpVerifyCode.count != 6)
                }
            }

            if !store.latestBackupCodes.isEmpty {
                Section("Mã dự phòng khôi phục") {
                    Text(store.latestBackupCodes.joined(separator: "  •  "))
                        .font(.caption.monospaced())
                        .textSelection(.enabled)
                    Button("Sao chép tất cả mã") {
                        UIPasteboard.general.string = store.latestBackupCodes.joined(separator: "\n")
                        store.showToast("Đã sao chép toàn bộ mã dự phòng.")
                    }
                }
            }

            if let pk = store.passkeys {
                Section("Khóa truy cập Passkey") {
                    Toggle("Yêu cầu Passkey khi ký hợp đồng", isOn: Binding(
                        get: { pk.policy.requireForSigning },
                        set: { next in Task { await store.setPasskeySigningPolicy(next) } }
                    ))
                    ForEach(pk.passkeys) { item in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(item.name.isEmpty ? "Khóa truy cập" : item.name)
                                Text(Formatters.formatIsoTimestamp(item.createdAt)).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button("Xóa", role: .destructive) {
                                Task { await store.deletePasskey(id: item.id) }
                            }
                            .font(.caption)
                        }
                    }
                }
            }

            Section("Phiên đăng nhập đang hoạt động") {
                ForEach(store.sessions) { sess in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(sess.device.isEmpty ? "Thiết bị" : sess.device) • \(sess.browser.isEmpty ? "Ứng dụng" : sess.browser)")
                                .font(.subheadline.weight(.medium))
                            Text("IP: \(sess.ip) • \(Formatters.formatIsoTimestamp(sess.loginTime))")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if sess.current {
                            StatusPill(status: "Hiện tại")
                        } else {
                            Button("Thu hồi", role: .destructive) {
                                Task { await store.revokeSession(key: sess.key) }
                            }
                            .font(.caption)
                        }
                    }
                }
            }
        }
        .navigationTitle("Bảo mật tài khoản")
        .refreshable { await store.loadAccountSecurity() }
        .task { await store.loadAccountSecurity() }
        .sheet(isPresented: $showChangePass) { ChangePasswordSheet() }
        .sheet(isPresented: $showPinSheet) { SecurityPinSheet(isConfigured: store.securityPinStatus?.configured == true) }
        .alert("Tắt xác minh 2 bước", isPresented: $showDisable2fa) {
            TextField("Mã 6 số hiện tại", text: $modal2faCode).keyboardType(.numberPad)
            Button("Tắt 2FA", role: .destructive) {
                let c = modal2faCode
                Task { _ = await store.disableTwoFactor(code: c) }
            }
            Button("Hủy", role: .cancel) {}
        }
        .alert("Tạo lại mã dự phòng 2FA", isPresented: $showRotateBackup) {
            TextField("Mã 6 số hiện tại", text: $modal2faCode).keyboardType(.numberPad)
            Button("Tạo mã mới") {
                let c = modal2faCode
                Task { _ = await store.rotateBackupCodes(code: c) }
            }
            Button("Hủy", role: .cancel) {}
        }
    }
}

private struct ChangePasswordSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var oldP = ""
    @State private var newP = ""
    @State private var confirmP = ""
    @State private var err: String?

    var body: some View {
        NavigationStack {
            Form {
                SecureField("Mật khẩu hiện tại", text: $oldP)
                SecureField("Mật khẩu mới tối thiểu 8 ký tự", text: $newP)
                SecureField("Nhập lại mật khẩu mới", text: $confirmP)
                if let err { Text(err).foregroundStyle(.red).font(.footnote) }
            }
            .navigationTitle("Đổi mật khẩu")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Cập nhật") {
                        if newP.count < 8 { err = "Mật khẩu mới cần tối thiểu 8 ký tự." }
                        else if newP != confirmP { err = "Xác nhận mật khẩu chưa khớp." }
                        else {
                            Task { if await store.changePassword(oldPass: oldP, newPass: newP, confirmPass: confirmP) { dismiss() } }
                        }
                    }
                }
            }
        }
    }
}

private struct SecurityPinSheet: View {
    let isConfigured: Bool
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var curSecret = ""
    @State private var pin = ""
    @State private var confirmPin = ""

    var body: some View {
        NavigationStack {
            Form {
                SecureField(isConfigured ? "Mã PIN hiện tại 6 số" : "Mật khẩu đăng nhập hiện tại", text: $curSecret)
                    .keyboardType(isConfigured ? .numberPad : .default)
                SecureField("Mã PIN mới 6 chữ số", text: $pin)
                    .keyboardType(.numberPad)
                    .onChange(of: pin) { _, v in pin = String(v.filter(\.isNumber).prefix(6)) }
                SecureField("Nhập lại mã PIN mới", text: $confirmPin)
                    .keyboardType(.numberPad)
                    .onChange(of: confirmPin) { _, v in confirmPin = String(v.filter(\.isNumber).prefix(6)) }
            }
            .navigationTitle(isConfigured ? "Đổi mã PIN" : "Thiết lập mã PIN")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Lưu") {
                        Task {
                            let ok = await store.saveSecurityPin(
                                pin: pin,
                                confirmPin: confirmPin,
                                currentPin: isConfigured ? curSecret : nil,
                                currentPassword: isConfigured ? nil : curSecret
                            )
                            if ok { dismiss() }
                        }
                    }
                    .disabled(pin.count != 6 || pin != confirmPin || curSecret.isEmpty)
                }
            }
        }
    }
}

// MARK: - Activity Logs
struct ActivityLogsView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        List {
            if store.activities.isEmpty {
                Text("Chưa có nhật ký hoạt động.").foregroundStyle(.secondary)
            } else {
                ForEach(store.activities) { act in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(act.action).font(.subheadline.weight(.semibold))
                        if !act.detail.isEmpty { Text(act.detail).font(.caption) }
                        Text("\(act.module) • \(act.timestamp)").font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle("Nhật ký hoạt động")
        .refreshable { await store.loadAccountSecurity() }
        .task { await store.loadAccountSecurity() }
    }
}

// MARK: - eKYC Identity Verification
struct EkycView: View {
    @Environment(AppStore.self) private var store
    @State private var idNumber = ""
    @State private var fullName = ""
    @State private var birthDate = Date()
    @State private var gender = "Nam"
    @State private var residence = ""
    @State private var consent = false

    var body: some View {
        Form {
            Section("Trạng thái định danh điện tử") {
                StatusPill(
                    status: store.ekycStatus?.verified == true ? "Đã xác thực eKYC" :
                        (store.ekycToken != nil ? "Đang chờ xác thực" : "Sẵn sàng xác thực")
                )
            }
            Section("Thông tin CCCD gắn chip") {
                TextField("Số CCCD 12 chữ số", text: $idNumber)
                    .keyboardType(.numberPad)
                    .onChange(of: idNumber) { _, v in idNumber = String(v.filter(\.isNumber).prefix(12)) }
                TextField("Họ và tên trên CCCD", text: $fullName)
                DatePicker("Ngày sinh", selection: $birthDate, displayedComponents: .date)
                Picker("Giới tính", selection: $gender) {
                    Text("Nam").tag("Nam")
                    Text("Nữ").tag("Nữ")
                }
                TextField("Nơi thường trú", text: $residence, axis: .vertical).lineLimit(2...4)
                Toggle("Tôi đồng ý cho doanh nghiệp xử lý dữ liệu định danh điện tử", isOn: $consent)
            }
            Section {
                Button("Gửi xác thực eKYC") {
                    Task {
                        await store.verifyEkycDirect(
                            idNumber: idNumber,
                            fullName: fullName.trimmingCharacters(in: .whitespaces),
                            birthDate: Formatters.dateToIso(birthDate),
                            gender: gender,
                            residence: residence.trimmingCharacters(in: .whitespaces)
                        )
                    }
                }
                .disabled(!consent || idNumber.count != 12 || fullName.trimmingCharacters(in: .whitespaces).isEmpty)

                Button("Rút đồng ý và xóa dữ liệu sinh trắc học", role: .destructive) {
                    Task { await store.withdrawEkyc(reason: "Nhân viên yêu cầu rút đồng ý xử lý sinh trắc học trên iPhone") }
                }
            }
        }
        .navigationTitle("Xác thực eKYC")
        .onAppear {
            if idNumber.isEmpty { idNumber = store.profile.idNumber }
            if fullName.isEmpty && store.profile.resolvedName != "Chưa cập nhật" { fullName = store.profile.resolvedName }
            if residence.isEmpty { residence = store.profile.address }
            if !store.profile.birthDate.isEmpty { birthDate = Formatters.isoToDate(store.profile.birthDate) }
            if !store.profile.gender.isEmpty { gender = store.profile.gender }
        }
    }
}

// MARK: - Appearance & Server Settings
struct AppearanceServerView: View {
    @Environment(AppStore.self) private var store
    @State private var urlInput = ""
    @State private var testResult: (Bool, String)?

    var body: some View {
        Form {
            Section("Giao diện mặc định iPhone") {
                Picker("Chế độ hiển thị", selection: Binding(
                    get: { store.appearance },
                    set: { store.setAppearance($0) }
                )) {
                    ForEach(AppearancePreference.allCases) { mode in
                        Text(mode.label).tag(mode)
                    }
                }
                Text("Sử dụng hiệu ứng kính mờ Liquid Glass mặc định của Apple và hệ thống màu gốc iOS.")
                    .font(.caption).foregroundStyle(.secondary)
            }

            Section("Địa chỉ máy chủ ERP") {
                TextField("https://erp.congty.vn", text: $urlInput)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                HStack {
                    Button("Kiểm tra") {
                        Task { testResult = await store.testServerConnection(urlInput) }
                    }
                    Spacer()
                    Button("Lưu URL") {
                        let saved = store.saveServerUrl(urlInput)
                        urlInput = saved
                        testResult = (true, "Đã lưu: \(saved)")
                    }
                }
                if let res = testResult {
                    Text(res.1).font(.caption).foregroundStyle(res.0 ? .green : .red)
                }
            }

            Section("Thông tin ứng dụng") {
                InfoRow(label: "Phiên bản", value: "2.0.0")
                InfoRow(label: "Mã gói", value: "vn.kiyo.employee")
                InfoRow(label: "Kiến trúc", value: "Swift Native • SwiftUI Liquid Glass • Apple SDK")
            }
        }
        .navigationTitle("Giao diện và máy chủ")
        .onAppear { urlInput = store.serverUrl }
    }
}
