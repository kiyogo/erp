import Foundation
import UIKit
import SwiftUI
import PDFKit

enum PDFExporter {
    private static let pageRect = CGRect(x: 0, y: 0, width: 595, height: 842)
    private static let margin: CGFloat = 42

    static func exportPayslipPDF(
        company: CompanyIdentity,
        profile: EmployeeProfile,
        payslip: PayslipItem
    ) -> URL? {
        let renderer = UIGraphicsPDFRenderer(bounds: pageRect)
        let data = renderer.pdfData { ctx in
            ctx.beginPage()
            var y: CGFloat = 48

            y = drawHeader(company: company, title: "PHIẾU LƯƠNG ĐIỆN TỬ", subtitle: "Kỳ lương: \(payslip.month)  •  Trạng thái: \(payslip.status)", startY: y)

            y = drawSectionTitle("THÔNG TIN NHÂN VIÊN", at: y)
            y = drawKeyValue("Họ và tên", profile.resolvedName, at: y)
            y = drawKeyValue("Mã nhân viên", profile.resolvedCode, at: y)
            y = drawKeyValue("Phòng ban", profile.resolvedDept, at: y)
            y = drawKeyValue("Chức danh", profile.position.isEmpty ? "Nhân viên" : profile.position, at: y)
            if let wd = payslip.workDays {
                y = drawKeyValue("Ngày công thực tế", "\(Formatters.formatCleanNumber(wd)) ngày", at: y)
            }
            y += 10

            y = drawSectionTitle("CHI TIẾT THU NHẬP", at: y)
            y = drawKeyValue("Lương cơ bản", Formatters.formatVnd(payslip.resolvedBasic), at: y)
            y = drawKeyValue("Phụ cấp", Formatters.formatVnd(payslip.allowance), at: y)
            y = drawKeyValue("Thưởng KPI", Formatters.formatVnd(payslip.resolvedBonus), at: y)
            y = drawKeyValue("Lương làm thêm giờ", Formatters.formatVnd(payslip.overtimePay), at: y)
            y = drawKeyValue("Tổng thu nhập gộp", Formatters.formatVnd(payslip.grossIncome), at: y, bold: true)
            y += 10

            y = drawSectionTitle("CÁC KHOẢN KHẤU TRỪ", at: y)
            y = drawKeyValue("Bảo hiểm bắt buộc", "-\(Formatters.formatVnd(payslip.insuranceDeduction))", at: y)
            y = drawKeyValue("Thuế thu nhập cá nhân", "-\(Formatters.formatVnd(payslip.resolvedTax))", at: y)
            y += 12

            drawSeparator(at: y)
            y += 16
            y = drawKeyValue("THỰC LĨNH", Formatters.formatVnd(payslip.netSalary), at: y, bold: true)
            if let signed = payslip.signedDate, !signed.isEmpty {
                y += 6
                _ = drawKeyValue("Ngày xác nhận", Formatters.formatIsoTimestamp(signed), at: y)
            }
        }
        let safeMonth = payslip.month.replacingOccurrences(of: "/", with: "_")
        return writeTempPDF(name: "PhieuLuong_\(profile.resolvedCode)_\(safeMonth).pdf", data: data)
    }

    static func exportContractPDF(
        company: CompanyIdentity,
        profile: EmployeeProfile,
        contract: ContractItem
    ) -> URL? {
        let renderer = UIGraphicsPDFRenderer(bounds: pageRect)
        let data = renderer.pdfData { ctx in
            ctx.beginPage()
            var y: CGFloat = 48

            y = drawHeader(company: company, title: "HỢP ĐỒNG LAO ĐỘNG", subtitle: "Số hợp đồng: \(contract.code)  •  Trạng thái: \(contract.status)", startY: y)

            y = drawSectionTitle("BÊN SỬ DỤNG LAO ĐỘNG", at: y)
            y = drawKeyValue("Đơn vị", company.companyName, at: y)
            y = drawKeyValue("Người đại diện", company.representative, at: y)
            y = drawKeyValue("Chức vụ đại diện", company.representativeTitle, at: y)
            y += 10

            y = drawSectionTitle("BÊN NGƯỜI LAO ĐỘNG", at: y)
            y = drawKeyValue("Họ và tên", profile.resolvedName, at: y)
            y = drawKeyValue("Mã nhân viên", profile.resolvedCode, at: y)
            y = drawKeyValue("Số CCCD", profile.idNumber, at: y)
            y = drawKeyValue("Phòng ban", profile.resolvedDept, at: y)
            y = drawKeyValue("Chức danh", profile.position, at: y)
            y += 10

            y = drawSectionTitle("NỘI DUNG HỢP ĐỒNG", at: y)
            y = drawKeyValue("Tên hợp đồng", contract.name.isEmpty ? contract.type : contract.name, at: y)
            y = drawKeyValue("Loại hợp đồng", contract.type, at: y)
            y = drawKeyValue("Ngày bắt đầu", Formatters.formatIsoDate(contract.startDate), at: y)
            y = drawKeyValue("Ngày kết thúc", contract.endDate.isEmpty ? "Không thời hạn" : Formatters.formatIsoDate(contract.endDate), at: y)
            y = drawKeyValue("Mức lương thỏa thuận", Formatters.formatVnd(contract.resolvedSalary), at: y, bold: true)
            y = drawKeyValue("Phụ cấp", Formatters.formatVnd(contract.allowance), at: y)
            y += 10

            y = drawSectionTitle("CHỮ KÝ ĐIỆN TỬ", at: y)
            y = drawKeyValue("Doanh nghiệp", contract.companySigned ? "Đã ký" : "Chưa ký", at: y)
            _ = drawKeyValue("Người lao động", contract.employeeSigned ? "Đã ký" : "Chưa ký", at: y)
        }
        return writeTempPDF(name: "HopDong_\(contract.code).pdf", data: data)
    }

    static func exportPitVoucherPDF(
        company: CompanyIdentity,
        profile: EmployeeProfile,
        voucher: PitVoucherItem
    ) -> URL? {
        let renderer = UIGraphicsPDFRenderer(bounds: pageRect)
        let data = renderer.pdfData { ctx in
            ctx.beginPage()
            var y: CGFloat = 48

            y = drawHeader(
                company: company,
                title: "CHỨNG TỪ KHẤU TRỪ THUẾ TNCN",
                subtitle: "Ký hiệu: \(voucher.series)  •  Số: \(voucher.number)  •  Năm \(voucher.year)",
                startY: y
            )
            y = drawSectionTitle("NGƯỜI NỘP THUẾ", at: y)
            y = drawKeyValue("Họ và tên", profile.resolvedName, at: y)
            y = drawKeyValue("Mã số thuế cá nhân", profile.taxCode, at: y)
            y = drawKeyValue("Số CCCD", profile.idNumber, at: y)
            y += 10

            y = drawSectionTitle("THÔNG TIN KHẤU TRỪ THUẾ", at: y)
            y = drawKeyValue("Kỳ trả thu nhập", voucher.paymentPeriod, at: y)
            y = drawKeyValue("Tổng thu nhập", Formatters.formatVnd(voucher.totalIncome), at: y)
            y = drawKeyValue("Thu nhập chịu thuế", Formatters.formatVnd(voucher.taxableIncome), at: y)
            y = drawKeyValue("Bảo hiểm bắt buộc", Formatters.formatVnd(voucher.insurance), at: y)
            y = drawKeyValue("Thuế TNCN đã khấu trừ", Formatters.formatVnd(voucher.taxWithheld), at: y, bold: true)
            _ = drawKeyValue("Ngày phát hành", Formatters.formatIsoDate(voucher.issuedAt), at: y)
        }
        return writeTempPDF(name: "ChungTuThue_\(voucher.year)_\(voucher.number).pdf", data: data)
    }

    // MARK: - Drawing Helpers
    private static func drawHeader(company: CompanyIdentity, title: String, subtitle: String, startY: CGFloat) -> CGFloat {
        var y = startY
        let companyAttrs: [NSAttributedString.Key: Any] = [
            .font: UIFont.boldSystemFont(ofSize: 13),
            .foregroundColor: UIColor.darkGray
        ]
        (company.companyName.isEmpty ? "DOANH NGHIỆP" : company.companyName.uppercased())
            .draw(at: CGPoint(x: margin, y: y), withAttributes: companyAttrs)
        y += 18
        if !company.taxCode.isEmpty {
            let subAttrs: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 11), .foregroundColor: UIColor.gray]
            "Mã số thuế: \(company.taxCode)".draw(at: CGPoint(x: margin, y: y), withAttributes: subAttrs)
            y += 18
        }
        drawSeparator(at: y)
        y += 18

        let titleAttrs: [NSAttributedString.Key: Any] = [
            .font: UIFont.boldSystemFont(ofSize: 18),
            .foregroundColor: UIColor.black
        ]
        title.draw(at: CGPoint(x: margin, y: y), withAttributes: titleAttrs)
        y += 24

        let subAttrs: [NSAttributedString.Key: Any] = [
            .font: UIFont.systemFont(ofSize: 11.5),
            .foregroundColor: UIColor.darkGray
        ]
        subtitle.draw(at: CGPoint(x: margin, y: y), withAttributes: subAttrs)
        y += 28
        return y
    }

    private static func drawSectionTitle(_ title: String, at y: CGFloat) -> CGFloat {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: UIFont.boldSystemFont(ofSize: 12.5),
            .foregroundColor: UIColor.black
        ]
        title.draw(at: CGPoint(x: margin, y: y), withAttributes: attrs)
        return y + 20
    }

    private static func drawKeyValue(_ key: String, _ value: String, at y: CGFloat, bold: Bool = false) -> CGFloat {
        let keyAttrs: [NSAttributedString.Key: Any] = [
            .font: bold ? UIFont.boldSystemFont(ofSize: 12.5) : UIFont.systemFont(ofSize: 11.5),
            .foregroundColor: bold ? UIColor.black : UIColor.darkGray
        ]
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .right
        let valAttrs: [NSAttributedString.Key: Any] = [
            .font: bold ? UIFont.boldSystemFont(ofSize: 13) : UIFont.systemFont(ofSize: 11.5),
            .foregroundColor: UIColor.black,
            .paragraphStyle: paragraph
        ]
        key.draw(at: CGPoint(x: margin, y: y), withAttributes: keyAttrs)
        let displayVal = value.isEmpty ? "Chưa cập nhật" : value
        displayVal.draw(in: CGRect(x: margin + 180, y: y, width: pageRect.width - margin * 2 - 180, height: 18), withAttributes: valAttrs)
        return y + 20
    }

    private static func drawSeparator(at y: CGFloat) {
        let path = UIBezierPath()
        path.move(to: CGPoint(x: margin, y: y))
        path.addLine(to: CGPoint(x: pageRect.width - margin, y: y))
        UIColor.lightGray.setStroke()
        path.lineWidth = 0.8
        path.stroke()
    }

    private static func writeTempPDF(name: String, data: Data) -> URL? {
        let cleanName = name.replacingOccurrences(of: " ", with: "_")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(cleanName)
        do {
            try data.write(to: url, options: .atomic)
            return url
        } catch {
            return nil
        }
    }
}

/// Native Apple PDFKit Viewer wrapped for SwiftUI sheets.
struct PDFKitPreviewView: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.document = PDFDocument(url: url)
        return view
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        if uiView.document?.documentURL != url {
            uiView.document = PDFDocument(url: url)
        }
    }
}

struct PDFPreviewSheet: View {
    let title: String
    let url: URL
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PDFKitPreviewView(url: url)
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Đóng") { dismiss() }
                    }
                    ToolbarItem(placement: .primaryAction) {
                        ShareLink(item: url) {
                            Label("Chia sẻ", systemImage: "square.and.arrow.up")
                        }
                    }
                }
        }
    }
}
