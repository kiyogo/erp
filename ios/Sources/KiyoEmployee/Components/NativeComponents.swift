import SwiftUI

/// Pure Apple Native SwiftUI Components using system colors + iOS 26/27 Liquid Glass.
struct MetricCard: View {
    let label: String
    let value: String
    var subtitle: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Text(value)
                .font(.title3.weight(.semibold))
                .foregroundStyle(.tint)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            if let subtitle, !subtitle.isEmpty {
                Text(subtitle)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .nativeGlassCard(cornerRadius: 18)
    }
}

struct StatusPill: View {
    let status: String

    private var tintColor: Color {
        let s = status.lowercased()
        if (s.contains("duyệt") && !s.contains("chờ") && !s.contains("từ chối")) ||
            s.contains("hoàn thành") || s.contains("hiệu lực") || s.contains("đúng giờ") ||
            s.contains("đã ký") || s.contains("đã xác nhận") || s.contains("đã thanh toán") ||
            s.contains("chính thức") || s.contains("hoạt động") || s.contains("đang dùng") {
            return .green
        }
        if s.contains("từ chối") || s.contains("hủy") || s.contains("hết hạn") ||
            s.contains("khẩn cấp") || s.contains("trễ") || s.contains("thu hồi") {
            return .red
        }
        if s.contains("chờ") || s.contains("đang thực hiện") || s.contains("đi muộn") ||
            s.contains("bổ sung") || s.contains("cao") || s.contains("đang diễn ra") {
            return .orange
        }
        return .secondary
    }

    var body: some View {
        Text(status.isEmpty ? "—" : status)
            .font(.caption2.weight(.medium))
            .foregroundStyle(tintColor)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(tintColor.opacity(0.14), in: Capsule())
            .lineLimit(1)
    }
}

struct InfoRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(value.isEmpty ? "Chưa cập nhật" : value)
                .font(.subheadline)
                .foregroundStyle(.primary)
                .multilineTextAlignment(.trailing)
        }
        .padding(.vertical, 2)
    }
}

struct EmptyStateCard: View {
    let systemImage: String
    let title: String
    let subtitle: String

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: systemImage)
                .font(.system(size: 34))
                .foregroundStyle(.secondary)
            Text(title)
                .font(.headline)
            Text(subtitle)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 32)
        .padding(.horizontal, 20)
        .nativeGlassCard(cornerRadius: 20)
    }
}

struct SecurityChallengeSheet: View {
    let challenge: SecurityChallengeItem
    let onSubmit: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var input: String = ""

    private var isPin: Bool { challenge.kind == .securityPin }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Label(challenge.message, systemImage: isPin ? "lock.fill" : "shield.lefthalf.filled")
                        .font(.subheadline)
                }
                Section(isPin ? "Mã PIN bảo mật 6 chữ số" : "Mã xác minh OTP") {
                    if isPin {
                        SecureField("Nhập 6 chữ số", text: $input)
                            .keyboardType(.numberPad)
                            .onChange(of: input) { _, val in
                                input = String(val.filter(\.isNumber).prefix(6))
                            }
                    } else {
                        TextField("Nhập mã 2FA hoặc mã dự phòng", text: $input)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                    }
                }
            }
            .navigationTitle(isPin ? "Xác thực mã PIN" : "Xác thực OTP")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Hủy") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Xác nhận") {
                        onSubmit(input)
                        dismiss()
                    }
                    .disabled(isPin ? input.count != 6 : input.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

struct ToastOverlayBanner: View {
    let message: String

    var body: some View {
        Text(message)
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .nativeGlassCapsule()
            .shadow(color: .black.opacity(0.08), radius: 10, y: 4)
            .padding(.horizontal, 20)
            .padding(.bottom, 12)
    }
}
