import React, { useEffect, useState } from 'react';
import { DeleteOutlined, EditOutlined, ReloadOutlined, UndoOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Select, Switch, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { generalLedgerApi } from '../../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

const RENUMBER_TYPE_OPTIONS = [
  { value: 'PT', label: 'PT · Phiếu thu tiền mặt' },
  { value: 'PC', label: 'PC · Phiếu chi tiền mặt' },
  { value: 'BC', label: 'BC · Giấy báo Có ngân hàng' },
  { value: 'BN', label: 'BN · Giấy báo Nợ ngân hàng' },
  { value: 'CT', label: 'CT · Chuyển tiền nội bộ' },
  { value: 'KK', label: 'KK · Kiểm kê tiền mặt' },
  { value: 'PK', label: 'PK · Phiếu kế toán tổng hợp' },
];

export const VoucherControlPanel: React.FC<{
  mode: 'trash' | 'renumber' | 'numbering';
}> = ({ mode }) => {
  // Trash state
  const [trashItems, setTrashItems] = useState<any[]>([]);
  const [preservedNumbers, setPreservedNumbers] = useState<any[]>([]);
  const [trashType, setTrashType] = useState<string>('ALL');
  const [trashSearch, setTrashSearch] = useState<string>('');
  const [trashLoading, setTrashLoading] = useState(false);
  const [actionModal, setActionModal] = useState<{ kind: 'restore' | 'purge'; item: any } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Batch renumber state
  const [renumberType, setRenumberType] = useState<string>('PT');
  const [renumberFrom, setRenumberFrom] = useState<string>(`${todayIso().slice(0, 8)}01`);
  const [renumberTo, setRenumberTo] = useState<string>(todayIso());
  const [renumberStart, setRenumberStart] = useState<number>(1);
  const [renumberOrder, setRenumberOrder] = useState<'asc' | 'desc'>('asc');
  const [renumberReason, setRenumberReason] = useState<string>('');
  const [renumberPreview, setRenumberPreview] = useState<any>(null);
  const [renumberLoading, setRenumberLoading] = useState(false);

  // 30-type numbering config state
  const [rules, setRules] = useState<any[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [editRule, setEditRule] = useState<any>(null);
  const [ruleSaving, setRuleSaving] = useState(false);

  const loadTrash = async (t = trashType, q = trashSearch) => {
    setTrashLoading(true);
    try {
      const { data } = await generalLedgerApi.listVoucherTrash({ type: t === 'ALL' ? undefined : t, search: q.trim() || undefined });
      setTrashItems(data.items || []);
      setPreservedNumbers(data.preservedNumbers || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được Thùng rác chứng từ.');
    } finally {
      setTrashLoading(false);
    }
  };

  const loadNumbering = async () => {
    setRulesLoading(true);
    try {
      const { data } = await generalLedgerApi.listVoucherNumbering();
      setRules(data.rules || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình đánh số chứng từ.');
    } finally {
      setRulesLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'trash') void loadTrash();
    if (mode === 'numbering') void loadNumbering();
  }, [mode]);

  const submitTrashAction = async () => {
    if (!actionModal) return;
    if (actionReason.trim().length < 4) {
      message.warning('Vui lòng nhập lý do rõ ràng (ít nhất 4 ký tự).');
      return;
    }
    setActionBusy(true);
    try {
      if (actionModal.kind === 'restore') {
        await generalLedgerApi.restoreVoucherFromTrash(actionModal.item.id, actionReason.trim());
        message.success(`Đã khôi phục chứng từ ${actionModal.item.voucherCode}.`);
      } else {
        await generalLedgerApi.hardDeleteVoucherFromTrash(actionModal.item.id, actionReason.trim());
        message.success(`Đã xóa hẳn chứng từ ${actionModal.item.voucherCode} và bảo toàn số chứng từ trong nhật ký.`);
      }
      setActionModal(null);
      setActionReason('');
      await loadTrash();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác thất bại.');
    } finally {
      setActionBusy(false);
    }
  };

  const runRenumberPreview = async () => {
    setRenumberLoading(true);
    try {
      const { data } = await generalLedgerApi.previewBatchRenumber({
        voucherType: renumberType,
        fromDate: renumberFrom,
        toDate: renumberTo,
        startNumber: renumberStart,
        sortOrder: renumberOrder,
      });
      setRenumberPreview(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xem trước được danh sách đánh lại số.');
    } finally {
      setRenumberLoading(false);
    }
  };

  const applyRenumber = async () => {
    if (renumberReason.trim().length < 4) {
      message.warning('Vui lòng nhập lý do đánh lại số chứng từ.');
      return;
    }
    setRenumberLoading(true);
    try {
      const { data } = await generalLedgerApi.applyBatchRenumber({
        voucherType: renumberType,
        fromDate: renumberFrom,
        toDate: renumberTo,
        startNumber: renumberStart,
        sortOrder: renumberOrder,
        reason: renumberReason.trim(),
      });
      message.success(`Đã đánh lại số thành công cho ${data.updatedCount} chứng từ.`);
      setRenumberReason('');
      await runRenumberPreview();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đánh lại số chứng từ thất bại.');
    } finally {
      setRenumberLoading(false);
    }
  };

  const saveRule = async () => {
    if (!editRule) return;
    setRuleSaving(true);
    try {
      await generalLedgerApi.updateVoucherNumbering(editRule.code, {
        prefix: editRule.prefix,
        digits: Number(editRule.digits || 6),
        includeYear: Boolean(editRule.includeYear),
        includeBranch: Boolean(editRule.includeBranch),
        resetCycle: editRule.resetCycle,
        nextNumber: Number(editRule.nextNumber || 1),
      });
      message.success(`Đã lưu cấu hình đánh số cho ${editRule.code}.`);
      setEditRule(null);
      await loadNumbering();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được cấu hình đánh số.');
    } finally {
      setRuleSaving(false);
    }
  };

  if (mode === 'trash') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Select
              value={trashType}
              style={{ width: 170 }}
              onChange={(v: string) => { setTrashType(v); void loadTrash(v, trashSearch); }}
              options={[
                { value: 'ALL', label: 'Tất cả loại chứng từ' },
                ...RENUMBER_TYPE_OPTIONS,
                { value: 'BH', label: 'BH · Bán hàng' },
                { value: 'MH', label: 'MH · Mua hàng' },
                { value: 'PN', label: 'PN · Nhập kho' },
                { value: 'PX', label: 'PX · Xuất kho' },
                { value: 'BT', label: 'BT · Bù trừ công nợ' },
              ]}
            />
            <Input
              value={trashSearch}
              placeholder="Tìm số phiếu, diễn giải, người xóa, lý do"
              style={{ width: 260 }}
              onChange={(e: any) => setTrashSearch(e.target.value)}
              onPressEnter={() => void loadTrash(trashType, trashSearch)}
            />
            <Button icon={<ReloadOutlined />} loading={trashLoading} onClick={() => void loadTrash(trashType, trashSearch)}>Tải lại</Button>
          </div>
          <Tag color="default">Lưu giữ 1 năm (365 ngày) · Bảo toàn {preservedNumbers.length} số chứng từ đã cấp</Tag>
        </div>

        <div className="transparent-table-card">
          <KTable
            rowKey="id"
            loading={trashLoading}
            pagination={{ pageSize: 15, showSizeChanger: true }}
            dataSource={trashItems}
            locale={{ emptyText: 'Thùng rác chứng từ kế toán hiện đang trống.' }}
            columns={[
              { title: 'Loại', dataIndex: 'voucherType', key: 'voucherType', width: 75, render: (v: string) => <Tag color="blue">{v}</Tag> },
              { title: 'Số phiếu', dataIndex: 'voucherCode', key: 'voucherCode', width: 150 },
              { title: 'Ngày CT', dataIndex: 'entryDate', key: 'entryDate', width: 110 },
              { title: 'Diễn giải', dataIndex: 'description', key: 'description' },
              { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 130, align: 'right', render: (v: number) => money(v) },
              { title: 'Người xóa', dataIndex: 'deletedBy', key: 'deletedBy', width: 140 },
              { title: 'Hạn lưu (1 năm)', dataIndex: 'purgeAfter', key: 'purgeAfter', width: 120, render: (v: string) => String(v || '').slice(0, 10) },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 190,
                render: (_: unknown, row: any) => (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button icon={<UndoOutlined />} onClick={() => { setActionReason(''); setActionModal({ kind: 'restore', item: row }); }}>Khôi phục</Button>
                    <Button danger icon={<DeleteOutlined />} onClick={() => { setActionReason(''); setActionModal({ kind: 'purge', item: row }); }}>Xóa hẳn</Button>
                  </div>
                ),
              },
            ]}
          />
        </div>

        <Modal
          title={actionModal?.kind === 'restore' ? 'Xác nhận khôi phục chứng từ' : 'Xác nhận xóa hẳn chứng từ'}
          open={Boolean(actionModal)}
          onCancel={() => !actionBusy && setActionModal(null)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={actionBusy} onClick={() => setActionModal(null)}>Đóng</Button>
              <Button
                type="primary"
                danger={actionModal?.kind === 'purge'}
                style={actionModal?.kind === 'restore' ? PRIMARY_BTN : undefined}
                loading={actionBusy}
                onClick={() => void submitTrashAction()}
              >
                {actionModal?.kind === 'restore' ? 'Khôi phục' : 'Xác nhận xóa hẳn'}
              </Button>
            </div>
          }
          width={500}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
              Chứng từ: {actionModal?.item?.voucherCode} ({actionModal?.item?.voucherType}) · {money(actionModal?.item?.amount || 0)}
            </div>
            {actionModal?.kind === 'purge' && (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                Số chứng từ đã cấp sẽ được ghi nhận vĩnh viễn vào nhật ký số chứng từ sau khi xóa hẳn khỏi Thùng rác.
              </div>
            )}
            <Input
              value={actionReason}
              placeholder={actionModal?.kind === 'restore' ? 'Nhập lý do khôi phục chứng từ' : 'Nhập lý do xóa hẳn chứng từ'}
              onChange={(e: any) => setActionReason(e.target.value)}
            />
          </div>
        </Modal>
      </div>
    );
  }

  if (mode === 'renumber') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Loại chứng từ</span>
            <Select value={renumberType} onChange={(v: string) => setRenumberType(v)} options={RENUMBER_TYPE_OPTIONS} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Từ ngày</span>
            <Input type="date" value={renumberFrom} onChange={(e: any) => setRenumberFrom(e.target.value)} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đến ngày</span>
            <Input type="date" value={renumberTo} onChange={(e: any) => setRenumberTo(e.target.value)} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Bắt đầu từ số</span>
            <Input type="number" min={1} value={renumberStart} onChange={(e: any) => setRenumberStart(Math.max(1, Number(e.target.value) || 1))} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Thứ tự ngày chứng từ</span>
            <Select
              value={renumberOrder}
              onChange={(v: 'asc' | 'desc') => setRenumberOrder(v)}
              options={[
                { value: 'asc', label: 'Tăng dần theo ngày' },
                { value: 'desc', label: 'Giảm dần theo ngày' },
              ]}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            value={renumberReason}
            placeholder="Nhập lý do đánh lại số chứng từ (bắt buộc khi xác nhận)"
            style={{ width: 340 }}
            onChange={(e: any) => setRenumberReason(e.target.value)}
          />
          <Button loading={renumberLoading} onClick={() => void runRenumberPreview()}>Xem trước</Button>
          {renumberPreview && renumberPreview.changedCount > 0 && (
            <Button type="primary" style={PRIMARY_BTN} loading={renumberLoading} onClick={() => void applyRenumber()}>
              Xác nhận đánh lại {renumberPreview.changedCount} chứng từ
            </Button>
          )}
        </div>

        {renumberPreview && (
          <div className="transparent-table-card">
            <KTable
              rowKey="id"
              pagination={{ pageSize: 15 }}
              dataSource={renumberPreview.items || []}
              locale={{ emptyText: 'Không có chứng từ nào trong khoảng ngày đã chọn.' }}
              columns={[
                { title: 'Ngày CT', dataIndex: 'entryDate', key: 'entryDate', width: 115 },
                { title: 'Số cũ', dataIndex: 'oldNumber', key: 'oldNumber', width: 170 },
                {
                  title: 'Số mới dự kiến',
                  dataIndex: 'newNumber',
                  key: 'newNumber',
                  width: 180,
                  render: (v: string, row: any) => <span style={{ color: row.changed ? '#009688' : '#64748B' }}>{v}</span>,
                },
                { title: 'Diễn giải', dataIndex: 'description', key: 'description' },
                { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 130, align: 'right', render: (v: number) => money(v) },
                {
                  title: 'Trạng thái',
                  key: 'changed',
                  width: 110,
                  render: (_: unknown, row: any) => <Tag color={row.changed ? 'processing' : 'default'}>{row.changed ? 'Đổi số' : 'Giữ nguyên'}</Tag>,
                },
              ]}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
          Cấu hình quy tắc cấp số tự động cho 30 loại chứng từ kế toán (riêng Hóa đơn bán ra khóa theo ký hiệu HĐĐT).
        </span>
        <Button icon={<ReloadOutlined />} loading={rulesLoading} onClick={() => void loadNumbering()}>Tải lại</Button>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="code"
          loading={rulesLoading}
          pagination={{ pageSize: 15, showSizeChanger: true }}
          dataSource={rules}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 80, render: (v: string) => <Tag color="blue">{v}</Tag> },
            { title: 'Loại chứng từ', dataIndex: 'name', key: 'name' },
            { title: 'Phân hệ', dataIndex: 'group', key: 'group', width: 120 },
            { title: 'Tiền tố', dataIndex: 'prefix', key: 'prefix', width: 90 },
            { title: 'Số chữ số', dataIndex: 'digits', key: 'digits', width: 95 },
            { title: 'Số tiếp theo', dataIndex: 'previewNext', key: 'previewNext', width: 210, render: (v: string) => <span style={{ color: '#009688' }}>{v}</span> },
            {
              title: 'Thao tác',
              key: 'edit',
              width: 110,
              render: (_: unknown, row: any) => (
                row.lockedToEInvoice
                  ? <Tag color="default">Khóa HĐĐT</Tag>
                  : <Button icon={<EditOutlined />} onClick={() => setEditRule({ ...row })}>Cài đặt</Button>
              ),
            },
          ]}
        />
      </div>

      <Modal
        title={editRule ? `Cài đặt đánh số · ${editRule.name}` : 'Cài đặt đánh số'}
        open={Boolean(editRule)}
        onCancel={() => !ruleSaving && setEditRule(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={ruleSaving} onClick={() => setEditRule(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} loading={ruleSaving} onClick={() => void saveRule()}>Lưu cài đặt</Button>
          </div>
        }
        width={520}
      >
        {editRule && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tiền tố</span>
                <Input value={editRule.prefix} onChange={(e: any) => setEditRule({ ...editRule, prefix: e.target.value })} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Số chữ số</span>
                <Input type="number" min={3} max={8} value={editRule.digits} onChange={(e: any) => setEditRule({ ...editRule, digits: Number(e.target.value) || 6 })} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Đánh lại từ 1 theo chu kỳ</span>
                <Select
                  value={editRule.resetCycle}
                  onChange={(v: string) => setEditRule({ ...editRule, resetCycle: v })}
                  options={[
                    { value: 'yearly', label: 'Theo năm' },
                    { value: 'monthly', label: 'Theo tháng' },
                    { value: 'never', label: 'Liên tục không đặt lại' },
                  ]}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Số thứ tự tiếp theo</span>
                <Input type="number" min={1} value={editRule.nextNumber} onChange={(e: any) => setEditRule({ ...editRule, nextNumber: Number(e.target.value) || 1 })} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Chèn năm vào số chứng từ</span>
              <Switch checked={Boolean(editRule.includeYear)} onChange={(v: boolean) => setEditRule({ ...editRule, includeYear: v })} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Thêm mã chi nhánh vào số chứng từ</span>
              <Switch checked={Boolean(editRule.includeBranch)} onChange={(v: boolean) => setEditRule({ ...editRule, includeBranch: v })} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
