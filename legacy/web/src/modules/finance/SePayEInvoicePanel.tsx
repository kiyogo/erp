import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckOutlined,
  EditOutlined,
  QuestionCircleOutlined,
  SaveOutlined,
  SearchOutlined,
  SendOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import api from '../../api/axios';
import { ShopSourceSelect, formatShopSourceLabel } from './FinanceMasterSelects';
import { useDomainEventInvalidation } from '../../services/domainEvents';
import { shopSourcesApi, taxHubApi, type ShopSourceRecord, type TaxHubEInvoice } from '../../api/endpoints';

async function openStoredEInvoiceFile(invoiceId: string, format: 'pdf' | 'xml') {
  try {
    const resp = await api.get(`/tax-hub/einvoices/${encodeURIComponent(invoiceId)}/file/${format}`, {
      responseType: 'blob',
      timeout: 30000,
    });
    const mime = format === 'xml' ? 'application/xml' : 'application/pdf';
    const blob = new Blob([resp.data], { type: mime });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch (err: any) {
    message.error(err?.response?.data?.message || `Không mở được tệp ${format.toUpperCase()} hóa đơn.`);
  }
}

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;

export interface EInvoiceStatusMeta {
  color: string;
  label: string;
  legalNote: string;
}

export const SYNCED_EINVOICE_STATUS_META: Record<string, EInvoiceStatusMeta> = {
  draft: {
    color: 'warning',
    label: 'Nháp đồng bộ API',
    legalNote: 'Chưa phát hành, chưa ký số và chưa có mã CQT',
  },
  voided_draft: {
    color: 'default',
    label: 'Nháp không xuất',
    legalNote: 'Giao dịch không thuộc diện lập hóa đơn bán hàng',
  },
  queued: {
    color: 'processing',
    label: 'Chờ gửi nhà cung cấp',
    legalNote: 'Đang chờ truyền dữ liệu tới nhà cung cấp HĐĐT',
  },
  processing: {
    color: 'processing',
    label: 'Đang chờ CQT cấp mã',
    legalNote: 'Đã gửi nhà cung cấp, chưa nhận mã CQT xác nhận',
  },
  issued: {
    color: 'success',
    label: 'Đã phát hành có mã CQT',
    legalNote: 'Đã phát hành qua nhà cung cấp và có mã CQT',
  },
  adjusted: {
    color: 'warning',
    label: 'Đã điều chỉnh',
    legalNote: 'Đã gửi hóa đơn điều chỉnh qua nhà cung cấp',
  },
  replaced: {
    color: 'warning',
    label: 'Đã thay thế',
    legalNote: 'Đã gửi hóa đơn thay thế qua nhà cung cấp',
  },
  failed: {
    color: 'error',
    label: 'Lỗi phát hành',
    legalNote: 'Gửi nhà cung cấp thất bại, chưa phát hành',
  },
};

export function getSyncedEInvoiceStatusMeta(invoice: Pick<TaxHubEInvoice, 'status' | 'cqtCode'>): EInvoiceStatusMeta {
  if (invoice.status === 'issued') {
    if (invoice.cqtCode) {
      return SYNCED_EINVOICE_STATUS_META.issued;
    }
    return {
      color: 'processing',
      label: 'Đã cấp số, chờ mã CQT',
      legalNote: 'Nhà cung cấp đã cấp số hóa đơn; cần bấm Cập nhật để đối chiếu mã CQT',
    };
  }
  return SYNCED_EINVOICE_STATUS_META[invoice.status] || {
    color: 'default',
    label: invoice.status || 'Chưa xác định',
    legalNote: 'Chưa xác minh trạng thái pháp lý',
  };
}

export const SePayEInvoiceConfigPanel: React.FC<{ onConfigSaved?: (config: any) => void }> = ({ onConfigSaved }) => {
  const [cfg, setCfg] = useState<any>({});
  const [providers, setProviders] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingInvoices, setSyncingInvoices] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    void taxHubApi.getSePayConfig().then(({ data }) => {
      const c = data.config || {};
      setCfg(c);
      form.setFieldsValue({
        einvoiceEnvironment: 'production',
        einvoiceClientId: c.einvoiceClientId || '',
        einvoiceClientSecret: c.einvoiceClientSecret || '',
        einvoiceProviderAccountId: c.einvoiceProviderAccountId || '',
        einvoiceTemplateCode: c.einvoiceTemplateCode || '1',
        einvoiceSeries: c.einvoiceSeries || 'C26M',
      });
    }).catch((err: any) => {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình SePay eInvoice.');
    });
  }, []);

  const handleSyncFromSePay = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    setSyncingInvoices(true);
    try {
      const { data: res } = await taxHubApi.syncEInvoicesFromSePay();
      message.success(`Đã đồng bộ ${res.fetched} hóa đơn từ SePay (tạo mới ${res.created}, cập nhật ${res.updated}, có CQT ${res.confirmedCqt}).`);
      onConfigSaved?.(cfg);
    } catch (err: any) {
      if (!quiet) {
        message.error(err?.response?.data?.message || 'Không đồng bộ được danh sách hóa đơn từ SePay.');
      }
    } finally {
      setSyncingInvoices(false);
    }
  };

  const handleSave = async (values: any) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        einvoiceEnabled: true,
        einvoiceEnvironment: 'production',
        einvoiceClientId: values.einvoiceClientId || '',
        einvoiceClientSecret: String(values.einvoiceClientSecret || '').trim(),
        einvoiceProviderAccountId: values.einvoiceProviderAccountId || '',
        einvoiceTemplateCode: values.einvoiceTemplateCode || '1',
        einvoiceSeries: values.einvoiceSeries || 'C26M',
        einvoiceDefaultItemCode: '',
        einvoiceDefaultItemName: '',
        einvoiceDefaultUnit: 'Lần',
        einvoiceDefaultVatRate: null,
      };
      const { data } = await taxHubApi.saveSePayConfig(payload);
      const nextCfg = data.config || {};
      setCfg(nextCfg);
      onConfigSaved?.(nextCfg);
      form.setFieldsValue({ einvoiceClientSecret: nextCfg.einvoiceClientSecret || '' });
      message.success('Đã lưu cấu hình SePay eInvoice.');
      if (nextCfg.einvoiceClientSecretConfigured && nextCfg.einvoiceClientId) {
        void handleSyncFromSePay({ quiet: true });
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được cấu hình HĐĐT.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const { data } = await taxHubApi.testSePayEInvoice();
      const rawAccounts: any = data.providerAccounts;
      const list = Array.isArray(rawAccounts)
        ? rawAccounts
        : (Array.isArray(rawAccounts?.items) ? rawAccounts.items : []);
      setProviders(list);
      const currentProviderId = String(form.getFieldValue('einvoiceProviderAccountId') || '').trim();
      const activeFirst = list.find((item: any) => item?.active !== false && item?.id) || list[0];
      if (!currentProviderId && activeFirst?.id) {
        form.setFieldsValue({ einvoiceProviderAccountId: activeFirst.id });
      }
      message.success(`Kết nối ${data.environment} thành công (${list.length} nhà cung cấp${activeFirst?.provider ? `: ${activeFirst.provider}` : ''}).`);
      void handleSyncFromSePay({ quiet: true });
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Kiểm tra SePay eInvoice thất bại.');
    } finally {
      setTesting(false);
    }
  };

  const isConnected = Boolean(cfg.einvoiceClientSecretConfigured && cfg.einvoiceProviderAccountId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>Kết nối SePay eInvoice API</span>
          <Tag color={isConnected ? (cfg.einvoiceEnvironment === 'production' ? 'success' : 'warning') : 'default'}>
            {isConnected
              ? 'Production đã cấu hình'
              : (cfg.einvoiceClientSecretConfigured ? 'Thiếu mã TK nhà cung cấp' : 'Chưa cấu hình')}
          </Tag>
        </div>
        <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideOpen(true)}>Hướng dẫn</Button>
      </div>
      <Form form={form} layout="vertical" onFinish={handleSave}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Form.Item name="einvoiceEnvironment" label="Môi trường">
            <Select options={[{ value: 'production', label: 'Production chính thức' }]} />
          </Form.Item>
          <Form.Item name="einvoiceClientId" label="Client ID">
            <Input placeholder="SePay eInvoice Client ID" />
          </Form.Item>
          <Form.Item name="einvoiceClientSecret" label="Client Secret">
            <Input.Password autoComplete="new-password" placeholder="Nhập Client Secret" />
          </Form.Item>
          <Form.Item name="einvoiceProviderAccountId" label="Mã TK nhà cung cấp">
            {providers.length > 0 ? (
              <Select
                options={providers.map((p: any) => ({
                  value: p.id,
                  label: `${p.provider || 'HĐĐT'} (${p.id})`,
                }))}
                placeholder="Chọn tài khoản nhà cung cấp"
              />
            ) : (
              <Input placeholder="Bấm Kiểm tra kết nối để lấy mã" />
            )}
          </Form.Item>
          <Form.Item name="einvoiceTemplateCode" label="Mẫu số">
            <Input placeholder="1" />
          </Form.Item>
          <Form.Item name="einvoiceSeries" label="Ký hiệu">
            <Input placeholder="C26M" />
          </Form.Item>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
          <Button icon={<CheckOutlined />} disabled={testing} onClick={() => void handleTest()}>Kiểm tra kết nối</Button>
          {Boolean(cfg.einvoiceClientSecretConfigured && cfg.einvoiceClientId) && (
            <Button icon={<SyncOutlined />} loading={syncingInvoices} onClick={() => void handleSyncFromSePay({ quiet: false })}>
              Đồng bộ hóa đơn từ SePay
            </Button>
          )}
        </div>
      </Form>
      <Modal title="Kết nối SePay eInvoice" open={guideOpen} onCancel={() => setGuideOpen(false)} footer={null} width={520}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14, fontSize: 13 }}>
          <div>1. Liên kết tài khoản hóa đơn điện tử (MISA, Viettel, VNPT, EasyInvoice...) trên my.sepay.vn.</div>
          <div>2. Tạo Client ID và Client Secret cho môi trường Production, dán vào đây rồi bấm Lưu.</div>
          <div>3. Bấm Kiểm tra kết nối để lấy Mã TK nhà cung cấp, sau đó lọc Chờ phát hành / Nháp và phát hành ngay tại Danh sách hóa đơn.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => setGuideOpen(false)}>Đóng</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export const SyncedEInvoiceQueue: React.FC<{
  draftsOnly?: boolean;
  showEmpty?: boolean;
  initialStatusFilter?: 'all' | 'draft' | 'voided_draft' | 'processing' | 'issued' | 'adjusted_replaced' | 'failed';
  onChanged?: () => void;
}> = ({ draftsOnly = false, showEmpty = false, initialStatusFilter = 'all', onChanged }) => {
  const [rows, setRows] = useState<TaxHubEInvoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'voided_draft' | 'processing' | 'issued' | 'adjusted_replaced' | 'failed'>(initialStatusFilter);
  const [appFilter, setAppFilter] = useState<string>('all');
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [shopSources, setShopSources] = useState<ShopSourceRecord[]>([]);
  const [availableAppCodes, setAvailableAppCodes] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 1 });
  const [totals, setTotals] = useState({ syncedCount: 0, apiPendingDraftCount: 0, apiVoidedDraftCount: 0, failedCount: 0, confirmedCqtCount: 0, issuedPendingCqtCount: 0 });
  const [selectedRowKeys, setSelectedRowKeys] = useState<Array<string | number>>([]);
  const [reasonModal, setReasonModal] = useState<{ id: string; referenceCode: string; action: 'adjust' | 'replace'; currentItemName?: string; currentUnit?: string; currentVatRate?: number } | null>(null);
  const [reason, setReason] = useState('');
  const [reasonItemName, setReasonItemName] = useState('');
  const [reasonUnit, setReasonUnit] = useState('');
  const [reasonVatRate, setReasonVatRate] = useState<string>('');
  const [editingDraft, setEditingDraft] = useState<TaxHubEInvoice | null>(null);
  const [editDraftForm] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
    setPage(1);
  }, [initialStatusFilter]);

  useDomainEventInvalidation(['einvoices', 'cash', 'bank', 'shops'], () => {
    void load(page, pageSize, statusFilter, searchQuery, appFilter, shopFilter);
  });

  const load = async (
    targetPage = page,
    targetPageSize = pageSize,
    targetStatus = statusFilter,
    targetSearch = searchQuery,
    targetApp = appFilter,
    targetShop = shopFilter,
  ) => {
    setLoading(true);
    try {
      const [{ data }, shopsRes] = await Promise.all([
        api.get('/tax-hub/einvoices/unified', {
          params: {
            source: 'synced',
            draftsOnly: draftsOnly ? '1' : undefined,
            status: targetStatus !== 'all' ? targetStatus : undefined,
            appCode: targetApp && targetApp !== 'all' ? targetApp : undefined,
            shopId: targetShop && targetShop !== 'all' ? targetShop : undefined,
            search: targetSearch.trim() || undefined,
            page: targetPage,
            pageSize: targetPageSize,
          },
        }),
        shopSourcesApi.list({ status: 'active' }).catch(() => ({ data: { shops: [] } })),
      ]);
      setRows(Array.isArray(data?.data) ? data.data : []);
      setShopSources(Array.isArray(shopsRes?.data?.shops) ? shopsRes.data.shops : []);
      if (Array.isArray(data?.availableAppCodes)) {
        setAvailableAppCodes(data.availableAppCodes.filter((c: string) => c && c !== 'ERP'));
      }
      if (data?.pagination) setPagination(data.pagination);
      if (data?.totals) setTotals(data.totals);
    } catch (err: any) {
      setRows([]);
      message.error(err?.response?.data?.message || 'Không tải được danh sách hóa đơn đồng bộ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page, pageSize, statusFilter, searchQuery, appFilter, shopFilter);
  }, [draftsOnly, page, pageSize, statusFilter, appFilter, shopFilter]);

  const counts = useMemo(() => ({
    total: draftsOnly
      ? (totals.apiPendingDraftCount + totals.apiVoidedDraftCount + totals.failedCount)
      : totals.syncedCount,
    draft: totals.apiPendingDraftCount,
    voidedDraft: totals.apiVoidedDraftCount,
    failed: totals.failedCount,
    issued: totals.confirmedCqtCount + totals.issuedPendingCqtCount,
  }), [totals, draftsOnly]);

  if (!loading && counts.total === 0 && !rows.length && !showEmpty) return null;

  const refreshAll = async () => {
    setSelectedRowKeys([]);
    await load(page, pageSize, statusFilter, searchQuery, appFilter);
    onChanged?.();
  };

  const selectedIds = selectedRowKeys.map(String);
  const selectedIssuableIds = rows.filter((r) => selectedIds.includes(r.id) && ['draft', 'failed'].includes(r.status)).map((r) => r.id);
  const selectedSyncableIds = rows.filter((r) => selectedIds.includes(r.id) && ['queued', 'processing', 'issued'].includes(r.status)).map((r) => r.id);

  const runBatchIssue = async (explicitIds?: string[]) => {
    const targetIds = explicitIds && explicitIds.length > 0 ? explicitIds : [];
    const targetLabel = targetIds.length > 0
      ? `${targetIds.length} bản nháp đã chọn`
      : `tối đa 50 bản nháp chờ phát hành${appFilter !== 'all' ? ` của ứng dụng ${appFilter}` : ''}`;
    let checkRes: any = null;
    try {
      const { data } = await taxHubApi.preIssueCheckEInvoices(
        targetIds.length > 0
          ? { ids: targetIds }
          : { appCode: appFilter !== 'all' ? appFilter : undefined, limit: 50 },
      );
      checkRes = data;
    } catch {
      checkRes = null;
    }
    if ((checkRes?.blockingCount || 0) > 0) {
      Modal.error({
        title: `Không thể phát hành (${checkRes.blockingCount}/${checkRes.totalCandidates} hóa đơn chưa đủ điều kiện Nguồn thu / chứng từ nguồn)`,
        content: Array.isArray(checkRes?.blockingReasons) && checkRes.blockingReasons.length > 0
          ? checkRes.blockingReasons.join(' ')
          : 'Bắt buộc gắn Nguồn thu đang hoạt động và chứng từ nguồn hợp lệ trước khi phát hành.',
      });
      return;
    }
    if ((checkRes?.intermediaryBuyerCount || 0) > 0 || (checkRes?.genericItemCount || 0) > 0 || (checkRes?.nonDefaultBuyerCount || 0) > 0) {
      const hasIntermediary = (checkRes?.intermediaryBuyerCount || 0) > 0;
      const modalTitle = hasIntermediary
        ? `Cảnh báo đỏ trước khi phát hành (${checkRes.intermediaryBuyerCount}/${checkRes.totalCandidates} hóa đơn ghi tên Ví/Trung gian thanh toán)`
        : (checkRes?.genericItemCount || 0) > 0
          ? `Cảnh báo trước khi phát hành (${checkRes.genericItemCount}/${checkRes.totalCandidates} hóa đơn tên mặc định)`
          : `Cảnh báo trước khi phát hành (${checkRes.nonDefaultBuyerCount}/${checkRes.totalCandidates} hóa đơn người mua khác mặc định)`;
      const modalContent = hasIntermediary
        ? `Phát hiện ${checkRes.intermediaryBuyerCount} hóa đơn nháp đang ghi tên người mua là đơn vị trung gian thanh toán / ví điện tử (Ví MoMo, ShopeePay, ZaloPay / Zion...). Tuyệt đối nên đổi lại về "Bán cho người tiêu dùng" trước khi gửi CQT.`
        : (Array.isArray(checkRes?.warnings) && checkRes.warnings.length > 0
          ? checkRes.warnings.join(' ')
          : `Phát hiện ${checkRes.genericItemCount || checkRes.nonDefaultBuyerCount} hóa đơn nháp cần kiểm tra lại thông tin người mua và tên hàng hóa trước khi gửi CQT.`);
      Modal.confirm({
        title: modalTitle,
        content: modalContent,
        okText: hasIntermediary ? 'Vẫn phát hành (tự chịu trách nhiệm)' : 'Tôi xác nhận và vẫn phát hành',
        cancelText: 'Quay lại chỉnh sửa',
        onOk: async () => {
          setSubmitting(true);
          try {
            const { data } = await taxHubApi.batchIssueEInvoices(
              targetIds.length > 0
                ? { ids: targetIds, confirmWarnings: true }
                : { appCode: appFilter !== 'all' ? appFilter : undefined, limit: 50, confirmWarnings: true },
            );
            message.success(`Đã xử lý ${data.totalProcessed} bản nháp: ${data.issuedCount} đã gửi phát hành, ${data.failedCount} lỗi, ${data.skippedCount} bỏ qua.`);
            await refreshAll();
          } catch (err: any) {
            message.error(err?.response?.data?.message || 'Phát hành hàng loạt thất bại.');
            await refreshAll();
          } finally {
            setSubmitting(false);
          }
        },
      });
      return;
    }
    Modal.confirm({
      title: 'Phát hành hàng loạt hóa đơn điện tử',
      content: `Hệ thống sẽ lần lượt gửi ${targetLabel} sang nhà cung cấp SePay eInvoice đang cấu hình để ký số và xin cấp mã CQT.`,
      okText: 'Bắt đầu phát hành',
      cancelText: 'Hủy',
      onOk: async () => {
        setSubmitting(true);
        try {
          const { data } = await taxHubApi.batchIssueEInvoices(
            targetIds.length > 0
              ? { ids: targetIds, confirmWarnings: false }
              : { appCode: appFilter !== 'all' ? appFilter : undefined, limit: 50, confirmWarnings: false },
          );
          message.success(`Đã xử lý ${data.totalProcessed} bản nháp: ${data.issuedCount} đã gửi phát hành, ${data.failedCount} lỗi, ${data.skippedCount} bỏ qua.`);
          await refreshAll();
        } catch (err: any) {
          message.error(err?.response?.data?.message || 'Phát hành hàng loạt thất bại.');
          await refreshAll();
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  const runBatchSync = async () => {
    setSubmitting(true);
    try {
      const { data } = await taxHubApi.batchSyncEInvoices(
        selectedSyncableIds.length > 0
          ? { ids: selectedSyncableIds }
          : { appCode: appFilter !== 'all' ? appFilter : undefined, limit: 50 },
      );
      message.success(`Đã cập nhật ${data.updatedCount}/${data.totalProcessed} hóa đơn (${data.confirmedCqtCount} hóa đơn đã có mã CQT).`);
      await refreshAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Cập nhật CQT hàng loạt thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (row: TaxHubEInvoice, action: 'issue' | 'sync') => {
    if (action === 'issue') {
      if (!row.hasShopSource || row.shopActive === false || !row.readyToIssue) {
        message.error(!row.hasShopSource || row.shopActive === false
          ? `Hóa đơn ${row.referenceCode} chưa có Nguồn thu đang hoạt động. Bấm Sửa để chọn Nguồn thu trước khi phát hành.`
          : `Hóa đơn ${row.referenceCode} chưa đủ chứng từ nguồn hợp lệ (Sao kê -> Phiếu Thu hoặc Chứng từ bán hàng) để phát hành.`);
        return;
      }
      const first: any = Array.isArray(row.items) && row.items.length > 0 ? row.items[0] : {};
      const itemName = String(first.item_name || first.name || '').trim();
      const isGeneric = ['dịch vụ công nghệ thông tin', 'hàng hóa, dịch vụ', 'dịch vụ số', 'nạp số dư dịch vụ trả trước', 'wallet_topup', ''].includes(itemName.toLowerCase());
      Modal.confirm({
        title: isGeneric ? `Cảnh báo tên hàng hóa khi phát hành ${row.referenceCode}` : `Phát hành hóa đơn ${row.referenceCode}`,
        content: isGeneric
          ? `Hóa đơn ${row.referenceCode} (${money(row.totalAmount)}, VAT ${Number(row.vatRate || 0)}%) đang ghi tên mặc định "${itemName || 'Trống'}". Bấm Hủy để Sửa tên hàng hóa trước, hoặc xác nhận nếu muốn gửi phát hành ngay.`
          : `Gửi bản nháp đồng bộ API ${row.referenceCode} (${money(row.totalAmount)}, mặt hàng "${itemName}", VAT ${Number(row.vatRate || 0)}%) sang nhà cung cấp hóa đơn điện tử đã xác thực để ký số và cấp mã CQT.`,
        okText: isGeneric ? 'Xác nhận phát hành' : 'Gửi phát hành',
        cancelText: isGeneric ? 'Hủy để sửa tên hàng hóa' : 'Hủy',
        onOk: async () => {
          try {
            await taxHubApi.issueEInvoice(row.id, { confirmWarnings: isGeneric });
            message.success('Đã gửi yêu cầu phát hành tới nhà cung cấp HĐĐT. Bấm Cập nhật CQT để lấy mã xác nhận.');
            await refreshAll();
          } catch (err: any) {
            message.error(err?.response?.data?.message || 'Phát hành HĐĐT thất bại.');
            await refreshAll();
          }
        },
      });
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await taxHubApi.syncEInvoice(row.id);
      const updated = data?.invoice;
      message.success(updated?.cqtCode ? `Đã cập nhật: CQT đã cấp mã ${updated.cqtCode}.` : 'Đã cập nhật trạng thái từ nhà cung cấp.');
      await refreshAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Cập nhật trạng thái HĐĐT thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditSyncedDraft = (row: TaxHubEInvoice) => {
    const firstItem: any = Array.isArray(row.items) && row.items.length > 0 ? row.items[0] : {};
    editDraftForm.resetFields();
    editDraftForm.setFieldsValue({
      shopId: row.shopId || undefined,
      buyerType: row.buyer?.type === 'organization' ? 'organization' : 'individual',
      buyerName: row.buyer?.name || 'Bán cho người tiêu dùng',
      buyerTaxCode: row.buyer?.taxCode || '',
      buyerAddress: row.buyer?.address || '',
      buyerEmail: row.buyer?.email || '',
      buyerPhone: row.buyer?.phone || '',
      itemCode: firstItem.item_code || firstItem.code || '',
      itemName: firstItem.item_name || firstItem.name || '',
      unit: firstItem.unit || 'Lần',
      vatRate: String(firstItem.tax_rate ?? row.vatRate ?? 10),
      templateCode: row.templateCode || '1',
      invoiceSeries: row.invoiceSeries || 'C26TKN',
    });
    setEditingDraft(row);
  };

  const submitEditSyncedDraft = async (values: any) => {
    if (!editingDraft || submitting) return;
    setSubmitting(true);
    try {
      await taxHubApi.updateSyncedEInvoice(editingDraft.id, {
        shopId: String(values.shopId || '').trim() || undefined,
        buyer: {
          type: values.buyerType === 'organization' ? 'organization' : 'individual',
          name: String(values.buyerName || 'Bán cho người tiêu dùng').trim(),
          taxCode: String(values.buyerTaxCode || '').trim(),
          address: String(values.buyerAddress || '').trim(),
          email: String(values.buyerEmail || '').trim(),
          phone: String(values.buyerPhone || '').trim(),
        },
        itemCode: String(values.itemCode || '').trim(),
        itemName: String(values.itemName || '').trim(),
        unit: String(values.unit || 'Lần').trim(),
        vatRate: Number(values.vatRate ?? 10),
        templateCode: String(values.templateCode || '1').trim(),
        invoiceSeries: String(values.invoiceSeries || 'C26TKN').trim(),
      });
      message.success(`Đã cập nhật bản nháp ${editingDraft.referenceCode}.`);
      setEditingDraft(null);
      await refreshAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không cập nhật được bản nháp hóa đơn.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitReason = async () => {
    if (!reasonModal || submitting) return;
    const cleanReason = reason.trim();
    if (!cleanReason) {
      message.error('Hãy nhập lý do điều chỉnh hoặc thay thế hóa đơn.');
      return;
    }
    setSubmitting(true);
    try {
      const extra = {
        ...(reasonItemName.trim() ? { itemName: reasonItemName.trim() } : {}),
        ...(reasonUnit.trim() ? { unit: reasonUnit.trim() } : {}),
        ...(reasonVatRate !== '' ? { targetVatRate: Number(reasonVatRate) } : {}),
      };
      if (reasonModal.action === 'adjust') await taxHubApi.adjustEInvoice(reasonModal.id, cleanReason, extra);
      else await taxHubApi.replaceEInvoice(reasonModal.id, cleanReason, extra);
      message.success(reasonModal.action === 'replace' ? 'Đã gửi yêu cầu thay thế hóa đơn qua nhà cung cấp.' : 'Đã gửi yêu cầu điều chỉnh hóa đơn qua nhà cung cấp.');
      setReasonModal(null);
      setReason('');
      setReasonItemName('');
      setReasonUnit('');
      setReasonVatRate('');
      await refreshAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác hóa đơn điện tử thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const filterOptions = draftsOnly
    ? [
        { value: 'all', label: `Tất cả nháp (${counts.total})` },
        { value: 'draft', label: `Nháp chờ phát hành (${counts.draft})` },
        { value: 'voided_draft', label: `Nháp không xuất (${counts.voidedDraft})` },
        { value: 'failed', label: `Lỗi (${counts.failed})` },
      ]
    : [
        { value: 'all', label: `Tất cả (${counts.total})` },
        { value: 'issued', label: `Đã phát hành (${counts.issued})` },
        { value: 'processing', label: 'Đang chờ CQT' },
        { value: 'adjusted_replaced', label: 'Điều chỉnh, thay thế' },
        { value: 'draft', label: `Nháp đồng bộ API (${counts.draft})` },
        { value: 'voided_draft', label: `Nháp không xuất (${counts.voidedDraft})` },
        { value: 'failed', label: `Lỗi (${counts.failed})` },
      ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Segmented value={statusFilter} onChange={(v: any) => { setStatusFilter(v); setPage(1); setSelectedRowKeys([]); }} options={filterOptions} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Select
            aria-label="Lọc theo ứng dụng"
            value={appFilter}
            style={{ width: 165 }}
            onChange={(v: string) => { setAppFilter(v); setPage(1); setSelectedRowKeys([]); }}
            options={[
              { value: 'all', label: 'Tất cả ứng dụng' },
              ...availableAppCodes.map((code) => ({ value: code, label: code })),
            ]}
          />
          <Select
            aria-label="Lọc theo Nguồn thu"
            value={shopFilter}
            style={{ width: 195 }}
            onChange={(v: string) => { setShopFilter(v); setPage(1); setSelectedRowKeys([]); }}
            options={[
              { value: 'all', label: 'Tất cả Nguồn thu' },
              { value: '__none__', label: 'Chưa có Nguồn thu' },
              ...shopSources.map((s) => ({ value: s.id, label: `${s.code} - ${s.name}` })),
            ]}
          />
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            value={searchQuery}
            onChange={(e: any) => setSearchQuery(e.target.value)}
            onPressEnter={() => { setPage(1); void load(1, pageSize, statusFilter, searchQuery, appFilter); }}
            placeholder="Tìm mã tham chiếu, số HĐ, CQT, MST..."
            allowClear
            style={{ width: 240 }}
          />
          <Button icon={<SearchOutlined />} onClick={() => { setPage(1); void load(1, pageSize, statusFilter, searchQuery, appFilter); }}>Tìm</Button>
          <Button icon={<SyncOutlined />} loading={loading} onClick={() => void refreshAll()}>Làm mới</Button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {selectedIssuableIds.length > 0 && (
          <Button type="primary" style={PRIMARY_BTN} icon={<SendOutlined />} disabled={submitting} onClick={() => runBatchIssue(selectedIssuableIds)}>
            {`Phát hành đã chọn (${selectedIssuableIds.length})`}
          </Button>
        )}
        {draftsOnly && counts.draft > 0 && selectedIssuableIds.length === 0 && (
          <Button type="primary" style={PRIMARY_BTN} icon={<SendOutlined />} disabled={submitting} onClick={() => runBatchIssue()}>
            Phát hành nhanh (50 nháp)
          </Button>
        )}
        {(selectedSyncableIds.length > 0 || !draftsOnly) && (
          <Button icon={<SyncOutlined />} disabled={submitting} onClick={() => void runBatchSync()}>
            {selectedSyncableIds.length > 0 ? `Cập nhật CQT đã chọn (${selectedSyncableIds.length})` : 'Đồng bộ HĐĐT và cập nhật CQT'}
          </Button>
        )}
        <ExportMenuButton
          label="Xuất"
          fileName={draftsOnly ? 'Hoa_don_dien_tu_cho_phat_hanh' : 'Danh_sach_hoa_don_dien_tu'}
          title={draftsOnly ? 'Hóa đơn điện tử chờ phát hành' : 'Danh sách Hóa đơn điện tử'}
          disabled={rows.length === 0}
          getMatrix={() => ({
            headers: ['Mã tham chiếu', 'Ký hiệu', 'Số HĐ', 'Ngày phát hành', 'Người mua', 'MST', 'Email', 'Tiền hàng', 'Thuế GTGT', 'Tổng tiền', 'Mã CQT', 'Trạng thái'],
            rows: rows.map((r: any) => [
              r.referenceCode || '',
              r.invoiceSeries || '',
              r.invoiceNumber || '',
              r.issuedDate || '',
              r.buyerName || '',
              r.buyerTaxCode || '',
              r.buyerEmail || '',
              Number(r.subtotalAmount || 0),
              Number(r.vatAmount || 0),
              Number(r.totalAmount || 0),
              r.cqtCode || '',
              r.status || '',
            ]),
          })}
        />
      </div>
      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          loading={loading}
          pagination={false}
          dataSource={rows}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys),
          }}
          locale={{ emptyText: draftsOnly ? 'Chưa có hóa đơn nháp đồng bộ API.' : 'Chưa có hóa đơn điện tử đồng bộ qua API.' }}
          columns={[
            {
              title: 'Mã tham chiếu',
              dataIndex: 'referenceCode',
              key: 'referenceCode',
              width: 185,
              render: (code: string, r: TaxHubEInvoice) => (
                <div>
                  <div style={{ color: 'var(--text-primary, #0F172A)' }}>{code}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{r.appCode || 'API'}</div>
                </div>
              ),
            },
            {
              title: 'Nguồn thu',
              key: 'shopSource',
              width: 170,
              render: (_: unknown, r: TaxHubEInvoice) => (
                r.hasShopSource && (r.shopCode || r.shopName) ? (
                  <Tag color={r.shopActive === false ? 'error' : 'cyan'}>
                    {`${formatShopSourceLabel(r.shopCode, r.shopName)}${r.shopActive === false ? ' (Ngừng)' : ''}`}
                  </Tag>
                ) : (
                  <Tag color="error">Chưa có Nguồn thu</Tag>
                )
              ),
            },
            {
              title: 'Người mua',
              key: 'buyer',
              render: (_: unknown, r: TaxHubEInvoice) => {
                const buyerName = r.buyer?.name || 'Bán cho người tiêu dùng';
                const folded = buyerName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
                const isIntermediary = Boolean((r as any).hasIntermediaryBuyer) || /\b(?:vi\s+)?momo\b|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|\bshopeepay\b|\bzalopay\b|cong\s+ty\s+(?:co\s+phan\s+)?zion\b|\bvnpay\b|\bpayoo\b|\bthesieure\b|\bgachthe1s\b/i.test(folded);
                const isNonDefault = !isIntermediary && Boolean(buyerName.trim()) && folded !== 'ban cho nguoi tieu dung' && !r.buyer?.taxCode;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ color: isIntermediary ? '#B91C1C' : 'var(--text-primary, #0F172A)' }}>{buyerName}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                      MST: {r.buyer?.taxCode || 'Không có'}
                      {r.buyer?.internalUsername ? ` - Đối soát: ${r.buyer.internalUsername}` : ''}
                    </div>
                    {isIntermediary && <div><Tag color="error">Cảnh báo đỏ - Trung gian thanh toán</Tag></div>}
                    {isNonDefault && <div><Tag color="warning">Người mua khác mặc định</Tag></div>}
                  </div>
                );
              },
            },
            {
              title: 'Hàng hóa và GTGT',
              key: 'items',
              width: 220,
              render: (_: unknown, r: TaxHubEInvoice) => {
                const first: any = Array.isArray(r.items) && r.items.length > 0 ? r.items[0] : {};
                const itemName = String(r.primaryItemName || first.item_name || first.name || 'Chưa có tên hàng hóa').trim();
                const isGeneric = ['dịch vụ công nghệ thông tin', 'hàng hóa, dịch vụ', 'dịch vụ số', 'nạp số dư dịch vụ trả trước', 'wallet_topup', ''].includes(itemName.toLowerCase());
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{itemName}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>VAT {Number(first.tax_rate ?? r.vatRate ?? 0)}%</div>
                    {isGeneric && <Tag color="warning">Tên mặc định - cần kiểm tra</Tag>}
                  </div>
                );
              },
            },
            { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'totalAmount', width: 130, render: money },
            {
              title: 'Số HĐ và mã CQT',
              key: 'invoiceNumber',
              width: 175,
              render: (_: unknown, r: TaxHubEInvoice) => (
                <div>
                  <div>{r.invoiceNumber || 'Chưa cấp số'}</div>
                  <div style={{ fontSize: 12, color: r.cqtCode ? '#16A34A' : '#64748B' }}>
                    {r.cqtCode ? `CQT: ${r.cqtCode}` : 'Chưa có mã CQT'}
                  </div>
                </div>
              ),
            },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              width: 215,
              render: (_: string, r: TaxHubEInvoice) => {
                const tag = getSyncedEInvoiceStatusMeta(r);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <Tag color={tag.color}>{tag.label}</Tag>
                    {r.issuedWithoutCash && (
                      <Tag color="error">Đã xuất - Chưa có thu chi</Tag>
                    )}
                    {!r.issuedWithoutCash && r.cashSyncStatus === 'synced' && (
                      <Tag color="success">Thu chi: {r.links?.cashTransactionCode || 'Đã ghi'}</Tag>
                    )}
                    {r.status === 'failed' && r.lastError && (
                      <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>{r.lastError}</div>
                    )}
                  </div>
                );
              },
            },
            {
              title: 'Thao tác',
              key: 'act',
              width: 300,
              render: (_: unknown, r: TaxHubEInvoice) => (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                  {r.issuedWithoutCash && r.links?.bankTxId && (
                    <Button
                      disabled={submitting}
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          const { data: postRes } = await taxHubApi.postBankTransactionsToCash({ ids: [r.links!.bankTxId!] });
                          message.success(postRes.postedCount > 0 ? 'Đã ghi phiếu Thu chi từ sao kê ngân hàng.' : 'Phiếu Thu chi đã tồn tại và được liên kết.');
                          await refreshAll();
                        } catch (err: any) {
                          message.error(err?.response?.data?.message || 'Không ghi được phiếu Thu chi.');
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                    >
                      Ghi thu chi
                    </Button>
                  )}
                  {['draft', 'failed'].includes(r.status) && (
                    <>
                      <Button icon={<EditOutlined />} disabled={submitting} onClick={() => openEditSyncedDraft(r)}>
                        Sửa
                      </Button>
                      <Button
                        type="primary"
                        style={!r.hasShopSource || r.shopActive === false || !r.readyToIssue ? undefined : PRIMARY_BTN}
                        icon={<SendOutlined />}
                        disabled={submitting || !r.hasShopSource || r.shopActive === false || !r.readyToIssue}
                        title={!r.hasShopSource || r.shopActive === false ? 'Bắt buộc chọn Nguồn thu đang hoạt động trước khi phát hành.' : (!r.readyToIssue ? 'Cần có Chứng từ bán hàng hoặc Sao kê -> Phiếu Thu hoàn thành trước khi phát hành.' : 'Phát hành hóa đơn')}
                        onClick={() => void runAction(r, 'issue')}
                      >
                        Phát hành
                      </Button>
                    </>
                  )}
                  {r.status === 'voided_draft' && (
                    <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Không xuất HĐ</span>
                  )}
                  {['queued', 'processing', 'issued'].includes(r.status) && (
                    <Button icon={<SyncOutlined />} disabled={submitting} onClick={() => void runAction(r, 'sync')}>
                      Cập nhật CQT
                    </Button>
                  )}
                  {r.status === 'issued' && (
                    <>
                      <Button
                        disabled={submitting}
                        onClick={() => {
                          const first: any = Array.isArray(r.items) && r.items.length > 0 ? r.items[0] : {};
                          setReason('');
                          setReasonItemName(String(first.item_name || first.name || ''));
                          setReasonUnit(String(first.unit || ''));
                          setReasonVatRate(String(first.tax_rate ?? r.vatRate ?? ''));
                          setReasonModal({ id: r.id, referenceCode: r.referenceCode, action: 'adjust', currentItemName: first.item_name || first.name, currentUnit: first.unit, currentVatRate: r.vatRate });
                        }}
                      >
                        Điều chỉnh
                      </Button>
                      <Button
                        disabled={submitting}
                        onClick={() => {
                          const first: any = Array.isArray(r.items) && r.items.length > 0 ? r.items[0] : {};
                          setReason('');
                          setReasonItemName(String(first.item_name || first.name || ''));
                          setReasonUnit(String(first.unit || ''));
                          setReasonVatRate(String(first.tax_rate ?? r.vatRate ?? ''));
                          setReasonModal({ id: r.id, referenceCode: r.referenceCode, action: 'replace', currentItemName: first.item_name || first.name, currentUnit: first.unit, currentVatRate: r.vatRate });
                        }}
                      >
                        Thay thế
                      </Button>
                    </>
                  )}
                  {r.pdfUrl && <Button onClick={() => void openStoredEInvoiceFile(r.id, 'pdf')}>PDF</Button>}
                  {r.xmlUrl && <Button onClick={() => void openStoredEInvoiceFile(r.id, 'xml')}>XML</Button>}
                </div>
              ),
            },
          ]}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
        <span>Hiển thị {rows.length} / {pagination.total} hóa đơn (Trang {pagination.page} / {pagination.totalPages})</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Select
            className="ant-pagination-size-changer"
            value={pageSize >= 100000 ? 100000 : pageSize}
            style={{ width: 154 }}
            onChange={(val: number) => { setPageSize(val); setPage(1); }}
            options={[
              ...[10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((size) => ({ value: size, label: `${size} / trang` })),
              { value: 100000, label: 'Tất cả' },
            ]}
          />
          <Button disabled={loading || pagination.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Trang trước</Button>
          <Button disabled={loading || pagination.page >= pagination.totalPages} onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}>Trang sau</Button>
        </div>
      </div>
      <Modal
        title={editingDraft ? `Sửa bản nháp ${editingDraft.referenceCode}` : 'Sửa bản nháp hóa đơn'}
        open={Boolean(editingDraft)}
        onCancel={() => !submitting && setEditingDraft(null)}
        footer={null}
        width={760}
      >
        <Form form={editDraftForm} layout="vertical" onFinish={submitEditSyncedDraft} style={{ marginTop: 14 }}>
          <Form.Item name="shopId" label="Nguồn thu" rules={[{ required: true, message: 'Vui lòng chọn Nguồn thu cho hóa đơn' }]} style={{ marginBottom: 14 }}>
            <ShopSourceSelect
              allowClear
              placeholder="Chọn nguồn thu"
              onChange={(_sid, shop) => {
                if (shop) {
                  editDraftForm.setFieldsValue({
                    ...(shop.defaultItemName ? { itemName: shop.defaultItemName } : {}),
                    ...(shop.defaultItemCode ? { itemCode: shop.defaultItemCode } : {}),
                    ...(shop.defaultUnit ? { unit: shop.defaultUnit } : {}),
                    ...(shop.defaultVatRate !== undefined && shop.defaultVatRate !== null ? { vatRate: String(shop.defaultVatRate) } : {}),
                  });
                }
              }}
            />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 14 }}>
            <Form.Item name="buyerType" label="Đối tượng mua" style={{ marginBottom: 0 }}>
              <Select options={[{ value: 'individual', label: 'Cá nhân / Người tiêu dùng' }, { value: 'organization', label: 'Doanh nghiệp / Tổ chức' }]} />
            </Form.Item>
            <Form.Item name="buyerName" label="Tên người mua / đơn vị" rules={[{ required: true, message: 'Nhập tên người mua' }]} style={{ marginBottom: 0 }}>
              <Input placeholder="Bán cho người tiêu dùng" />
            </Form.Item>
            <Form.Item name="buyerTaxCode" label="Mã số thuế" style={{ marginBottom: 0 }}>
              <Input placeholder="Mã số thuế nếu có" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14, marginTop: 14 }}>
            <Form.Item name="buyerAddress" label="Địa chỉ" style={{ marginBottom: 0 }}>
              <Input placeholder="Địa chỉ xuất hóa đơn" />
            </Form.Item>
            <Form.Item name="buyerEmail" label="Email nhận hóa đơn" style={{ marginBottom: 0 }}>
              <Input placeholder="Email nhận hóa đơn" />
            </Form.Item>
            <Form.Item name="buyerPhone" label="Số điện thoại" style={{ marginBottom: 0 }}>
              <Input placeholder="Số điện thoại" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 14, marginTop: 14 }}>
            <Form.Item name="itemName" label="Tên hàng hóa, dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa, dịch vụ' }]} style={{ marginBottom: 0 }}>
              <Input placeholder="Nhập tên sản phẩm hoặc dịch vụ thực tế" />
            </Form.Item>
            <Form.Item name="itemCode" label="Mã hàng" style={{ marginBottom: 0 }}>
              <Input placeholder="DV01" />
            </Form.Item>
            <Form.Item name="unit" label="Đơn vị tính" rules={[{ required: true, message: 'Nhập đơn vị tính' }]} style={{ marginBottom: 0 }}>
              <Input placeholder="Lần" />
            </Form.Item>
            <Form.Item name="vatRate" label="Thuế suất GTGT" style={{ marginBottom: 0 }}>
              <Select
                options={[
                  { value: '8', label: '8%' },
                  { value: '10', label: '10%' },
                  { value: '5', label: '5%' },
                  { value: '0', label: '0%' },
                  { value: '-2', label: 'Không chịu thuế' },
                  { value: '-1', label: 'Không kê khai' },
                ]}
              />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 14 }}>
            <Form.Item name="templateCode" label="Mẫu số hóa đơn" style={{ marginBottom: 0 }}>
              <Input placeholder="1" />
            </Form.Item>
            <Form.Item name="invoiceSeries" label="Ký hiệu hóa đơn" style={{ marginBottom: 0 }}>
              <Input placeholder="C26TKN" />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button disabled={submitting} onClick={() => setEditingDraft(null)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN} loading={submitting}>Lưu thay đổi</Button>
          </div>
        </Form>
      </Modal>
      <Modal
        title={reasonModal?.action === 'replace' ? `Thay thế hóa đơn ${reasonModal.referenceCode}` : `Điều chỉnh hóa đơn ${reasonModal?.referenceCode || ''}`}
        open={Boolean(reasonModal)}
        onCancel={() => !submitting && setReasonModal(null)}
        footer={null}
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            {reasonModal?.action === 'replace'
              ? 'Yêu cầu thay thế sẽ được gửi tới nhà cung cấp hóa đơn điện tử để lập hóa đơn thay thế theo quy định.'
              : 'Yêu cầu điều chỉnh sẽ được gửi tới nhà cung cấp hóa đơn điện tử để lập hóa đơn điều chỉnh theo quy định.'}
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do</div>
            <Input
              value={reason}
              onChange={(e: any) => setReason(e.target.value)}
              placeholder={reasonModal?.action === 'replace' ? 'Nhập lý do thay thế hóa đơn' : 'Nhập lý do điều chỉnh hóa đơn'}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Tên hàng hóa, dịch vụ mới</div>
            <Input
              value={reasonItemName}
              onChange={(e: any) => setReasonItemName(e.target.value)}
              placeholder="Giữ nguyên hoặc nhập tên hàng hóa, dịch vụ mới"
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính</div>
              <Input
                value={reasonUnit}
                onChange={(e: any) => setReasonUnit(e.target.value)}
                placeholder="Gói, Lần..."
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế suất GTGT</div>
              <Select
                value={reasonVatRate || undefined}
                placeholder="Giữ theo hóa đơn gốc"
                style={{ width: '100%' }}
                onChange={(val: string) => setReasonVatRate(val || '')}
                options={[
                  { value: '8', label: '8%' },
                  { value: '10', label: '10%' },
                  { value: '5', label: '5%' },
                  { value: '0', label: '0%' },
                  { value: '-2', label: 'Không chịu thuế' },
                  { value: '-1', label: 'Không kê khai' },
                ]}
              />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={submitting} onClick={() => setReasonModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} loading={submitting} onClick={() => void submitReason()}>Gửi nhà cung cấp</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export interface InternalDraftLookupItem {
  key: string;
  invoiceNumber: string;
  buyerName: string;
  buyerTaxCode: string;
  finalAmount: number;
  issueDate: string;
  status: string;
  externalStatus?: string;
}

export const SyncedEInvoiceLookup: React.FC<{ internalDrafts?: InternalDraftLookupItem[] }> = ({ internalDrafts = [] }) => {
  const [query, setQuery] = useState('');
  const [syncedResult, setSyncedResult] = useState<TaxHubEInvoice | null>(null);
  const [internalResult, setInternalResult] = useState<InternalDraftLookupItem | null>(null);
  const [loading, setLoading] = useState(false);

  const search = async () => {
    const clean = query.trim();
    if (!clean) return;
    setLoading(true);
    setSyncedResult(null);
    setInternalResult(null);
    try {
      const { data } = await api.get('/tax-hub/einvoices/unified', {
        params: { search: clean, page: 1, pageSize: 20 },
      });
      const list = Array.isArray(data?.data) ? data.data : [];
      const exactMatch = list.find((item: any) =>
        [item.referenceCode, item.externalId, item.invoiceNumber, item.cqtCode, item.internalKey]
          .some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || list[0] || null;
      if (exactMatch && exactMatch.source === 'synced') {
        setSyncedResult(exactMatch);
        return;
      }
      if (exactMatch && exactMatch.source === 'internal' && exactMatch.internal) {
        setInternalResult(exactMatch.internal);
        return;
      }
      const foundInternal = internalDrafts.find((item) =>
        [item.invoiceNumber, item.key].some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || null;
      if (foundInternal) {
        setInternalResult(foundInternal);
        return;
      }
      message.info('Không tìm thấy hóa đơn khớp mã.');
    } catch {
      const foundInternal = internalDrafts.find((item) =>
        [item.invoiceNumber, item.key].some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || null;
      if (foundInternal) {
        setInternalResult(foundInternal);
      } else {
        message.error('Tra cứu thất bại.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <Input value={query} onChange={(e: any) => setQuery(e.target.value)} placeholder="Mã giao dịch, mã tham chiếu, số hóa đơn hoặc mã CQT" onPressEnter={() => void search()} />
        <Button type="primary" icon={<SearchOutlined />} style={PRIMARY_BTN} disabled={loading} onClick={() => void search()}>Tra cứu</Button>
      </div>
      {syncedResult && (
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>Nguồn: Hóa đơn đồng bộ API ({syncedResult.appCode || 'Tax Hub'})</span>
            <Tag color={getSyncedEInvoiceStatusMeta(syncedResult).color}>{getSyncedEInvoiceStatusMeta(syncedResult).label}</Tag>
          </div>
          <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>{getSyncedEInvoiceStatusMeta(syncedResult).legalNote}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <span>Mã tham chiếu: {syncedResult.referenceCode}</span>
            <span>Môi trường: Production</span>
            <span>Người mua: {syncedResult.buyer?.name || 'Bán cho người tiêu dùng'}</span>
            <span>MST người mua: {syncedResult.buyer?.taxCode || 'Không có'}</span>
            <span>Tổng tiền: {money(syncedResult.totalAmount)}</span>
            <span>Ngày lập: {syncedResult.issuedDate || 'Chưa cấp'}</span>
            <span>Số HĐ: {syncedResult.invoiceNumber || 'Chưa cấp'}</span>
            <span>Mã CQT: {syncedResult.cqtCode || 'Chưa cấp'}</span>
          </div>
          {(syncedResult.pdfUrl || syncedResult.xmlUrl) && (
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {syncedResult.pdfUrl && <Button onClick={() => void openStoredEInvoiceFile(syncedResult.id, 'pdf')}>Tải PDF</Button>}
              {syncedResult.xmlUrl && <Button onClick={() => void openStoredEInvoiceFile(syncedResult.id, 'xml')}>Tải XML</Button>}
            </div>
          )}
        </div>
      )}
      {internalResult && (
        <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
          <Alert
            type="warning"
            showIcon
            message="Bản nháp nội bộ (chưa ký số / chưa gửi CQT)"
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <span>Mã bản nháp: {internalResult.invoiceNumber}</span>
            <span>Trạng thái nội bộ: {internalResult.externalStatus === 'CQT đã cấp mã' ? 'CQT đã xác nhận' : 'Nháp nội bộ'}</span>
            <span>Người mua: {internalResult.buyerName}</span>
            <span>MST người mua: {internalResult.buyerTaxCode || 'Chưa khai báo'}</span>
            <span>Tổng tiền tạm tính: {money(internalResult.finalAmount)}</span>
            <span>Ngày lập nháp: {internalResult.issueDate}</span>
          </div>
        </div>
      )}
    </div>
  );
};
