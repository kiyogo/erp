import React, { useEffect, useMemo, useState } from 'react';
import { contractSummary } from './contractSummary';
import { todayVietnamDMY } from '../../utils/vnDate';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useNavigate } from 'react-router-dom';
import {
  AuditOutlined,
  CloudServerOutlined,
  DownloadOutlined,
  EyeOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Button, Drawer, Progress, Tag, message } from '../../custom-ui';
import { exportRecordToPdf, exportRowsToXlsx } from '../../utils/fileExporter';
import { contractsApi, documentsApi, filesApi, type ContractPayload, type EnterpriseDocument, type StoredFileNode } from '../../api/endpoints';

type OverviewDocumentItem = {
  key: string;
  docNumber: string;
  title: string;
  docType: string;
  issuingDept: string;
  signer: string;
  signerRole: string;
  issuedDate: string;
  effectiveDate: string;
  securityLevel: string;
  status: string;
  fileName: string;
  summary: string;
  source: 'document' | 'contract';
};

function loadedRows<T>(result: PromiseSettledResult<{ data: { data: T[] } }>) {
  return result.status === 'fulfilled' && Array.isArray(result.value.data?.data) ? result.value.data.data : null;
}

const formatSize = (sizeBytes: number) => {
  if (sizeBytes >= 1024 * 1024 * 1024) return `${(sizeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  if (sizeBytes >= 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${sizeBytes} B`;
};

const keywordType = (title: string) => {
  const value = title.toLowerCase();
  if (value.includes('quyết định') || value.includes('quy che')) return 'Quy chế và quyết định';
  if (value.includes('hợp đồng') || value.includes('nda')) return 'Hợp đồng và pháp lý';
  if (value.includes('thông báo')) return 'Thông báo';
  return 'Tài liệu cộng tác';
};

const normalizeDocument = (item: EnterpriseDocument): OverviewDocumentItem => ({
  key: `doc-${item.id}`,
  docNumber: item.id,
  title: item.title,
  docType: keywordType(item.title),
  issuingDept: item.ownerName || item.ownerCode || 'Chưa rõ đơn vị',
  signer: item.ownerName || 'Chưa rõ người phụ trách',
  signerRole: item.userRole || 'owner',
  issuedDate: item.createdAt?.slice(0, 10) || '',
  effectiveDate: item.updatedAt?.slice(0, 10) || item.createdAt?.slice(0, 10) || '',
  securityLevel: String(item.settings?.securityLevel || 'Nội bộ'),
  status: item.currentRevision > 1 ? 'Đang cộng tác' : 'Mới tạo',
  fileName: '',
  summary: `Tài liệu cộng tác do ${item.ownerName || item.ownerCode || 'người dùng'} quản lý. Phiên bản hiện tại: ${item.currentRevision}.`,
  source: 'document',
});

const normalizeContract = (item: ContractPayload): OverviewDocumentItem => ({
  key: `contract-${item.id || item.key || item.code}`,
  docNumber: item.code || item.id || 'HD',
  title: item.name,
  docType: 'Hợp đồng và pháp lý',
  issuingDept: item.department || item.contractCategory || 'Chưa phân loại',
  signer: item.signerName || item.employeeName || item.partyBName || 'Chưa có người ký',
  signerRole: item.signerPosition || 'Đại diện ký',
  issuedDate: item.createdAt?.slice(0, 10) || item.startDate || '',
  effectiveDate: item.startDate || item.updatedAt?.slice(0, 10) || '',
  securityLevel: item.ndaClause ? 'Mật' : 'Nội bộ',
  status: item.status || 'Chưa xác định',
  fileName: item.companySignedFileName || item.employeeSignedFileName || '',
  summary: `Hợp đồng thuộc mẫu ${item.contractTemplate}. Bên liên quan: ${item.employeeName || item.partyBName || 'chưa gắn đối tượng'}.`,
  source: 'contract',
});

export const DocumentOverviewModule: React.FC = () => {
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<{
    documents: EnterpriseDocument[] | null;
    contracts: ContractPayload[] | null;
    files: StoredFileNode[] | null;
    loadedAt: Date;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [detailItem, setDetailItem] = useState<OverviewDocumentItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([documentsApi.getAll(), contractsApi.getAll(), filesApi.list()])
      .then(([docs, contracts, files]) => {
        if (!cancelled) setSnapshot({
          documents: loadedRows(docs), contracts: loadedRows(contracts), files: loadedRows(files), loadedAt: new Date(),
        });
      });
    return () => { cancelled = true; };
  }, [attempt]);

  const { documents, contracts, files, loadedAt } = snapshot || {};
  const missing = [!documents && 'tài liệu', !contracts && 'hợp đồng', !files && 'kho tệp'].filter(Boolean);
  const complete = Boolean(documents && contracts);
  const unavailable = snapshot ? 'Chưa đủ dữ liệu' : 'Đang tải...';
  const data = useMemo(() => [
    ...(documents || []).map(normalizeDocument),
    ...(contracts || []).map(normalizeContract),
  ].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)), [contracts, documents]);

  const summary = contracts && loadedAt ? contractSummary(contracts, loadedAt) : null;
  const totalStorageBytes = files?.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0);

  const breakdown = useMemo(() => {
    const groups = new Map<string, number>();
    data.forEach((item) => groups.set(item.docType, (groups.get(item.docType) || 0) + 1));
    const total = data.length || 1;
    return Array.from(groups.entries()).map(([name, count], index) => ({
      name,
      count,
      percent: Math.round((count / total) * 100),
      color: ['#009688', '#2563EB', '#7C3AED', '#D97706'][index % 4],
    }));
  }, [data]);

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="documents" /></div>
      {snapshot && missing.length > 0 && (
        <div role="alert" style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
          <span>Chưa tải được {missing.join(', ')}.</span>
          <Button onClick={() => { setSnapshot(null); setAttempt(n => n + 1); }}>Thử lại</Button>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tổng hồ sơ tài liệu</div>
            <div style={{ fontSize: 24, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{complete ? data.length : '-'}</div>
          </div>
          <div style={{ width: 46, height: 46, borderRadius: 8, background: '#E0F2F1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FileTextOutlined style={{ fontSize: 24, color: '#009688' }} />
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Tài liệu cộng tác</div>
            <div style={{ fontSize: 24, fontWeight: 400, color: '#009688', marginTop: 4 }}>{documents?.length ?? '-'}</div>
          </div>
          <div style={{ width: 46, height: 46, borderRadius: 8, background: 'var(--color-accent-soft, #E0F2F1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <InboxOutlined style={{ fontSize: 24, color: '#009688' }} />
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Hợp đồng chờ ký hoặc duyệt</div>
            <div style={{ fontSize: 24, fontWeight: 400, color: '#D97706', marginTop: 4 }}>{summary?.pending ?? '-'}</div>
          </div>
          <div style={{ width: 46, height: 46, borderRadius: 8, background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <SafetyCertificateOutlined style={{ fontSize: 24, color: '#D97706' }} />
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>Dung lượng tệp ở kho gốc</div>
            <div style={{ fontSize: 24, fontWeight: 400, color: '#16A34A', marginTop: 4 }}>{files ? formatSize(totalStorageBytes) : '-'}</div>
          </div>
          <div style={{ width: 46, height: 46, borderRadius: 8, background: '#F0FDF4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CloudServerOutlined style={{ fontSize: 24, color: '#16A34A' }} />
          </div>
        </div>
      </div>

      <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 38, height: 38, borderRadius: '50%', background: '#E0F2F1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CloudServerOutlined style={{ fontSize: 20, color: '#009688' }} />
          </div>
          <div>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
              Chữ ký hợp đồng {loadedAt && todayVietnamDMY(loadedAt)}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
              {summary ? (contracts.length ? `${summary.signed}/${contracts.length} hợp đồng có ít nhất một chữ ký` : 'Chưa có hợp đồng') : unavailable}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          {summary?.signedPercent != null && (
            <div style={{ width: 140 }}>
              <Progress percent={summary.signedPercent} strokeColor="#009688" />
            </div>
          )}
          <Button
            icon={<SafetyCertificateOutlined />}
            onClick={() => navigate('/admin/documents/settings')}
            style={{ borderColor: '#009688', color: '#009688' }}
          >
            Thiết lập tài liệu
          </Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 16, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ fontSize: 15, fontWeight: 400, margin: 0, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <AuditOutlined style={{ color: '#009688' }} /> Hồ sơ gần đây
            </h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => navigate('/admin/documents/archives')}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Vào sổ
              </Button>
              <Button type="link" onClick={() => navigate('/admin/documents/list')} style={{ color: '#009688', fontWeight: 400 }}>
                Xem tất cả
              </Button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>{complete ? 'Chưa có tài liệu hoặc hợp đồng.' : unavailable}</div>
            ) : data.slice(0, 8).map((item) => (
              <div
                key={item.key}
                style={{
                  padding: '12px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #E2E8F0)',
                  background: 'var(--bg-subtle, #F8FAFC)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 400, color: '#009688', fontSize: 12 }}>{item.docNumber}</span>
                    <Tag color={item.source === 'contract' ? 'blue' : 'cyan'} style={{ margin: 0, fontSize: 10.5 }}>
                      {item.docType}
                    </Tag>
                    <Tag color={item.securityLevel === 'Mật' ? 'error' : 'default'} style={{ margin: 0, fontSize: 10.5 }}>
                      {item.securityLevel}
                    </Tag>
                  </div>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', fontSize: 13, marginTop: 4 }}>
                    {item.title}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                    Nguồn: <span>{item.issuingDept}</span> - Phụ trách: <span>{item.signer}</span> ({item.issuedDate})
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                  <Tag color={item.status === 'Còn hiệu lực' || item.status === 'Đang cộng tác' || item.status === 'Mới tạo' ? 'success' : 'warning'}>
                    {item.status}
                  </Tag>
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setDetailItem(item);
                      setDrawerOpen(true);
                    }}
                  >
                    Xem
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 18, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontSize: 15, fontWeight: 400, margin: 0, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <FolderOpenOutlined style={{ color: '#009688' }} /> Loại hồ sơ
              </h3>

            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {!complete || breakdown.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>{complete ? 'Chưa có hồ sơ để tổng hợp.' : unavailable}</div>
              ) : breakdown.map((item) => (
                <div key={item.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                    <span style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{item.name}</span>
                    <span style={{ color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>
                      {item.count} hồ sơ ({item.percent}%)
                    </span>
                  </div>
                  <Progress percent={item.percent} strokeColor={item.color} showInfo={false} />
                </div>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 20, borderTop: '1px solid var(--border-color, #E2E8F0)', paddingTop: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 8 }}>
              Hợp đồng còn hiệu lực {loadedAt && todayVietnamDMY(loadedAt)} <span style={{ color: 'var(--text-primary, #0F172A)' }}>{summary?.active ?? '-'}</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                icon={<DownloadOutlined />}
                disabled={!complete}
                onClick={() => { if (!data.length) { message.warning('Chưa có văn bản để xuất.'); return; } const count = exportRowsToXlsx('Bao_cao_van_ban', [{ title: 'Số hiệu', dataIndex: 'docNumber' }, { title: 'Tiêu đề', dataIndex: 'title' }, { title: 'Loại', dataIndex: 'docType' }, { title: 'Đơn vị ban hành', dataIndex: 'issuingDept' }, { title: 'Người ký', dataIndex: 'signer' }, { title: 'Chức vụ người ký', dataIndex: 'signerRole' }, { title: 'Ngày ban hành', dataIndex: 'issuedDate' }, { title: 'Ngày hiệu lực', dataIndex: 'effectiveDate' }, { title: 'Mức bảo mật', dataIndex: 'securityLevel' }, { title: 'Trạng thái', dataIndex: 'status' }, { title: 'Tên tệp đã ký', dataIndex: 'fileName' }, { title: 'Nguồn', dataIndex: 'source' }], data); message.success(`Đã xuất ${count} văn bản ra tệp Excel.`); }}
                style={{ flex: 1 }}
              >
                Xuất báo cáo
              </Button>
              <Button
                onClick={() => navigate('/admin/documents/settings')}
                style={{ flex: 1 }}
              >
                Thiết lập
              </Button>
            </div>
          </div>
        </div>
      </div>

      <Drawer
        title="Chi tiết hồ sơ tài liệu"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={640}
      >
        {detailItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', padding: 14, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 12, color: '#009688', fontWeight: 400 }}>{detailItem.docNumber}</div>
                  <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{detailItem.title}</div>
                </div>
                <Tag color={detailItem.status === 'Còn hiệu lực' || detailItem.status === 'Đang cộng tác' || detailItem.status === 'Mới tạo' ? 'success' : 'processing'}>
                  {detailItem.status}
                </Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Phân loại: <span>{detailItem.docType}</span> - Mức độ: <span>{detailItem.securityLevel}</span>
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5 }}>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Nguồn / đơn vị:</span>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{detailItem.issuingDept}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Người phụ trách:</span>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{detailItem.signer} ({detailItem.signerRole})</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày tạo / ban hành:</span>
                  <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{detailItem.issuedDate}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày hiệu lực / cập nhật:</span>
                  <div style={{ fontWeight: 400, color: '#16A34A' }}>{detailItem.effectiveDate}</div>
                </div>
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, background: 'var(--bg-surface, #FFFFFF)' }}>
              <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>Tóm tắt:</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', lineHeight: 1.6 }}>{detailItem.summary}</div>
            </div>

            <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              {detailItem.fileName && <span>Tệp đã ký: {detailItem.fileName}</span>}
              <Button icon={<FilePdfOutlined />} onClick={() => exportRecordToPdf(`Van_ban_${detailItem.docNumber || detailItem.key}`, `Thông tin văn bản ${detailItem.docNumber}`, [['Tiêu đề', detailItem.title], ['Loại', detailItem.docType], ['Đơn vị ban hành', detailItem.issuingDept], ['Người ký', detailItem.signer], ['Chức vụ người ký', detailItem.signerRole], ['Ngày ban hành', detailItem.issuedDate], ['Ngày hiệu lực', detailItem.effectiveDate], ['Mức bảo mật', detailItem.securityLevel], ['Trạng thái', detailItem.status], ['Tên tệp đã ký', detailItem.fileName], ['Tóm tắt', detailItem.summary]])}>
                Xuất tóm tắt PDF
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
