import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LinkOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Tag } from '../../custom-ui';
import { contractsApi, tasksApi } from '../../api/endpoints';
import { fetchAllCollectionRows } from '../attendance/TimesheetBoardDialog';

export interface Employee360Target {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department?: string;
  position?: string;
  role?: string;
  roleCode?: string;
  isEmployeePortal?: boolean;
}

type Section360 = {
  title: string;
  route: string;
  items: Array<{ id: string; primary: string; secondary?: string; tag?: string; tagColor?: string }>;
  error?: string;
};

const norm = (value?: unknown) => String(value || '').trim().toLowerCase();

export const Employee360Panel: React.FC<{ target: Employee360Target }> = ({ target }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [sections, setSections] = useState<Section360[]>([]);

  const empId = String(target.employeeId || '').trim();
  const empCode = norm(target.employeeCode);

  const load360 = async () => {
    if (!empId && !empCode) return;
    setLoading(true);
    try {
      const [
        contractsRes,
        orgUnitsRes,
        historyRes,
        timesheetsRes,
        leavesRes,
        overtimeRes,
        payrollRes,
        pitRes,
        insuranceRes,
        bankRes,
        advancesRes,
        assetsRes,
        uniformsRes,
        trainingRes,
        certsRes,
        rewardsRes,
        tasksRes,
        docsRes,
        digisigsRes,
      ] = await Promise.allSettled([
        contractsApi.getAll().then((r) => r.data?.data || []),
        fetchAllCollectionRows<any>('business_org_units'),
        fetchAllCollectionRows<any>('hr_employee_history'),
        fetchAllCollectionRows<any>('attendance_timesheet_summary'),
        fetchAllCollectionRows<any>('leave_requests'),
        fetchAllCollectionRows<any>('attendance_overtime'),
        fetchAllCollectionRows<any>('payroll'),
        fetchAllCollectionRows<any>('finance_pit_vouchers'),
        fetchAllCollectionRows<any>('insurance_adjustments'),
        fetchAllCollectionRows<any>('employee_bank_accounts'),
        fetchAllCollectionRows<any>('finance_advances'),
        fetchAllCollectionRows<any>('asset_allocations'),
        fetchAllCollectionRows<any>('hr_uniforms'),
        fetchAllCollectionRows<any>('hr_training_courses'),
        fetchAllCollectionRows<any>('hr_certificates'),
        fetchAllCollectionRows<any>('hr_rewards'),
        tasksApi.getAll().then((r) => r.data?.data || []),
        fetchAllCollectionRows<any>('enterprise_documents'),
        fetchAllCollectionRows<any>('employee_digisigs'),
      ]);

      // Khớp nhân sự ưu tiên tuyệt đối theo employeeId chuẩn, chỉ fallback mã nhân viên cho bản ghi cũ (không bao giờ tự khớp theo họ tên tránh trùng tên).
      const belongs = (row: any) => {
        if (!row) return false;
        const ids = [row.employeeId, row.employeeUserId, row.userId, row.ownerId, row.assigneeId, row.requesterId, row.recipientId]
          .map((v) => String(v || '').trim())
          .filter(Boolean);
        if (empId && ids.includes(empId)) return true;
        if (Array.isArray(row.employeeIds) && empId && row.employeeIds.includes(empId)) return true;
        if (Array.isArray(row.participantIds) && empId && row.participantIds.includes(empId)) return true;
        const codes = [row.employeeCode, row.empCode, row.partyBCode]
          .map((v) => norm(v))
          .filter(Boolean);
        if (empCode && codes.includes(empCode)) return true;
        return false;
      };

      const prefix = target.isEmployeePortal ? '/employee' : '/admin';

      const matchedOrgUnit = orgUnitsRes.status === 'fulfilled'
        ? orgUnitsRes.value.find((u: any) => norm(u.name) === norm(target.department) || norm(u.code) === norm(target.department))
        : null;

      const nextSections: Section360[] = [
        {
          title: 'Đơn vị tổ chức, chức danh và quyền truy cập',
          route: target.isEmployeePortal ? '/employee/profile' : '/admin/business/org-units',
          items: [
            {
              id: 'org-unit',
              primary: `Đơn vị: ${matchedOrgUnit ? `${matchedOrgUnit.name} (${matchedOrgUnit.code})` : (target.department || 'Chưa gán đơn vị')}`,
              secondary: `Chức danh: ${target.position || 'Chưa cập nhật'}`,
              tag: target.roleCode ? `${target.role || 'USER'} · ${target.roleCode}` : (target.role || 'USER'),
              tagColor: target.role === 'ADMIN' ? 'purple' : 'blue',
            },
          ],
        },
        {
          title: 'Hợp đồng lao động',
          route: target.isEmployeePortal ? '/employee/contracts' : '/admin/hr/contracts',
          error: contractsRes.status === 'rejected' ? 'Không tải được hợp đồng.' : undefined,
          items: contractsRes.status === 'fulfilled'
            ? contractsRes.value.filter(belongs).map((c: any) => ({
                id: String(c.id || c.key),
                primary: `${c.contractCode || c.code || 'Hợp đồng'} · ${c.contractType || c.title || ''}`.trim(),
                secondary: `${c.startDate || '-'} đến ${c.endDate || 'Không xác định thời hạn'}`,
                tag: c.status || 'Hiệu lực',
                tagColor: c.status === 'Đang hiệu lực' || c.status === 'Đã ký' ? 'success' : 'processing',
              }))
            : [],
        },
        {
          title: 'Quá trình công tác và biến động',
          route: `${prefix}/hr/history`,
          error: historyRes.status === 'rejected' ? 'Không tải được quá trình công tác.' : undefined,
          items: historyRes.status === 'fulfilled'
            ? historyRes.value.filter(belongs).map((h: any) => ({
                id: String(h.id || h.key),
                primary: `${h.eventType || h.category || 'Biến động'} · ${h.title || h.position || ''}`.trim(),
                secondary: `${h.effectiveDate || h.date || '-'} ${h.department ? `· ${h.department}` : ''}`.trim(),
                tag: h.status || 'Đã ghi nhận',
                tagColor: 'cyan',
              }))
            : [],
        },
        {
          title: 'Tổng hợp chấm công',
          route: target.isEmployeePortal ? '/employee/timesheet' : '/admin/attendance/timesheet/summary',
          error: timesheetsRes.status === 'rejected' ? 'Không tải được chấm công.' : undefined,
          items: timesheetsRes.status === 'fulfilled'
            ? timesheetsRes.value.filter(belongs).map((t: any) => ({
                id: String(t.id || t.key),
                primary: `Kỳ ${t.month || '-'} · Công tính lương: ${t.totalPayDays ?? 0} / ${t.standardDays ?? 0}`,
                secondary: `Thực tế: ${t.actualDays ?? 0} · Phép hưởng lương: ${t.paidLeaveDays ?? 0} · OT: ${(Number(t.otHoursWeekday) || 0) + (Number(t.otHoursWeekend) || 0) + (Number(t.otHoursHoliday) || 0)} giờ`,
                tag: t.status || 'Chờ đối soát',
                tagColor: t.status === 'Đã khóa công' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Đơn nghỉ phép',
          route: target.isEmployeePortal ? '/employee/leaves' : '/admin/attendance/leave/requests',
          error: leavesRes.status === 'rejected' ? 'Không tải được đơn nghỉ phép.' : undefined,
          items: leavesRes.status === 'fulfilled'
            ? leavesRes.value.filter(belongs).map((l: any) => ({
                id: String(l.id || l.key),
                primary: `${l.leaveType || l.type || 'Nghỉ phép'} (${l.totalDays ?? l.days ?? 0} ngày)`,
                secondary: `${l.fromDate || l.startDate || '-'} đến ${l.toDate || l.endDate || '-'}`,
                tag: l.status || 'Chờ duyệt',
                tagColor: l.status === 'Đã duyệt' ? 'success' : l.status === 'Từ chối' ? 'error' : 'warning',
              }))
            : [],
        },
        {
          title: 'Làm thêm giờ (OT)',
          route: target.isEmployeePortal ? '/employee/overtime' : '/admin/attendance/overtime',
          error: overtimeRes.status === 'rejected' ? 'Không tải được dữ liệu làm thêm giờ.' : undefined,
          items: overtimeRes.status === 'fulfilled'
            ? overtimeRes.value.filter(belongs).map((o: any) => ({
                id: String(o.id || o.key),
                primary: `${o.otDate || o.date || '-'} · ${o.totalHours ?? o.hours ?? 0} giờ`,
                secondary: o.reason || o.otType || 'Làm thêm giờ',
                tag: o.status || 'Chờ duyệt',
                tagColor: String(o.status || '').includes('Đã duyệt') ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Bảng lương và phiếu lương',
          route: target.isEmployeePortal ? '/employee/payslip' : '/admin/finance/payroll',
          error: payrollRes.status === 'rejected' ? 'Không tải được dữ liệu lương.' : undefined,
          items: payrollRes.status === 'fulfilled'
            ? payrollRes.value.filter(belongs).map((p: any) => ({
                id: String(p.id || p.key),
                primary: `Kỳ ${p.month || '-'} · Thực lĩnh: ${Number(p.netSalary || 0).toLocaleString('vi-VN')} ₫`,
                secondary: `Lương cơ bản: ${Number(p.baseSalary || 0).toLocaleString('vi-VN')} ₫ · BH: ${Number(p.insuranceDeduction || 0).toLocaleString('vi-VN')} ₫ · Thuế TNCN: ${Number(p.taxDeduction || 0).toLocaleString('vi-VN')} ₫`,
                tag: p.status || 'Chưa chi trả',
                tagColor: p.status === 'Đã chi trả' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Chứng từ khấu trừ thuế TNCN',
          route: '/admin/finance/tax/pit-vouchers',
          error: pitRes.status === 'rejected' ? 'Không tải được chứng từ TNCN.' : undefined,
          items: pitRes.status === 'fulfilled'
            ? pitRes.value.filter(belongs).map((v: any) => ({
                id: String(v.id || v.key),
                primary: `${v.voucherNumber || v.code || 'Chứng từ TNCN'} · Kỳ ${v.period || v.year || '-'}`,
                secondary: `Thu nhập chịu thuế: ${Number(v.taxableIncome || 0).toLocaleString('vi-VN')} ₫ · Thuế khấu trừ: ${Number(v.taxWithheld || 0).toLocaleString('vi-VN')} ₫`,
                tag: v.status || 'Đã lập',
                tagColor: 'blue',
              }))
            : [],
        },
        {
          title: 'Bảo hiểm xã hội',
          route: '/admin/insurance/overview',
          error: insuranceRes.status === 'rejected' ? 'Không tải được biến động bảo hiểm.' : undefined,
          items: insuranceRes.status === 'fulfilled'
            ? insuranceRes.value.filter(belongs).map((ins: any) => ({
                id: String(ins.id || ins.key),
                primary: `${ins.adjustmentType || ins.type || 'Biến động BHXH'} · Kỳ ${ins.month || ins.effectiveDate || '-'}`,
                secondary: ins.note || ins.reason || '',
                tag: ins.status || 'Đã ghi nhận',
                tagColor: 'cyan',
              }))
            : [],
        },
        {
          title: 'Tài khoản ngân hàng nhận lương',
          route: target.isEmployeePortal ? '/employee/profile' : '/admin/hr/history',
          error: bankRes.status === 'rejected' ? 'Không tải được tài khoản ngân hàng.' : undefined,
          items: bankRes.status === 'fulfilled'
            ? bankRes.value.filter(belongs).map((b: any) => ({
                id: String(b.id || b.key),
                primary: `${b.bankName || 'Ngân hàng'} · ${b.accountNumber || '-'}`,
                secondary: `${b.accountHolder || ''}${b.isPrimary ? ' · Tài khoản chính' : ''}`.trim(),
                tag: b.status || 'Chờ duyệt',
                tagColor: b.status === 'Đã duyệt' || b.status === 'verified' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Tạm ứng nhân sự',
          route: '/admin/finance/advances',
          error: advancesRes.status === 'rejected' ? 'Không tải được khoản tạm ứng.' : undefined,
          items: advancesRes.status === 'fulfilled'
            ? advancesRes.value.filter(belongs).map((a: any) => ({
                id: String(a.id || a.key),
                primary: `${a.code || 'Tạm ứng'} · ${Number(a.amount || 0).toLocaleString('vi-VN')} ₫`,
                secondary: `${a.date || '-'} · ${a.purpose || a.reason || ''}`.trim(),
                tag: a.status || 'Đang xử lý',
                tagColor: a.status === 'Đã quyết toán' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Tài sản được cấp phát',
          route: target.isEmployeePortal ? '/employee/assets' : '/admin/assets/allocation',
          error: assetsRes.status === 'rejected' ? 'Không tải được tài sản cấp phát.' : undefined,
          items: assetsRes.status === 'fulfilled'
            ? assetsRes.value.filter(belongs).map((a: any) => ({
                id: String(a.id || a.key),
                primary: `${a.assetCode || ''} ${a.assetName || 'Tài sản'}`.trim(),
                secondary: `Ngày bàn giao: ${a.date || a.allocationDate || '-'} · Loại: ${a.type || 'Cấp phát'}`,
                tag: a.status || 'Đang dùng',
                tagColor: 'success',
              }))
            : [],
        },
        {
          title: 'Đồng phục đã cấp',
          route: '/admin/hr/uniforms',
          error: uniformsRes.status === 'rejected' ? 'Không tải được dữ liệu đồng phục.' : undefined,
          items: uniformsRes.status === 'fulfilled'
            ? uniformsRes.value.filter(belongs).map((u: any) => ({
                id: String(u.id || u.key),
                primary: `${u.uniformType || u.itemName || 'Đồng phục'} · Cỡ ${u.size || '-'}`,
                secondary: `Ngày giao: ${u.deliveryDate || u.date || '-'} · SL: ${u.quantity ?? 1}`,
                tag: u.status || 'Đã cấp',
                tagColor: 'cyan',
              }))
            : [],
        },
        {
          title: 'Đào tạo',
          route: '/admin/hr/training',
          error: trainingRes.status === 'rejected' ? 'Không tải được khóa đào tạo.' : undefined,
          items: trainingRes.status === 'fulfilled'
            ? trainingRes.value.filter((course: any) => (
                belongs(course)
                || (Array.isArray(course.participants) && course.participants.some(belongs))
              )).map((c: any) => ({
                id: String(c.id || c.key),
                primary: `${c.courseCode || c.code || ''} ${c.courseName || c.title || 'Khóa học'}`.trim(),
                secondary: `${c.startDate || '-'} đến ${c.endDate || '-'}`,
                tag: c.status || 'Đào tạo',
                tagColor: 'blue',
              }))
            : [],
        },
        {
          title: 'Chứng chỉ chuyên môn',
          route: '/admin/hr/certificates',
          error: certsRes.status === 'rejected' ? 'Không tải được chứng chỉ.' : undefined,
          items: certsRes.status === 'fulfilled'
            ? certsRes.value.filter(belongs).map((c: any) => ({
                id: String(c.id || c.key),
                primary: `${c.certificateName || c.name || 'Chứng chỉ'} (${c.issuer || '-'})`,
                secondary: `Hiệu lực đến: ${c.expireDate || 'Không thời hạn'}`,
                tag: c.status || 'Còn hiệu lực',
                tagColor: 'success',
              }))
            : [],
        },
        {
          title: 'Khen thưởng và kỷ luật',
          route: '/admin/hr/rewards',
          error: rewardsRes.status === 'rejected' ? 'Không tải được khen thưởng/kỷ luật.' : undefined,
          items: rewardsRes.status === 'fulfilled'
            ? rewardsRes.value.filter(belongs).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.category || r.type || 'Quyết định'} · ${r.title || r.reason || ''}`.trim(),
                secondary: `${r.decisionDate || r.date || '-'}${Number(r.amount) > 0 ? ` · ${Number(r.amount).toLocaleString('vi-VN')} ₫` : ''}`,
                tag: r.status || 'Đã ban hành',
                tagColor: String(r.category || '').toLowerCase().includes('kỷ luật') ? 'error' : 'success',
              }))
            : [],
        },
        {
          title: 'Công việc được giao',
          route: '/admin/plans/tasks',
          error: tasksRes.status === 'rejected' ? 'Không tải được danh sách công việc.' : undefined,
          items: tasksRes.status === 'fulfilled'
            ? tasksRes.value.filter((t: any) => (
                belongs(t)
                || (Array.isArray(t.collaborators) && t.collaborators.some((c: any) => String(c.userId || c.id) === empId))
              )).map((t: any) => ({
                id: String(t.id || t.key),
                primary: `${t.taskCode || ''} ${t.taskTitle || 'Công việc'}`.trim(),
                secondary: `Hạn: ${t.dueDate || '-'} · Tiến độ: ${t.progress ?? 0}%`,
                tag: t.status || 'Đang làm',
                tagColor: t.status === 'Hoàn thành' ? 'success' : 'processing',
              }))
            : [],
        },
        {
          title: 'Tài liệu liên quan',
          route: target.isEmployeePortal ? '/employee/files' : '/admin/documents',
          error: docsRes.status === 'rejected' ? 'Không tải được danh sách tài liệu.' : undefined,
          items: docsRes.status === 'fulfilled'
            ? docsRes.value.filter(belongs).map((d: any) => ({
                id: String(d.id || d.key),
                primary: `${d.docCode || d.code || ''} ${d.title || d.name || 'Tài liệu'}`.trim(),
                secondary: `Phân loại: ${d.category || 'Tài liệu'} · Cập nhật: ${String(d.updatedAt || d.createdAt || '').slice(0, 10) || '-'}`,
                tag: d.status || 'Hiệu lực',
                tagColor: 'default',
              }))
            : [],
        },
        {
          title: 'Chữ ký số',
          route: target.isEmployeePortal ? '/employee/digital-signature' : '/admin/digital-signature',
          error: digisigsRes.status === 'rejected' ? 'Không tải được chứng thư chữ ký số.' : undefined,
          items: digisigsRes.status === 'fulfilled'
            ? digisigsRes.value.filter(belongs).map((s: any) => ({
                id: String(s.id || s.key),
                primary: `${s.certNumber || s.serialNumber || 'Chữ ký số'} · ${s.provider || 'Nội bộ'}`,
                secondary: `Hết hạn: ${s.expiryDate || '-'}${s.caVerified ? ' · Đã xác thực CA' : ' · Chữ ký nội bộ'}`,
                tag: s.status || 'Đang hoạt động',
                tagColor: s.status === 'Thu hồi' || s.status === 'revoked' ? 'error' : 'success',
              }))
            : [],
        },
      ];

      setSections(nextSections);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load360();
  }, [empId, empCode]);

  const totalRecords = sections.reduce((sum, s) => sum + s.items.length, 0);

  return (
    <div style={{ marginTop: 20, border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16, background: 'var(--bg-surface, #FFFFFF)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
            Hồ sơ liên kết 360 độ toàn hệ thống ({totalRecords} bản ghi chính thức)
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
            Tổng hợp trực tiếp theo mã định danh chuẩn nhân sự (không lưu bản sao trùng lặp).
          </div>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load360()}>
          Tải lại dữ liệu 360
        </Button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
        {sections.map((section) => (
          <div key={section.title} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 12, background: 'var(--bg-subtle, #F8FAFC)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>
                {section.title} ({section.items.length})
              </span>
              <Button icon={<LinkOutlined />} onClick={() => navigate(section.route)}>
                Xem nguồn
              </Button>
            </div>
            {section.error ? (
              <Alert type="warning" showIcon message={section.error} />
            ) : section.items.length === 0 ? (
              <div style={{ fontSize: 12, color: '#94A3B8' }}>Chưa có bản ghi liên kết.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {section.items.slice(0, 4).map((item) => (
                  <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 4, padding: '6px 8px', fontSize: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ color: 'var(--text-primary, #0F172A)', wordBreak: 'break-word' }}>{item.primary}</div>
                      {item.secondary && <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 11.5 }}>{item.secondary}</div>}
                    </div>
                    {item.tag && <Tag color={item.tagColor || 'default'}>{item.tag}</Tag>}
                  </div>
                ))}
                {section.items.length > 4 && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                    Còn {section.items.length - 4} bản ghi khác tại phân hệ nguồn.
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
