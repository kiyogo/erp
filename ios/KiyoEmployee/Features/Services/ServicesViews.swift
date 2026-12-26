import SwiftUI

private let meetingTimeSlots = [
    "08:30 - 09:30", "09:00 - 10:00", "10:00 - 11:00", "11:00 - 12:00",
    "13:30 - 14:30", "14:00 - 15:00", "15:00 - 16:00", "16:00 - 17:00"
]

// MARK: - Meeting Rooms & Bookings
struct MeetingRoomsView: View {
    @Environment(AppStore.self) private var store
    @State private var segment = 0
    @State private var showBookSheet = false
    @State private var preselectRoomKey: String?
    @State private var showAllDates = true
    @State private var filterDate = Date()

    var body: some View {
        VStack(spacing: 0) {
            Picker("Mục", selection: $segment) {
                Text("Phòng họp").tag(0)
                Text("Lịch đặt phòng").tag(1)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)

            ScrollView {
                VStack(spacing: 12) {
                    if segment == 0 {
                        if store.meetingRooms.isEmpty {
                            EmptyStateCard(systemImage: "door.left.hand.open", title: "Chưa có phòng họp nào", subtitle: "Danh sách phòng họp của doanh nghiệp sẽ hiển thị tại đây.")
                        } else {
                            ForEach(store.meetingRooms) { room in
                                let available = room.status.isEmpty || room.status == "Hoạt động" || room.status == "Sẵn sàng"
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack {
                                        Text(room.name).font(.headline)
                                        Spacer()
                                        StatusPill(status: room.status.isEmpty ? "Hoạt động" : room.status)
                                    }
                                    Text("Sức chứa \(room.capacity) người • \(room.location.isEmpty ? "Văn phòng chính" : room.location)")
                                        .font(.caption).foregroundStyle(.secondary)
                                    if !room.equipment.isEmpty {
                                        ScrollView(.horizontal, showsIndicators: false) {
                                            HStack(spacing: 6) {
                                                ForEach(room.equipment, id: \.self) { eq in
                                                    Text(eq)
                                                        .font(.caption2)
                                                        .padding(.horizontal, 9)
                                                        .padding(.vertical, 4)
                                                        .background(.quaternary, in: Capsule())
                                                }
                                            }
                                        }
                                    }
                                    HStack {
                                        Spacer()
                                        Button("Đặt phòng này") {
                                            preselectRoomKey = room.key
                                            showBookSheet = true
                                        }
                                        .nativeGlassButton()
                                        .disabled(!available)
                                    }
                                }
                                .padding(14)
                                .nativeGlassCard(cornerRadius: 18)
                            }
                        }
                    } else {
                        HStack {
                            Button("Tất cả ngày") { showAllDates = true }
                                .font(.subheadline.weight(showAllDates ? .semibold : .regular))
                                .padding(.horizontal, 14).padding(.vertical, 8)
                                .background(showAllDates ? Color.accentColor.opacity(0.18) : Color(.secondarySystemGroupedBackground), in: Capsule())
                            Button("Theo ngày") { showAllDates = false }
                                .font(.subheadline.weight(!showAllDates ? .semibold : .regular))
                                .padding(.horizontal, 14).padding(.vertical, 8)
                                .background(!showAllDates ? Color.accentColor.opacity(0.18) : Color(.secondarySystemGroupedBackground), in: Capsule())
                            Spacer()
                        }

                        if !showAllDates {
                            DatePicker("Ngày họp", selection: $filterDate, displayedComponents: .date)
                                .padding(12)
                                .nativeGlassCard(cornerRadius: 14)
                        }

                        let targetIso = Formatters.dateToIso(filterDate)
                        let visible = showAllDates ? store.roomBookings : store.roomBookings.filter { $0.date.hasPrefix(targetIso) }

                        if visible.isEmpty {
                            EmptyStateCard(systemImage: "calendar.badge.clock", title: "Chưa có lịch đặt phòng", subtitle: "Nhấn dấu cộng ở góc trên để đặt phòng họp mới.")
                        } else {
                            ForEach(visible) { b in
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        Text(b.roomName.isEmpty ? "Phòng họp" : b.roomName).font(.caption.weight(.semibold)).foregroundStyle(.tint)
                                        Spacer()
                                        StatusPill(status: b.status)
                                    }
                                    Text(b.meetingTitle).font(.headline)
                                    Text("\(Formatters.formatIsoDate(b.date)) • \(b.timeSlot) • \(b.participantsCount) người")
                                        .font(.caption).foregroundStyle(.secondary)
                                    if !b.bookedBy.isEmpty {
                                        Text("Người đặt: \(b.bookedBy)").font(.caption2).foregroundStyle(.secondary)
                                    }
                                    if b.status == "Đã xác nhận" && (b.bookedById == nil || b.bookedById == store.currentUser?.id) {
                                        HStack {
                                            Spacer()
                                            Button("Hủy lịch họp", role: .destructive) {
                                                Task { await store.cancelRoomBooking(key: b.key) }
                                            }
                                            .font(.subheadline)
                                        }
                                    }
                                }
                                .padding(14)
                                .nativeGlassCard(cornerRadius: 16)
                            }
                        }
                    }
                }
                .padding(16)
            }
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle("Đặt phòng họp")
        .refreshable { await store.loadMeetingRooms() }
        .task { await store.loadMeetingRooms() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    preselectRoomKey = store.meetingRooms.first?.key
                    showBookSheet = true
                } label: { Image(systemName: "plus") }
            }
        }
        .sheet(isPresented: $showBookSheet) {
            BookMeetingRoomSheet(initialRoomKey: preselectRoomKey)
        }
    }
}

private struct BookMeetingRoomSheet: View {
    let initialRoomKey: String?
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var roomKey = ""
    @State private var title = ""
    @State private var date = Date()
    @State private var slot = meetingTimeSlots[0]
    @State private var participants = 4

    var body: some View {
        NavigationStack {
            Form {
                if !store.meetingRooms.isEmpty {
                    Picker("Phòng họp", selection: $roomKey) {
                        ForEach(store.meetingRooms) { r in
                            Text("\(r.name) • \(r.capacity) chỗ").tag(r.key)
                        }
                    }
                }
                TextField("Nội dung cuộc họp", text: $title)
                DatePicker("Ngày họp", selection: $date, displayedComponents: .date)
                Picker("Khung giờ", selection: $slot) {
                    ForEach(meetingTimeSlots, id: \.self) { Text($0).tag($0) }
                }
                Stepper("Số người tham dự: \(participants)", value: $participants, in: 1...100)
            }
            .navigationTitle("Đặt phòng họp")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                roomKey = initialRoomKey ?? store.meetingRooms.first?.key ?? ""
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Xác nhận") {
                        Task {
                            if await store.createRoomBooking(
                                roomKey: roomKey,
                                title: title.trimmingCharacters(in: .whitespaces),
                                participants: participants,
                                date: Formatters.dateToIso(date),
                                timeSlot: slot
                            ) { dismiss() }
                        }
                    }
                    .disabled(roomKey.isEmpty || title.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}

// MARK: - Business Travel
struct BusinessTravelView: View {
    @Environment(AppStore.self) private var store
    @State private var filter = "Tất cả"
    @State private var showCreate = false
    @State private var detailItem: BusinessTravelItem?
    @State private var settlingItem: BusinessTravelItem?

    var body: some View {
        let pendingCount = store.businessTravels.filter { $0.status.contains("Chờ") }.count
        let approvedBudget = store.businessTravels
            .filter { $0.status == "Đã duyệt công tác" || $0.status == "Đang diễn ra" }
            .reduce(0.0) { $0 + $1.budgetEstimated }

        let visible = store.businessTravels.filter { t in
            switch filter {
            case "Chờ duyệt": return t.status.contains("Chờ")
            case "Đã duyệt": return (t.status.contains("duyệt") && !t.status.contains("Chờ")) || t.status == "Đang diễn ra"
            case "Từ chối": return t.status.contains("Từ chối")
            default: return true
            }
        }

        ScrollView {
            VStack(spacing: 12) {
                HStack(spacing: 10) {
                    MetricCard(label: "Chờ duyệt", value: "\(pendingCount)", subtitle: "Tổng \(store.businessTravels.count) chuyến")
                    MetricCard(label: "Dự toán đã duyệt", value: Formatters.formatVnd(approvedBudget))
                }

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(["Tất cả", "Chờ duyệt", "Đã duyệt", "Từ chối"], id: \.self) { f in
                            Button(f) { filter = f }
                                .font(.subheadline.weight(filter == f ? .semibold : .regular))
                                .padding(.horizontal, 14).padding(.vertical, 8)
                                .background(filter == f ? Color.accentColor.opacity(0.18) : Color(.secondarySystemGroupedBackground), in: Capsule())
                        }
                    }
                }

                if visible.isEmpty {
                    EmptyStateCard(systemImage: "airplane.departure", title: "Chưa có đề xuất công tác", subtitle: "Nhấn dấu cộng ở góc trên để tạo đề xuất công tác mới.")
                } else {
                    ForEach(visible) { t in
                        Button { detailItem = t } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack {
                                    Text("\(t.travelCode) • \(t.tripType)").font(.caption.weight(.semibold)).foregroundStyle(.tint)
                                    Spacer()
                                    StatusPill(status: t.status)
                                }
                                Text(t.destination).font(.headline).foregroundStyle(.primary)
                                Text("\(Formatters.formatIsoDate(t.startDate)) → \(Formatters.formatIsoDate(t.endDate)) • \(t.daysCount) ngày")
                                    .font(.caption).foregroundStyle(.secondary)
                                Text("Dự toán: \(Formatters.formatVnd(t.budgetEstimated)) • Tạm ứng: \(Formatters.formatVnd(t.advanceAmount))")
                                    .font(.caption)
                                HStack {
                                    Spacer()
                                    if t.status == "Đã duyệt công tác" || t.status == "Đang diễn ra" {
                                        Button("Quyết toán") { settlingItem = t }.nativeGlassButton()
                                    }
                                    if t.status == "Chờ lãnh đạo duyệt" {
                                        Button("Hủy đề xuất", role: .destructive) {
                                            Task { await store.deleteBusinessTravel(key: t.key) }
                                        }
                                        .font(.subheadline)
                                    }
                                }
                            }
                            .padding(14)
                            .nativeGlassCard(cornerRadius: 18, interactive: true)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(16)
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle("Đề xuất công tác")
        .refreshable { await store.loadBusinessTravels() }
        .task { await store.loadBusinessTravels() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { showCreate = true } label: { Image(systemName: "plus") }
            }
        }
        .sheet(isPresented: $showCreate) { CreateTravelSheet() }
        .sheet(item: $detailItem) { t in
            NavigationStack {
                List {
                    InfoRow(label: "Trạng thái", value: t.status)
                    InfoRow(label: "Loại chuyến", value: t.tripType)
                    InfoRow(label: "Điểm đến", value: t.destination)
                    InfoRow(label: "Thời gian", value: "\(Formatters.formatIsoDate(t.startDate)) → \(Formatters.formatIsoDate(t.endDate))")
                    InfoRow(label: "Số ngày", value: "\(t.daysCount) ngày")
                    InfoRow(label: "Mục đích", value: t.purpose)
                    InfoRow(label: "Phương tiện", value: t.flightTicket)
                    InfoRow(label: "Khách sạn", value: t.hotelName)
                    InfoRow(label: "Dự toán", value: Formatters.formatVnd(t.budgetEstimated))
                    InfoRow(label: "Tạm ứng", value: Formatters.formatVnd(t.advanceAmount))
                    InfoRow(label: "Thực tế", value: Formatters.formatVnd(t.actualExpense))
                    InfoRow(label: "Quyết toán", value: t.settlementStatus)
                }
                .navigationTitle(t.travelCode)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Đóng") { detailItem = nil } } }
            }
        }
        .sheet(item: $settlingItem) { t in
            TravelSettlementSheet(travel: t)
        }
    }
}

private struct CreateTravelSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var tripType = "Nội địa"
    @State private var destination = ""
    @State private var startDate = Date().addingTimeInterval(86400)
    @State private var endDate = Date().addingTimeInterval(86400 * 3)
    @State private var purpose = ""
    @State private var flight = ""
    @State private var hotel = ""
    @State private var budget = "5000000"
    @State private var advance = "0"
    @State private var err: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker("Loại chuyến", selection: $tripType) {
                    Text("Nội địa").tag("Nội địa")
                    Text("Quốc tế").tag("Quốc tế")
                }
                .pickerStyle(.segmented)
                TextField("Địa điểm công tác", text: $destination)
                DatePicker("Từ ngày", selection: $startDate, displayedComponents: .date)
                DatePicker("Đến ngày", selection: $endDate, displayedComponents: .date)
                TextField("Mục đích công tác", text: $purpose, axis: .vertical).lineLimit(2...4)
                TextField("Phương tiện di chuyển", text: $flight)
                TextField("Khách sạn lưu trú", text: $hotel)
                TextField("Dự toán chi phí VNĐ", text: $budget).keyboardType(.numberPad)
                TextField("Số tiền tạm ứng VNĐ", text: $advance).keyboardType(.numberPad)
                if let err { Text(err).foregroundStyle(.red).font(.footnote) }
            }
            .navigationTitle("Tạo đề xuất công tác")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi") {
                        let b = Double(budget) ?? 0
                        let a = Double(advance) ?? 0
                        if destination.trimmingCharacters(in: .whitespaces).isEmpty { err = "Vui lòng nhập địa điểm." }
                        else if purpose.trimmingCharacters(in: .whitespaces).isEmpty { err = "Vui lòng nhập mục đích." }
                        else if a > b { err = "Tạm ứng không được vượt dự toán." }
                        else {
                            let sIso = Formatters.dateToIso(startDate)
                            let eIso = Formatters.dateToIso(endDate)
                            let days = Int(Formatters.calculateDaysBetween(startIso: sIso, endIso: eIso))
                            Task {
                                if await store.createBusinessTravel(
                                    tripType: tripType, destination: destination, startDate: sIso, endDate: eIso,
                                    daysCount: days, purpose: purpose, flightTicket: flight, hotelName: hotel,
                                    budgetEstimated: b, advanceAmount: a
                                ) { dismiss() }
                            }
                        }
                    }
                }
            }
        }
    }
}

private struct TravelSettlementSheet: View {
    let travel: BusinessTravelItem
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var actual: String
    @State private var invoiceRef: String
    @State private var note: String

    init(travel: BusinessTravelItem) {
        self.travel = travel
        _actual = State(initialValue: String(Int64(travel.actualExpense > 0 ? travel.actualExpense : travel.budgetEstimated)))
        _invoiceRef = State(initialValue: travel.invoiceReference ?? "")
        _note = State(initialValue: travel.settlementNote ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Chi phí thực tế VNĐ", text: $actual).keyboardType(.numberPad)
                TextField("Số hóa đơn chứng từ", text: $invoiceRef)
                TextField("Ghi chú quyết toán", text: $note, axis: .vertical).lineLimit(2...5)
            }
            .navigationTitle("Quyết toán \(travel.travelCode)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Hủy") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Gửi") {
                        Task {
                            if await store.submitTravelSettlement(key: travel.key, actualExpense: Double(actual) ?? 0, invoiceRef: invoiceRef, note: note) {
                                dismiss()
                            }
                        }
                    }
                }
            }
        }
    }
}

// MARK: - IT & Admin Support Ticket
struct SupportTicketView: View {
    @Environment(AppStore.self) private var store
    private let categories = ["Thiết bị phần cứng", "Phần mềm hệ thống", "Tài khoản và quyền truy cập", "Mạng nội bộ", "Hành chính văn phòng"]
    private let priorities = ["Thấp", "Trung bình", "Cao", "Khẩn cấp"]

    @State private var category = "Thiết bị phần cứng"
    @State private var priority = "Trung bình"
    @State private var title = ""
    @State private var description = ""

    var body: some View {
        Form {
            Section("Phân loại yêu cầu") {
                Picker("Danh mục", selection: $category) {
                    ForEach(categories, id: \.self) { Text($0).tag($0) }
                }
                Picker("Mức độ ưu tiên", selection: $priority) {
                    ForEach(priorities, id: \.self) { Text($0).tag($0) }
                }
            }
            Section("Nội dung sự cố") {
                TextField("Tiêu đề sự cố hoặc yêu cầu", text: $title)
                TextField("Mô tả chi tiết", text: $description, axis: .vertical).lineLimit(4...8)
            }
            Section {
                Button {
                    Task {
                        if await store.createSupportTicket(
                            title: title.trimmingCharacters(in: .whitespaces),
                            category: category,
                            priority: priority,
                            description: description.trimmingCharacters(in: .whitespaces)
                        ) {
                            title = ""
                            description = ""
                        }
                    }
                } label: {
                    Label("Gửi phiếu yêu cầu", systemImage: "paperplane.fill")
                        .frame(maxWidth: .infinity)
                }
                .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || description.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .navigationTitle("Hỗ trợ kỹ thuật IT")
    }
}
