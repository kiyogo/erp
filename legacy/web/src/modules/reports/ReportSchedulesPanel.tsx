import React, { useCallback, useEffect, useState } from 'react';
import { ClockCircleOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Select, Switch, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';

const FREQ_LABEL: Record<string, string> = {
  daily: 'Hàng ngày',
  weekly: 'Hàng tuần',
  monthly: 'Hàng tháng',
  quarterly: 'Hàng quý',
};

export const ReportSchedulesPanel: React.FC = () => {
  const [schedules, setSchedules] = useState<any[]>([]);
  const [reportsCatalog, setReportsCatalog] = useState<Array<{ id: string; code: string; title: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    reportId: 'cash_book',
    frequency: 'weekly' as 'daily' | 'weekly' | 'monthly' | 'quarterly',
    sendTime: '08:00',
    format: 'xlsx' as 'xlsx' | 'pdf' | 'csv',
    recipients: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, cRes] = await Promise.all([
        generalLedgerApi.listReportSchedules(),
        generalLedgerApi.getReportCenterCatalog(),
      ]);
      setSchedules(Array.isArray(sRes.data?.items) ? sRes.data.items : []);
      const flat: Array<{ id: string; code: string; title: string }> = [];
      for (const theme of cRes.data?.themes || []) {
        for (const r of theme.reports || []) if (r.id !== 'payroll_summary') flat.push({ id: r.id, code: r.code, title: r.title });
      }
      setReportsCatalog(flat);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được lịch gửi báo cáo định kỳ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ClockCircleOutlined style={{ color: '#009688' }} />
          <span>Lịch gửi báo cáo định kỳ</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>
            Làm mới
          </Button>
          <ExportMenuButton
            fileName="Lich_gui_bao_cao_dinh_ky"
            title="Danh sách lịch gửi báo cáo định kỳ"
            disabled={schedules.length === 0}
            getMatrix={() => ({
              headers: ['Mẫu báo cáo', 'Tần suất', 'Giờ gửi', 'Định dạng', 'Email nhận', 'Trạng thái'],
              rows: schedules.map((s) => [s.reportTitle, FREQ_LABEL[s.frequency] || s.frequency, s.sendTime, String(s.format || '').toUpperCase(), s.recipients, s.active ? 'Đang bật' : 'Tạm dừng']),
            })}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={() => setModalOpen(true)}
          >
            Thiết lập lịch gửi mới
          </Button>
        </div>
      </div>

      <div>Giờ Việt Nam. Bật lịch để gửi kỳ vừa kết thúc vào ngày đầu kỳ mới, tuần bắt đầu từ thứ Hai. Báo cáo hiện trạng lấy dữ liệu tại lúc chạy. Lịch cũ cần bật lại sau khi kiểm tra người nhận.</div>
      <div className="transparent-table-card">
        <KTable
          rowKey="key"
          loading={loading}
          dataSource={schedules}
          pagination={{ pageSize: 10 }}
          exportFileName="Lich_gui_bao_cao_dinh_ky"
          locale={{ emptyText: 'Chưa có lịch gửi báo cáo định kỳ nào.' }}
          columns={[
            { title: 'Tên báo cáo', dataIndex: 'reportTitle', key: 'reportTitle' },
            { title: 'Tần suất', dataIndex: 'frequency', key: 'frequency', width: 120, render: (f: string) => <Tag color="cyan">{FREQ_LABEL[f] || f}</Tag> },
            { title: 'Giờ gửi', dataIndex: 'sendTime', key: 'sendTime', width: 95 },
            { title: 'Định dạng', dataIndex: 'format', key: 'format', width: 100, render: (f: string) => String(f || 'xlsx').toUpperCase() },
            { title: 'Người nhận (Email)', dataIndex: 'recipients', key: 'recipients' },
            { title: 'Lần gửi gần nhất', key: 'delivery', render: (_: unknown, row: any) =>
              [row.lastRunAt && new Date(row.lastRunAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }), row.deliveryStatus || 'Chưa gửi'].filter(Boolean).join(' - ') },
            {
              title: 'Kích hoạt',
              key: 'active',
              width: 100,
              render: (_: unknown, row: any) => (
                <Switch
                  checked={Boolean(row.active)}
                  onChange={async (checked: boolean) => {
                    try {
                      const result = await generalLedgerApi.toggleReportSchedule(row.key, checked);
                      setSchedules((prev) => prev.map((it) => (it.key === row.key ? result.data.item : it)));
                    } catch (error: any) {
                      message.error(error?.response?.data?.message || 'Không cập nhật được trạng thái lịch gửi.');
                    }
                  }}
                />
              ),
            },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 80,
              render: (_: unknown, row: any) => (
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  onClick={async () => {
                    try {
                      await generalLedgerApi.deleteReportSchedule(row.key);
                      setSchedules((prev) => prev.filter((it) => it.key !== row.key));
                      message.success('Đã xóa lịch gửi báo cáo định kỳ.');
                    } catch {
                      message.error('Không xóa được lịch gửi báo cáo.');
                    }
                  }}
                />
              ),
            },
          ]}
        />
      </div>

      <Modal title="Thiết lập lịch gửi báo cáo định kỳ" open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Chọn mẫu báo cáo kế toán</div>
            <Select
              showSearch
              value={draft.reportId}
              style={{ width: '100%' }}
              onChange={(val: string) => setDraft((p) => ({ ...p, reportId: val }))}
              options={reportsCatalog.map((r) => ({ value: r.id, label: `${r.code} - ${r.title}` }))}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tần suất gửi</div>
              <Select
                value={draft.frequency}
                style={{ width: '100%' }}
                onChange={(val: any) => setDraft((p) => ({ ...p, frequency: val }))}
                options={[
                  { value: 'daily', label: 'Hàng ngày' },
                  { value: 'weekly', label: 'Hàng tuần' },
                  { value: 'monthly', label: 'Hàng tháng' },
                  { value: 'quarterly', label: 'Hàng quý' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giờ gửi</div>
              <Input type="time" required value={draft.sendTime} placeholder="08:00" onChange={(e: any) => setDraft((p) => ({ ...p, sendTime: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Định dạng tệp</div>
              <Select
                value={draft.format}
                style={{ width: '100%' }}
                onChange={(val: any) => setDraft((p) => ({ ...p, format: val }))}
                options={[
                  { value: 'xlsx', label: 'Excel (.xlsx)' },
                  { value: 'pdf', label: 'PDF (.pdf)' },
                  { value: 'csv', label: 'CSV (.csv)' },
                ]}
              />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Email người nhận</div>
            <div>Lịch mới tạm dừng cho đến khi quản trị viên bật gửi tự động.</div>
            <Input value={draft.recipients} placeholder="ceo@congty.vn, ketoantruong@congty.vn" onChange={(e: any) => setDraft((p) => ({ ...p, recipients: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                if (!draft.recipients.trim()) {
                  message.error('Nhập ít nhất 1 địa chỉ email người nhận.');
                  return;
                }
                const rep = reportsCatalog.find((r) => r.id === draft.reportId);
                setSaving(true);
                try {
                  await generalLedgerApi.createReportSchedule({
                    active: false,
                    ...draft,
                    reportTitle: rep ? `${rep.code} - ${rep.title}` : draft.reportId,
                  });
                  message.success('Đã lưu lịch tạm dừng. Kiểm tra người nhận rồi bật lịch để gửi.');
                  setModalOpen(false);
                  setDraft((p) => ({ ...p, recipients: '' }));
                  await loadData();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không lưu được lịch gửi báo cáo.');
                } finally {
                  setSaving(false);
                }
              }}
            >
              Lưu lịch gửi
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
