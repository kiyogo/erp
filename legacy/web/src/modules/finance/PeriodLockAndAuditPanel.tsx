import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircleOutlined,
  DownloadOutlined,
  LockOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  UnlockOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { KTable } from '../../components/KTable';
import {
  Alert,
  Button,
  Input,
  Modal,
  Segmented,
  Select,
  Switch,
  Tag,
  message,
} from '../../custom-ui';
import { generalLedgerApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };

const currentVietnamYm = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date());

const currentVietnamYear = () => currentVietnamYm().slice(0, 4);

const STATUS_TAG_MAP: Record<string, { color: string; label: string }> = {
  open: { color: 'default', label: 'Đang mở' },
  soft_locked: { color: 'warning', label: 'Khóa mềm' },
  hard_locked: { color: 'error', label: 'Khóa cứng' },
  temp_unlocked: { color: 'processing', label: 'Mở khóa tạm' },
};

const AUDIT_STATUS_TAG: Record<string, { color: string; label: string }> = {
  error: { color: 'error', label: 'Lỗi đỏ' },
  block: { color: 'warning', label: 'Chặn khóa sổ' },
  warn: { color: 'blue', label: 'Nhắc nhở' },
  ignored: { color: 'default', label: 'Đã bỏ qua' },
  passed: { color: 'success', label: 'Đạt' },
};

export const PeriodLockAndAuditPanel: React.FC<{
  mode: 'audit' | 'lock';
}> = ({ mode }) => {
  const navigate = useNavigate();
  const [selectedYear, setSelectedYear] = useState<string>(currentVietnamYear);
  const [auditPeriod, setAuditPeriod] = useState<string>(currentVietnamYm);
  const [auditFilter, setAuditFilter] = useState<'all' | 'issues' | 'error' | 'block' | 'warn' | 'ignored' | 'passed'>('issues');
  const [auditData, setAuditData] = useState<any>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const [locksData, setLocksData] = useState<any>(null);
  const [locksLoading, setLocksLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // Modals
  const [lockModal, setLockModal] = useState<{ month: string; label: string; level: 'soft' | 'hard' } | null>(null);
  const [lockNote, setLockNote] = useState('');
  const [lockUpTo, setLockUpTo] = useState(false);
  const [skipAuditCheck, setSkipAuditCheck] = useState(false);

  const [tempUnlockModal, setTempUnlockModal] = useState<{ month: string; label: string } | null>(null);
  const [tempDuration, setTempDuration] = useState<number>(60);
  const [tempReason, setTempReason] = useState('');

  const [unlockModal, setUnlockModal] = useState<{ month: string; label: string } | null>(null);
  const [unlockReason, setUnlockReason] = useState('');
  const [unlockFrom, setUnlockFrom] = useState(false);

  const [ignoreModal, setIgnoreModal] = useState<{ code: string; title: string; fingerprint: string } | null>(null);
  const [ignoreReason, setIgnoreReason] = useState('');

  const [detailRule, setDetailRule] = useState<any>(null);

  const yearOptions = useMemo(() => {
    const y = Number(currentVietnamYear());
    return [y - 2, y - 1, y, y + 1].map((yr) => ({ value: String(yr), label: `Năm ${yr}` }));
  }, []);

  const periodOptions = useMemo(() => {
    const y = selectedYear;
    const months = Array.from({ length: 12 }, (_, idx) => {
      const mm = String(idx + 1).padStart(2, '0');
      return { value: `${y}-${mm}`, label: `Tháng ${mm}/${y}` };
    });
    return [{ value: y, label: `Cả năm ${y}` }, ...months];
  }, [selectedYear]);

  const loadAudit = async (period = auditPeriod) => {
    setAuditLoading(true);
    try {
      const { data } = await generalLedgerApi.runBooksAudit(period);
      setAuditData(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không chạy được kiểm tra sổ sách.');
    } finally {
      setAuditLoading(false);
    }
  };

  const loadLocks = async (year = selectedYear) => {
    setLocksLoading(true);
    try {
      const { data } = await generalLedgerApi.listPeriodLocks(year);
      setLocksData(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được trạng thái khóa sổ kỳ kế toán.');
    } finally {
      setLocksLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'audit') {
      void loadAudit(auditPeriod);
    } else {
      void loadLocks(selectedYear);
    }
  }, [mode, auditPeriod, selectedYear]);

  const filteredRules = useMemo(() => {
    const list: any[] = Array.isArray(auditData?.rules) ? auditData.rules : [];
    if (auditFilter === 'all') return list;
    if (auditFilter === 'issues') return list.filter((r) => r.effectiveStatus !== 'passed');
    return list.filter((r) => r.effectiveStatus === auditFilter);
  }, [auditData, auditFilter]);

  const exportAuditExcel = () => {
    const list: any[] = Array.isArray(auditData?.rules) ? auditData.rules : [];
    if (!list.length) return;
    const rows = [
      ['Mã quy tắc', 'Nhóm', 'Nội dung kiểm tra', 'Mức độ', 'Số mục phát hiện', 'Lý do bỏ qua', 'Hướng xử lý'],
      ...list.map((r) => [
        r.code,
        r.category,
        r.title,
        AUDIT_STATUS_TAG[r.effectiveStatus]?.label || r.effectiveStatus,
        r.issueCount,
        r.ignoreReason || '',
        r.guidance || '',
      ]),
    ];
    downloadFile(`kiem_tra_so_sach_${auditData.period || auditPeriod}.xlsx`, generateValidXlsxBlob(rows));
    message.success('Đã xuất báo cáo kiểm tra sổ sách Excel.');
  };

  const handleLockSubmit = async () => {
    if (!lockModal || busy) return;
    setBusy(true);
    try {
      const { data } = await generalLedgerApi.lockPeriod({
        month: lockModal.month,
        level: lockModal.level,
        note: lockNote.trim(),
        lockUpTo,
        skipPreCloseAudit: skipAuditCheck,
      });
      setLocksData(data);
      setLockModal(null);
      setLockNote('');
      setLockUpTo(false);
      setSkipAuditCheck(false);
      message.success(`Đã ${lockModal.level === 'hard' ? 'khóa cứng' : 'khóa mềm'} kỳ ${lockModal.label}.`);
    } catch (err: any) {
      const errData = err?.response?.data;
      message.error(errData?.message || 'Không thể khóa sổ kỳ này.');
      if (errData?.audit) {
        setAuditData(errData.audit);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTempUnlockSubmit = async () => {
    if (!tempUnlockModal || busy) return;
    if (tempReason.trim().length < 8) {
      message.error('Vui lòng nhập lý do mở khóa tạm ít nhất 8 ký tự.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await generalLedgerApi.tempUnlockPeriod({
        month: tempUnlockModal.month,
        durationMinutes: tempDuration,
        reason: tempReason.trim(),
      });
      setLocksData(data);
      setTempUnlockModal(null);
      setTempReason('');
      message.success(`Đã mở khóa tạm kỳ ${tempUnlockModal.label} trong ${tempDuration} phút.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể mở khóa tạm kỳ này.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockSubmit = async () => {
    if (!unlockModal || busy) return;
    if (unlockReason.trim().length < 8) {
      message.error('Vui lòng nhập lý do mở khóa ít nhất 8 ký tự.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await generalLedgerApi.unlockPeriod({
        month: unlockModal.month,
        reason: unlockReason.trim(),
        unlockFrom,
      });
      setLocksData(data);
      setUnlockModal(null);
      setUnlockReason('');
      setUnlockFrom(false);
      message.success(`Đã mở khóa kỳ ${unlockModal.label}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể mở khóa kỳ này.');
    } finally {
      setBusy(false);
    }
  };

  const handleIgnoreRuleSubmit = async () => {
    if (!ignoreModal || busy) return;
    if (ignoreReason.trim().length < 6) {
      message.error('Nhập lý do bỏ qua ít nhất 6 ký tự.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await generalLedgerApi.ignoreBooksAuditRule({
        period: auditData?.period || auditPeriod,
        ruleCode: ignoreModal.code,
        fingerprint: ignoreModal.fingerprint,
        reason: ignoreReason.trim(),
      });
      setAuditData(data);
      setIgnoreModal(null);
      setIgnoreReason('');
      message.success('Đã xác nhận bỏ qua cảnh báo có lý do (tự kích hoạt lại nếu dữ liệu thay đổi).');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được xác nhận bỏ qua.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearIgnore = async (ruleCode: string) => {
    setBusy(true);
    try {
      const { data } = await generalLedgerApi.clearBooksAuditIgnore(auditData?.period || auditPeriod, ruleCode);
      setAuditData(data);
      message.success('Đã khôi phục kiểm tra cho quy tắc này.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không khôi phục được quy tắc.');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'audit') {
    const hasAudit = Boolean(auditData && auditData.summary && Number(auditData.summary.totalRules || 0) > 0);
    const summary = auditData?.summary || { totalRules: 25, errorCount: 0, blockCount: 0, warnCount: 0, ignoredCount: 0, passedCount: 0, canLockPeriod: false };
    const actuallyCanLock = hasAudit
      && Boolean(summary.canLockPeriod)
      && Number(summary.errorCount || 0) === 0
      && Number(summary.blockCount || 0) === 0
      && Number(summary.passedCount || 0) > 0;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Select
              value={selectedYear}
              style={{ width: 120 }}
              onChange={(yr: string) => {
                setSelectedYear(yr);
                setAuditPeriod(`${yr}-${auditPeriod.slice(5, 7) || '12'}`);
              }}
              options={yearOptions}
            />
            <Select
              value={auditPeriod}
              style={{ width: 160 }}
              onChange={(val: string) => setAuditPeriod(val)}
              options={periodOptions}
            />
            <Segmented
              value={auditFilter}
              onChange={(v: any) => setAuditFilter(v)}
              options={[
                { value: 'issues', label: 'Cần xem' },
                { value: 'error', label: 'Lỗi đỏ' },
                { value: 'block', label: 'Chặn khóa' },
                { value: 'warn', label: 'Nhắc nhở' },
                { value: 'passed', label: 'Đạt' },
                { value: 'all', label: 'Tất cả' },
              ]}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<DownloadOutlined />} onClick={exportAuditExcel} disabled={!auditData}>Xuất Excel</Button>
            <Button type="primary" style={PRIMARY_BTN} icon={<ReloadOutlined />} loading={auditLoading} onClick={() => void loadAudit(auditPeriod)}>
              Chạy kiểm tra lại
            </Button>
          </div>
        </div>

        <Alert
          type={auditLoading || !hasAudit ? 'info' : actuallyCanLock ? 'success' : 'warning'}
          showIcon
          message={
            auditLoading || !hasAudit
              ? `Đang kiểm tra quy tắc đối chiếu sổ sách kỳ ${auditPeriod}...`
              : actuallyCanLock
                ? `Đủ điều kiện khóa sổ kỳ ${auditData?.period || auditPeriod} (${summary.passedCount}/${summary.totalRules} quy tắc đạt).`
                : `Chưa đủ điều kiện khóa sổ kỳ ${auditData?.period || auditPeriod}: còn ${summary.errorCount} lỗi đỏ và ${summary.blockCount} mục chặn khóa sổ (${summary.passedCount}/${summary.totalRules} đạt).`
          }
        />

        <div className="transparent-table-card">
          <KTable
            rowKey="code"
            loading={auditLoading}
            dataSource={filteredRules}
            pagination={{ pageSize: 15 }}
            locale={{ emptyText: 'Không có cảnh báo nào ở bộ lọc này.' }}
            columns={[
              {
                title: 'Trạng thái',
                dataIndex: 'effectiveStatus',
                key: 'effectiveStatus',
                width: 120,
                render: (status: string) => {
                  const meta = AUDIT_STATUS_TAG[status] || { color: 'default', label: status };
                  return <Tag color={meta.color}>{meta.label}</Tag>;
                },
              },
              {
                title: 'Nhóm',
                dataIndex: 'category',
                key: 'category',
                width: 140,
              },
              {
                title: 'Quy tắc kiểm tra',
                key: 'title',
                render: (_: unknown, r: any) => (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 13.5 }}>{r.title}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{r.guidance}</span>
                    {r.ignored && r.ignoreReason && (
                      <span style={{ fontSize: 12, color: '#0F766E' }}>Đã bỏ qua: {r.ignoreReason} ({r.ignoredBy})</span>
                    )}
                  </div>
                ),
              },
              {
                title: 'Phát hiện',
                dataIndex: 'issueCount',
                key: 'issueCount',
                width: 95,
                render: (count: number) => <span>{count} mục</span>,
              },
              {
                title: 'Thao tác',
                key: 'actions',
                width: 240,
                render: (_: unknown, r: any) => (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {r.issueCount > 0 && (
                      <Button onClick={() => setDetailRule(r)}>Chi tiết</Button>
                    )}
                    {r.linkPath && r.issueCount > 0 && (
                      <Button onClick={() => navigate(r.linkPath)}>Mở sổ xử lý</Button>
                    )}
                    {r.issueCount > 0 && !r.ignored && r.severity !== 'error' && !/^B01\b/i.test(String(r.code || '')) && (
                      <Button onClick={() => { setIgnoreReason(''); setIgnoreModal({ code: r.code, title: r.title, fingerprint: r.fingerprint }); }}>
                        Bỏ qua
                      </Button>
                    )}
                    {r.ignored && (
                      <Button onClick={() => void handleClearIgnore(r.code)} disabled={busy}>Bật lại</Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>

        <Modal
          title={detailRule ? `Chi tiết kiểm tra: ${detailRule.title}` : 'Chi tiết quy tắc'}
          open={Boolean(detailRule)}
          onCancel={() => setDetailRule(null)}
          footer={null}
          width={680}
        >
          {detailRule && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>{detailRule.guidance}</div>
              <div className="transparent-table-card">
                <KTable
                  rowKey={(_r: any, idx?: number) => String(idx ?? 0)}
                  pagination={false}
                  dataSource={detailRule.samples || []}
                  columns={[
                    { title: 'Chứng từ / Tài khoản', dataIndex: 'ref', key: 'ref', width: 200 },
                    { title: 'Chi tiết phát hiện', dataIndex: 'detail', key: 'detail' },
                  ]}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                {detailRule.linkPath && (
                  <Button type="primary" style={PRIMARY_BTN} onClick={() => { const p = detailRule.linkPath; setDetailRule(null); navigate(p); }}>
                    Đi tới phân hệ xử lý
                  </Button>
                )}
                <Button onClick={() => setDetailRule(null)}>Đóng</Button>
              </div>
            </div>
          )}
        </Modal>

        <Modal
          title="Xác nhận bỏ qua cảnh báo có lý do"
          open={Boolean(ignoreModal)}
          onCancel={() => !busy && setIgnoreModal(null)}
          footer={null}
          width={520}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ fontSize: 13 }}>{ignoreModal?.title}</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
              Quy tắc sẽ tự động bật cảnh báo trở lại nếu số liệu phát sinh trong kỳ thay đổi.
            </div>
            <Input
              value={ignoreReason}
              onChange={(e: any) => setIgnoreReason(e.target.value)}
              placeholder="Nhập lý do xác nhận bỏ qua (ít nhất 6 ký tự)"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={busy} onClick={() => setIgnoreModal(null)}>Hủy</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={busy} onClick={() => void handleIgnoreRuleSubmit()}>
                Xác nhận bỏ qua
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // mode === 'lock'
  const months: any[] = Array.isArray(locksData?.months) ? locksData.months : [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Select value={selectedYear} style={{ width: 130 }} onChange={(yr: string) => setSelectedYear(yr)} options={yearOptions} />
          <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
            Khóa mềm: Kế toán trưởng/Quản trị viên sửa có nhật ký - Khóa cứng: Chặn toàn bộ (dùng Mở khóa tạm khi cần điều chỉnh).
          </span>
        </div>
        <Button icon={<ReloadOutlined />} loading={locksLoading} onClick={() => void loadLocks(selectedYear)}>Làm mới</Button>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="month"
          loading={locksLoading}
          dataSource={months}
          pagination={false}
          columns={[
            { title: 'Kỳ kế toán', dataIndex: 'label', key: 'label', width: 135 },
            {
              title: 'Trạng thái khóa sổ',
              dataIndex: 'effectiveStatus',
              key: 'effectiveStatus',
              width: 155,
              render: (status: string, r: any) => {
                const meta = STATUS_TAG_MAP[status] || { color: 'default', label: status };
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <Tag color={meta.color}>{meta.label}</Tag>
                    {r.tempUnlockActive && (
                      <span style={{ fontSize: 11.5, color: '#0F766E' }}>Còn {r.remainingMinutes} phút (tự khóa lại)</span>
                    )}
                  </div>
                );
              },
            },
            {
              title: 'Người khóa và Ghi chú',
              key: 'info',
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12.5 }}>
                  <span>{r.lockedBy ? `${r.lockedBy} - ${String(r.lockedAt || '').replace('T', ' ').slice(0, 16)}` : 'Chưa khóa sổ'}</span>
                  {r.note && <span style={{ color: 'var(--text-muted, #64748B)' }}>{r.note}</span>}
                  {r.tempUnlockActive && r.tempUnlockReason && (
                    <span style={{ color: '#0369A1' }}>Mở tạm: {r.tempUnlockReason} ({r.tempUnlockBy})</span>
                  )}
                </div>
              ),
            },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 340,
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {r.level === 'open' && (
                    <>
                      <Button icon={<LockOutlined />} onClick={() => { setLockNote(''); setLockUpTo(false); setSkipAuditCheck(false); setLockModal({ month: r.month, label: r.label, level: 'soft' }); }}>
                        Khóa mềm
                      </Button>
                      <Button type="primary" style={PRIMARY_BTN} icon={<SafetyCertificateOutlined />} onClick={() => { setLockNote(''); setLockUpTo(false); setSkipAuditCheck(false); setLockModal({ month: r.month, label: r.label, level: 'hard' }); }}>
                        Khóa cứng
                      </Button>
                    </>
                  )}
                  {r.level === 'soft' && (
                    <Button type="primary" style={PRIMARY_BTN} icon={<SafetyCertificateOutlined />} onClick={() => { setLockNote(r.note || ''); setLockUpTo(false); setSkipAuditCheck(false); setLockModal({ month: r.month, label: r.label, level: 'hard' }); }}>
                      Nâng khóa cứng
                    </Button>
                  )}
                  {(r.level === 'soft' || r.level === 'hard') && (
                    <>
                      <Button icon={<UnlockOutlined />} onClick={() => { setTempDuration(60); setTempReason(''); setTempUnlockModal({ month: r.month, label: r.label }); }}>
                        Mở khóa tạm
                      </Button>
                      <Button onClick={() => { setUnlockReason(''); setUnlockFrom(false); setUnlockModal({ month: r.month, label: r.label }); }}>
                        Mở khóa
                      </Button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal
        title={lockModal ? `${lockModal.level === 'hard' ? 'Khóa cứng' : 'Khóa mềm'} ${lockModal.label}` : 'Khóa sổ kỳ kế toán'}
        open={Boolean(lockModal)}
        onCancel={() => !busy && setLockModal(null)}
        footer={null}
        width={520}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            {lockModal?.level === 'hard'
              ? 'Khóa cứng chặn mọi thao tác ghi, sửa, xóa chứng từ trong kỳ kế toán này.'
              : 'Khóa mềm chặn nhân viên thông thường; Kế toán trưởng/Quản trị viên vẫn điều chỉnh được kèm nhật ký kiểm toán.'}
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Ghi chú khóa sổ</div>
            <Input value={lockNote} onChange={(e: any) => setLockNote(e.target.value)} placeholder="Ví dụ: Khóa sổ sau khi đối chiếu sao kê và nộp tờ khai GTGT" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 13 }}>Khóa đồng thời các tháng trước trong cùng năm đến tháng này</span>
            <Switch checked={lockUpTo} onChange={setLockUpTo} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 13 }}>Bỏ qua bước chặn kiểm tra 25 quy tắc (chỉ dùng khi đã rà soát)</span>
            <Switch checked={skipAuditCheck} onChange={setSkipAuditCheck} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={busy} onClick={() => setLockModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} icon={<CheckCircleOutlined />} loading={busy} onClick={() => void handleLockSubmit()}>
              Xác nhận khóa sổ
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        title={tempUnlockModal ? `Mở khóa tạm ${tempUnlockModal.label}` : 'Mở khóa tạm'}
        open={Boolean(tempUnlockModal)}
        onCancel={() => !busy && setTempUnlockModal(null)}
        footer={null}
        width={500}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Kỳ kế toán sẽ tự động khóa lại sau khi hết thời gian mở tạm theo giờ Việt Nam.
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Thời lượng mở tạm</div>
            <Select
              value={tempDuration}
              style={{ width: '100%' }}
              onChange={(val: number) => setTempDuration(Number(val))}
              options={[
                { value: 15, label: '15 phút' },
                { value: 30, label: '30 phút' },
                { value: 60, label: '60 phút (1 giờ)' },
                { value: 120, label: '120 phút (2 giờ)' },
                { value: 240, label: '240 phút (4 giờ)' },
              ]}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do mở khóa tạm</div>
            <Input value={tempReason} onChange={(e: any) => setTempReason(e.target.value)} placeholder="Nhập lý do điều chỉnh chứng từ (ít nhất 8 ký tự)" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={busy} onClick={() => setTempUnlockModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} loading={busy} onClick={() => void handleTempUnlockSubmit()}>Mở khóa tạm</Button>
          </div>
        </div>
      </Modal>

      <Modal
        title={unlockModal ? `Mở khóa ${unlockModal.label}` : 'Mở khóa kỳ kế toán'}
        open={Boolean(unlockModal)}
        onCancel={() => !busy && setUnlockModal(null)}
        footer={null}
        width={500}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do mở khóa kỳ</div>
            <Input value={unlockReason} onChange={(e: any) => setUnlockReason(e.target.value)} placeholder="Nhập lý do mở khóa (ít nhất 8 ký tự)" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 13 }}>Mở khóa từ tháng này trở về sau trong cùng năm</span>
            <Switch checked={unlockFrom} onChange={setUnlockFrom} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={busy} onClick={() => setUnlockModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} loading={busy} onClick={() => void handleUnlockSubmit()}>Xác nhận mở khóa</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
