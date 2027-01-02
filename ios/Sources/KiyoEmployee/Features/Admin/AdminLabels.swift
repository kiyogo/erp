import Foundation

/// Nhãn tiếng Việt của các trường dữ liệu, lấy từ tiêu đề cột và nhãn biểu mẫu của bản web.
enum AdminLabels {
    static func label(_ key: String) -> String? { table[key]?.text }
    static func order(_ key: String) -> Int { table[key]?.order ?? Int.max }

    private static let table: [String: (text: String, order: Int)] = {
        var result: [String: (text: String, order: Int)] = [:]
        for (index, line) in source.split(separator: "\n").enumerated() {
            let parts = line.split(separator: "|", maxSplits: 1)
            if parts.count == 2 { result[String(parts[0])] = (String(parts[1]), index) }
        }
        return result
    }()

    private static let source = """
    code|Mã
    employeeCode|Mã nhân viên
    name|Tên
    fullName|Họ tên
    title|Tiêu đề
    employeeName|Nhân viên
    partnerName|Đối tác
    status|Trạng thái
    type|Loại
    category|Phân loại
    amount|Số tiền
    totalAmount|Tổng tiền
    date|Ngày
    documentDate|Ngày chứng từ
    department|Phòng ban
    position|Chức danh
    phone|Số điện thoại
    email|Email
    role|Vai trò hệ thống
    issuedDate|Ngày ban hành
    documentCode|Số chứng từ
    postingDate|Ngày hạch toán
    debitAccount|TK Nợ
    creditAccount|TK Có
    description|Nội dung
    linkType|Loại liên kết
    allocatedAmount|Số tiền phân bổ
    certainty|Trạng thái
    label|Nội dung
    matchRule|Quy tắc khớp
    companyName|Tên doanh nghiệp đầy đủ
    taxCode|Mã số thuế
    legalForm|Loại hình pháp nhân
    legalFormOther|Mô tả loại hình pháp nhân khác
    companySize|Quy mô doanh nghiệp
    industry|Ngành nghề
    accountingRegime|Chế độ kế toán
    accountingRegimeOther|Mô tả chế độ kế toán khác
    vatMethod|Phương pháp thuế GTGT
    vatMethodOther|Mô tả phương pháp thuế GTGT
    citMethod|Phương pháp thuế TNDN
    accountingEffectiveDate|Ngày bắt đầu áp dụng chế độ kế toán
    fiscalYearStartMonth|Tháng đầu năm tài chính
    fiscalYearStartDay|Ngày đầu năm tài chính
    sku|SKU
    unit|Đơn vị tính
    unitPrice|Đơn giá
    costPrice|Đơn giá vốn
    address|Địa chỉ
    author|Người tạo
    updatedAt|Cập nhật
    slaCode|Mã SLA
    serviceName|Dịch vụ
    clientTier|Hạng khách hàng
    uptimeTarget|Uptime cam kết (%)
    latestPeriod|Kỳ đo gần nhất
    latestUptime|Uptime thực tế (%)
    responseTimeTarget|Thời gian phản hồi
    mttrTarget|MTTR cam kết
    latestMttr|MTTR thực tế
    latestIncidents|Sự cố kỳ gần nhất
    totalCompensation|Bồi thường đã ghi nhận
    penaltyClause|Điều khoản bồi thường
    period|Kỳ kê khai
    incidents|Sự cố
    mttr|MTTR
    uptime|Uptime thực tế (%)
    compensation|Bồi thường phát sinh (₫)
    note|Ghi chú
    slaTarget|Cam kết SLA
    priceMonthly|Đơn giá thuê mỗi tháng
    activeContracts|Hợp đồng đang chạy
    taxHubServiceCode|Mã nhóm Tax Hub
    features|Tính năng
    contactPerson|Người liên hệ
    duration|Thời lượng làm việc
    catalogChoice|Nhóm dịch vụ chuẩn Tax Hub
    specs|Thông số kỹ thuật
    headcount|Số lao động
    totalSalaryFund|Quỹ lương đóng
    socialInsAmt|BHXH
    healthInsAmt|BHYT
    unempInsAmt|BHTN
    totalPayable|Tổng phải nộp
    paidAmount|Đã thanh toán
    balanceOwed|Chênh thiếu
    surplus|Chênh vượt
    employeePart|Phần người lao động
    employerPart|Phần doanh nghiệp
    state|Tình trạng nội bộ
    codes|Phiếu chi
    invalid|Phiếu cần kiểm tra
    c12Status|Đối soát
    salaryBase|Lương cơ bản
    hospitalClinic|Cơ sở KCB Ban đầu
    startDate|Ngày bắt đầu
    d02Code|Mã hồ sơ D02-LT
    adjustType|Loại nghiệp vụ điều chỉnh
    vssSubmissionStatus|Trạng thái hồ sơ và biên nhận
    claimCode|Mã hồ sơ chế độ
    empName|Họ tên người hưởng
    regimeType|Loại chế độ trợ cấp
    leaveDays|Số ngày đề nghị
    calculatedAmount|Số tiền đề nghị
    bankAccount|Tài khoản ngân hàng
    approvalStatus|Tình trạng giải quyết
    socialInsNumber|Số sổ BHXH
    healthInsNumber|Mã thẻ BHYT
    settlementDate|Ngày giải quyết
    employeeId|Nhân viên
    workRegion|Vùng lương tối thiểu nơi làm việc
    oldSalary|Mức lương đóng cũ (VNĐ)
    newSalary|Mức lương đóng mới (VNĐ)
    effectiveMonth|Tháng áp dụng
    filingDate|Ngày nộp hồ sơ
    participationDate|Ngày bắt đầu thuộc diện BHXH bắt buộc
    birthDate|Ngày sinh con
    visitNumber|Lần khám trong thai kỳ
    recoveryCase|Trường hợp dưỡng sức
    childrenCount|Số con sinh lần này
    previousLivingChildren|Số con đẻ còn sống trước lần sinh này
    contributionMonths|Số tháng đã đóng BHXH bắt buộc
    workCondition|Điều kiện làm việc
    leader|Trưởng đơn vị
    leaderTitle|Chức danh
    leaderEmail|Email
    leaderPhone|Điện thoại
    location|Địa điểm
    functions|Chức năng
    annualBudget|Ngân sách năm
    parentUnit|Đơn vị cấp trên
    manager|Người phụ trách
    managerTitle|Chức danh
    managerEmail|Email
    managerPhone|Điện thoại
    headcountLimit|Định biên
    actualHeadcount|Nhân sự thực tế
    establishedDate|Ngày thành lập
    budgetSpent|Đã chi
    parentUnitId|Đơn vị cấp trên
    managerIds|Trưởng đơn vị
    travelCode|Mã đề xuất
    tripType|Loại chuyến đi
    destination|Địa điểm đến và Đối tác làm việc
    purpose|Mục đích mua sắm
    flightTicket|Thông tin vé máy bay / Tàu xe
    hotelName|Khách sạn lưu trú
    endDate|Kết thúc
    budgetEstimated|Dự toán tổng (VNĐ)
    advanceAmount|Số tiền tạm ứng
    actualExpense|Chi phí thực tế (VNĐ)
    invoiceReference|Mã tham chiếu hóa đơn/chứng từ
    settlementNote|Ghi chú quyết toán
    fileType|Định dạng
    fileSize|Dung lượng
    fileName|Tên tệp Excel
    folder|Thư mục lưu trữ
    accessLevel|Phân quyền truy cập bảo mật
    severity|Mức độ
    downtimeMinutes|Gián đoạn
    handler|Chỉ huy ứng cứu
    occurredAt|Thời gian
    incidentTitle|Mô tả tóm tắt sự cố
    affectedSystem|Hệ thống / Dịch vụ bị ảnh hưởng
    rootCause|Nguyên nhân sơ bộ
    breachDiscoveredAt|Thời điểm phát hiện vi phạm
    breachCategories|Loại dữ liệu cá nhân bị ảnh hưởng
    actionPlan|Kế hoạch hành động
    resolutionSummary|Kết quả khắc phục
    priority|Mức độ ưu tiên
    roomName|Phòng họp
    meetingTitle|Tiêu đề cuộc họp
    capacity|Sức chứa
    equipment|Trang thiết bị
    booker|Người chủ trì
    timeSlot|Khung giờ
    participantsCount|Số người
    maxDuration|Thời lượng họp tối đa một lượt
    maxAdvanceDays|Số ngày được phép đặt trước tối đa
    roomKey|Chọn phòng họp
    attendeeIds|Người tham dự
    disposalDate|Ngày lập
    disposalCode|Mã biên bản
    disposalMethod|Hình thức thanh lý
    assetKey|Tài sản trong danh mục
    reason|Lý do
    startingAuctionPrice|Giá khởi điểm dự kiến (VNĐ)
    notes|Ghi chú
    councilLeaderId|Chủ tịch Hội đồng thanh lý
    councilMembers|Thành viên Hội đồng thanh lý
    disposalCost|Chi phí xử lý (VNĐ)
    buyerName|Người mua
    buyerPhone|Số điện thoại
    councilDecisionNo|Số quyết định thanh lý
    councilDecisionDate|Ngày quyết định thanh lý
    buyerTaxCode|Mã số thuế
    paymentMethod|Hình thức thanh toán
    invoiceNo|Số hóa đơn bán thanh lý
    invoiceSymbol|Ký hiệu hóa đơn
    invoiceDate|Ngày HĐ
    vatRate|Thuế suất GTGT (%)
    dataWipeOfficerId|Người ghi nhận thao tác xóa dữ liệu
    repairCode|Mã phiếu sửa
    repairUnit|Hình thức sửa chữa
    assetId|Tài sản trong danh mục
    assetName|Tên tài sản cần sửa
    serialNo|Số Serial / Tag
    issueDescription|Mô tả hiện tượng hư hỏng / Sự cố chi tiết
    solution|Phương án khắc phục dự kiến
    vendor|Đơn vị / Trung tâm sửa chữa
    vendorContact|Hotline / Người phụ trách
    costBearing|Nguồn kinh phí chi trả
    estimatedCost|Dự toán kinh phí sửa
    expectedEndDate|Ngày dự kiến hoàn thành
    requesterId|Người báo hỏng
    approver|Người duyệt
    transferCode|Mã lệnh điều chuyển
    fromLocation|Địa điểm gửi
    fromDepartment|Phòng ban gửi
    fromCustodianId|Người bàn giao gửi đi
    toLocation|Địa điểm nhận
    toDepartment|Phòng ban nhận
    toCustodianId|Người phụ trách tiếp nhận
    carrierName|Đơn vị vận chuyển
    trackingCode|Mã vận đơn / Biển số xe
    shippingCost|Cước phí vận chuyển
    transferDate|Ngày bắt đầu gửi
    expectedDeliveryDate|Ngày dự kiến đến nơi
    condition|Tình trạng thực tế
    allocatedDate|Ngày thực hiện
    ticketCode|Mã biên bản
    handoverPersonId|Cán bộ bàn giao
    expectedReturnDate|Hạn trả dự kiến
    accessories|Danh sách phụ kiện kèm theo
    compensationAmount|Số tiền bồi thường
    annualCost|Chi phí / Năm (VNĐ)
    licenseCode|Mã License
    licenseType|Hình thức cấp phép
    softwareName|Tên phần mềm / Gói dịch vụ
    vendorContactId|Chọn nhà cung cấp trong danh bạ
    productKey|Product Key / Token Kích Hoạt
    seatsAllocated|Số suất đã dùng
    seatsTotal|Tổng số suất mua
    billingCycle|Kỳ thanh toán
    purchaseDate|Ngày mua bản quyền
    expireDate|Ngày hết hạn
    assignedDepartment|Phòng ban thụ hưởng
    assignedAdminId|Người quản trị
    vendorOrigin|Nhà cung cấp
    vendorTaxCode|Mã số thuế nhà cung cấp
    contractNo|Số hợp đồng
    purchaseCost|Giá mua lần này chưa thuế (VNĐ)
    action|Thao tác
    actor|Người thực hiện
    recipient|Đơn vị / Người tiếp nhận
    barcode|Mã Barcode / QR Quét
    model|Model / Số Serial thiết bị
    supplier|Nhà cung cấp
    warrantyExpiry|Hạn bảo hành chính hãng
    originalPrice|Nguyên giá mua vào
    depreciationMonths|Thời gian khấu hao
    assignedToId|Cán bộ trực tiếp sử dụng
    assetClass|Phân loại tài sản
    usefulLifeGroup|Nhóm theo khung khấu hao
    invoiceNumber|Mã bản ghi
    inUseDate|Ngày đưa vào sử dụng
    purchasePrice|Giá mua
    nonRefundableTax|Thuế không hoàn lại
    installCost|Vận chuyển, lắp đặt
    otherCost|Chi phí khác
    ownershipProof|Chứng từ quyền sở hữu
    registrationNumber|Biển số hoặc số đăng ký
    vehicleSeats|Số chỗ ngồi (ô tô)
    yearOfManufacture|Năm sản xuất
    countryOfOrigin|Nước sản xuất
    fundingSource|Nguồn vốn đầu tư
    auditCode|Mã kiểm kê
    auditName|Tên đợt kiểm kê
    auditType|Loại
    scope|Phạm vi
    auditorLeader|Trưởng đoàn
    auditorMembers|Thành viên
    bookCount|Số liệu sổ sách
    actualCount|Số liệu thực tế
    matchedCount|Khớp
    surplusCount|Thừa
    missingCount|Thiếu
    damagedCount|Hỏng
    bookValue|Giá trị sổ sách
    actualValue|Giá trị thực tế
    diffValue|Chênh lệch giá trị
    resolutionProposal|Đề xuất xử lý
    auditorLeaderId|Trưởng ban kiểm kê
    auditorMemberIds|Thành viên ban kiểm kê
    itemCode|Mã CCDC
    itemName|Hàng hóa / dịch vụ
    stockQty|Tồn kho
    minThreshold|Ngưỡng tối thiểu
    maxThreshold|Ngưỡng tối đa
    monthlyUsageAvg|Mức dùng trung bình tháng
    actionType|Loại nghiệp vụ
    receiverId|Người giao / Cán bộ nhận cấp phát
    lastRunDate|Kỳ trích gần nhất
    assetCode|Mã tài sản
    depreciationMethod|Phương pháp trích khấu hao
    costAccount|Tài khoản Nợ
    assetAccount|Tài khoản Có
    originalCost|Nguyên giá tài sản (VNĐ)
    residualValue|Giá trị thanh lý ước tính (VNĐ)
    lifeMonths|Thời gian trích
    openingDepreciatedMonths|Số tháng đã khấu hao đầu kỳ
    openingAccumulatedDeprec|Khấu hao lũy kế trong danh mục
    openingProductionHistory|Sản lượng từng kỳ đã chốt đầu kỳ
    productionCapacity|Tổng sản lượng dự kiến trong vòng đời tài sản
    details|Thông tin thêm
    responsiblePerson|Người quản lý
    allocatedRole|Chức danh / Đối tượng áp dụng
    standardPackage|Gói thiết bị / Cấu hình tiêu chuẩn
    budgetLimit|Hạn mức kinh phí tối đa (VNĐ)
    depreciationMonthsDefault|Khấu hao mặc định
    prefixPattern|Pattern sinh mã
    responsiblePersonId|Người phụ trách kiểm soát / Ban hành
    maintCode|Mã kế hoạch
    frequency|Chu kỳ
    slaLevel|Mức ưu tiên xử lý tham chiếu
    maintenanceType|Loại hình bảo dưỡng
    responsibleEngineerId|Kỹ sư phụ trách
    vendorPartner|Đối tác kỹ thuật
    lastDate|Ngày bảo dưỡng gần nhất
    nextDate|Ngày bảo dưỡng tiếp theo
    estimatedBudget|Dự toán
    taskCode|Mã nhiệm vụ
    taskCategory|Phân nhóm công việc
    taskTitle|Tên nhiệm vụ
    relatedAssetCode|Mã tài sản liên quan
    requester|Người yêu cầu
    assignedStaffId|Cán bộ phụ trách thực hiện
    deadline|Hạn hoàn thành
    estimatedHours|Dự kiến (giờ)
    materialCode|Mã vật tư
    materialName|Tên vật tư
    specifications|Quy cách
    warehouseLocation|Vị trí kho
    warrantyMonths|Bảo hành tháng
    compatibleAssets|Thiết bị / Dòng máy tương thích
    targetAsset|Tài sản nhận / Mục đích xuất dùng
    handlerId|Người thực hiện / Thủ kho
    approvedBudget|Ngân sách phê duyệt
    actualSpent|Chi phí thực tế
    variance|Chênh lệch tiết kiệm
    progressScore|Tiến độ công việc
    evaluation|Đánh giá chung
    reportPeriod|Kỳ
    generatedAt|Ngày lưu
    assignee|Người thực hiện
    progressPercent|Tiến độ hoàn thành
    unitName|Đơn vị
    assigneeIds|Người thực hiện
    collaboratorIds|Người liên quan
    dueDate|Hạn thanh toán
    progress|Tiến độ thực hiện
    managerId|Người phụ trách
    budget|Ngân sách phê duyệt
    okrCode|Mã OKR
    targetMetric|Chỉ số đo lường
    pillar|Trụ cột chiến lược
    ownerId|Phụ trách
    progressPct|Tiến độ
    quarter|Kỳ / Quý
    owner|Người phụ trách
    acceptanceCriteria|Tiêu chuẩn nghiệm thu
    customerName|Khách hàng
    currentReceivableVnd|Công nợ 131 hiện tại
    allocatedCost|Tổng phân bổ
    toInventory156|Vào TK 1562 (Tồn kho)
    toCogs632|Vào TK 632 (Giá vốn)
    batchId|Mã đợt nhập
    entryDate|Ngày
    insertedCount|Số bản ghi
    createdBy|Người lập
    voucherType|Loại
    voucherCode|Số chứng từ
    deletedBy|Người xóa
    purgeAfter|Hạn lưu (1 năm)
    oldNumber|Số cũ
    newNumber|Số mới dự kiến
    group|Phân hệ
    prefix|Tiền tố
    digits|Số chữ số
    previewNext|Số tiếp theo
    number|STT
    taxId|Mã số thuế
    website|Website
    issueDate|Ngày lập
    finalAmount|Tổng thanh toán
    templateName|Tên mẫu hóa đơn
    providerName|Nhà cung cấp
    templateCode|Mẫu số
    invoiceSeries|Ký hiệu
    active|Trạng thái
    templateType|Loại mẫu tham chiếu nội bộ
    vatAmount|Tiền thuế GTGT
    externalStatus|Trạng thái bên ngoài
    referenceCode|Mã tham chiếu
    primaryVatRate|Thuế GTGT
    originalInvoiceRaw|Hóa đơn gốc
    cqtCode|Mã CQT
    buyerCustomerKey|Khách hàng trong danh bạ
    shopId|Sản phẩm
    buyerType|Đối tượng mua
    buyerAddress|Địa chỉ người mua
    buyerEmail|Email nhận hóa đơn
    templateKey|Mẫu tham chiếu nội bộ
    buyerEntityName|Tên đơn vị
    entityKind|Loại khách hàng
    personalName|Họ và tên người mua
    invoiceRecipientPhone|Điện thoại nhận hóa đơn
    invoiceRecipientEmails|Email nhận hóa đơn
    providerTaxId|Nhà cung cấp hóa đơn điện tử
    version|Phiên bản
    symbol|Ký hiệu
    effectiveFrom|Ngày áp dụng từ
    effectiveTo|Ngày áp dụng đến
    internalNote|Ghi chú nội bộ
    requestNumber|Số yêu cầu
    departmentName|Đơn vị yêu cầu
    deliveryDeadline|Hạn giao hàng
    requestDate|Ngày yêu cầu
    requestCount|Số yêu cầu
    quantity|Số lượng
    estimatedTotal|Tổng giá trị dự kiến
    estimatedUnitPrice|Đơn giá dự kiến
    lineTotal|Thành tiền dự kiến
    departmentKey|Đơn vị yêu cầu
    deliveryLocation|Địa điểm giao hàng
    orderCode|Mã đơn
    shiftKey|Ca bán hàng
    orderDate|Ngày bán
    cashierName|Thu ngân
    shiftCode|Mã ca
    storeName|Cửa hàng
    openingCash|Tiền đầu ca
    cashSalesVnd|Thu tiền mặt
    transferSalesVnd|Thu VietQR
    varianceVnd|Chênh lệch két
    technicianName|KTV phụ trách
    manufacturerClaim1388Vnd|Đòi hãng 1388
    customerQuoteVnd|Ngoài BH
    subtype|Loại chi tiết
    remainingAmount|Còn lại
    customerId|Khách hàng trong danh bạ
    salespersonId|Nhân viên bán hàng
    promotionKeys|Chương trình khuyến mại
    channel|Sàn
    orderCount|Số đơn
    glVoucherCode|Sổ Cái
    value|Giá trị
    sourceLabel|Nguồn
    residentLabel|Cư trú
    payments|Số lần trả
    taxable|Thu nhập chịu thuế
    tax|Thuế đã khấu trừ
    account|Tài khoản
    currency|Tiền tệ
    foreignBalance|Số dư NT
    appliedRate|Tỷ giá áp dụng
    bookVndBalance|Giá trị sổ sách
    revaluedVndBalance|Giá trị đánh giá lại
    fxDiffVnd|Chênh lệch (VND)
    direction|Loại
    foreignAmount|Nguyên tệ
    bookRateAfterOrUsed|Tỷ giá ghi sổ
    txRate|Tỷ giá giao dịch
    gain515Vnd|Lãi 515
    loss635Vnd|Lỗ 635
    runningForeign|Tồn NT sau GD
    catalogLabel|Danh mục
    issueType|Phân loại lỗi
    message|Diễn giải kiểm tra
    doc|Tài liệu ký số
    time|Thời gian ký
    signer|Người ký
    ca|Nhà cung cấp CA
    hash|Mã băm SHA-256
    sellerTaxCode|MST người bán
    sellerName|Nhà cung cấp
    subtotalAmount|Tiền chưa thuế (VND)
    expenseAccount|TK chi phí / kho
    supplierName|Nhà cung cấp
    remainingAmountVnd|Giá trị còn (151)
    grossReceivableVnd|Nợ gốc
    requiredAccountingVnd|Dự phòng cần lập
    currentAllowanceVnd|Đã trích 2293
    escrowAccount|Tài khoản
    originalAmountVnd|Số tiền gốc
    remainingBalanceVnd|Còn lại
    bankName|Ngân hàng
    principalVnd|Số dư gốc (1281)
    annualRatePct|Lãi suất
    accruedInterestVnd|Lãi dự thu (1388)
    eventDate|Ngày hiệu lực
    eventType|Loại nghiệp vụ
    amountVnd|Giá trị
    pitObligationVnd|Thuế TNCN dự tính
    investeeName|Đơn vị nhận góp vốn
    votingPct|Quyền biểu quyết
    costBasisVnd|Giá gốc đầu tư
    dividendsReceivedVnd|Cổ tức đã nhận
    bucketType|Phân loại
    valueVnd|Giá trị
    projectCode|Mã dự án
    projectName|Tên công trình / hạng mục XDCB
    contractorName|Nhà thầu
    accumulatedCostVnd|Chi phí lũy kế (2412)
    baseSalary|Lương theo ngày công
    overtimePay|Làm thêm giờ
    gross|Tổng thu nhập
    dependents|Phụ thuộc
    insuranceDeduction|Bảo hiểm
    taxDeduction|Thuế TNCN
    netSalary|Thực lĩnh
    workDays|Công làm thực tế
    due|Nghĩa vụ đã đối chiếu
    paid|Đã nộp
    remaining|Còn phải nộp
    clearingCode|Mã đối trừ
    clearingDate|Ngày
    cashVoucherCode|Phiếu tiền
    recognizedAmount|Đã ghi 511
    sentDate|Ngày gửi
    recipientEmail|Email nhận
    amountDue|Số tiền nhắc
    subject|Tiêu đề
    deliveryStatus|Kết quả SMTP
    contractCode|Số khế ước
    creditContract|Hợp đồng tín dụng
    principalAmount|Giá trị khoản vay
    disbursedDate|Ngày giải ngân
    principalAccount|Tài khoản hạch toán nợ gốc
    interestAccount|Tài khoản hạch toán lãi
    termMonths|Thời hạn vay (tháng)
    disbursementMethod|Phương thức giải ngân
    beneficiaryAccount|TK thụ hưởng
    rateType|Loại lãi suất
    interestDayBase|Cơ sở tính lãi ngày
    adjustmentMethod|Phương thức điều chỉnh
    repaymentAccount|Chuyển vào tài khoản
    repaymentBankName|Tên ngân hàng
    project|Dự án / Hạng mục
    expenseItem|Khoản mục chi phí
    cashflowItem|Mục thu/chi
    reference|Mã tham chiếu
    scheduleKey|Kỳ theo hợp đồng
    effectiveDate|Ngày hiệu lực
    orgUnitName|Thuộc đơn vị
    defaultItemName|Sản phẩm
    channelType|Kênh bán
    cashInVnd|Thực thu quỹ/NH
    cashOutVnd|Thực chi quỹ/NH
    netCashVnd|Thuần thu chi
    einvoiceRevenueVnd|Doanh thu HĐĐT
    bankInVnd|Tiền vào ngân hàng
    originalKey|Chứng từ gốc
    net|Thuần
    terms_reason|Lý do
    terms_invoiceNo|Số hóa đơn điều chỉnh
    terms_invoiceSymbol|Ký hiệu hóa đơn
    year|Năm tài chính
    openingVoucherCode|Chứng từ mở sổ
    debit|Phát sinh Nợ
    credit|Phát sinh Có
    glBalance|Sổ Cái
    subLedgerBalance|Phân hệ
    diff|Chênh lệch
    offsetDate|Ngày
    notDue|Trong hạn
    overdue1_30|1-30 ngày
    overdue31_60|31-60 ngày
    overdue61_90|61-90 ngày
    overdueOver90|Trên 90 ngày
    totalIncome|Tổng thu nhập
    taxableIncome|Thu nhập tính thuế
    annualTax|Thuế cả năm
    withheld|Đã khấu trừ
    months|Số tháng lương
    exemptIncome|Thu nhập miễn thuế
    insurance|Bảo hiểm bắt buộc
    personalDeduction|Giảm trừ bản thân
    dependentMonths|Số tháng người phụ thuộc
    dependentDeduction|Giảm trừ người phụ thuộc
    difference|Chênh lệch
    authorized|Ủy quyền
    effectiveStatus|Trạng thái
    issueCount|Phát hiện
    ref|Chứng từ / Tài khoản
    detail|Chi tiết
    paymentDate|Ngày thanh toán
    subItemLabel|Nội dung sắc thuế
    taxPeriod|Kỳ thuế
    source|Nguồn tiền
    refCode|Số CT / HĐ
    riskLevel|Mức độ
    einvoiceEnvironment|Môi trường
    einvoiceClientId|Client ID
    einvoiceClientSecret|Client Secret
    einvoiceProviderAccountId|Mã TK nhà cung cấp
    einvoiceTemplateCode|Mẫu số
    einvoiceSeries|Ký hiệu
    advancedAmount|Số tiền tạm ứng
    settleDeadline|Hạn hoàn ứng
    advanceType|Loại hình tạm ứng
    sourceAccountId|Chi từ tài khoản tiền
    issuedAmount|Số tiền cấp (VNĐ)
    spentAmount|Số thực chi
    invoicesSummary|Bảng kê hoặc số tham chiếu chứng từ
    month|Kỳ
    totalPayDays|Tổng công tính lương
    vatRevenue|Doanh thu tính thuế
    vat|Thuế GTGT
    cit|Thuế TNDN
    netPayment|Thực chi
    country|Quốc gia
    businessLabel|Ngành
    citRevenue|Doanh thu tính thuế TNDN
    paidReference|Chứng từ nộp
    content|Nội dung
    taxIdentification|Mã số thuế nộp thay
    businessType|Ngành nghề theo hợp đồng
    priceIncludesTax|Giá hợp đồng
    vatApplicable|Thuế GTGT
    filingMode|Kỳ khai
    storageLocation|Vị trí
    stockByWarehouse|Kho
    lots|Lô / hạn dùng
    transactionCode|Mã phiếu
    transactionDate|Ngày
    lines|Mặt hàng
    totalQuantity|Tổng lượng
    warehouse|Kho
    zone|Khu vực
    shelf|Kệ / ngăn
    currentLocation|Vị trí hiện tại
    recommendedLocation|Vị trí đề xuất
    pickCount|Lượt lấy 365 ngày
    pickedQuantity|Lượng xuất
    deliveryAddress|Địa chỉ
    carrier|Đơn vị vận chuyển
    trackingNumber|Mã vận đơn
    shipmentStatus|Trạng thái
    issueMethod|Phương pháp xuất
    asOfDate|Ngày
    totalRequired|Dự phòng cần có
    totalAdjustment|Trích thêm hoặc hoàn nhập
    count|Mặt hàng
    lotCode|Số lô
    unitCost|Đơn giá vốn
    cogsVnd|Giá vốn xuất kho
    variantSpec|Mã quy cách
    declarationNo|Số tờ khai
    voucherDate|Ngày chứng từ
    cifVnd|Trị giá CIF
    totalTaxesVnd|Tổng thuế
    inventoryValueVnd|Giá trị kho
    recipientOrPayer|Đối tượng
    counterpartyAddress|Địa chỉ
    staffEmployeeId|Nhân viên
    sourceDocument|Chứng từ gốc
    payeeName|Người nhận
    identityNumber|Số định danh
    basis|Căn cứ
    residency|Cư trú
    contractType|Hình thức thuê
    openingBalance|Số dư đầu kỳ
    income|Thu trong kỳ
    expense|Chi trong kỳ
    internalNet|Chuyển nội bộ
    closingBalance|Số dư cuối kỳ
    accountName|Tài khoản
    voucherCount|Số phiếu
    monthlyAmount|Phân bổ hàng tháng
    allocationMonths|Số tháng phân bổ
    customerGroup|Nhóm KH
    minQty|SL tối thiểu
    fixedUnitPrice|Giá cố định
    discountPct|Chiết khấu (%)
    shareholderCode|Mã cổ đông
    idNumber|Số định danh
    sharesCount|Số cổ phần
    parValue|Mệnh giá
    ownershipPercentage|Tỷ lệ sở hữu (%)
    capitalValue|Giá trị vốn góp
    joinDate|Ngày vào làm
    certificateNumber|Số sổ hoặc số cổ phiếu
    holderKind|Cổ đông là
    shareClass|Loại cổ phần (Điều 114 Luật Doanh nghiệp)
    nationality|Quốc tịch
    paidValue|Số vốn đã góp (₫)
    cashAccount|Tài khoản tiền (1121 hoặc 1111)
    index|STT
    branchCode|Mã ĐV
    branchName|Chi nhánh / Đơn vị
    revenueVnd|Doanh thu (VND)
    expenseVnd|Chi phí (VND)
    profitVnd|Lợi nhuận (VND)
    entryCount|Số bút toán
    accounts|Tài khoản tổng hợp
    opening|Số đầu kỳ
    closing|Số cuối kỳ
    priorAmount|Kỳ trước
    item|Tài khoản
    periodDr|Phát sinh Nợ
    periodCr|Phát sinh Có
    openingDebit|Đầu kỳ Nợ
    openingCredit|Đầu kỳ Có
    periodDebit|Phát sinh Nợ
    periodCredit|Phát sinh Có
    closingDebit|Cuối kỳ Nợ
    closingCredit|Cuối kỳ Có
    runCount|Đã chạy
    accumulatedDepreciation|Hao mòn lũy kế
    scopeType|Phạm vi
    stocktakeDate|Ngày KK
    diffCount|Chênh lệch
    conclusion|Kết luận
    accountNumber|Số tài khoản
    accountHolder|Chủ tài khoản
    branch|Chi nhánh mở
    balance|Số dư
    parentCode|Mã cha
    accountType|Loại
    constructionSite|Địa điểm
    orgUnitId|Thuộc đơn vị
    platform|Nền tảng / Sàn
    defaultBuyerName|Tên người mua mặc định
    buyerNameTemplate|Mẫu tên người mua từ API web ngoài
    defaultBuyerTaxCode|Mã số thuế người mua mặc định
    defaultBuyerEmail|Email nhận hóa đơn mặc định
    defaultBuyerAddress|Địa chỉ người mua mặc định
    itemNameTemplate|Mẫu tên sản phẩm từ API web ngoài
    defaultItemCode|Mã hàng hóa
    defaultUnit|Đơn vị tính
    defaultVatRate|Thuế suất GTGT
    defaultRevenueAccount|Tài khoản doanh thu mặc định
    defaultReceivableAccount|Tài khoản công nợ mặc định
    itemType|Loại trang phục
    paymentCodePrefix|Tiền tố mã thanh toán (tùy chọn)
    invoiceAbsenceReason|Bạn mua của ai?
    supplierId|Chọn từ danh bạ
    imageUrl|Ảnh
    apiSku|Mã ánh xạ API ngoài
    paymentCodeSuffixFrom|Hậu tố Từ
    paymentCodeSuffixTo|Đến
    paymentCodeSuffixType|Là
    provisionType|Loại dự phòng
    targetName|Đối tượng
    deltaVnd|Chênh lệch trích / hoàn
    decisionReference|Căn cứ / Quyết định
    relationshipType|Quan hệ liên kết
    ownershipPct|Sở hữu (%)
    transactionValueVnd|Tổng giá trị GDLK
    fiscalYear|Năm
    ebitdaVnd|EBITDA
    netInterestVnd|Lãi vay thuần
    deductibleCap30PctVnd|Trần 30% EBITDA
    nonDeductibleCurrentYearVnd|Khống chế chuyển kỳ sau
    carryingAmountVnd|Giá trị ghi sổ
    taxBaseVnd|Cơ sở tính thuế
    targetDta243Vnd|TK 243 (DTA)
    targetDtl347Vnd|TK 347 (DTL)
    errorYear|Năm sai sót
    dossierType|Loại hồ sơ
    decisionNo|Số quyết định
    recordCount|Số bản ghi
    earliestLawfulPurgeDate|Mốc được tiêu hủy
    sourceAccount|Tài khoản nguồn
    destinationAccount|Tài khoản đích
    transferMethod|Phương thức chuyển tiền
    fee|Phí chuyển
    originalDate|Hạn gốc
    flowLabel|Nguồn
    inflow|Dự thu
    outflow|Dự chi
    scenarioName|Tên kịch bản
    expectedInflow|Dự thu
    expectedOutflow|Dự chi
    projectedBalance|Số dư cuối kỳ
    inflowDetails|Nguồn thu đã lưu
    outflowDetails|Nguồn chi đã lưu
    receivableProbabilityPct|Xác suất thu phải thu (%)
    manualDirection|Điều chỉnh thủ công
    manualAmount|Số tiền điều chỉnh
    manualDate|Ngày điều chỉnh
    manualReference|Nội dung và căn cứ
    productName|Sản phẩm
    totalCost|Tổng giá thành
    closingWip|Dở dang cuối kỳ
    periodStart|Từ ngày
    periodEnd|Đến ngày
    dept|Đơn vị thực hiện
    spent|Đã giải ngân
    remain|Hạn mức còn lại
    allocatedBudget|Ngân sách được duyệt
    remainingBudget|Còn lại
    accountCode|Tài khoản
    level|Cấp
    balanceNature|Số dư
    paymentPeriod|Kỳ trả thu nhập
    taxWithheld|Thuế đã khấu trừ
    payeeKey|Người nhận thu nhập vãng lai
    fromMonth|Từ tháng
    toMonth|Đến tháng
    templateSymbol|Ký hiệu mẫu chứng từ
    series|Ký hiệu chứng từ
    taxName|Tên sắc thuế
    taxGroup|Nhóm
    taxType|Sắc thuế
    taxAuthority|Cơ quan thuế quản lý
    settlementReference|Mã giao dịch
    verifiedAt|Ngày rà soát
    verificationStatus|Trạng thái rà soát
    internalSeverity|Mức độ nội bộ
    reviewOutcome|Kết quả
    amountPayable|Số tiền thuế
    filingDeadline|Hạn nộp hồ sơ
    filingMethod|Chu kỳ kê khai
    taxYear|Năm tính thuế
    previousYearRevenue|Doanh thu năm trước (VNĐ)
    businessUnit|Đơn vị hoặc chi nhánh
    assigneeId|Người phụ trách
    calculationMethod|Phương pháp tính
    taxpayerScope|Đối tượng áp dụng
    taxRateReference|Tham chiếu thuế suất
    legalBasis|Văn bản áp dụng
    conditions|Điều kiện áp dụng
    exceptions|Ngoại lệ
    supplierKey|Nhà cung cấp trong danh bạ CRM
    sourceCode|Mã nguồn thông tin
    sourceName|Nguồn dữ liệu
    sourceReference|Tham chiếu nguồn
    riskIndicators|Dấu hiệu cần rà soát
    types|Các loại chứng từ áp dụng
    voucherTypes|Áp dụng cho CT
    quickPick|Chọn nhanh
    revenue|Doanh thu
    profit|Lãi lỗ ròng
    costItemCode|Khoản mục chi phí
    dimension|Chiều thống kê
    countDate|Kiểm kê đến ngày
    cashAccountName|Quỹ
    counterName|Người kiểm kê
    bookBalance|Số dư theo sổ
    actualBalance|Số kiểm kê thực tế
    approvedBy|Người phê duyệt
    counterpartyType|Đối tượng
    denomination|Mệnh giá
    legalEntity|Pháp nhân
    transactionDateTime|Ngày giao dịch
    computedBalance|Số dư
    counterparty|Đối tác
    duplicate|Trạng thái đồng bộ
    rowNumber|Dòng
    error|Lỗi phát hiện
    bankAccountId|Tài khoản ngân hàng
    classification|Phân loại
    counterAccount|Tài khoản đối ứng
    intermediaryPassword|Mật khẩu / API Secret
    intermediaryPartnerId|Partner ID / App ID
    intermediaryPartnerKey|Partner Key / API Key
    intermediaryApiUrl|Địa chỉ API / Callback
    owningUnit|Đơn vị sở hữu
    ledgerAccountCode|Mã tài khoản sổ cái
    openedAt|Ngày mở tài khoản
    closedAt|Ngày đóng tài khoản
    representative|Người đại diện pháp luật
    transferType|Loại giao dịch
    balanceAfter|Số dư sau giao dịch
    counterpartyName|Đối tác
    counterpartyAccount|Số tài khoản đối tác
    fromAccount|Tài khoản nguồn
    toAccount|Tài khoản đích
    from|Từ
    to|Đến
    reducedRate|Thuế suất
    revenueAccount|TK DT
    ledgerAccount|TK kế toán
    appCode|Ứng dụng
    externalId|Mã GD
    paymentChannel|Kênh
    grossAmount|Giá trị gốc
    gatewayFee|Phí TG
    netProceeds|Thực nhận
    reconcileStatus|Đối soát
    side|Chiều đối chiếu
    portal|Cổng HĐĐT / XML
    register|Bảng kê 01/GTGT
    ledger|Sổ Cái 1331 / 33311
    diffRegGl|Lệch Bảng kê - Sổ Cái
    invoices|Hóa đơn
    invoiceVat|GTGT hóa đơn
    registerVat|GTGT bảng kê
    subtotal|Tiền hàng
    ledgerVat|Thuế đã ghép
    vatMode|Chế độ GTGT
    fixedVatRate|Mức thuế
    feePercent|Tỷ lệ phí dịch vụ
    memoPrefixesText|Tiền tố mã GD
    settlementKeywordsText|Từ khóa nhận diện đối soát ngân hàng
    businessNature|Bản chất nghiệp vụ
    serviceCode|Dịch vụ
    keywords|Từ khóa trên sao kê
    completedQty|SL hoàn thành
    weightOrRatio|Hệ số
    allocatedCostVnd|Giá thành phân bổ (VND)
    unitCostVnd|Giá thành đơn vị (VND)
    periodDate|Ngày tính
    periodName|Tên kỳ
    methodLabel|Phương pháp
    totalFinishedCostVnd|Tổng giá thành
    certNumber|Số serial chứng thư
    provider|Nhà cung cấp
    subjectName|Chủ thể
    signType|Loại hình
    authorizedSigner|Người được phân quyền ký
    total|Số chứng thư
    valid|Còn hiệu lực
    expiring|Sắp hết hạn
    expired|Đã hết hạn
    nextExpiry|Hạn gần nhất
    certKind|Loại chữ ký
    subjectTaxCode|Mã số thuế trên chứng thư
    authorizedSignerEmployeeId|Người được phân quyền ký số
    authorizationNo|Số giấy ủy quyền
    authorizationDate|Ngày giấy ủy quyền
    validFrom|Hiệu lực từ
    validTo|Hết hạn vào
    materialCost|Vật tư trực tiếp
    directLabor|Nhân công trực tiếp
    infrastructureCost|Chi phí máy móc, vận hành
    softwareLicense|Chi phí công cụ, phần mềm
    overheadCost|Chi phí chung khác
    profitMargin|Biên lãi gộp
    plannedRevenue|Doanh thu kế hoạch (VNĐ)
    voucher|Chứng từ
    supplierTaxCode|MST
    topup|Tiền nạp
    refund|Tiền hoàn
    usage|Đã sử dụng
    withdrawal|Đã rút
    prepaid_key|Mã chi phí
    from_date|Từ ngày
    to_date|Đến ngày
    days_in_slice|Số ngày
    mode|Cách tính
    component_code|Mã linh kiện
    node_name|Máy chủ / Node
    serial_number|Serial
    supplier_name|Nhà cung cấp
    original_cost|Nguyên giá
    rule_code|Mã quy tắc
    legal_document|Văn bản pháp lý
    effective_from|Hiệu lực từ
    effective_to|Đến ngày
    terms_paymentMethod|Hình thức thanh toán
    terms_paymentTermDays|Thời hạn thanh toán (ngày)
    terms_contractNo|Số hợp đồng
    terms_signedDate|Ngày ký
    terms_effectiveDate|Ngày hiệu lực
    terms_expiryDate|Ngày hết hạn
    terms_deliveryDate|Ngày giao hàng
    terms_deliveryAddress|Địa điểm giao hàng
    terms_penaltyRate|Phạt vi phạm (%)
    terms_lateInterestRate|Lãi chậm thanh toán (%/năm)
    terms_warrantyMonths|Thời gian bảo hành (tháng)
    terms_note|Ghi chú điều khoản
    docNumber|Số hiệu
    docType|Loại
    issuingDept|Đơn vị ban hành
    signerRole|Chức vụ người ký
    securityLevel|Mức bảo mật
    noteCode|Mã chỉ đạo
    authorRole|Chức danh
    assignedToDept|Đơn vị thực thi
    isPinned|Ghim ưu tiên
    rawActions|Các đầu việc cụ thể
    isActive|Đang hoạt động
    docCategory|Phân loại
    docCode|Số / Ký hiệu văn bản
    issuingAuthority|Đơn vị ban hành / Cơ quan gửi
    signerName|Họ tên người ký ban hành
    signerPosition|Chức danh người ký
    tags|Thẻ từ khóa tìm kiếm
    summary|Ghi chú tóm tắt điều khoản thực hiện
    expirationDate|Ngày hết hiệu lực
    dispatchType|Sổ
    lastNumber|Số cuối cùng
    nextNumber|Số tiếp theo sẽ cấp
    bookNumber|Số vào sổ
    originalCode|Số và Ký hiệu gốc
    documentName|Tài liệu ký số
    partner|Cơ quan ban hành gửi đến / Nơi nhận
    receiverOrAuthor|Cán bộ / Phòng ban chủ trì xử lý
    pageCount|Số trang văn bản
    docDate|Ngày ghi trên VB
    dateReceivedOrIssued|Ngày vào sổ
    urgency|Độ khẩn
    slaDeadline|Hạn cam kết xử lý xong
    processingResult|Kết quả xử lý
    replyToKeys|Phản hồi cho văn bản đến
    relatedKeys|Văn bản liên quan
    forwardNote|Nội dung giao xử lý
    workflowCode|Mã quy trình
    totalSteps|Số cấp phê duyệt
    workflowName|Tên quy trình nghiệp vụ
    slaTargetHours|Cam kết SLA toàn quy trình
    applicableBudgetLimit|Hạn mức kinh phí tối đa (VNĐ)
    encryptionStandard|Tiêu chuẩn mã băm và Chữ ký điện tử
    sessionTimeout|Thời gian tự động khóa phiên ký số
    slackWebhook|Webhook Slack
    autoEscalate|Thông báo quản trị viên khi hồ sơ quá hạn SLA
    blockSelfApproval|Người lập hồ sơ tự xử lý hồ sơ của mình
    tierName|Tên phân cấp hạn mức
    minAmount|Số tiền tối thiểu (VNĐ)
    maxAmount|Số tiền tối đa (VNĐ)
    requiredLevels|Luồng các cấp phê duyệt bắt buộc
    slaHours|Cam kết SLA
    autoEscalateHours|Leo thang sau
    delegatorId|Người ủy quyền
    delegateeId|Người nhận ủy quyền
    fromDate|Từ ngày
    toDate|Đến ngày
    maxBudgetAmount|Hạn mức mỗi hồ sơ (VNĐ)
    supplementalResponse|Phản hồi yêu cầu bổ sung
    budgetAmount|Dự toán kinh phí (VNĐ)
    planCode|Mã kế hoạch
    leaveType|Loại hình nghỉ phép
    totalDays|Tổng số ngày
    approverId|Cán bộ phê duyệt dự kiến
    handoverTasks|Nội dung bàn giao công việc chi tiết
    daysCount|Số ngày nghỉ
    contactPhone|Số điện thoại liên hệ khẩn cấp
    kind|Loại ngày
    otDate|Ngày làm OT
    multiplier|Loại hình và Hệ số OT
    timeRange|Khung giờ OT
    totalHours|Số giờ làm thêm
    baseHourlyRate|Lương cơ sở theo giờ (VNĐ)
    standardDays|Ngày công chuẩn
    actualDays|Công thực tế
    paidLeaveDays|Phép hưởng lương
    unpaidLeaveDays|Nghỉ không lương
    otHoursWeekday|Giờ OT ngày thường
    otHoursWeekend|Giờ OT cuối tuần
    shift|Ca làm việc áp dụng
    fromDay|Từ ngày
    toDay|Đến ngày
    shiftName|Ca làm việc chỉ định
    workHours|Khung giờ ca
    swapTargetKey|Lịch phân ca muốn đổi
    swapReason|Lý do đổi ca
    birthCase|Trường hợp sinh
    carriedOver|Chuyển từ năm trước
    totalEntitled|Tổng quỹ phép
    remainingLeaves|Phép còn lại khả dụng
    pending|Chờ duyệt
    legalCap|Giới hạn luật
    days|Chuyển
    forfeited|Không chuyển
    standardQuota|Phép chuẩn năm
    seniorityQuota|Phép thâm niên
    usedLeaves|Phép đã sử dụng
    fromYear|Năm chuyển phép
    maxDays|Số ngày chuyển tối đa theo quy chế
    shiftCategory|Nhóm ca
    workingHours|Số giờ làm việc thực tế
    breakTime|Thời gian nghỉ giữa ca
    applicableTo|Đơn vị áp dụng
    allowGraceMinutes|Cho phép đi muộn
    nightAllowancePct|Phụ cấp ca đêm
    orgUnit|Đơn vị áp dụng
    repeatType|Lặp theo
    repeatCycle|Chu kì lặp
    alertDate|Ngày ghi nhận
    reviewedBy|Người duyệt
    reviewedAt|Thời điểm duyệt
    alertCode|Mã cảnh báo
    alertType|Loại bất thường
    terms|Điều kiện phân bổ
    serial|Số Serial / Service Tag
    handoverDate|Ngày bàn giao
    checkIn|Giờ vào
    checkOut|Giờ ra
    size|Dung lượng
    uploadDate|Ngày cập nhật
    issuedBy|Đơn vị ban hành / Cấp
    hours|Số giờ làm thêm dự kiến
    timestamp|Thời gian
    basicSalary|Lương cơ bản
    passportNumber|Số hộ chiếu
    jobCategory|Vị trí công việc
    permitStatus|Tình trạng giấy phép
    workPermitNumber|Số giấy phép hoặc căn cứ miễn
    permitIssueDate|Ngày cấp
    permitExpiryDate|Ngày hết hạn
    visa|Thị thực
    visaExpiryDate|Thị thực hết hạn
    residenceCard|Thẻ tạm trú
    residenceCardExpiryDate|Thẻ tạm trú hết hạn
    contractStart|Hợp đồng từ
    contractEnd|Hợp đồng đến
    issueText|Cần xử lý
    grade|Xếp loại KPI
    kpiBonus|Thưởng hiệu suất
    selfScore|Điểm Tự chấm
    managerScore|Điểm Quản lý tổng hợp
    productivityScore|Năng suất
    disciplineScore|Kỷ luật
    innovationScore|Sáng tạo
    evaluatorId|Người đánh giá
    managerComment|Nhận xét của Quản lý
    rewardCode|Mã khen thưởng
    rewardType|Hình thức khen thưởng
    rewardValue|Giá trị phần thưởng (VNĐ)
    achievementSummary|Tóm tắt thành tích đóng góp nổi bật
    contractCategory|Loại
    contractTemplate|Mẫu hợp đồng
    partyBName|Bên B
    partyBTaxCode|Mã số thuế doanh nghiệp
    partyBRepresentative|Người đại diện pháp luật
    partyBPosition|Chức vụ đại diện
    partyBPhone|Số điện thoại liên hệ
    partyBEmail|Email đối tác
    partyBAddress|Địa chỉ trụ sở chính
    partyBIdNumber|Số căn cước công dân
    contractValue|Tổng giá trị hợp đồng
    salary|Mức lương hoặc thù lao định kỳ
    allowance|Phụ cấp trách nhiệm
    stockSharesPercent|Tỷ lệ cổ phần thưởng ESOP
    workLocation|Địa điểm thực hiện hoặc làm việc
    probationCategory|Loại công việc thử việc
    probationDays|Số ngày thử việc trong hợp đồng
    probationSalary|Lương thử việc
    salaryRange|Mức lương dự kiến
    jobCode|Mã vị trí
    headcountNeeded|Chỉ tiêu số lượng
    experienceReq|Yêu cầu kinh nghiệm và Kỹ năng cốt lõi
    recruiter|HR Phụ trách tuyển dụng
    region|Khu vực
    province|Tỉnh/Thành phố
    ward|Phường/Xã
    personalAccount|Tài khoản cá nhân
    appliedAt|Ngày tiếp nhận CV
    interviewAt|Lịch phỏng vấn
    interviewer|Người phỏng vấn
    offerDate|Ngày gửi Offer
    hiredDate|Ngày nhận việc
    offerSalary|Lương đề nghị (₫/tháng)
    instructor|Giảng viên
    courseCode|Mã khóa
    courseName|Tên khóa học
    durationHours|Số giờ
    completionRate|Tỷ lệ hoàn thành
    instructorId|Giảng viên / Chuyên gia đào tạo
    salaryBudget|Quỹ lương định biên
    positionCode|Mã vị trí
    quota|Định biên
    actual|Thực tế
    vacancies|Còn thiếu
    levelDistribution|Cơ cấu cấp bậc
    issuingOrg|Tổ chức cấp chứng chỉ
    certCode|Mã chứng chỉ
    certName|Tên chứng chỉ
    empCode|Mã nhân viên
    credentialId|Số hiệu
    companySponsored|Công ty tài trợ
    examFee|Lệ phí thi
    verificationUrl|Đường link xác thực trực tuyến
    deliveryDate|Ngày giao
    batchName|Đợt
    oldValue|Giá trị cũ
    newValue|Giá trị mới
    decisionNumber|Số quyết định
    verifiedBy|Đơn vị, phương thức xác minh
    signerId|Người ký
    terminationType|Hình thức chấm dứt
    workStartDate|Ngày bắt đầu làm việc
    averageSalary|Lương bình quân 6 tháng liền kề
    contractKind|Loại hợp đồng
    noticeGivenDate|Ngày báo trước
    unusedLeaveDays|Ngày phép năm chưa nghỉ
    unemploymentInsuredMonths|Tháng đã đóng bảo hiểm thất nghiệp
    paidSeveranceMonths|Tháng đã được trả trợ cấp trước đó
    discForm|Hình thức kỷ luật
    discKind|Loại hành vi vi phạm
    discViolationDate|Ngày xảy ra vi phạm
    discDiscoveredDate|Ngày phát hiện
    discNoticeDate|Ngày thông báo họp xử lý
    discHearingDate|Ngày họp xử lý kỷ luật
    discAttendance|Người lao động tại cuộc họp
    discUnion|Tổ chức đại diện người lao động
    discProtected|Trường hợp được bảo vệ
    discDelayMonths|Số tháng kéo dài nâng lương
    discGround|Căn cứ sa thải
    module|Phân hệ
    resourceId|Mã đối tượng
    clientKey|Client ID
    redirectUri|Authorized JavaScript origins
    allowedDomain|Tên miền Google Workspace nội bộ
    enforceGoogleLogin|Chế độ xác thực đăng nhập
    createdAt|Ngày tạo
    delta|Điểm
    rewardName|Phần thưởng
    saleId|Chứng từ bán hàng
    points|Số điểm
    salespersonDepartment|Phòng ban
    commission|Hoa hồng
    rate|Tỷ lệ
    totalValue|Tổng giao dịch
    debtBalance|Công nợ
    creditLimit|Hạn mức tín dụng
    tier|Hạng
    creditDays|Số ngày được nợ
    discountDays|Thời hạn hưởng chiết khấu
    discountRate|Tỷ lệ chiết khấu
    rating|Đánh giá CSAT
    assignedStaff|Cán bộ xử lý
    feedbackCode|Mã phản hồi
    contactId|Chọn khách hàng trong danh bạ
    clientName|Tên đối tác hoặc khách hàng
    resolutionAction|Biện pháp xử lý và kết quả
    roles|Vai trò
    citizenId|Số định danh cá nhân
    totalScore|Tổng điểm
    evaluator|Người đánh giá
    evalCode|Mã đánh giá
    evalPeriod|Kỳ đánh giá
    qualityScore|CL
    deliveryScore|TĐ
    priceScore|Giá
    serviceScore|DV
    strengths|Ưu điểm
    weaknesses|Điểm cần cải thiện
    decision|Kết luận đề xuất của Hội đồng
    promotionType|Loại
    target|Đối tượng áp dụng
    amountBasis|Căn cứ khuyến mại
    orgUnitKeys|Cơ cấu tổ chức
    employeeIds|Nhân viên áp dụng
    eligibleItemCodes|Bộ quà hoặc hàng hóa áp dụng
    customerKeys|Khách hàng
    combinablePromotionKeys|Chương trình được áp dụng đồng thời
    taxCondition|Điều kiện thuế
    minimumSubtotal|Điều kiện theo thành tiền
    discountKind|Kiểu chiết khấu
    discountValue|Giá trị chiết khấu
    enabled|Kích hoạt
    allowConcurrent|Áp dụng đồng thời khuyến mại khác
    applyOnce|Giới hạn sử dụng
    downloadsCount|Lượt tải
    format|Định dạng
    reportTitle|Tên báo cáo
    sendTime|Giờ gửi
    recipients|Người nhận (Email)
    apiKeyPrefix|Khóa
    scopes|Quyền truy cập
    defaultServiceCode|Mã dịch vụ mặc định
    webhookUrl|Địa chỉ nhận thông báo hóa đơn
    deletedAt|Thời điểm xóa
    order|Thứ tự
    positionGroup|Nhóm vị trí
    defaultAmount|Kinh phí gợi ý (VNĐ)
    twoFactor|Xác thực 2FA
    lastLogin|Đăng nhập cuối
    username|Mã nhân viên / Tên đăng nhập
    roleCode|Vai trò nghiệp vụ
    googleEmails|Email đăng nhập Google bổ sung
    password|Mật khẩu khởi tạo
    middleLastName|Họ và đệm
    firstName|Tên
    gender|Giới tính
    personalEmail|Email cá nhân
    jobTitle|Chức danh
    probationDate|Ngày thử việc
    officialDate|Ngày chính thức
    workPhone|Điện thoại cơ quan
    workEmail|Email công ty
    newPassword|Mật khẩu mới
    confirmPassword|Xác nhận mật khẩu
    loginCount|Số lần đăng nhập
    operationCount|Số thao tác
    lastUsedAt|Dùng gần nhất
    host|Máy chủ SMTP
    port|Cổng SMTP
    senderEmail|Email người gửi
    senderName|Tên hiển thị người gửi
    security|Bảo mật kết nối
    portalUrl|Địa chỉ cổng nhân viên
    targetAudience|Đối tượng
    channels|Kênh gửi
    sender|Đơn vị phát hành / Người gửi
    creator|Người thực hiện
    user|Người dùng
    scopeText|Phạm vi
    usersCount|Số người dùng
    price|Đơn giá
    documentType|Loại chứng từ
    currentBalance|Số dư hiện tại
    accountManager|Người phụ trách
    activationStatus|Trạng thái tài khoản
    ip|Địa chỉ IP
    device|Thiết bị
    browser|Trình duyệt
    loginTime|Đăng nhập lúc
    lastActive|Hoạt động gần nhất
    expiresAt|Hết hạn lúc
    system|Vai trò hệ thống
    """
}
