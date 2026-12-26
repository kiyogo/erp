import SwiftUI
import PhotosUI
import UIKit

struct Base64SignaturePreview: View {
    let dataUri: String?
    let fallbackText: String

    private var decodedImage: UIImage? {
        guard let raw = dataUri, !raw.isEmpty else { return nil }
        let clean = raw.contains(",") ? String(raw.split(separator: ",", maxSplits: 1).last ?? "") : raw
        guard let data = Data(base64Encoded: clean, options: .ignoreUnknownCharacters) else { return nil }
        return UIImage(data: data)
    }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(Color(.secondarySystemGroupedBackground))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(.quaternary, lineWidth: 1)
                )
            if let img = decodedImage {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFit()
                    .padding(10)
            } else {
                Text(fallbackText.isEmpty ? "Chưa có mẫu chữ ký" : fallbackText)
                    .font(.system(size: 26, weight: .medium, design: .serif))
                    .italic()
                    .foregroundStyle(.tint)
            }
        }
        .frame(height: 112)
    }
}

struct SignaturePadSheet: View {
    let initialName: String
    let initialImage: String?
    let onSave: (_ text: String, _ type: String, _ base64: String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var mode: Int = 0
    @State private var strokes: [[CGPoint]] = []
    @State private var currentStroke: [CGPoint] = []
    @State private var canvasSize: CGSize = CGSize(width: 320, height: 180)
    @State private var signText: String
    @State private var styleIndex: Int = 0
    @State private var uploadedBase64: String
    @State private var selectedPhoto: PhotosPickerItem?

    private let styleNames = [
        "Nét chữ mềm mại",
        "Chữ ký thanh lịch",
        "Chữ ký hiện đại",
        "Chữ ký nét đậm"
    ]

    init(initialName: String, initialImage: String?, onSave: @escaping (String, String, String) -> Void) {
        self.initialName = initialName
        self.initialImage = initialImage
        self.onSave = onSave
        _signText = State(initialValue: initialName)
        _uploadedBase64 = State(initialValue: initialImage ?? "")
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Picker("Chế độ", selection: $mode) {
                    Text("Vẽ tay").tag(0)
                    Text("Kiểu chữ").tag(1)
                    Text("Tải ảnh").tag(2)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)

                if mode == 0 {
                    VStack(spacing: 12) {
                        Text("Dùng ngón tay ký trực tiếp vào khung bên dưới.")
                            .font(.caption)
                            .foregroundStyle(.secondary)

                        GeometryReader { geo in
                            ZStack {
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .fill(Color.white)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                                            .strokeBorder(.quaternary, lineWidth: 1)
                                    )
                                Canvas { context, _ in
                                    let all = strokes + [currentStroke]
                                    for pts in all where pts.count > 1 {
                                        var path = Path()
                                        path.move(to: pts[0])
                                        for pt in pts.dropFirst() { path.addLine(to: pt) }
                                        context.stroke(
                                            path,
                                            with: .color(Color(red: 0.04, green: 0.30, blue: 0.73)),
                                            style: StrokeStyle(lineWidth: 3.5, lineCap: .round, lineJoin: .round)
                                        )
                                    }
                                }
                            }
                            .gesture(
                                DragGesture(minimumDistance: 0)
                                    .onChanged { val in
                                        canvasSize = geo.size
                                        currentStroke.append(val.location)
                                    }
                                    .onEnded { _ in
                                        if !currentStroke.isEmpty {
                                            strokes.append(currentStroke)
                                            currentStroke = []
                                        }
                                    }
                            )
                        }
                        .frame(height: 200)
                        .padding(.horizontal)

                        HStack(spacing: 12) {
                            Button {
                                if !strokes.isEmpty { strokes.removeLast() }
                            } label: {
                                Label("Hoàn tác", systemImage: "arrow.uturn.backward")
                                    .frame(maxWidth: .infinity)
                            }
                            .nativeGlassButton()
                            .disabled(strokes.isEmpty)

                            Button(role: .destructive) {
                                strokes.removeAll()
                                currentStroke.removeAll()
                            } label: {
                                Label("Xóa hết", systemImage: "trash")
                                    .frame(maxWidth: .infinity)
                            }
                            .nativeGlassButton()
                            .disabled(strokes.isEmpty)
                        }
                        .padding(.horizontal)
                    }
                } else if mode == 1 {
                    Form {
                        Section("Tên hiển thị chữ ký") {
                            TextField("Nhập họ tên", text: $signText)
                        }
                        Section("Chọn kiểu chữ ký") {
                            ForEach(0..<styleNames.count, id: \.self) { idx in
                                Button {
                                    styleIndex = idx
                                } label: {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(styleNames[idx])
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                            Text(signText.isEmpty ? initialName : signText)
                                                .font(previewFont(idx))
                                                .foregroundStyle(.tint)
                                        }
                                        Spacer()
                                        if styleIndex == idx {
                                            Image(systemName: "checkmark.circle.fill")
                                                .foregroundStyle(.tint)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                } else {
                    VStack(spacing: 16) {
                        Base64SignaturePreview(
                            dataUri: uploadedBase64.isEmpty ? nil : uploadedBase64,
                            fallbackText: "Chưa chọn ảnh chữ ký"
                        )
                        .padding(.horizontal)

                        PhotosPicker(selection: $selectedPhoto, matching: .images) {
                            Label("Chọn ảnh chữ ký từ thư viện", systemImage: "photo.on.rectangle")
                                .frame(maxWidth: .infinity)
                        }
                        .nativeGlassProminentButton()
                        .padding(.horizontal)
                        .onChange(of: selectedPhoto) { _, item in
                            Task {
                                if let data = try? await item?.loadTransferable(type: Data.self) {
                                    uploadedBase64 = "data:image/png;base64,\(data.base64EncodedString())"
                                }
                            }
                        }
                    }
                }

                Spacer(minLength: 0)
            }
            .padding(.top, 12)
            .navigationTitle("Thiết lập chữ ký số")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Hủy") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Lưu") {
                        let name = signText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? initialName : signText
                        if mode == 0 {
                            let b64 = renderStrokes(strokes, sourceSize: canvasSize)
                            onSave(name, "draw", b64)
                        } else if mode == 1 {
                            let b64 = renderText(name, styleIndex: styleIndex)
                            onSave(name, "font", b64)
                        } else {
                            onSave(name, "upload", uploadedBase64)
                        }
                        dismiss()
                    }
                    .disabled(
                        (mode == 0 && strokes.isEmpty) ||
                        (mode == 1 && signText.trimmingCharacters(in: .whitespaces).isEmpty) ||
                        (mode == 2 && uploadedBase64.isEmpty)
                    )
                }
            }
        }
    }

    private func previewFont(_ idx: Int) -> Font {
        switch idx {
        case 0: return .system(size: 24, weight: .semibold, design: .serif).italic()
        case 1: return .system(size: 22, weight: .regular, design: .serif).italic()
        case 2: return .system(size: 22, weight: .medium, design: .rounded).italic()
        default: return .system(size: 22, weight: .bold, design: .serif)
        }
    }

    private func renderStrokes(_ strokes: [[CGPoint]], sourceSize: CGSize) -> String {
        let outSize = CGSize(width: 560, height: 200)
        let sx = outSize.width / max(sourceSize.width, 1)
        let sy = outSize.height / max(sourceSize.height, 1)
        let renderer = UIGraphicsImageRenderer(size: outSize)
        let img = renderer.image { ctx in
            let cg = ctx.cgContext
            cg.setStrokeColor(UIColor(red: 0.04, green: 0.30, blue: 0.73, alpha: 1).cgColor)
            cg.setLineWidth(5)
            cg.setLineCap(.round)
            cg.setLineJoin(.round)
            for pts in strokes where pts.count > 1 {
                cg.beginPath()
                cg.move(to: CGPoint(x: pts[0].x * sx, y: pts[0].y * sy))
                for pt in pts.dropFirst() {
                    cg.addLine(to: CGPoint(x: pt.x * sx, y: pt.y * sy))
                }
                cg.strokePath()
            }
        }
        let data = img.pngData() ?? Data()
        return "data:image/png;base64,\(data.base64EncodedString())"
    }

    private func renderText(_ text: String, styleIndex: Int) -> String {
        let outSize = CGSize(width: 560, height: 160)
        let renderer = UIGraphicsImageRenderer(size: outSize)
        let img = renderer.image { _ in
            let font: UIFont
            switch styleIndex {
            case 0: font = UIFont(name: "SnellRoundhand-Bold", size: 46) ?? UIFont.italicSystemFont(ofSize: 44)
            case 1: font = UIFont(name: "Georgia-Italic", size: 42) ?? UIFont.italicSystemFont(ofSize: 42)
            case 2: font = UIFont.italicSystemFont(ofSize: 42)
            default: font = UIFont(name: "Georgia-Bold", size: 40) ?? UIFont.boldSystemFont(ofSize: 40)
            }
            let paragraph = NSMutableParagraphStyle()
            paragraph.alignment = .center
            let attrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: UIColor(red: 0.04, green: 0.30, blue: 0.73, alpha: 1),
                .paragraphStyle: paragraph
            ]
            let size = text.size(withAttributes: attrs)
            let rect = CGRect(x: 16, y: (outSize.height - size.height) / 2, width: outSize.width - 32, height: size.height + 8)
            text.draw(in: rect, withAttributes: attrs)
        }
        let data = img.pngData() ?? Data()
        return "data:image/png;base64,\(data.base64EncodedString())"
    }
}
