import SwiftUI

struct LoginView: View {
    @Environment(AppStore.self) private var store
    @State private var email: String = ""
    @State private var password: String = ""
    @State private var mfaCode: String = ""
    @State private var showServerConfig = false
    @State private var serverInput: String = ""
    @State private var serverStatus: (Bool, String)?
    @State private var testingServer = false
    @State private var showActivation = false

    private var mfaPendingUser: AuthUser? {
        if case .mfaChallenge(_, let user) = store.authState { return user }
        return nil
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    VStack(spacing: 10) {
                        Image(systemName: "building.2.fill")
                            .font(.system(size: 46))
                            .foregroundStyle(.tint)
                            .padding(20)
                            .nativeGlassCard(cornerRadius: 24)
                            .accessibilityHidden(true)

                        Text("KIYO ERP")
                            .font(.largeTitle.weight(.bold))

                        Text(subtitleMessage)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    .padding(.top, 24)

                    if let err = store.loginError, !err.isEmpty {
                        Label(err, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(14)
                            .background(.red.opacity(0.12), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }

                    VStack(spacing: 14) {
                        if mfaPendingUser != nil {
                            TextField("Mã xác thực 6 số hoặc mã dự phòng", text: $mfaCode)
                                .textFieldStyle(.roundedBorder)
                                .textInputAutocapitalization(.characters)
                                .autocorrectionDisabled()

                            Button {
                                Task { await store.verifyMfa(code: mfaCode) }
                            } label: {
                                if store.isLoading {
                                    ProgressView().frame(maxWidth: .infinity)
                                } else {
                                    Text("Xác minh đăng nhập").frame(maxWidth: .infinity)
                                }
                            }
                            .nativeGlassProminentButton()
                            .controlSize(.large)
                            .disabled(store.isLoading || mfaCode.trimmingCharacters(in: .whitespaces).isEmpty)

                            Button("Quay lại đăng nhập") {
                                mfaCode = ""
                                store.cancelMfa()
                            }
                            .buttonStyle(.borderless)
                        } else {
                            TextField("Email hoặc mã nhân viên", text: $email)
                                .textFieldStyle(.roundedBorder)
                                .keyboardType(.emailAddress)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()

                            SecureField("Mật khẩu", text: $password)
                                .textFieldStyle(.roundedBorder)
                                .submitLabel(.go)
                                .onSubmit(signIn)

                            Button {
                                signIn()
                            } label: {
                                if store.isLoading {
                                    ProgressView().frame(maxWidth: .infinity)
                                } else {
                                    Text("Đăng nhập").frame(maxWidth: .infinity)
                                }
                            }
                            .nativeGlassProminentButton()
                            .controlSize(.large)
                            .disabled(store.isLoading || email.trimmingCharacters(in: .whitespaces).isEmpty || password.isEmpty)

                            HStack {
                                Button("Kích hoạt tài khoản") { showActivation = true }
                                    .font(.subheadline)
                                Spacer()
                                Button {
                                    withAnimation(.snappy) { showServerConfig.toggle() }
                                } label: {
                                    Label("Máy chủ", systemImage: "server.rack")
                                        .font(.subheadline)
                                }
                            }
                        }
                    }
                    .padding(20)
                    .nativeGlassCard(cornerRadius: 24)

                    if showServerConfig {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Cấu hình máy chủ ERP")
                                .font(.headline)
                            TextField("192.168.1.10:3001", text: $serverInput)
                                .textFieldStyle(.roundedBorder)
                                .keyboardType(.URL)
                                .submitLabel(.done)
                                .onSubmit(testServer)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()

                            HStack(spacing: 10) {
                                Button {
                                    testServer()
                                } label: {
                                    Text(testingServer ? "Đang kiểm tra..." : "Kiểm tra")
                                        .frame(maxWidth: .infinity)
                                }
                                .nativeGlassButton()
                                .disabled(testingServer || serverInput.trimmingCharacters(in: .whitespaces).isEmpty)

                                Button {
                                    let saved = store.saveServerUrl(serverInput)
                                    serverInput = saved
                                    serverStatus = (true, "Đã lưu: \(saved)")
                                } label: {
                                    Text("Lưu địa chỉ").frame(maxWidth: .infinity)
                                }
                                .nativeGlassProminentButton()
                            }

                            if let status = serverStatus {
                                Text(status.1)
                                    .font(.caption)
                                    .foregroundStyle(status.0 ? .green : .red)
                            }
                        }
                        .padding(18)
                        .nativeGlassCard(cornerRadius: 20)
                    } else {
                        Text("Máy chủ: \(store.serverUrl)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color(.systemGroupedBackground))
            .onAppear {
                if email.isEmpty { email = store.store.getLastEmail() }
                if serverInput.isEmpty { serverInput = store.store.hasServerBaseUrl ? store.serverUrl : "" }
                if !store.store.hasServerBaseUrl { showServerConfig = true }
            }
            .sheet(isPresented: $showActivation) {
                AccountActivationSheet()
            }
        }
    }

    private func signIn() {
        guard !store.isLoading, !email.trimmingCharacters(in: .whitespaces).isEmpty, !password.isEmpty else { return }
        guard !serverInput.trimmingCharacters(in: .whitespaces).isEmpty else {
            showServerConfig = true
            store.loginError = "Nhập địa chỉ máy chủ ERP trước khi đăng nhập."
            return
        }
        store.saveServerUrl(serverInput)
        Task { await store.login(email: email, password: password) }
    }

    private func testServer() {
        guard !testingServer, !serverInput.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        testingServer = true
        serverStatus = nil
        Task {
            serverStatus = await store.testServerConnection(serverInput)
            testingServer = false
        }
    }

    private var subtitleMessage: String {
        if let u = mfaPendingUser {
            return "Xác minh 2 bước cho \(u.email)"
        }
        return "Đăng nhập bằng tài khoản nội bộ doanh nghiệp"
    }
}

private struct AccountActivationSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var token = ""
    @State private var pass = ""
    @State private var confirm = ""
    @State private var errorMsg: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Thông tin kích hoạt") {
                    TextField("Mã kích hoạt từ email", text: $token)
                        .autocorrectionDisabled()
                    SecureField("Mật khẩu mới tối thiểu 8 ký tự", text: $pass)
                    SecureField("Nhập lại mật khẩu", text: $confirm)
                }
                if let err = errorMsg {
                    Section {
                        Text(err).foregroundStyle(.red).font(.footnote)
                    }
                }
            }
            .navigationTitle("Kích hoạt tài khoản")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Đóng") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Kích hoạt") {
                        if token.trimmingCharacters(in: .whitespaces).isEmpty {
                            errorMsg = "Vui lòng nhập mã kích hoạt."
                        } else if pass.count < 8 {
                            errorMsg = "Mật khẩu phải có tối thiểu 8 ký tự."
                        } else if pass != confirm {
                            errorMsg = "Mật khẩu nhập lại không khớp."
                        } else {
                            Task {
                                if let err = await store.activateAccount(token: token, password: pass) {
                                    errorMsg = err
                                } else {
                                    dismiss()
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
