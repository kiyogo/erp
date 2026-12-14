import React, { useCallback, useEffect, useState } from 'react';
import { AuditOutlined, MergeCellsOutlined, ReloadOutlined, SyncOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Segmented, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { crmContactsApi, generalLedgerApi } from '../../api/endpoints';
import { dataService } from '../../services/dataService';

const yearStart = () => `${new Date().getFullYear()}-01-01`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const MisaUtilitiesAndElevenAuditPanel: React.FC<{ mode: 'elevenAudit' | 'batchAndMerge' }> = ({ mode }) => {
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(todayIso);
  const [auditReport, setAuditReport] = useState<any | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Batch Post/Unpost + Catalog Merge
  const [glEntries, setGlEntries] = useState<any[]>([]);
  const [selectedGlKeys, setSelectedGlKeys] = useState<string[]>([]);
  const [batchReason, setBatchReason] = useState('');
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  const [mergeEntity, setMergeEntity] = useState<'contact' | 'inventory'>('contact');
  const [mergeItems, setMergeItems] = useState<any[]>([]);
  const [sourceKey, setSourceKey] = useState('');
  const [targetKey, setTargetKey] = useState('');
  const [mergeReason, setMergeReason] = useState('');
  const [merging, setMerging] = useState(false);

  const runElevenAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const { data } = await generalLedgerApi.getElevenPointAudit({ from, to });
      setAuditReport(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không chạy được kiểm tra đối chiếu 11 nhóm.');
    } finally {
      setLoadingAudit(false);
    }
  }, [from, to]);

  const loadBatchAndMerge = useCallback(async () => {
    try {
      const [gl, items] = await Promise.all([
        dataService.refreshGenericData('finance_general_ledger'),
        mergeEntity === 'contact'
          ? crmContactsApi.getAll().then((r) => r.data?.data || [])
          : dataService.refreshGenericData('finance_inventory'),
      ]);
      setGlEntries(Array.isArray(gl) ? gl : []);
      setMergeItems(Array.isArray(items) ? items : []);
    } catch {
      // Non-fatal load
    }
  }, [mergeEntity]);

  useEffect(() => {
    if (mode === 'elevenAudit') void runElevenAudit();
    else void loadBatchAndMerge();
  }, [mode, runElevenAudit, loadBatchAndMerge]);

  if (mode === 'elevenAudit') {
    const t = auditReport?.totals;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Alert
          type="info"
          showIcon
          message="Kiểm tra, đối chiếu chứng từ và sổ sách tự động 11 nhóm (chuẩn kiểm toán cuối kỳ)"
          description="Tự động rà soát chéo toàn bộ 11 phân hệ: Trạng thái ghi sổ, Quỹ/Ngân hàng, Kho-Mua hàng, Công nợ 131/331, TSCĐ 211/214, CCDC 242 và Doanh thu 3387, Thuế GTGT 5 triệu, Kho-Bán hàng-HĐĐT, Giá thành 154, Cân đối phát sinh và Kết chuyển 911."
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Từ ngày:</span>
            <Input type="date" value={from} style={{ width: 150 }} onChange={(e: any) => setFrom(e.target.value)} />
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đến ngày:</span>
            <Input type="date" value={to} style={{ width: 150 }} onChange={(e: any) => setTo(e.target.value)} />
            <Button
              type="primary"
              icon={<AuditOutlined />}
              loading={loadingAudit}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void runElevenAudit()}
            >
              Chạy kiểm tra 11 nhóm
            </Button>
          </div>
          <ExportMenuButton
            label="Xuất biên bản kiểm toán 11 nhóm"
            fileName={`Kiem_tra_doi_chieu_11_nhom_${from}_${to}`}
            title={`Kết quả kiểm tra đối chiếu chứng từ và sổ sách 11 nhóm (${from} - ${to})`}
            disabled={!auditReport?.groups?.length}
            getMatrix={() => ({
              headers: ['Nhóm', 'Nội dung kiểm tra', 'Trạng thái', 'Số phát hiện', 'Chi tiết kết quả'],
              rows: (auditReport?.groups || []).map((g: any) => [
                g.groupNo,
                g.title,
                g.status === 'passed' ? 'Đạt' : g.status === 'warn' ? 'Cảnh báo' : 'Lỗi cần xử lý',
                g.issueCount,
                g.summary,
              ]),
            })}
          />
        </div>

        {t && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng số nhóm kiểm tra</div>
              <div style={{ fontSize: 20, marginTop: 4 }}>{t.totalGroups} nhóm</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nhóm đạt chuẩn</div>
              <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>{t.passedGroups} nhóm</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Cần rà soát (Cảnh báo)</div>
              <div style={{ fontSize: 20, color: '#D97706', marginTop: 4 }}>{t.warnGroups} nhóm</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lỗi sai sót cần sửa</div>
              <div style={{ fontSize: 20, color: '#DC2626', marginTop: 4 }}>{t.errorGroups} nhóm</div>
            </div>
          </div>
        )}

        <div className="transparent-table-card">
          <KTable
            rowKey="code"
            loading={loadingAudit}
            dataSource={auditReport?.groups || []}
            pagination={false}
            exportFileName={`Bien_ban_11_nhom_${from}_${to}`}
            columns={[
              { title: 'Nhóm kiểm tra đối chiếu', dataIndex: 'title', key: 'title', width: 320 },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                width: 135,
                render: (s: string) => (
                  <Tag color={s === 'passed' ? 'success' : s === 'warn' ? 'warning' : 'error'}>
                    {s === 'passed' ? 'Đạt chuẩn' : s === 'warn' ? 'Cảnh báo' : 'Có lỗi'}
                  </Tag>
                ),
              },
              { title: 'Số vấn đề', dataIndex: 'issueCount', key: 'issueCount', width: 105 },
              {
                title: 'Kết quả chi tiết và mẫu phát hiện',
                key: 'summary',
                render: (_: unknown, row: any) => (
                  <div>
                    <div>{row.summary}</div>
                    {Array.isArray(row.samples) && row.samples.length > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                        {row.samples.map((sp: any) => `[${sp.ref}] ${sp.detail}`).join(' · ')}
                      </div>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 15 }}>1. Ghi sổ và Bỏ ghi Sổ Cái hàng loạt theo lô</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Input
              value={batchReason}
              onChange={(e: any) => setBatchReason(e.target.value)}
              placeholder="Lý do ghi sổ hoặc bỏ ghi theo lô"
              style={{ width: 250 }}
            />
            <Button
              icon={<SyncOutlined />}
              loading={batchSubmitting}
              disabled={selectedGlKeys.length === 0}
              onClick={async () => {
                setBatchSubmitting(true);
                try {
                  const { data } = await generalLedgerApi.batchPostOrUnpostGl({ mode: 'unpost', keys: selectedGlKeys, reason: batchReason || undefined });
                  message.success(`Đã bỏ ghi ${data.updatedCount} bút toán (bỏ qua ${data.skipped.length}).`);
                  setSelectedGlKeys([]);
                  await loadBatchAndMerge();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không bỏ ghi được bút toán theo lô.');
                } finally {
                  setBatchSubmitting(false);
                }
              }}
            >
              Bỏ ghi lô ({selectedGlKeys.length})
            </Button>
            <Button
              type="primary"
              icon={<SyncOutlined />}
              loading={batchSubmitting}
              disabled={selectedGlKeys.length === 0}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                setBatchSubmitting(true);
                try {
                  const { data } = await generalLedgerApi.batchPostOrUnpostGl({ mode: 'post', keys: selectedGlKeys, reason: batchReason || undefined });
                  message.success(`Đã ghi Sổ Cái ${data.updatedCount} bút toán (bỏ qua ${data.skipped.length}).`);
                  setSelectedGlKeys([]);
                  await loadBatchAndMerge();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không ghi sổ được bút toán theo lô.');
                } finally {
                  setBatchSubmitting(false);
                }
              }}
            >
              Ghi sổ lô ({selectedGlKeys.length})
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => void loadBatchAndMerge()}>
              Tải lại
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            rowKey="key"
            dataSource={glEntries}
            pagination={{ pageSize: 8 }}
            exportFileName={`Ghi_so_theo_lo_${todayIso()}`}
            rowSelection={{
              selectedRowKeys: selectedGlKeys,
              onChange: (keys: any[]) => setSelectedGlKeys(keys.map(String)),
            }}
            columns={[
              { title: 'Số CT', dataIndex: 'voucherCode', key: 'voucherCode', width: 155 },
              { title: 'Ngày HT', dataIndex: 'entryDate', key: 'entryDate', width: 105 },
              { title: 'Diễn giải', dataIndex: 'description', key: 'description' },
              { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 135, render: (v: number) => `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} ₫` },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                width: 175,
                render: (s: string) => <Tag color={s === 'Đã ghi sổ cái' ? 'success' : 'warning'}>{s || 'Đã ghi sổ cái'}</Tag>,
              },
            ]}
          />
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 15 }}>2. Gộp mã danh mục trùng lặp (Khách hàng, Nhà cung cấp, Hàng hóa)</div>
        <Alert
          type="warning"
          showIcon
          message="Gộp bản ghi trùng lặp an toàn và tự động chuyển toàn bộ lịch sử chứng từ liên kết sang mã đích"
          description="Bản ghi nguồn bị gộp sẽ được lưu dự phòng trong Thùng rác 1 năm để đối chiếu kiểm toán."
        />
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Segmented
            value={mergeEntity}
            onChange={(val: any) => {
              setMergeEntity(val);
              setSourceKey('');
              setTargetKey('');
            }}
            options={[
              { value: 'contact', label: 'Khách hàng và Nhà cung cấp' },
              { value: 'inventory', label: 'Vật tư, Hàng hóa kho' },
            ]}
          />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 10, alignItems: 'end' }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Mã nguồn bị trùng (sẽ gộp vào đích)</div>
            <Select
              showSearch
              value={sourceKey || undefined}
              placeholder="Chọn mã bị trùng"
              style={{ width: '100%' }}
              onChange={(val: string) => setSourceKey(val)}
              options={mergeItems.map((it) => ({
                value: String(it.key || it.id),
                label: `${it.code || it.sku || ''} · ${it.name || ''}`,
              }))}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Mã đích giữ lại chính thức</div>
            <Select
              showSearch
              value={targetKey || undefined}
              placeholder="Chọn mã giữ lại"
              style={{ width: '100%' }}
              onChange={(val: string) => setTargetKey(val)}
              options={mergeItems
                .filter((it) => String(it.key || it.id) !== sourceKey)
                .map((it) => ({
                  value: String(it.key || it.id),
                  label: `${it.code || it.sku || ''} · ${it.name || ''}`,
                }))}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do gộp mã</div>
            <Input value={mergeReason} onChange={(e: any) => setMergeReason(e.target.value)} placeholder="Trùng mã khi nhập liệu" />
          </div>
          <Button
            type="primary"
            icon={<MergeCellsOutlined />}
            loading={merging}
            disabled={!sourceKey || !targetKey}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={async () => {
              setMerging(true);
              try {
                const { data } = await generalLedgerApi.mergeDuplicateCatalog({
                  entityType: mergeEntity,
                  sourceKey,
                  targetKey,
                  reason: mergeReason.trim() || 'Gộp mã danh mục trùng lặp',
                });
                message.success(`Đã gộp mã thành công và cập nhật ${data.updatedReferences} chứng từ liên quan.`);
                setSourceKey('');
                setTargetKey('');
                setMergeReason('');
                await loadBatchAndMerge();
              } catch (err: any) {
                message.error(err?.response?.data?.message || 'Không gộp được mã danh mục.');
              } finally {
                setMerging(false);
              }
            }}
          >
            Thực hiện gộp mã
          </Button>
        </div>
      </div>
    </div>
  );
};
