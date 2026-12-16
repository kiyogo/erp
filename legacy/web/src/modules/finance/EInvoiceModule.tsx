import { dataService } from '../../services/dataService';
import React, { useEffect, useState } from 'react';
import {
  useLocation, useNavigate } from 'react-router-dom';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  FileDoneOutlined,
  SafetyCertificateOutlined,
  EyeOutlined,
  EditOutlined,
  SendOutlined,
  FilePdfOutlined,
  DeleteOutlined,
  CopyOutlined,
  SyncOutlined,
  RightOutlined,
  CloseOutlined,
  CheckCircleOutlined,
  UploadOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import { AutoBrandBadge } from '../../components/BrandLogo';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { AlertQuickResolveModal } from '../../components/AlertQuickResolveModal';
import { DocumentLinkInspectorModal } from '../../components/DocumentLinkInspectorModal';
import { useDomainEventInvalidation } from '../../services/domainEvents';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Card, Tag, Alert, DatePicker, Segmented, Checkbox } from '../../custom-ui';
import api from '../../api/axios';
import { ContactSelect } from '../crm/ContactSelect';
import { ShopSourceSelect } from './FinanceMasterSelects';
import { collectionsApi, crmContactsApi, shopSourcesApi, taxHubApi, type CrmContact, type ShopSourceRecord, type TaxHubEInvoice, type TaxHubEInvoiceBankCandidate, type TaxHubEInvoiceSyncSchedule, type TaxHubEInvoiceItemSuggestion, type TaxHubPreIssueCheckResponse } from '../../api/endpoints';
import { parseSePayExportFile, type ParsedSePayImportSummary } from './eInvoiceSepayImport';
import { useAuth } from '../../context/AuthContext';
import { downloadFile, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { formatStandardCode } from '../../utils/systemCode';
import { filterEInvoiceReport } from './eInvoiceReportRules';
import { allowedVatRates, vatRateOptions } from './vatRateRules';
import archivedProviderCatalog from '../../data/einvoiceProviderCatalog.json';
import publishedProviderCatalog from '../../data/einvoiceProvidersPublished.json';
import providerIntegrationCatalog from '../../data/einvoiceProviderIntegrationCatalog.json';
import {
  SePayEInvoiceConfigPanel,
  SyncedEInvoiceLookup,
  SyncedEInvoiceQueue,
  getSyncedEInvoiceStatusMeta,
} from './SePayEInvoicePanel';

const providerCatalog = [...archivedProviderCatalog, ...publishedProviderCatalog];

const PROVIDER_LIST_SOURCE = 'https://aba.angiang.vn/tin-noi-bat/danh-sach-to-chuc-cung-cap-giai-phap-hoa-don-dien-tu-dap-ung-day-du-cac-tieu-chi-quy-dinh-tai-kh-220697';
const PROVIDER_NOTICE_759 = 'https://cdn.thuvienphapluat.vn/uploads/mst/images/MyDuyen/Thang-8/260825/TB-759-TB-CT.pdf';

interface EInvoice {
  key: string;
  invoiceNumber: string;
  templateCode: string;
  symbol: string;
  templateKey?: string;
  templateType?: string;
  providerTaxId?: string;
  providerName?: string;
  buyerName: string;
  buyerType?: 'organization' | 'person' | 'other';
  buyerEntityName?: string;
  buyerCustomerKey?: string;
  buyerTaxCode: string;
  buyerAddress?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  paymentMethod?: string;
  note?: string;
  sellerName?: string;
  sellerTaxCode?: string;
  sellerAddress?: string;
  finalAmountInWords?: string;
  vatBreakdown?: Array<{ rate: number; base: number; vat: number }>;
  contentIssues?: string[];
  issueDate: string;
  totalAmount: number;
  vatRate?: number | string | null;
  vatAmount: number;
  finalAmount: number;
  status: 'Đã phát hành & Ký số' | 'Hóa đơn nháp' | 'Đã hủy';
  externalStatus?: string;
  items?: EInvoiceItem[];
}

interface EInvoiceTemplate {
  key: string;
  templateName: string;
  templateType: string;
  templateCode: string;
  symbol: string;
  version: string;
  providerTaxId: string;
  providerName: string;
  providerWebsite?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  internalNote?: string;
  status: string;
  externalStatus: string;
}

interface EInvoiceItem {
  key: string;
  productKey?: string;
  sku?: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  amount: number;
  vatRate: number;
  vatAmount: number;
  finalAmount: number;
}

interface EInvoiceProduct {
  key: string;
  sku: string;
  name: string;
  unit: string;
  status: string;
}

interface EInvoiceLineDraft {
  key: string;
  productKey: string;
  sku: string;
  name: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  vatRate: string;
}

const blankInvoiceLine = (): EInvoiceLineDraft => ({
  key: crypto.randomUUID(), productKey: '', sku: '', name: '', unit: '', quantity: '1', unitPrice: '', discountAmount: '0', vatRate: '',
});

const PAYMENT_METHOD_OPTIONS = ['Tiền mặt', 'Chuyển khoản', 'Tiền mặt hoặc chuyển khoản'].map(value => ({ value, label: value }));

const DEFAULT_CONSUMER_BUYER_NAME = 'Bán cho người tiêu dùng';

const INTERMEDIARY_BUYER_PATTERNS: Array<{ re: RegExp; provider: string }> = [
  { re: /\b(?:vi\s+)?momo\b|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|m_service|mservice/i, provider: 'Ví MoMo' },
  { re: /\bshopeepay\b|\bairpay\b/i, provider: 'ShopeePay' },
  { re: /\bzalopay\b|cong\s+ty\s+(?:co\s+phan\s+)?zion\b/i, provider: 'ZaloPay (Zion)' },
  { re: /\bvnpay\b|giai\s+phap\s+thanh\s+toan\s+viet\s+nam/i, provider: 'VNPay' },
  { re: /vnpt[\s-]*media|vnpt\s+pay|vnpt\s+money/i, provider: 'VNPT Money' },
  { re: /viettel\s*(?:pay|money)/i, provider: 'Viettel Money' },
  { re: /\bpayoo\b|vietunion|\bbaokim\b|\bnganluong\b|\bonepay\b|\b9pay\b|\bappotapay\b|\balepay\b|\bfoxpay\b|\bpay2s\b|\bsepay\b|\bnapas\b/i, provider: 'Cổng thanh toán trung gian' },
  { re: /\bthesieure\b|\bgachthe1s\b|\bdoithe\b|\bnapthe\b/i, provider: 'Đơn vị gạch thẻ trung gian' },
];

const foldBuyerName = (raw: string) =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const detectIntermediaryBuyerClient = (raw: string): string | null => {
  const folded = foldBuyerName(raw);
  if (!folded) return null;
  for (const p of INTERMEDIARY_BUYER_PATTERNS) {
    if (p.re.test(folded)) return p.provider;
  }
  return null;
};

const isNonDefaultBuyerClient = (raw: string): boolean => {
  const folded = foldBuyerName(raw);
  if (!folded || /\{\{\s*[a-z0-9_]+\s*\}\}/i.test(raw)) return false;
  return folded !== foldBuyerName(DEFAULT_CONSUMER_BUYER_NAME) && folded !== 'khach le khong lay hoa don';
};

const vietnamToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

function EInvoiceItemsEditor({
  lines, products, issueDate, onChange, onAdd, onRemove,
}: {
  lines: EInvoiceLineDraft[];
  issueDate: string;
  products: EInvoiceProduct[];
  onChange: (key: string, patch: Partial<EInvoiceLineDraft>) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span>Hàng hóa, dịch vụ</span>
        <Button icon={<PlusOutlined />} onClick={onAdd}>Thêm dòng</Button>
      </div>
      {lines.map((line, index) => {
        const quantity = Number(line.quantity) || 0;
        const unitPrice = Number(line.unitPrice) || 0;
        const discountAmount = Number(line.discountAmount) || 0;
        const vatRate = Number(line.vatRate) || 0;
        const amount = Math.max(0, Math.round(quantity * unitPrice) - discountAmount);
        const vatAmount = Math.round(amount * vatRate / 100);
        const selectedProduct = products.find(product => product.key === line.productKey);
        return (
          <div key={line.key} style={{ display: 'grid', gap: 8, paddingBottom: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 32px', gap: 6, alignItems: 'center' }}>
              <Select
                value={line.productKey || undefined}
                placeholder="Chọn hàng hóa trong danh mục hoặc nhập dịch vụ"
                options={products.map(product => ({ value: product.key, label: `${product.sku} - ${product.name}` }))}
                onChange={value => {
                  const product = products.find(item => item.key === value);
                  onChange(line.key, product
                    ? { productKey: product.key, sku: product.sku, name: product.name, unit: product.unit }
                    : { productKey: '', sku: '', name: '', unit: '' });
                }}
                allowClear
              />
              <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} title={`Xóa dòng ${index + 1}`} disabled={lines.length === 1} onClick={() => onRemove(line.key)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 2fr) repeat(5, minmax(90px, 1fr))', gap: 6 }}>
              <Input value={line.name} placeholder="Tên hàng hóa hoặc dịch vụ" disabled={Boolean(selectedProduct)} onChange={event => onChange(line.key, { name: event.target.value })} />
              <Input value={line.unit} placeholder="Đơn vị tính" disabled={Boolean(selectedProduct)} onChange={event => onChange(line.key, { unit: event.target.value })} />
              <Input type="number" min={0.001} step="0.001" value={line.quantity} placeholder="Số lượng" onChange={event => onChange(line.key, { quantity: event.target.value })} />
              <Input type="number" min={0} step={1} value={line.unitPrice} placeholder="Đơn giá" onChange={event => onChange(line.key, { unitPrice: event.target.value })} />
              <Input type="number" min={0} step={1} value={line.discountAmount} placeholder="Chiết khấu" onChange={event => onChange(line.key, { discountAmount: event.target.value })} />
              <Select value={line.vatRate === '' ? undefined : Number(line.vatRate)} placeholder="Thuế suất" options={vatRateOptions(issueDate)} onChange={value => onChange(line.key, { vatRate: String(value) })} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', color: 'var(--text-muted, #64748B)', fontSize: 12 }}>
              Tiền hàng {(Number(amount) || 0).toLocaleString('vi-VN')} ₫ - thuế tạm tính {(Number(vatAmount) || 0).toLocaleString('vi-VN')} ₫ - tổng { (Number((amount + vatAmount)) || 0).toLocaleString('vi-VN') } ₫
            </div>
          </div>
        );
      })}
    </div>
  );
}

const INITIAL_INVOICES: EInvoice[] = [];

export const EInvoiceModule: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname.replace(/^\/admin/, '');

  const isCreate = currentPath === '/finance/e-invoice/create';
  const isTemplates = currentPath === '/finance/e-invoice/templates';
  const isLookup = currentPath === '/finance/e-invoice/lookup';
  const isReports = currentPath === '/finance/e-invoice/reports';
  const isProviders = currentPath === '/finance/e-invoice/providers' || currentPath === '/finance/e-invoice/settings';
  const isList = !isCreate && !isTemplates && !isLookup && !isReports && !isProviders;

  const [data, setData] = useState<EInvoice[]>(INITIAL_INVOICES);
  const [unifiedInvoices, setUnifiedInvoices] = useState<any[]>([]);
  const [unifiedLoading, setUnifiedLoading] = useState(false);
  const [unifiedPage, setUnifiedPage] = useState(1);
  const [unifiedPageSize, setUnifiedPageSize] = useState(20);
  const [unifiedPagination, setUnifiedPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 1 });
  const [unifiedTotals, setUnifiedTotals] = useState({
    totalCount: 0,
    syncedCount: 0,
    internalCount: 0,
    deduplicatedCount: 0,
    confirmedCqtCount: 0,
    confirmedCqtValue: 0,
    issuedPendingCqtCount: 0,
    internalDraftCount: 0,
    apiPendingDraftCount: 0,
    apiVoidedDraftCount: 0,
    processingCount: 0,
    failedCount: 0,
    adjustedReplacedCount: 0,
    cancelledCount: 0,
    issuedWithoutCashCount: 0,
    issuedWithoutCashValue: 0,
  });
  const [legalStatusFilter, setLegalStatusFilter] = useState<string>(() => {
    const qStatus = new URLSearchParams(location.search).get('status');
    return currentPath === '/finance/e-invoice/drafts' ? 'draft' : (qStatus || 'all');
  });
  const [appFilter, setAppFilter] = useState<string>('all');
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [shopSources, setShopSources] = useState<ShopSourceRecord[]>([]);
  const [availableAppCodes, setAvailableAppCodes] = useState<string[]>([]);
  const [editingSyncedShopId, setEditingSyncedShopId] = useState<string>('');
  const [bankSelectedShopId, setBankSelectedShopId] = useState<string>('');
  const [selectedUnifiedKeys, setSelectedUnifiedKeys] = useState<Array<string | number>>([]);
  const [sepayCfg, setSepayCfg] = useState<any>({});
  const [listSourceFilter, setListSourceFilter] = useState<'all' | 'synced' | 'internal'>('all');
  const [syncedReasonModal, setSyncedReasonModal] = useState<{ id: string; referenceCode: string; action: 'adjust' | 'replace' } | null>(null);
  const [syncedReason, setSyncedReason] = useState('');
  const [syncedReasonItemName, setSyncedReasonItemName] = useState('');
  const [syncedReasonUnit, setSyncedReasonUnit] = useState('');
  const [syncedReasonVatRate, setSyncedReasonVatRate] = useState('');
  const [syncedReasonResetBuyer, setSyncedReasonResetBuyer] = useState(true);
  const [editingSyncedDraft, setEditingSyncedDraft] = useState<TaxHubEInvoice | null>(null);
  const [watchedSyncedBuyer, setWatchedSyncedBuyer] = useState('');
  const [watchedBankBuyer, setWatchedBankBuyer] = useState(DEFAULT_CONSUMER_BUYER_NAME);
  const [inspectingLinkTarget, setInspectingLinkTarget] = useState<{ entityType: string; entityId: string; title: string } | null>(null);
  const [quickAlertCode, setQuickAlertCode] = useState<string | null>(null);
  const [syncedDraftForm] = Form.useForm();
  const [syncedBusy, setSyncedBusy] = useState(false);
  const [warningSummary, setWarningSummary] = useState<{
    draftGenericItemCount: number;
    issuedGenericItemCount: number;
    intermediaryBuyerDraftCount?: number;
    intermediaryBuyerIssuedCount?: number;
    nonDefaultBuyerCount?: number;
    sepayDefaultIsGeneric: boolean;
    sepayDefaultItemName: string;
    revenueSourcesCount?: number;
    revenueSourcesMissingItemCount?: number;
    dominantSpecificItem: TaxHubEInvoiceItemSuggestion | null;
    suggestions: TaxHubEInvoiceItemSuggestion[];
  }>({
    draftGenericItemCount: 0,
    issuedGenericItemCount: 0,
    intermediaryBuyerDraftCount: 0,
    intermediaryBuyerIssuedCount: 0,
    nonDefaultBuyerCount: 0,
    sepayDefaultIsGeneric: false,
    sepayDefaultItemName: '',
    dominantSpecificItem: null,
    suggestions: [],
  });
  const [preIssueModalOpen, setPreIssueModalOpen] = useState(false);
  const [preIssueTarget, setPreIssueTarget] = useState<{ mode: 'single' | 'batch'; invoiceId?: string; ids?: string[]; appCode?: string; limit?: number; title: string } | null>(null);
  const [preIssueLoading, setPreIssueLoading] = useState(false);
  const [preIssueCheck, setPreIssueCheck] = useState<TaxHubPreIssueCheckResponse | null>(null);
  const [preIssueConfirmed, setPreIssueConfirmed] = useState(false);
  const [normalizeModalOpen, setNormalizeModalOpen] = useState(false);
  const [normalizeItemName, setNormalizeItemName] = useState('');
  const [normalizeItemCode, setNormalizeItemCode] = useState('');
  const [normalizeUnit, setNormalizeUnit] = useState('');
  const [normalizeVatRate, setNormalizeVatRate] = useState<string>('keep');
  const [normalizeOnlyGeneric, setNormalizeOnlyGeneric] = useState(true);
  const [batchReplaceModalOpen, setBatchReplaceModalOpen] = useState(false);
  const [batchReplaceTargetIds, setBatchReplaceTargetIds] = useState<string[]>([]);
  const [batchReplaceItemName, setBatchReplaceItemName] = useState('');
  const [batchReplaceItemCode, setBatchReplaceItemCode] = useState('');
  const [batchReplaceUnit, setBatchReplaceUnit] = useState('');
  const [batchReplaceVatRate, setBatchReplaceVatRate] = useState<string>('10');
  const [batchReplaceReason, setBatchReplaceReason] = useState('');
  const [batchReplaceResetBuyer, setBatchReplaceResetBuyer] = useState(true);
  const [liveJob, setLiveJob] = useState<{
    active: boolean;
    taskType: string;
    label: string;
    total: number;
    processed: number;
    succeeded: number;
    failed: number;
    skipped: number;
    pendingCqtCount: number;
    elapsedSec: number;
    ratePerSec: number;
    etaSec: number;
    lastError: string;
    startedAt: string;
    finishedAt: string;
  } | null>(null);
  const [jobDismissedAt, setJobDismissedAt] = useState<string>('');
  const prevJobActiveRef = React.useRef<boolean>(false);
  const [products, setProducts] = useState<EInvoiceProduct[]>([]);
  const [customers, setCustomers] = useState<CrmContact[]>([]);
  const [templates, setTemplates] = useState<EInvoiceTemplate[]>([]);
  const [providerTemplates, setProviderTemplates] = useState<Array<{
    key: string;
    providerAccountId: string;
    providerName: string;
    accountName: string;
    taxCode: string;
    templateCode: string;
    invoiceSeries: string;
    templateName: string;
    active: boolean;
  }>>([]);
  const [providerTemplatesLoading, setProviderTemplatesLoading] = useState(false);
  const [invoiceLines, setInvoiceLines] = useState<EInvoiceLineDraft[]>(() => [blankInvoiceLine()]);
  const [searchText, setSearchText] = useState('');

  const loadSyncedData = async (opts?: { page?: number; pageSize?: number; source?: string; legalStatus?: string; appCode?: string; shopId?: string; search?: string }) => {
    const targetPage = opts?.page ?? unifiedPage;
    const targetPageSize = opts?.pageSize ?? unifiedPageSize;
    const targetSource = opts?.source ?? listSourceFilter;
    const targetLegalStatus = opts?.legalStatus ?? legalStatusFilter;
    const targetAppCode = opts?.appCode ?? appFilter;
    const targetShopId = opts?.shopId ?? shopFilter;
    const targetSearch = opts?.search ?? searchText;
    setUnifiedLoading(true);
    try {
      const [invRes, cfgRes, shopsRes] = await Promise.all([
        api.get('/tax-hub/einvoices/unified', {
          params: {
            page: targetPage,
            pageSize: targetPageSize,
            source: targetSource !== 'all' ? targetSource : undefined,
            legalStatus: targetLegalStatus !== 'all' ? targetLegalStatus : undefined,
            appCode: targetAppCode && targetAppCode !== 'all' ? targetAppCode : undefined,
            shopId: targetShopId && targetShopId !== 'all' ? targetShopId : undefined,
            search: targetSearch.trim() || undefined,
          },
        }),
        taxHubApi.getSePayConfig().catch(() => ({ data: { config: {} } })),
        shopSourcesApi.list({ status: 'active' }).catch(() => ({ data: { shops: [] } })),
      ]);
      setUnifiedInvoices(Array.isArray(invRes.data?.data) ? invRes.data.data : []);
      setShopSources(Array.isArray(shopsRes?.data?.shops) ? shopsRes.data.shops : []);
      if (Array.isArray(invRes.data?.availableAppCodes)) {
        setAvailableAppCodes(invRes.data.availableAppCodes);
      }
      if (invRes.data?.pagination) setUnifiedPagination(invRes.data.pagination);
      if (invRes.data?.totals) setUnifiedTotals(invRes.data.totals);
      if (invRes.data?.warningSummary) setWarningSummary(invRes.data.warningSummary);
      setSepayCfg(cfgRes.data?.config || {});
    } catch (err: any) {
      setUnifiedInvoices([]);
      message.error(err?.response?.data?.message || 'Không tải được danh sách hóa đơn điện tử hợp nhất.');
    } finally {
      setUnifiedLoading(false);
    }
  };

  useEffect(() => {
    const list = dataService.getGenericData('finance_einvoices');
    setData(Array.isArray(list) ? list : []);
    const unsub = dataService.subscribe(() => {
      const updated = dataService.getGenericData('finance_einvoices');
      setData(Array.isArray(updated) ? updated : []);
      const templateRows = dataService.getGenericData('finance_einvoice_templates');
      setTemplates(Array.isArray(templateRows) ? templateRows as EInvoiceTemplate[] : []);
      const inventory = dataService.getGenericData('finance_inventory');
      setProducts(Array.isArray(inventory) ? inventory as EInvoiceProduct[] : []);
    });
    void dataService.refreshGenericData('finance_inventory').then(rows => setProducts(Array.isArray(rows) ? rows as EInvoiceProduct[] : []));
    void dataService.refreshGenericData('finance_einvoice_templates').then(rows => setTemplates(Array.isArray(rows) ? rows as EInvoiceTemplate[] : []));
    return unsub;
  }, []);

  useEffect(() => {
    if (currentPath === '/finance/e-invoice/drafts') {
      navigate('/admin/finance/e-invoice/list?status=draft', { replace: true });
      return;
    }
    if (isList) {
      const qStatus = new URLSearchParams(location.search).get('status');
      setLegalStatusFilter(qStatus || 'all');
      setUnifiedPage(1);
    }
  }, [currentPath, location.search, isList]);

  useEffect(() => {
    setSelectedUnifiedKeys([]);
    void loadSyncedData({ page: unifiedPage, pageSize: unifiedPageSize, source: listSourceFilter, legalStatus: legalStatusFilter, appCode: appFilter, shopId: shopFilter, search: searchText });
  }, [unifiedPage, unifiedPageSize, listSourceFilter, legalStatusFilter, appFilter, shopFilter]);

  useDomainEventInvalidation(['einvoices', 'cash', 'bank', 'ledger'], () => {
    void loadSyncedData();
  });

  useEffect(() => {
    if (!isList) return;
    let cancelled = false;
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const { data: prog } = await taxHubApi.getEInvoiceSyncProgress();
        if (cancelled || !prog) return;
        const wasActive = prevJobActiveRef.current;
        prevJobActiveRef.current = Boolean(prog.active);
        if (prog.active || prog.total > 0) {
          setLiveJob(prog);
        } else {
          setLiveJob(null);
        }
        if (prog.syncSchedule) {
          setSyncSchedule(prog.syncSchedule);
        }
        if (wasActive && !prog.active) {
          void loadSyncedData();
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isList]);

  useEffect(() => {
    if (!liveJob || liveJob.active || !liveJob.finishedAt || liveJob.finishedAt === jobDismissedAt) return;
    const hideTimer = window.setTimeout(() => {
      setJobDismissedAt(liveJob.finishedAt);
    }, 5000);
    return () => window.clearTimeout(hideTimer);
  }, [liveJob?.active, liveJob?.finishedAt, jobDismissedAt]);

  const loadProviderTemplates = async () => {
    setProviderTemplatesLoading(true);
    try {
      const { data: res } = await api.get('/tax-hub/einvoices/provider-templates');
      setProviderTemplates(Array.isArray(res?.templates) ? res.templates : []);
    } catch {
      setProviderTemplates([]);
    } finally {
      setProviderTemplatesLoading(false);
    }
  };

  useEffect(() => {
    if (isTemplates) {
      void loadProviderTemplates();
    }
  }, [isTemplates]);

  useEffect(() => {
    let active = true;
    void crmContactsApi.getAll('customer').then(response => {
      if (active) setCustomers(Array.isArray(response.data.data) ? response.data.data : []);
    }).catch(() => {
      if (active) setCustomers([]);
    });
    return () => { active = false; };
  }, []);

  const [reportPeriod, setReportPeriod] = useState('all');
  const [reportStatus, setReportStatus] = useState('all');
  const [reportExternalStatus, setReportExternalStatus] = useState('all');
  const [reportInvoiceType, setReportInvoiceType] = useState('all');
  const [reportBuyerSearch, setReportBuyerSearch] = useState('');
  const [providerSearchText, setProviderSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [quickCustomerTargetForm, setQuickCustomerTargetForm] = useState<any>(null);
  const [quickCustomerSaving, setQuickCustomerSaving] = useState(false);
  const [editingRecord, setEditingRecord] = useState<EInvoice | null>(null);
  const [previewRecord, setPreviewRecord] = useState<EInvoice | null>(null);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<EInvoiceTemplate | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<EInvoiceTemplate | null>(null);
  const [templateSaving, setTemplateSaving] = useState(false);
  const [form] = Form.useForm();
  const [createForm] = Form.useForm();
  const [quickCustomerForm] = Form.useForm();
  const [templateForm] = Form.useForm();
  const [bankIssueForm] = Form.useForm();
  const [syncingFromSePay, setSyncingFromSePay] = useState(false);
  const [syncingDraftsFromCash, setSyncingDraftsFromCash] = useState(false);
  const [syncSchedule, setSyncSchedule] = useState<TaxHubEInvoiceSyncSchedule | null>(null);
  const [sepayImportOpen, setSepayImportOpen] = useState(false);
  const [sepayImporting, setSepayImporting] = useState(false);
  const [sepayImportParsing, setSepayImportParsing] = useState(false);
  const [sepayImportFileName, setSepayImportFileName] = useState('');
  const [sepayImportPreview, setSepayImportPreview] = useState<ParsedSePayImportSummary | null>(null);
  const sepayFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [bankIssueModalOpen, setBankIssueModalOpen] = useState(false);
  const [bankIssueSubmitting, setBankIssueSubmitting] = useState(false);
  const [bankCandidatesLoading, setBankCandidatesLoading] = useState(false);
  const [bankAccountsForIssue, setBankAccountsForIssue] = useState<Array<{ id: string; bankName: string; accountNumber: string; displayName: string; provider: string }>>([]);
  const [selectedIssueBankId, setSelectedIssueBankId] = useState<string>('');
  const [bankCandidates, setBankCandidates] = useState<TaxHubEInvoiceBankCandidate[]>([]);
  const [bankCandidatesPage, setBankCandidatesPage] = useState(1);
  const [bankCandidatesPageSize, setBankCandidatesPageSize] = useState(20);
  const [bankCandidatesTotal, setBankCandidatesTotal] = useState(0);
  const [bankCandidatesTotalPages, setBankCandidatesTotalPages] = useState(1);
  const [bankCandidatesSearch, setBankCandidatesSearch] = useState('');
  const [selectedBankTxId, setSelectedBankTxId] = useState<string>('');
  const [selectedBankCandidateCache, setSelectedBankCandidateCache] = useState<TaxHubEInvoiceBankCandidate | null>(null);

  const updateInvoiceLine = (key: string, patch: Partial<EInvoiceLineDraft>) => {
    setInvoiceLines(current => current.map(line => line.key === key ? { ...line, ...patch } : line));
  };

  const applyBuyerContact = (targetForm: any, customerKey?: string, knownCustomer?: CrmContact) => {
    if (!customerKey) return;
    const customer = knownCustomer?.key === customerKey ? knownCustomer : customers.find(item => item.key === customerKey);
    if (!customer) return;
    const entityKind = customer.details?.entityKind === 'person' ? 'person' : 'organization';
    const invoiceEmail = (customer.details?.invoiceRecipientEmails || '').split(/[;,]/).map(value => value.trim()).find(Boolean) || customer.email || '';
    targetForm.setFieldsValue({
      buyerCustomerKey: customer.key,
      buyerType: entityKind,
      buyerName: entityKind === 'person' ? (customer.details?.personalName || customer.name) : customer.name,
      buyerEntityName: entityKind === 'organization' ? customer.name : '',
      buyerTaxCode: customer.taxCode || '',
      buyerAddress: customer.address || '',
      buyerEmail: invoiceEmail,
      buyerPhone: customer.details?.invoiceRecipientPhone || customer.phone || '',
    });
  };

  const createQuickCustomer = async (values: any) => {
    const name = String(values.name || '').trim();
    const taxCode = String(values.taxCode || '').trim();
    // Chỉ chống trùng theo mã số thuế hoặc mã định danh thật, không tự gộp theo tên.
    const duplicate = taxCode
      ? customers.find(customer => String(customer.taxCode || '').trim().toLocaleLowerCase() === taxCode.toLocaleLowerCase())
      : undefined;
    if (duplicate) {
      if (quickCustomerTargetForm) applyBuyerContact(quickCustomerTargetForm, duplicate.key, duplicate);
      quickCustomerForm.resetFields();
      setQuickCustomerOpen(false);
      setQuickCustomerTargetForm(null);
      message.warning(`Mã số thuế ${taxCode} đã thuộc hồ sơ ${duplicate.code} - ${duplicate.name}; hệ thống đã chọn hồ sơ hiện có.`);
      return;
    }
    setQuickCustomerSaving(true);
    try {
      const response = await crmContactsApi.create({
        type: 'customer',
        name,
        taxCode,
        contactPerson: String(values.contactPerson || '').trim(),
        phone: String(values.phone || '').trim(),
        email: String(values.email || '').trim(),
        address: String(values.address || '').trim(),
        status: 'Đang hoạt động',
        details: {
          entityKind: values.entityKind || 'organization',
          personalName: String(values.personalName || '').trim(),
          invoiceRecipientEmails: String(values.invoiceRecipientEmails || '').trim(),
          invoiceRecipientPhone: String(values.invoiceRecipientPhone || '').trim(),
        },
      });
      const customer = response.data.contact;
      setCustomers(current => [...current.filter(item => item.key !== customer.key), customer]);
      if (quickCustomerTargetForm) applyBuyerContact(quickCustomerTargetForm, customer.key, customer);
      quickCustomerForm.resetFields();
      setQuickCustomerOpen(false);
      setQuickCustomerTargetForm(null);
      message.success(`Đã tạo khách hàng ${customer.code} và điền vào hóa đơn.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể tạo khách hàng trong danh bạ.');
    } finally {
      setQuickCustomerSaving(false);
    }
  };

  const renderBuyerCustomerField = (targetForm: any) => (
    <Form.Item name="buyerCustomerKey" label="Khách hàng trong danh bạ">
      <ContactSelect
        type="customer"
        allowClear
        placeholder="Chọn khách hàng để điền thông tin"
        onChange={(value, contact) => {
          if (contact) {
            setCustomers((prev) => [...prev.filter((item) => item.key !== contact.key), contact]);
          }
          applyBuyerContact(targetForm, value);
        }}
        onCreated={(customer) => {
          setCustomers((prev) => [...prev.filter((item) => item.key !== customer.key), customer]);
          targetForm.setFieldsValue({ buyerCustomerKey: customer.key });
          applyBuyerContact(targetForm, customer.key);
        }}
      />
    </Form.Item>
  );

  const prepareInvoiceItems = () => {
    if (!invoiceLines.length) {
      message.error('Thêm ít nhất một dòng hàng hóa hoặc dịch vụ.');
      return null;
    }
    const items: EInvoiceItem[] = [];
    for (const [index, line] of invoiceLines.entries()) {
      const quantity = Number(line.quantity);
      const unitPrice = Number(line.unitPrice);
      const discountAmount = Number(line.discountAmount || 0);
      const vatRate = Number(line.vatRate);
      if (!line.name.trim() || !line.unit.trim() || !Number.isFinite(quantity) || quantity <= 0
        || !Number.isSafeInteger(unitPrice) || unitPrice < 0 || !Number.isSafeInteger(discountAmount) || discountAmount < 0
        || line.vatRate === '' || !allowedVatRates(editingRecord?.issueDate || vietnamToday()).includes(vatRate)) {
        message.error(`Kiểm tra tên, đơn vị tính, số lượng, đơn giá, chiết khấu và thuế suất (0%, 5%, 10%, riêng 8% theo ngày lập) ở dòng ${index + 1}.`);
        return null;
      }
      const grossAmount = Math.round(quantity * unitPrice);
      if (discountAmount > grossAmount) {
        message.error(`Chiết khấu dòng ${index + 1} không được vượt thành tiền.`);
        return null;
      }
      const amount = grossAmount - discountAmount;
      const vatAmount = Math.round(amount * vatRate / 100);
      items.push({
        key: line.key, productKey: line.productKey || '', sku: line.sku, name: line.name.trim(), unit: line.unit.trim(),
        quantity, unitPrice, discountAmount, amount, vatRate, vatAmount, finalAmount: amount + vatAmount,
      });
    }
    return items;
  };

  const handleCreate = async (values: any) => {
    const items = prepareInvoiceItems();
    if (!items) return;
    const total = items.reduce((sum, item) => sum + item.amount, 0);
    const vat = items.reduce((sum, item) => sum + item.vatAmount, 0);
    if (total <= 0 || !Number.isSafeInteger(total + vat)) {
      message.error('Tổng tiền hàng và thuế không hợp lệ hoặc vượt giới hạn an toàn.');
      return;
    }
    if (editingRecord) {
      try {
        await dataService.updateGenericRecord('finance_einvoices', {
          key: editingRecord.key,
          invoiceNumber: String(values.invoiceNumber || '').trim(),
          shopId: String(values.shopId || '').trim(),
          templateKey: values.templateKey || '',
          buyerName: String(values.buyerName || '').trim(),
          buyerType: values.buyerType || 'other',
          buyerEntityName: String(values.buyerEntityName || '').trim(),
          buyerCustomerKey: values.buyerCustomerKey || '',
          buyerTaxCode: String(values.buyerTaxCode || '').trim(),
          buyerAddress: String(values.buyerAddress || '').trim(),
          buyerEmail: String(values.buyerEmail || '').trim(),
          buyerPhone: String(values.buyerPhone || '').trim(),
          paymentMethod: values.paymentMethod || '',
          note: String(values.note || '').trim(),
          items,
        });
        message.success(`Đã cập nhật bản nháp ${values.invoiceNumber}.`);
        setModalOpen(false);
        setEditingRecord(null);
        form.resetFields();
        setInvoiceLines([blankInvoiceLine()]);
      } catch (error: any) {
        message.error(error?.response?.data?.message || error?.message || 'Không thể cập nhật bản nháp hóa đơn.');
      }
      return;
    }
    const newInv: EInvoice = {
      ...values,
      key: crypto.randomUUID(),
      templateKey: values.templateKey || '',
      templateCode: '',
      symbol: values.symbol || '',
      issueDate: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
      totalAmount: total,
      vatAmount: vat,
      finalAmount: total + vat,
      vatRate: new Set(items.map(item => item.vatRate)).size === 1 ? items[0].vatRate : null,
      items,
      status: 'Hóa đơn nháp',
      externalStatus: 'Chưa gửi nhà cung cấp',
    };
    try {
      await dataService.createGenericRecord('finance_einvoices', newInv);
      message.success(`Đã lưu bản nháp ${values.invoiceNumber}. Hóa đơn chưa được ký số hoặc gửi cơ quan thuế.`);
      setModalOpen(false);
      form.resetFields();
      createForm.resetFields();
      setInvoiceLines([blankInvoiceLine()]);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể lưu bản nháp hóa đơn.');
    }
  };

  const validateDraft = async (targetForm: any, current?: EInvoice | null) => {
    let values: any;
    try {
      values = await targetForm.validateFields();
    } catch {
      message.error('Hoàn tất các trường bắt buộc trước khi kiểm tra bản nháp.');
      return;
    }
    const items = prepareInvoiceItems();
    if (!items) return;
    try {
      const response = await collectionsApi.validate<Record<string, any>>('finance_einvoices', {
        key: current?.key || crypto.randomUUID(),
        invoiceNumber: String(values.invoiceNumber || '').trim(),
        templateKey: values.templateKey || '',
        templateCode: current?.templateCode || '',
        symbol: values.symbol || current?.symbol || '',
        buyerName: String(values.buyerName || '').trim(),
        buyerType: values.buyerType || 'other',
        buyerEntityName: String(values.buyerEntityName || '').trim(),
        buyerCustomerKey: values.buyerCustomerKey || '',
        buyerTaxCode: String(values.buyerTaxCode || '').trim(),
        buyerAddress: String(values.buyerAddress || '').trim(),
        buyerEmail: String(values.buyerEmail || '').trim(),
        buyerPhone: String(values.buyerPhone || '').trim(),
        paymentMethod: values.paymentMethod || '',
        note: String(values.note || '').trim(),
        issueDate: current?.issueDate || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
        items,
      }, current?.key);
      const normalized = response.data.record;
      message.success(`Dữ liệu hợp lệ theo kiểm tra hệ thống. Tổng thanh toán ${Number(normalized.finalAmount || 0).toLocaleString('vi-VN')} ₫. Bản nháp chưa được phát hành.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể kiểm tra bản nháp.');
    }
  };

  const deleteDraft = async (record: EInvoice) => {
    try {
      await dataService.deleteGenericRecord('finance_einvoices', record.key);
      message.success(`Đã xóa bản nháp ${record.invoiceNumber}.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể xóa bản nháp.');
    }
  };

  const openDraftEditor = (record: EInvoice) => {
    setEditingRecord(record);
    setInvoiceLines(Array.isArray(record.items) && record.items.length
      ? record.items.map(line => ({
        key: line.key || crypto.randomUUID(), productKey: line.productKey || '', sku: line.sku || '', name: line.name || '', unit: line.unit || '',
        quantity: String(line.quantity ?? ''), unitPrice: String(line.unitPrice ?? ''), discountAmount: String(line.discountAmount ?? 0), vatRate: String(line.vatRate ?? ''),
      }))
      : [{ ...blankInvoiceLine(), quantity: '1', unitPrice: String(record.totalAmount || ''), vatRate: String(record.vatRate ?? '') }]);
    form.setFieldsValue({
      invoiceNumber: record.invoiceNumber,
      templateKey: record.templateKey || '',
      buyerType: record.buyerType || 'other',
      buyerCustomerKey: record.buyerCustomerKey || '',
      buyerName: record.buyerName,
      buyerEntityName: record.buyerEntityName || '',
      buyerTaxCode: record.buyerTaxCode,
      buyerAddress: record.buyerAddress || '',
      buyerEmail: record.buyerEmail || '',
      buyerPhone: record.buyerPhone || '',
      paymentMethod: record.paymentMethod || '',
      note: record.note || '',
    });
    setModalOpen(true);
  };

  const copyDraft = (record: EInvoice) => {
    setEditingRecord(null);
    setInvoiceLines(Array.isArray(record.items) && record.items.length
      ? record.items.map(line => ({
        key: crypto.randomUUID(), productKey: line.productKey || '', sku: line.sku || '', name: line.name || '', unit: line.unit || '',
        quantity: String(line.quantity ?? ''), unitPrice: String(line.unitPrice ?? ''), discountAmount: String(line.discountAmount ?? 0), vatRate: String(line.vatRate ?? ''),
      }))
      : [{ ...blankInvoiceLine(), quantity: '1', unitPrice: String(record.totalAmount || ''), vatRate: String(record.vatRate ?? '') }]);
    form.resetFields();
    form.setFieldsValue({
      invoiceNumber: formatStandardCode('HDN'),
      templateKey: record.templateKey || '',
      buyerType: record.buyerType || 'other',
      buyerCustomerKey: record.buyerCustomerKey || '',
      buyerName: record.buyerName,
      buyerEntityName: record.buyerEntityName || '',
      buyerTaxCode: record.buyerTaxCode,
      buyerAddress: record.buyerAddress || '',
      buyerEmail: record.buyerEmail || '',
      buyerPhone: record.buyerPhone || '',
      paymentMethod: record.paymentMethod || '',
      note: record.note || '',
    });
    setModalOpen(true);
  };

  const closeDraftEditor = () => {
    setModalOpen(false);
    setEditingRecord(null);
    form.resetFields();
    setInvoiceLines([blankInvoiceLine()]);
  };

  const filteredData = data.filter(
    (inv) =>
      !searchText ||
      (inv.invoiceNumber || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (inv.buyerName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (inv.buyerTaxCode || '').toLowerCase().includes(searchText.toLowerCase())
  );
  const internalDrafts = data.filter((d) => d.status === 'Hóa đơn nháp' && d.externalStatus !== 'CQT đã cấp mã');
  const issuedPendingCqtCount = unifiedTotals.issuedPendingCqtCount;
  const apiPendingDraftCount = unifiedTotals.apiPendingDraftCount;
  const apiVoidedDraftCount = unifiedTotals.apiVoidedDraftCount;
  const confirmedTotalValue = unifiedTotals.confirmedCqtValue;
  const confirmedTotalCount = unifiedTotals.confirmedCqtCount;
  const providerConnected = Boolean(sepayCfg?.einvoiceClientSecretConfigured && sepayCfg?.einvoiceProviderAccountId);
  const usingSePay = Boolean(sepayCfg?.einvoiceClientSecretConfigured || sepayCfg?.einvoiceClientId || sepayCfg?.einvoiceProviderAccountId);
  const providerEnv = 'production';

  type UnifiedEInvoiceRow = {
    rowKey: string;
    canonicalId: string;
    source: 'internal' | 'synced';
    sources: string[];
    code: string;
    subCode: string;
    buyerName: string;
    buyerTaxCode: string;
    primaryItemName: string;
    primaryItemCode: string;
    primaryUnit: string;
    primaryVatRate: number;
    hasGenericItemName: boolean;
    hasIntermediaryBuyer: boolean;
    intermediaryProvider: string;
    hasNonDefaultBuyerName: boolean;
    itemWarnings: Array<{ code: string; severity: string; message: string }>;
    amount: number;
    date: string;
    legalStatus: string;
    providerSyncStatus: string;
    paymentStatus: string;
    postingStatus: string;
    cashSyncStatus?: string;
    issuedWithoutCash?: boolean;
    readyToIssue?: boolean;
    shopId?: string;
    shopCode?: string;
    shopName?: string;
    hasShopSource?: boolean;
    shopActive?: boolean;
    salesDocId?: string;
    salesDocCode?: string;
    hasBankAndCash?: boolean;
    hasValidSalesDoc?: boolean;
    hasValidSourceDoc?: boolean;
    paymentDetermination?: string;
    paymentDeterminationLabel?: string;
    paymentDeterminationHint?: string;
    links?: {
      eventId?: string;
      ledgerEntryKey?: string;
      glEntryKeys?: string[];
      bankTxId?: string;
      cashTransactionId?: string;
      cashTransactionCode?: string;
      cashTransactionStatus?: string;
      bankAccountId?: string;
      bankAccountName?: string;
      bankTransactionDate?: string;
      bankAmount?: number;
      paymentCode?: string;
      crmCustomerId?: string;
      crmCustomerCode?: string;
      sourceDocumentId?: string;
      parentEinvoiceId?: string;
      parentInvoiceNumber?: string;
      parentReferenceCode?: string;
      replacedByIds?: string[];
      documentLinksCount?: number;
      settledAmountVnd?: number;
      adjustmentType?: string;
      refundEventId?: string;
    };
    internal?: EInvoice;
    synced?: TaxHubEInvoice;
  };

  const PAYMENT_STATUS_TAG: Record<string, { color: string; label: string }> = {
    paid: { color: 'success', label: 'Đã thanh toán' },
    partially_paid: { color: 'warning', label: 'Thanh toán một phần' },
    unpaid: { color: 'default', label: 'Chưa thanh toán' },
    refunded: { color: 'error', label: 'Đã hoàn tiền' },
    not_applicable: { color: 'default', label: 'Không áp dụng' },
  };
  const POSTING_STATUS_TAG: Record<string, { color: string; label: string }> = {
    posted: { color: 'cyan', label: 'Đã ghi sổ cái' },
    pending: { color: 'default', label: 'Chưa ghi sổ' },
    not_applicable: { color: 'default', label: 'Không ghi sổ' },
  };

  const unifiedRows: UnifiedEInvoiceRow[] = unifiedInvoices.map((inv: any): UnifiedEInvoiceRow => ({
    rowKey: inv.canonicalId || `${inv.source}:${inv.id}`,
    canonicalId: inv.canonicalId || `${inv.source}:${inv.id}`,
    source: inv.source === 'internal' ? 'internal' : 'synced',
    sources: Array.isArray(inv.sources) ? inv.sources : [inv.source || 'synced'],
    code: inv.invoiceNumber || inv.referenceCode || inv.id,
    subCode: inv.cqtCode
      ? `CQT: ${inv.cqtCode}`
      : inv.source === 'internal'
        ? ([inv.templateCode, inv.invoiceSeries].filter(Boolean).join(' - ') || 'Chưa gắn ký hiệu')
        : `${inv.appCode || 'API'} - ${inv.referenceCode}`,
    buyerName: inv.buyer?.name || inv.internal?.buyerName || 'Bán cho người tiêu dùng',
    buyerTaxCode: inv.buyer?.taxCode || inv.internal?.buyerTaxCode || '',
    primaryItemName: String(inv.primaryItemName || inv.items?.[0]?.item_name || inv.items?.[0]?.name || inv.internal?.items?.[0]?.name || 'Chưa có tên hàng hóa'),
    primaryItemCode: String(inv.primaryItemCode || inv.items?.[0]?.item_code || inv.items?.[0]?.code || ''),
    primaryUnit: String(inv.primaryUnit || inv.items?.[0]?.unit || inv.internal?.items?.[0]?.unit || ''),
    primaryVatRate: Number(inv.primaryVatRate ?? inv.items?.[0]?.tax_rate ?? inv.vatRate ?? 0),
    hasGenericItemName: Boolean(inv.hasGenericItemName),
    hasIntermediaryBuyer: Boolean(inv.hasIntermediaryBuyer || detectIntermediaryBuyerClient(inv.buyer?.name || inv.internal?.buyerName || '')),
    intermediaryProvider: String(inv.intermediaryProvider || detectIntermediaryBuyerClient(inv.buyer?.name || inv.internal?.buyerName || '') || ''),
    hasNonDefaultBuyerName: Boolean(inv.hasNonDefaultBuyerName || isNonDefaultBuyerClient(inv.buyer?.name || inv.internal?.buyerName || '')),
    itemWarnings: Array.isArray(inv.itemWarnings) ? inv.itemWarnings : [],
    amount: Number(inv.totalAmount || 0),
    date: String(inv.issuedDate || inv.createdAt || '').slice(0, 10),
    legalStatus: inv.legalStatus || 'draft',
    providerSyncStatus: inv.providerSyncStatus || 'not_sent',
    paymentStatus: inv.paymentStatus || 'unpaid',
    postingStatus: inv.postingStatus || 'pending',
    cashSyncStatus: inv.cashSyncStatus || 'missing_cash',
    issuedWithoutCash: Boolean(inv.issuedWithoutCash),
    readyToIssue: Boolean(inv.readyToIssue),
    shopId: inv.shopId || '',
    shopCode: inv.shopCode || '',
    shopName: inv.shopName || '',
    hasShopSource: Boolean(inv.hasShopSource ?? inv.shopId),
    shopActive: inv.shopActive !== undefined ? Boolean(inv.shopActive) : Boolean(inv.shopId),
    salesDocId: inv.salesDocId || '',
    salesDocCode: inv.salesDocCode || '',
    hasBankAndCash: Boolean(inv.hasBankAndCash),
    hasValidSalesDoc: Boolean(inv.hasValidSalesDoc),
    hasValidSourceDoc: inv.hasValidSourceDoc !== undefined ? Boolean(inv.hasValidSourceDoc) : Boolean(inv.readyToIssue),
    paymentDetermination: inv.paymentDetermination || '',
    paymentDeterminationLabel: inv.paymentDeterminationLabel || '',
    paymentDeterminationHint: inv.paymentDeterminationHint || '',
    links: inv.links,
    synced: inv.source === 'synced' ? inv : undefined,
    internal: inv.internal,
  }));

  const loadBankCandidates = async (
    bankAccountId?: string,
    opts?: { page?: number; pageSize?: number; search?: string },
  ) => {
    setBankCandidatesLoading(true);
    try {
      const targetBankId = bankAccountId !== undefined ? bankAccountId : selectedIssueBankId;
      const targetPage = opts?.page ?? bankCandidatesPage;
      const targetSize = opts?.pageSize ?? bankCandidatesPageSize;
      const targetSearch = opts?.search !== undefined ? opts.search : bankCandidatesSearch;
      const { data: res } = await taxHubApi.listEInvoiceBankCandidates({
        bankAccountId: targetBankId || undefined,
        onlyUninvoiced: '1',
        page: targetPage,
        pageSize: targetSize,
        search: targetSearch.trim() || undefined,
      });
      const banks = Array.isArray(res?.bankAccounts) ? res.bankAccounts : [];
      const list = Array.isArray(res?.data) ? res.data : [];
      const pg = (res as any)?.pagination || {};
      setBankAccountsForIssue(banks);
      if (!targetBankId && banks.length === 1) {
        setSelectedIssueBankId(banks[0].id);
      }
      setBankCandidates(list);
      setBankCandidatesPage(Number(pg.page || targetPage));
      setBankCandidatesPageSize(Number(pg.pageSize || targetSize));
      setBankCandidatesTotal(Number(pg.total ?? list.length));
      setBankCandidatesTotalPages(Math.max(1, Number(pg.totalPages || 1)));
      if (selectedBankTxId) {
        const refreshed = list.find((item) => item.bankTxId === selectedBankTxId);
        if (refreshed) setSelectedBankCandidateCache(refreshed);
      }
    } catch (err: any) {
      setBankCandidates([]);
      setBankCandidatesTotal(0);
      setBankCandidatesTotalPages(1);
      message.error(err?.response?.data?.message || 'Không tải được giao dịch ngân hàng để lập hóa đơn.');
    } finally {
      setBankCandidatesLoading(false);
    }
  };

  const openBankIssueModal = () => {
    bankIssueForm.resetFields();
    const firstShop = shopSources[0];
    const defaultVat = firstShop?.defaultVatRate !== undefined && firstShop?.defaultVatRate !== null
      ? Number(firstShop.defaultVatRate)
      : (sepayCfg?.einvoiceDefaultVatRate !== null && sepayCfg?.einvoiceDefaultVatRate !== undefined
        ? Number(sepayCfg.einvoiceDefaultVatRate)
        : 10);
    setBankSelectedShopId(firstShop?.id || '');
    bankIssueForm.setFieldsValue({
      shopId: firstShop?.id || undefined,
      buyerType: 'individual',
      buyerName: firstShop?.defaultBuyerName || DEFAULT_CONSUMER_BUYER_NAME,
      itemName: firstShop?.defaultItemName || sepayCfg?.einvoiceDefaultItemName || warningSummary.dominantSpecificItem?.itemName || '',
      unit: firstShop?.defaultUnit || sepayCfg?.einvoiceDefaultUnit || warningSummary.dominantSpecificItem?.unit || 'Lần',
      vatRate: defaultVat,
      templateCode: sepayCfg?.einvoiceTemplateCode || '1',
      invoiceSeries: sepayCfg?.einvoiceSeries || 'C26TKN',
    });
    setWatchedBankBuyer(firstShop?.defaultBuyerName || DEFAULT_CONSUMER_BUYER_NAME);
    setSelectedBankTxId('');
    setSelectedBankCandidateCache(null);
    setBankCandidatesSearch('');
    setBankCandidatesPage(1);
    setBankIssueModalOpen(true);
    void loadBankCandidates(undefined, { page: 1, pageSize: bankCandidatesPageSize, search: '' });
  };

  const handleSyncFromSePay = async () => {
    setSyncingFromSePay(true);
    try {
      const { data: res } = await taxHubApi.syncEInvoicesFromSePay({ maxPages: 200, perPage: 100, fetchDetails: true });
      message.success(`Đã đồng bộ ${res.fetched} hóa đơn từ SePay qua ${res.pagesFetched} trang: tạo mới ${res.created}, cập nhật ${res.updated}, có mã CQT ${res.confirmedCqt}, liên kết Thu chi ${res.linkedCash}.`);
      await loadSyncedData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đồng bộ hóa đơn từ SePay thất bại.');
    } finally {
      setSyncingFromSePay(false);
    }
  };

  const handleSyncDraftsFromCash = async () => {
    setSyncingDraftsFromCash(true);
    try {
      const { data: res } = await taxHubApi.syncDraftsFromCash();
      const missingShopSkipped = Number(res.skippedMissingShopCount || 0);
      if (res.createdCount > 0 || res.relinkedIssuedCount > 0) {
        message.success(
          `Đã tạo ${(Number(res.createdCount) || 0).toLocaleString('vi-VN')} bản nháp Chờ phát hành từ Sổ Thu chi ngân hàng`
          + `${res.relinkedIssuedCount > 0 ? `, tự liên kết ${res.relinkedIssuedCount} hóa đơn đã xuất` : ''}`
          + `${res.skippedNonRevenueCount > 0 ? ` (bỏ qua ${res.skippedNonRevenueCount} khoản không phải doanh thu)` : ''}`
          + `${missingShopSkipped > 0 ? ` (bỏ qua ${missingShopSkipped} khoản chưa gắn Nguồn thu)` : ''}.`,
        );
        if (res.createdCount > 0) {
          setLegalStatusFilter('draft');
          setUnifiedPage(1);
        }
      } else if (missingShopSkipped > 0) {
        message.warning(`Có ${missingShopSkipped} khoản Thu ngân hàng chưa chọn Nguồn thu nên chưa được tạo bản nháp hóa đơn. Vui lòng gắn Nguồn thu trước.`);
      } else {
        message.info('Không có khoản Thu doanh thu mới nào từ ngân hàng cần tạo bản nháp.');
      }
      await loadSyncedData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tạo được bản nháp hóa đơn từ Sổ Thu chi.');
    } finally {
      setSyncingDraftsFromCash(false);
    }
  };

  const handleSePayFilePick = async (file: File | undefined) => {
    if (!file) return;
    setSepayImportParsing(true);
    setSepayImportFileName(file.name);
    try {
      const parsed = await parseSePayExportFile(file);
      if (!parsed.invoices.length) {
        setSepayImportPreview(null);
        message.warning('Không tìm thấy dòng hóa đơn SePay hợp lệ trong tệp đã chọn.');
        return;
      }
      setSepayImportPreview(parsed);
    } catch (err: any) {
      setSepayImportPreview(null);
      message.error(err?.message || 'Không đọc được tệp xuất từ SePay.');
    } finally {
      setSepayImportParsing(false);
    }
  };

  const handleSePayImportSubmit = async () => {
    if (!sepayImportPreview?.invoices?.length) return;
    setSepayImporting(true);
    try {
      const { data: res } = await taxHubApi.importSePayEInvoicesFile({ items: sepayImportPreview.invoices });
      message.success(`Đã nhập ${res.importedCount} / ${res.totalInvoices} hóa đơn từ SePay: tạo mới ${res.createdCount}, cập nhật ${res.updatedCount}, bỏ qua trùng ${res.skippedCount}, liên kết Thu chi ${res.linkedCashCount}.`);
      setSepayImportOpen(false);
      setSepayImportPreview(null);
      setSepayImportFileName('');
      await loadSyncedData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Nhập hóa đơn từ tệp SePay thất bại.');
    } finally {
      setSepayImporting(false);
    }
  };

  const handlePostBankTxForInvoice = async (bankTxId: string, bankAccountId?: string) => {
    setSyncedBusy(true);
    try {
      const { data: postRes } = await taxHubApi.postBankTransactionsToCash({
        ids: [bankTxId],
        bankAccountId: bankAccountId || undefined,
      });
      message.success(postRes.postedCount > 0 ? 'Đã ghi phiếu Thu chi từ sao kê ngân hàng.' : 'Phiếu Thu chi đã tồn tại và được liên kết.');
      await Promise.all([
        loadSyncedData(),
        bankIssueModalOpen ? loadBankCandidates(selectedIssueBankId) : Promise.resolve(),
      ]);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không ghi được phiếu Thu chi từ ngân hàng.');
    } finally {
      setSyncedBusy(false);
    }
  };

  const selectedBankCandidate = bankCandidates.find((c) => c.bankTxId === selectedBankTxId)
    || (selectedBankCandidateCache?.bankTxId === selectedBankTxId ? selectedBankCandidateCache : null);

  const handleCreateFromBankSubmit = async (issueNow: boolean) => {
    if (!selectedBankCandidate) {
      message.error('Vui lòng chọn giao dịch ngân hàng.');
      return;
    }
    if (!selectedBankCandidate.cashSynced) {
      message.error('Giao dịch ngân hàng chưa đồng bộ phiếu Thu chi. Hãy bấm Ghi thu chi trước khi lập hóa đơn.');
      return;
    }
    let values: any;
    try {
      values = await bankIssueForm.validateFields();
    } catch {
      message.error('Vui lòng kiểm tra thông tin Nguồn thu, người mua và hàng hóa, dịch vụ.');
      return;
    }
    const chosenShopId = String(values.shopId || selectedBankCandidate.shopId || '').trim();
    if (!chosenShopId) {
      message.error('Bắt buộc chọn Nguồn thu đang hoạt động trước khi lập hoặc xuất hóa đơn.');
      return;
    }
    setBankIssueSubmitting(true);
    try {
      const { data: res } = await taxHubApi.createEInvoiceFromBank({
        bankTxId: selectedBankCandidate.bankTxId,
        shopId: chosenShopId,
        buyer: {
          type: values.buyerType === 'organization' ? 'organization' : 'individual',
          name: String(values.buyerName || 'Bán cho người tiêu dùng').trim(),
          taxCode: String(values.buyerTaxCode || '').trim(),
          address: String(values.buyerAddress || '').trim(),
          email: String(values.buyerEmail || '').trim(),
          phone: String(values.buyerPhone || '').trim(),
        },
        itemName: String(values.itemName || '').trim(),
        unit: String(values.unit || 'Lần').trim(),
        vatRate: Number(values.vatRate ?? 10),
        templateCode: String(values.templateCode || sepayCfg?.einvoiceTemplateCode || '1').trim(),
        invoiceSeries: String(values.invoiceSeries || sepayCfg?.einvoiceSeries || 'C26TKN').trim(),
        issueNow,
      });
      message.success(issueNow
        ? `Đã gửi phát hành hóa đơn ${res.invoice.referenceCode} qua SePay.`
        : `Đã lưu nháp hóa đơn ${res.invoice.referenceCode} từ giao dịch ngân hàng.`);
      setBankIssueModalOpen(false);
      await loadSyncedData();
    } catch (err: any) {
      const respData = err?.response?.data;
      if (respData?.requiresConfirmation) {
        const isIntermediaryWarn = respData?.warningCode === 'INTERMEDIARY_BUYER_NAME';
        Modal.confirm({
          title: isIntermediaryWarn
            ? 'Cảnh báo đỏ: Tên người mua đang là ví điện tử / trung gian thanh toán'
            : 'Cảnh báo thông tin người mua và hàng hóa trước khi phát hành CQT',
          content: respData.message || 'Phát hiện thông tin người mua hoặc hàng hóa cần kiểm tra lại trước khi phát hành CQT.',
          okText: isIntermediaryWarn ? 'Vẫn xuất (tự chịu trách nhiệm)' : 'Vẫn xuất với thông tin này',
          cancelText: 'Quay lại sửa lại cho đúng',
          onOk: async () => {
            try {
              const { data: res2 } = await taxHubApi.createEInvoiceFromBank({
                bankTxId: selectedBankCandidate.bankTxId,
                shopId: chosenShopId,
                buyer: {
                  type: values.buyerType === 'organization' ? 'organization' : 'individual',
                  name: String(values.buyerName || DEFAULT_CONSUMER_BUYER_NAME).trim(),
                  taxCode: String(values.buyerTaxCode || '').trim(),
                  address: String(values.buyerAddress || '').trim(),
                  email: String(values.buyerEmail || '').trim(),
                  phone: String(values.buyerPhone || '').trim(),
                },
                itemName: String(values.itemName || '').trim(),
                unit: String(values.unit || 'Lần').trim(),
                vatRate: Number(values.vatRate ?? 10),
                templateCode: String(values.templateCode || sepayCfg?.einvoiceTemplateCode || '1').trim(),
                invoiceSeries: String(values.invoiceSeries || sepayCfg?.einvoiceSeries || 'C26TKN').trim(),
                issueNow: true,
                confirmWarnings: true,
              });
              message.success(`Đã gửi phát hành hóa đơn ${res2.invoice.referenceCode} qua SePay.`);
              setBankIssueModalOpen(false);
              await loadSyncedData();
            } catch (err2: any) {
              message.error(err2?.response?.data?.message || 'Không thể lập hóa đơn từ giao dịch ngân hàng.');
            }
          },
        });
        return;
      }
      message.error(respData?.message || 'Không thể lập hóa đơn từ giao dịch ngân hàng.');
    } finally {
      setBankIssueSubmitting(false);
    }
  };

  const openStoredEInvoiceFile = async (invoiceId: string, format: 'pdf' | 'xml') => {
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
  };

  const openPreIssueReview = async (target: { mode: 'single' | 'batch'; invoiceId?: string; ids?: string[]; appCode?: string; limit?: number; title: string }) => {
    setPreIssueTarget(target);
    setPreIssueCheck(null);
    setPreIssueConfirmed(false);
    setPreIssueModalOpen(true);
    setPreIssueLoading(true);
    try {
      const payload = target.mode === 'single' && target.invoiceId
        ? { ids: [target.invoiceId] }
        : {
          ids: target.ids,
          appCode: target.appCode,
          limit: target.limit || 50,
        };
      const { data: scan } = await taxHubApi.preIssueCheckEInvoices(payload);
      setPreIssueCheck(scan);
      setPreIssueConfirmed(!(scan.requiresConfirmation || (scan.blockingCount || 0) > 0));
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không kiểm tra được dữ liệu hóa đơn trước khi phát hành.');
      setPreIssueModalOpen(false);
    } finally {
      setPreIssueLoading(false);
    }
  };

  const confirmAndRunPreIssue = async () => {
    if (!preIssueTarget || syncedBusy) return;
    if ((preIssueCheck?.blockingCount || 0) > 0) {
      message.error(preIssueCheck?.blockingReasons?.[0] || 'Còn hóa đơn chưa đủ điều kiện Nguồn thu hoặc chứng từ nguồn, không thể phát hành.');
      return;
    }
    const confirmWarnings = Boolean(preIssueCheck?.requiresConfirmation && preIssueConfirmed);
    setSyncedBusy(true);
    setJobDismissedAt('');
    try {
      if (preIssueTarget.mode === 'single' && preIssueTarget.invoiceId) {
        await taxHubApi.issueEInvoice(preIssueTarget.invoiceId, { confirmWarnings });
        message.success('Đã gửi phát hành hóa đơn. Hệ thống sẽ tự động đồng bộ mã CQT và lưu tệp PDF, XML ngầm.');
      } else {
        const { data: res } = await taxHubApi.batchIssueEInvoices({
          ids: preIssueTarget.ids,
          appCode: preIssueTarget.appCode,
          limit: preIssueTarget.limit,
          confirmWarnings,
        });
        const firstErr = Array.isArray(res.results) ? res.results.find((r: any) => !r.ok && r.message)?.message : '';
        if (firstErr) {
          setLiveJob((prev) => prev ? { ...prev, lastError: firstErr } : prev);
        } else {
          message.success(`Đã xử lý ${res.totalProcessed || 0} bản nháp: ${res.issuedCount || 0} đã gửi phát hành, ${res.failedCount || 0} lỗi, ${res.skippedCount || 0} bỏ qua.`);
        }
        setSelectedUnifiedKeys([]);
      }
      setPreIssueModalOpen(false);
      await loadSyncedData();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Phát hành hóa đơn thất bại.';
      message.error(msg);
      setLiveJob((prev) => prev ? { ...prev, active: false, lastError: msg, finishedAt: new Date().toISOString() } : prev);
      await loadSyncedData();
    } finally {
      setSyncedBusy(false);
    }
  };

  const openNormalizeDraftsModal = (presetIds?: string[]) => {
    const dom = warningSummary.dominantSpecificItem;
    setNormalizeItemName(dom?.itemName || '');
    setNormalizeItemCode(dom?.itemCode || '');
    setNormalizeUnit(dom?.unit || '');
    setNormalizeVatRate('keep');
    setNormalizeOnlyGeneric(!presetIds || presetIds.length === 0);
    setNormalizeModalOpen(true);
  };

  const submitNormalizeDrafts = async () => {
    if (syncedBusy) return;
    setSyncedBusy(true);
    setJobDismissedAt('');
    const startedIso = new Date().toISOString();
    const t0 = Date.now();
    try {
      const { data: res } = await taxHubApi.normalizeEInvoiceDrafts({
        appCode: appFilter !== 'all' ? appFilter : undefined,
        dryRun: false,
        targetVatRate: normalizeVatRate === 'keep' ? 'keep' : Number(normalizeVatRate),
        ...(normalizeItemName.trim() ? {
          itemName: normalizeItemName.trim(),
          itemCode: normalizeItemCode.trim() || undefined,
          unit: normalizeUnit.trim() || undefined,
          replaceGenericItems: normalizeOnlyGeneric,
        } : {}),
      });
      const sec = Math.max(0.1, (Date.now() - t0) / 1000);
      setLiveJob({
        active: false,
        taskType: 'normalize_drafts',
        label: `Đã cập nhật ${res.updatedCount} bản nháp (${res.itemUpdatedCount || 0} đổi tên hàng hóa, ${res.vatRecalculatedCount || 0} đổi thuế GTGT)`,
        total: res.totalScanned,
        processed: res.totalScanned,
        succeeded: res.updatedCount,
        failed: 0,
        skipped: res.unchangedCount,
        pendingCqtCount: unifiedTotals.issuedPendingCqtCount + (unifiedTotals.processingCount || 0),
        elapsedSec: Math.round(sec * 10) / 10,
        ratePerSec: Math.round((res.totalScanned / sec) * 100) / 100,
        etaSec: 0,
        lastError: '',
        startedAt: startedIso,
        finishedAt: new Date().toISOString(),
      });
      message.success(`Đã chuẩn hóa ${res.updatedCount}/${res.totalScanned} bản nháp (${res.itemUpdatedCount || 0} đổi tên hàng hóa, ${res.vatRecalculatedCount || 0} đổi thuế suất).`);
      setNormalizeModalOpen(false);
      await loadSyncedData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Chuẩn hóa bản nháp thất bại.');
    } finally {
      setSyncedBusy(false);
    }
  };

  const openBatchReplaceModal = (ids: string[]) => {
    const dom = warningSummary.dominantSpecificItem;
    setBatchReplaceTargetIds(ids);
    setBatchReplaceItemName(dom?.itemName || '');
    setBatchReplaceItemCode(dom?.itemCode || '');
    setBatchReplaceUnit(dom?.unit || '');
    setBatchReplaceVatRate(dom ? String(dom.vatRate) : '10');
    setBatchReplaceResetBuyer(true);
    setBatchReplaceReason('Thay thế hóa đơn do cập nhật đúng tên người mua, hàng hóa, dịch vụ và thuế suất GTGT theo quy định');
    setBatchReplaceModalOpen(true);
  };

  const submitBatchReplaceModal = async () => {
    if (!batchReplaceTargetIds.length || syncedBusy) return;
    if (!batchReplaceReason.trim()) {
      message.error('Vui lòng nhập lý do thay thế hóa đơn.');
      return;
    }
    setSyncedBusy(true);
    setJobDismissedAt('');
    try {
      const { data: res } = await taxHubApi.batchReplaceEInvoices({
        ids: batchReplaceTargetIds,
        reason: batchReplaceReason.trim(),
        targetVatRate: Number(batchReplaceVatRate),
        resetBuyerToConsumer: batchReplaceResetBuyer,
        ...(batchReplaceItemName.trim() ? { itemName: batchReplaceItemName.trim() } : {}),
        ...(batchReplaceItemCode.trim() ? { itemCode: batchReplaceItemCode.trim() } : {}),
        ...(batchReplaceUnit.trim() ? { unit: batchReplaceUnit.trim() } : {}),
      });
      const firstErr = Array.isArray(res.results) ? res.results.find((r: any) => !r.ok && r.message)?.message : '';
      if (firstErr) {
        setLiveJob((prev) => prev ? { ...prev, lastError: firstErr } : prev);
      } else {
        message.success(`Đã xử lý thay thế ${res.replacedCount || 0}/${res.totalProcessed || batchReplaceTargetIds.length} hóa đơn.`);
      }
      setBatchReplaceModalOpen(false);
      setSelectedUnifiedKeys([]);
      await loadSyncedData();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Thay thế hàng loạt thất bại.';
      message.error(msg);
      setLiveJob((prev) => prev ? { ...prev, active: false, lastError: msg, finishedAt: new Date().toISOString() } : prev);
    } finally {
      setSyncedBusy(false);
    }
  };

  const handleSyncedAction = (inv: TaxHubEInvoice, action: 'issue' | 'sync') => {
    if (action === 'issue') {
      void openPreIssueReview({
        mode: 'single',
        invoiceId: inv.id,
        title: `Kiểm tra trước khi phát hành hóa đơn ${inv.referenceCode}`,
      });
      return;
    }
    setSyncedBusy(true);
    void taxHubApi.syncEInvoice(inv.id).then(({ data: res }) => {
      message.success(res?.invoice?.cqtCode ? `Đã cập nhật: CQT đã cấp mã ${res.invoice.cqtCode}.` : 'Đã cập nhật trạng thái từ nhà cung cấp.');
      return loadSyncedData();
    }).catch((err: any) => {
      message.error(err?.response?.data?.message || 'Cập nhật trạng thái HĐĐT thất bại.');
    }).finally(() => setSyncedBusy(false));
  };

  const openSyncedDraftEditor = (inv: TaxHubEInvoice) => {
    const firstItem: any = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items[0] : {};
    const initialBuyer = inv.buyer?.name || DEFAULT_CONSUMER_BUYER_NAME;
    syncedDraftForm.resetFields();
    setEditingSyncedShopId(inv.shopId || '');
    syncedDraftForm.setFieldsValue({
      shopId: inv.shopId || undefined,
      buyerType: inv.buyer?.type === 'organization' ? 'organization' : 'individual',
      buyerName: initialBuyer,
      buyerTaxCode: inv.buyer?.taxCode || '',
      buyerAddress: inv.buyer?.address || '',
      buyerEmail: inv.buyer?.email || '',
      buyerPhone: inv.buyer?.phone || '',
      itemCode: firstItem.item_code || firstItem.code || sepayCfg?.einvoiceDefaultItemCode || '',
      itemName: firstItem.item_name || firstItem.name || sepayCfg?.einvoiceDefaultItemName || '',
      unit: firstItem.unit || sepayCfg?.einvoiceDefaultUnit || 'Lần',
      vatRate: String(firstItem.tax_rate ?? inv.vatRate ?? 10),
      templateCode: inv.templateCode || sepayCfg?.einvoiceTemplateCode || '1',
      invoiceSeries: inv.invoiceSeries || sepayCfg?.einvoiceSeries || 'C26TKN',
    });
    setWatchedSyncedBuyer(initialBuyer);
    setEditingSyncedDraft(inv);
  };

  const submitSyncedDraftEditor = async (values: any) => {
    if (!editingSyncedDraft || syncedBusy) return;
    setSyncedBusy(true);
    try {
      await taxHubApi.updateSyncedEInvoice(editingSyncedDraft.id, {
        shopId: String(values.shopId || '').trim() || undefined,
        buyer: {
          type: values.buyerType === 'organization' ? 'organization' : 'individual',
          name: String(values.buyerName || DEFAULT_CONSUMER_BUYER_NAME).trim(),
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
      message.success(`Đã lưu thay đổi bản nháp ${editingSyncedDraft.referenceCode}.`);
      setEditingSyncedDraft(null);
      await loadSyncedData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được bản nháp hóa đơn.');
    } finally {
      setSyncedBusy(false);
    }
  };

  const submitSyncedReason = async () => {
    if (!syncedReasonModal || syncedBusy) return;
    const clean = syncedReason.trim();
    if (!clean) {
      message.error('Hãy nhập lý do điều chỉnh hoặc thay thế hóa đơn.');
      return;
    }
    setSyncedBusy(true);
    try {
      const extra = {
        ...(syncedReasonItemName.trim() ? { itemName: syncedReasonItemName.trim() } : {}),
        ...(syncedReasonUnit.trim() ? { unit: syncedReasonUnit.trim() } : {}),
        ...(syncedReasonVatRate !== '' ? { targetVatRate: Number(syncedReasonVatRate) } : {}),
        ...(syncedReasonModal.action === 'replace' ? { resetBuyerToConsumer: syncedReasonResetBuyer } : {}),
      };
      if (syncedReasonModal.action === 'adjust') await taxHubApi.adjustEInvoice(syncedReasonModal.id, clean, extra);
      else await taxHubApi.replaceEInvoice(syncedReasonModal.id, clean, extra);
      message.success(syncedReasonModal.action === 'replace' ? 'Đã gửi yêu cầu thay thế hóa đơn qua nhà cung cấp.' : 'Đã gửi yêu cầu điều chỉnh hóa đơn qua nhà cung cấp.');
      setSyncedReasonModal(null);
      setSyncedReason('');
      setSyncedReasonItemName('');
      setSyncedReasonUnit('');
      setSyncedReasonVatRate('');
      await loadSyncedData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác hóa đơn điện tử thất bại.');
    } finally {
      setSyncedBusy(false);
    }
  };
  const exportInvoiceList = () => downloadFile('bang_ke_ban_ghi_hoa_don_noi_bo.xlsx', generateValidXlsxBlob([
    ['Số HĐ / Mã tham chiếu', 'Tên hàng hóa, dịch vụ', 'Thuế suất (%)', 'Người mua', 'Mã số thuế người mua', 'Ngày lập', 'Tiền trước thuế', 'Thuế GTGT', 'Tổng thanh toán', 'Trạng thái'],
    ...unifiedRows.map((r) => [
      r.code,
      r.primaryItemName,
      r.primaryVatRate,
      r.buyerName,
      r.buyerTaxCode,
      r.date,
      r.synced ? r.synced.subtotalAmount : (r.internal?.totalAmount || 0),
      r.synced ? r.synced.vatAmount : (r.internal?.vatAmount || 0),
      r.amount,
      r.legalStatus,
    ]),
  ]));
  const reportPeriods = Array.from(new Set(data.map(invoice => /^\d{4}-\d{2}/.exec(invoice.issueDate || '')?.[0]).filter((period): period is string => Boolean(period)))).sort((a, b) => b.localeCompare(a));
  const reportStatuses = Array.from(new Set(data.map(invoice => invoice.status).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'vi'));
  const reportExternalStatuses = Array.from(new Set(data.map(invoice => invoice.externalStatus || 'Chưa xác minh').filter(Boolean))).sort((a, b) => a.localeCompare(b, 'vi'));
  const reportInvoiceTypes = Array.from(new Set(data.map(invoice => invoice.templateType).filter((type): type is string => Boolean(type)))).sort((a, b) => a.localeCompare(b, 'vi'));
  const invoiceReportData = filterEInvoiceReport(data, { period: reportPeriod, status: reportStatus, externalStatus: reportExternalStatus, invoiceType: reportInvoiceType, buyerSearch: reportBuyerSearch });
  const exportInvoiceReport = () => downloadFile('bao_cao_hoa_don_noi_bo.xlsx', generateValidXlsxBlob([
    ['Kỳ theo ngày lập', 'Loại mẫu tham chiếu nội bộ', 'Mã bản ghi', 'Người mua', 'Mã số thuế người mua', 'Mẫu số', 'Ký hiệu', 'Nhà cung cấp mẫu', 'Ngày lập', 'Tiền hàng bản nháp', 'Thuế GTGT bản nháp', 'Tổng thanh toán bản nháp', 'Trạng thái nội bộ', 'Trạng thái bên ngoài'],
    ...invoiceReportData.map(invoice => [invoice.issueDate?.slice(0, 7) || 'Chưa xác định', invoice.templateType || 'Chưa gắn mẫu nội bộ', invoice.invoiceNumber, invoice.buyerName, invoice.buyerTaxCode, invoice.templateCode, invoice.symbol, invoice.providerName || '', invoice.issueDate, invoice.totalAmount, invoice.vatAmount, invoice.finalAmount, invoice.status, invoice.externalStatus || 'Chưa xác minh']),
  ]));
  const exportInvoicePdf = (invoice: EInvoice) => downloadFile(`ban_nhap_hoa_don_${invoice.invoiceNumber.replace(/[^a-z0-9_-]/gi, '_')}.pdf`, generateValidPdfBlob(
    `BẢN NHÁP HÓA ĐƠN ${invoice.invoiceNumber}`,
    'Dữ liệu nội bộ - chưa ký số - chưa gửi cơ quan thuế',
    [`Người mua: ${invoice.buyerName}`, `Đơn vị: ${invoice.buyerEntityName || ''}`, `Mã số thuế hoặc mã định danh: ${invoice.buyerTaxCode || 'Chưa khai báo'}`, `Địa chỉ: ${invoice.buyerAddress || ''}`, `Email: ${invoice.buyerEmail || ''}`, `Điện thoại: ${invoice.buyerPhone || ''}`, `Ngày lập nháp: ${invoice.issueDate}`, `Tiền trước thuế: ${Number(invoice.totalAmount).toLocaleString('vi-VN')} VND`, `Thuế GTGT: ${Number(invoice.vatAmount).toLocaleString('vi-VN')} VND`, `Tổng thanh toán: ${Number(invoice.finalAmount).toLocaleString('vi-VN')} VND`],
  ));
  const visibleProviders = providerCatalog.filter((provider) =>
    `${provider.name} ${provider.taxId} ${provider.website}`.toLowerCase().includes(providerSearchText.toLowerCase().trim())
  );

  const openTemplateForm = (template?: EInvoiceTemplate) => {
    setEditingTemplate(template || null);
    templateForm.resetFields();
    if (template) templateForm.setFieldsValue(template);
    else templateForm.setFieldsValue({ templateType: 'Hóa đơn giá trị gia tăng' });
    setTemplateModalOpen(true);
  };

  const saveTemplate = async (values: any) => {
    const provider = providerCatalog.find(item => item.taxId === String(values.providerTaxId));
    if (!provider) {
      message.error('Chọn nhà cung cấp trong danh sách đã tổng hợp.');
      return;
    }
    setTemplateSaving(true);
    try {
      const record: EInvoiceTemplate = {
        key: editingTemplate?.key || crypto.randomUUID(),
        templateName: String(values.templateName || '').trim(),
        templateType: String(values.templateType || '').trim(),
        templateCode: String(values.templateCode || '').trim(),
        symbol: String(values.symbol || '').trim(),
        version: String(values.version || '').trim(),
        providerTaxId: provider.taxId,
        providerName: provider.name,
        providerWebsite: provider.website,
        effectiveFrom: values.effectiveFrom || '',
        effectiveTo: values.effectiveTo || '',
        internalNote: String(values.internalNote || '').trim(),
        status: 'Nháp nội bộ - chưa xác minh',
        externalStatus: 'Chưa gửi nhà cung cấp',
      };
      if (editingTemplate) await dataService.updateGenericRecord('finance_einvoice_templates', {
        key: record.key, templateName: record.templateName, templateType: record.templateType, templateCode: record.templateCode,
        symbol: record.symbol, version: record.version, providerTaxId: record.providerTaxId, providerName: record.providerName,
        providerWebsite: record.providerWebsite, effectiveFrom: record.effectiveFrom, effectiveTo: record.effectiveTo, internalNote: record.internalNote,
      });
      else await dataService.createGenericRecord('finance_einvoice_templates', record);
      setTemplates(dataService.getGenericData('finance_einvoice_templates') as EInvoiceTemplate[]);
      setTemplateModalOpen(false);
      setEditingTemplate(null);
      templateForm.resetFields();
      message.success(editingTemplate ? 'Đã cập nhật hồ sơ mẫu nội bộ.' : 'Đã lưu hồ sơ mẫu nội bộ.');
    } catch (error: any) {
      message.error(error?.response?.data?.error || error?.message || 'Không thể lưu hồ sơ mẫu.');
    } finally {
      setTemplateSaving(false);
    }
  };

  const deleteTemplate = async (template: EInvoiceTemplate) => {
    try {
      await dataService.deleteGenericRecord('finance_einvoice_templates', template.key);
      setTemplates(dataService.getGenericData('finance_einvoice_templates') as EInvoiceTemplate[]);
      message.success('Đã xóa hồ sơ mẫu nội bộ.');
    } catch (error: any) {
      message.error(error?.response?.data?.error || error?.message || 'Không thể xóa hồ sơ mẫu.');
    }
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* KPI Cards */}
      <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Segmented
          value={
            isCreate
              ? '/admin/finance/e-invoice/create'
              : isTemplates
                ? '/admin/finance/e-invoice/templates'
                : isLookup
                  ? '/admin/finance/e-invoice/lookup'
                  : '/admin/finance/e-invoice/list'
          }
          onChange={(nextPath) => navigate(String(nextPath))}
          options={[
            { value: '/admin/finance/e-invoice/list', label: 'Danh sách hóa đơn' },
            { value: '/admin/finance/e-invoice/create', label: 'Lập hóa đơn' },
            { value: '/admin/finance/e-invoice/templates', label: 'Mẫu hóa đơn' },
            { value: '/admin/finance/e-invoice/lookup', label: 'Tra cứu' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button onClick={() => navigate('/admin/finance/settings')}>
            Cấu hình nhà cung cấp
          </Button>
          <Button onClick={() => navigate('/admin/finance/inventory/reports')}>
            Báo cáo hóa đơn
          </Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 14 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Giá trị hóa đơn có mã CQT</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {(Number(confirmedTotalValue) || 0).toLocaleString('vi-VN')} ₫
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Hóa đơn đã được CQT cấp mã</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {confirmedTotalCount} hóa đơn
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Nháp nội bộ chưa phát hành</div>
          <div style={{ fontSize: 22, color: '#D97706', marginTop: 4 }}>
            {internalDrafts.length} bản nháp
          </div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Nháp đồng bộ API chờ phát hành</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>
            {apiPendingDraftCount} bản nháp
          </div>
        </div>
      </div>

      {isProviders && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <SePayEInvoiceConfigPanel onConfigSaved={(cfg) => { setSepayCfg(cfg); void loadSyncedData(); }} />
          <Card title="Danh mục nhà cung cấp hóa đơn điện tử" style={{ borderRadius: 8 }}>
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
                <a href={PROVIDER_LIST_SOURCE} target="_blank" rel="noreferrer">Nguồn danh sách 128 tổ chức</a>
                <a href={PROVIDER_NOTICE_759} target="_blank" rel="noreferrer">Thông báo 759/TB-CT và danh sách đợt công bố</a>
                <a href="https://vanban.chinhphu.vn/?docid=218689&pageid=27160&typegroupid=4" target="_blank" rel="noreferrer">Nghị định 254/2026/NĐ-CP</a>
                <a href="https://congbao.chinhphu.vn/van-ban/thong-tu-so-91-2026-tt-btc-470171/67424.htm" target="_blank" rel="noreferrer">Thông tư 91/2026/TT-BTC</a>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                {providerConnected
                  ? `Đã cấu hình SePay eInvoice (${providerEnv}).`
                  : 'Chưa cấu hình kết nối phát hành hóa đơn điện tử.'}
              </div>
            </div>
          </Card>
          <Input
            prefix={<SearchOutlined style={{ color: 'var(--text-muted, #64748B)' }} />}
            placeholder="Tìm theo tên, mã số thuế hoặc website"
            value={providerSearchText}
            onChange={(event) => setProviderSearchText(event.target.value)}
            allowClear
            style={{ width: 'min(100%, 420px)' }}
          />
          <div className="transparent-table-card">
            <KTable
              dataSource={visibleProviders}
              rowKey="number"
              pagination={{ pageSize: 20 }}
              columns={[
                { title: 'STT', dataIndex: 'number', key: 'number', width: 64 },
                {
                  title: 'Tổ chức cung cấp',
                  dataIndex: 'name',
                  key: 'name',
                  render: (name: string) => (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <AutoBrandBadge text={name} size={20} />
                      <span>{name}</span>
                    </span>
                  ),
                },
                { title: 'Mã số thuế', dataIndex: 'taxId', key: 'taxId', width: 150 },
                {
                  title: 'Nguồn trạng thái', key: 'sourceStatus', width: 260,
                  render: (_: unknown, provider: (typeof providerCatalog)[number]) => provider.number >= 129
                    ? <span>Được công bố trong đợt Thông báo 759/TB-CT ngày {'sourceDate' in provider && typeof provider.sourceDate === 'string' ? provider.sourceDate : ''}</span>
                    : <span>Danh sách tham khảo ngày 14/05/2026; chưa xác minh theo quy định mới</span>,
                },
                {
                  title: 'Website', dataIndex: 'website', key: 'website',
                  render: (website: string) => <a href={website} target="_blank" rel="noreferrer">Mở trang nhà cung cấp</a>,
                },
                {
                  title: 'Tài liệu API và môi trường thử nghiệm', key: 'integration',
                  render: (_: unknown, provider: (typeof providerCatalog)[number]) => {
                    const integration: { evidenceUrl: string; evidenceLabel: string; apiDocsUrl?: string; sandboxUrl?: string; note: string } | undefined = providerIntegrationCatalog[provider.taxId as keyof typeof providerIntegrationCatalog];
                    return integration ? <div style={{ display: 'grid', gap: 4 }}>
                      <a href={integration.evidenceUrl} target="_blank" rel="noreferrer">{integration.evidenceLabel}</a>
                      {integration.apiDocsUrl && <a href={integration.apiDocsUrl} target="_blank" rel="noreferrer">Tài liệu API kỹ thuật</a>}
                      {integration.sandboxUrl && <a href={integration.sandboxUrl} target="_blank" rel="noreferrer">Môi trường thử nghiệm</a>}
                      <span>{integration.note}</span>
                    </div> : <span>Chưa có tài liệu tích hợp được xác minh trong ERP.</span>;
                  },
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* VIEW: CREATE (Danh sách hóa đơn lập thủ công + mở hộp thoại lập mới từ ngân hàng) */}
      {isCreate && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Hóa đơn lập từ ngân hàng và nháp nội bộ</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                onClick={() => {
                  form.resetFields();
                  setEditingRecord(null);
                  setInvoiceLines([blankInvoiceLine()]);
                  setModalOpen(true);
                }}
              >
                Lập nháp nội bộ
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={openBankIssueModal}
              >
                Xuất hóa đơn từ ngân hàng
              </Button>
            </div>
          </div>
          <div className="transparent-table-card">
            <KTable
              dataSource={data}
              rowKey="key"
              columns={[
                { title: 'Mã bản nháp', dataIndex: 'invoiceNumber', key: 'invoiceNumber' },
                {
                  title: 'Người mua',
                  dataIndex: 'buyerName',
                  key: 'buyerName',
                  render: (name: string, record: EInvoice) => (
                    <div>
                      <div>{name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>MST: {record.buyerTaxCode || 'Không có'}</div>
                    </div>
                  ),
                },
                {
                  title: 'Mẫu số / Ký hiệu',
                  key: 'symbol',
                  render: (_: unknown, record: EInvoice) => `${record.templateCode || '1'} / ${record.symbol || 'C26TKN'}`,
                },
                { title: 'Ngày lập', dataIndex: 'issueDate', key: 'issueDate' },
                {
                  title: 'Tổng thanh toán',
                  dataIndex: 'finalAmount',
                  key: 'finalAmount',
                  align: 'right',
                  render: (amount: number) => `${Number(amount || 0).toLocaleString('vi-VN')} ₫`,
                },
                {
                  title: 'Trạng thái',
                  dataIndex: 'status',
                  key: 'status',
                  render: (status: string) => <Tag color="warning">{status || 'Hóa đơn nháp'}</Tag>,
                },
                {
                  title: 'Thao tác',
                  key: 'actions',
                  render: (_: unknown, record: EInvoice) => (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {record.status === 'Hóa đơn nháp' && <Button icon={<EditOutlined />} onClick={() => openDraftEditor(record)}>Sửa</Button>}
                      {record.status === 'Hóa đơn nháp' && <Button icon={<CopyOutlined />} onClick={() => copyDraft(record)}>Sao chép</Button>}
                      <Button icon={<EyeOutlined />} onClick={() => setPreviewRecord(record)}>Xem</Button>
                      <Button icon={<FilePdfOutlined />} onClick={() => exportInvoicePdf(record)}>PDF nháp</Button>
                      {record.status === 'Hóa đơn nháp' && <Button danger icon={<DeleteOutlined />} aria-label={`Xóa bản nháp ${record.invoiceNumber}`} onClick={() => void deleteDraft(record)} />}
                    </div>
                  ),
                },
              ]}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      )}

      {/* VIEW: TEMPLATES (Mẫu hóa đơn điện tử) */}
      {isTemplates && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Mẫu hóa đơn đã đăng ký</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button icon={<SyncOutlined />} loading={providerTemplatesLoading} onClick={() => void loadProviderTemplates()}>Làm mới</Button>
              {user?.role === 'ADMIN' && <Button type="primary" icon={<PlusOutlined />} onClick={() => openTemplateForm()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Thêm mẫu nội bộ</Button>}
            </div>
          </div>
          <div className="transparent-table-card">
            <KTable
              loading={providerTemplatesLoading}
              dataSource={providerTemplates}
              rowKey="key"
              columns={[
                { title: 'Tên mẫu hóa đơn', dataIndex: 'templateName', key: 'templateName' },
                {
                  title: 'Nhà cung cấp',
                  dataIndex: 'providerName',
                  key: 'providerName',
                  render: (name: string, row: any) => (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AutoBrandBadge text={name} size={20} />
                      <div>
                        <div>{name}</div>
                        {row.taxCode && <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>MST: {row.taxCode}</div>}
                      </div>
                    </div>
                  ),
                },
                { title: 'Mẫu số', dataIndex: 'templateCode', key: 'templateCode' },
                { title: 'Ký hiệu', dataIndex: 'invoiceSeries', key: 'invoiceSeries' },
                {
                  title: 'Trạng thái',
                  dataIndex: 'active',
                  key: 'active',
                  render: (active: boolean) => <Tag color={active ? 'success' : 'default'}>{active ? 'Đang sử dụng' : 'Tạm ngưng'}</Tag>,
                },
              ]}
              pagination={false}
            />
          </div>
          {templates.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h4 style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary, #475569)' }}>Hồ sơ mẫu nội bộ</h4>
              <div className="transparent-table-card">
                <KTable dataSource={templates} rowKey="key" columns={[
                  { title: 'Tên hồ sơ', dataIndex: 'templateName', key: 'templateName' },
                  {
                    title: 'Nhà cung cấp',
                    dataIndex: 'providerName',
                    key: 'providerName',
                    render: (_: string, row: EInvoiceTemplate) => (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <AutoBrandBadge text={row.providerName} size={20} />
                        <div>
                          <div>{row.providerName}</div>
                          <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>MST: {row.providerTaxId}</div>
                        </div>
                      </div>
                    ),
                  },
                  { title: 'Loại và phiên bản', key: 'type', render: (_: any, row: EInvoiceTemplate) => `${row.templateType} - ${row.version}` },
                  { title: 'Mẫu số / Ký hiệu', key: 'code', render: (_: any, row: EInvoiceTemplate) => `${row.templateCode} / ${row.symbol}` },
                  { title: 'Trạng thái', dataIndex: 'status', key: 'status', render: () => <Tag color="warning">Mẫu nội bộ</Tag> },
                  { title: 'Thao tác', key: 'actions', render: (_: any, row: EInvoiceTemplate) => <div style={{ display: 'flex', gap: 6 }}><Button icon={<EyeOutlined />} onClick={() => setPreviewTemplate(row)}>Xem</Button>{user?.role === 'ADMIN' && <><Button icon={<EditOutlined />} onClick={() => openTemplateForm(row)}>Sửa</Button><Button danger icon={<DeleteOutlined />} onClick={() => void deleteTemplate(row)} /></>}</div> },
                ]} pagination={{ pageSize: 10 }} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW: LOOKUP (Tra cứu hóa đơn CQT) */}
      {isLookup && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <SyncedEInvoiceLookup internalDrafts={data} />
        </div>
      )}

      {/* VIEW: REPORTS (Báo cáo tình hình sử dụng hóa đơn BC26/AC) */}
      {isReports && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Báo cáo hóa đơn nội bộ</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Select value={reportPeriod} onChange={setReportPeriod} style={{ minWidth: 180 }} options={[{ value: 'all', label: 'Tất cả các kỳ' }, ...reportPeriods.map(period => ({ value: period, label: period }))]} />
              <Select aria-label="Lọc loại mẫu tham chiếu" value={reportInvoiceType} onChange={setReportInvoiceType} style={{ minWidth: 210 }} options={[{ value: 'all', label: 'Mọi loại mẫu' }, ...reportInvoiceTypes.map(type => ({ value: type, label: type })), { value: '__no_internal_template__', label: 'Chưa gắn mẫu nội bộ' }]} />
              <Select aria-label="Lọc trạng thái nội bộ" value={reportStatus} onChange={setReportStatus} style={{ minWidth: 180 }} options={[{ value: 'all', label: 'Mọi trạng thái nội bộ' }, ...reportStatuses.map(status => ({ value: status, label: status }))]} />
              <Select aria-label="Lọc trạng thái bên ngoài" value={reportExternalStatus} onChange={setReportExternalStatus} style={{ minWidth: 190 }} options={[{ value: 'all', label: 'Mọi trạng thái bên ngoài' }, ...reportExternalStatuses.map(status => ({ value: status, label: status }))]} />
              <Input aria-label="Lọc theo người mua" placeholder="Tìm người mua hoặc mã số thuế" value={reportBuyerSearch} onChange={event => setReportBuyerSearch(event.target.value)} allowClear style={{ width: 240 }} />
              <Button icon={<DownloadOutlined />} disabled={!invoiceReportData.length} onClick={exportInvoiceReport}>
                Xuất Excel nội bộ
            </Button>
            </div>
          </div>
          <Alert message="Dữ liệu hóa đơn nội bộ (gồm cả bản nháp)" type="warning" showIcon />
          <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>{invoiceReportData.length} bản ghi - Tổng thanh toán bản nháp {(Number(invoiceReportData.reduce((sum, invoice) => sum + Number(invoice.finalAmount || 0), 0)) || 0).toLocaleString('vi-VN')} ₫ - Thuế GTGT ghi trên bản nháp {(Number(invoiceReportData.reduce((sum, invoice) => sum + Number(invoice.vatAmount || 0), 0)) || 0).toLocaleString('vi-VN')} ₫</div>
          <div className="transparent-table-card">
            <KTable
              dataSource={invoiceReportData}
              columns={[
                { title: 'Kỳ theo ngày lập', dataIndex: 'issueDate', key: 'period', render: (date: string) => date?.slice(0, 7) || 'Chưa xác định' },
                { title: 'Loại mẫu tham chiếu nội bộ', dataIndex: 'templateType', key: 'templateType', render: (type: string) => type || 'Chưa gắn mẫu nội bộ' },
                { title: 'Mã bản ghi', dataIndex: 'invoiceNumber', key: 'invoiceNumber' },
                { title: 'Người mua', dataIndex: 'buyerName', key: 'buyerName', render: (name: string, invoice: EInvoice) => <div>{name}<div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>MST: {invoice.buyerTaxCode || 'Chưa khai báo'}</div></div> },
                { title: 'Mẫu số / Ký hiệu', key: 'template', render: (_: unknown, invoice: EInvoice) => `${invoice.templateCode} / ${invoice.symbol}` },
                { title: 'Ngày lập', dataIndex: 'issueDate', key: 'issueDate' },
                { title: 'Tiền hàng bản nháp', dataIndex: 'totalAmount', key: 'totalAmount', render: (amount: number) => `${Number(amount || 0).toLocaleString('vi-VN')} ₫` },
                { title: 'Thuế GTGT bản nháp', dataIndex: 'vatAmount', key: 'vatAmount', render: (amount: number) => `${Number(amount || 0).toLocaleString('vi-VN')} ₫` },
                { title: 'Tổng bản nháp', dataIndex: 'finalAmount', key: 'finalAmount', render: (amount: number) => `${Number(amount || 0).toLocaleString('vi-VN')} ₫` },
                { title: 'Trạng thái nội bộ', dataIndex: 'status', key: 'status', render: (status: string) => <Tag color="warning">{status}</Tag> },
                { title: 'Trạng thái bên ngoài', dataIndex: 'externalStatus', key: 'externalStatus', render: (status: string) => status || 'Chưa xác minh' },
              ]}
              pagination={{ pageSize: 10 }}
            />
          </div>
        </div>
      )}

      {/* VIEW: DEFAULT (Một danh sách hóa đơn điện tử thống nhất của KIYOVN ERP) */}
      {isList && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <ContextualAlertBanner moduleKey="einvoices" />
          {((warningSummary.intermediaryBuyerIssuedCount || 0) + (warningSummary.intermediaryBuyerDraftCount || 0)) > 0 && (
            <Alert
              type="error"
              showIcon
              message={(
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span>
                    {(warningSummary.intermediaryBuyerIssuedCount || 0) + (warningSummary.intermediaryBuyerDraftCount || 0)} hóa đơn ghi nhầm tên ví thanh toán
                  </span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      danger
                      onClick={() => {
                        setListSourceFilter('all');
                        setLegalStatusFilter('intermediary_buyer');
                        setSelectedUnifiedKeys([]);
                        setUnifiedPage(1);
                      }}
                    >
                      Lọc hóa đơn sai tên
                    </Button>
                    {(warningSummary.intermediaryBuyerDraftCount || 0) > 0 && (
                      <Button onClick={() => openNormalizeDraftsModal()}>
                        Chuẩn hóa bản nháp
                      </Button>
                    )}
                  </div>
                </div>
              )}
            />
          )}
          {warningSummary.revenueSourcesCount === 0 && (
            <Alert
              type="error"
              showIcon
              message={(
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span>Chưa có Nguồn thu nào dù đã có hóa đơn điện tử</span>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    onClick={() => setQuickAlertCode('NO_REVENUE_SOURCE_CONFIGURED')}
                  >
                    Thêm Nguồn thu
                  </Button>
                </div>
              )}
            />
          )}
          {(warningSummary.draftGenericItemCount > 0 || warningSummary.issuedGenericItemCount > 0 || (warningSummary.revenueSourcesMissingItemCount || 0) > 0) && (
            <Alert
              type="warning"
              showIcon
              message={(
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span>
                    {warningSummary.draftGenericItemCount + warningSummary.issuedGenericItemCount > 0
                      ? `${warningSummary.draftGenericItemCount + warningSummary.issuedGenericItemCount} hóa đơn dùng tên hàng hóa chung chung`
                      : `${warningSummary.revenueSourcesMissingItemCount} Nguồn thu chưa khai báo tên hàng hóa`}
                  </span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(warningSummary.draftGenericItemCount > 0 || warningSummary.issuedGenericItemCount > 0) && (
                      <Button
                        type="primary"
                        style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                        onClick={() => {
                          setListSourceFilter('all');
                          setLegalStatusFilter('generic_item');
                          setSelectedUnifiedKeys([]);
                          setUnifiedPage(1);
                        }}
                      >
                        Lọc {warningSummary.draftGenericItemCount + warningSummary.issuedGenericItemCount} hóa đơn
                      </Button>
                    )}
                    {warningSummary.draftGenericItemCount > 0 && (
                      <Button onClick={() => openNormalizeDraftsModal()}>
                        Sửa bản nháp
                      </Button>
                    )}
                    {(warningSummary.revenueSourcesMissingItemCount || 0) > 0 ? (
                      <Button
                        type="primary"
                        style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                        onClick={() => setQuickAlertCode('REVENUE_SOURCE_MISSING_ITEM')}
                      >
                        Cập nhật Nguồn thu
                      </Button>
                    ) : (
                      <Button onClick={() => navigate('/admin/finance/cash/settings?tab=shops')}>
                        Nguồn thu và Sản phẩm
                      </Button>
                    )}
                  </div>
                </div>
              )}
            />
          )}
          {listSourceFilter === 'all' && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Segmented
                value={legalStatusFilter}
                onChange={(v: any) => {
                  setLegalStatusFilter(String(v));
                  setSelectedUnifiedKeys([]);
                  setUnifiedPage(1);
                }}
                options={[
                  { value: 'all', label: 'Tất cả' },
                  { value: 'issued_all', label: 'Đã phát hành' },
                  ...(((warningSummary.intermediaryBuyerIssuedCount || 0) + (warningSummary.intermediaryBuyerDraftCount || 0)) > 0
                    ? [{ value: 'intermediary_buyer', label: `Sai người mua - Ví/Trung gian (${(warningSummary.intermediaryBuyerIssuedCount || 0) + (warningSummary.intermediaryBuyerDraftCount || 0)})` }]
                    : []),
                  ...((warningSummary.nonDefaultBuyerCount || 0) > 0
                    ? [{ value: 'non_default_buyer', label: `Người mua khác mặc định (${warningSummary.nonDefaultBuyerCount})` }]
                    : []),
                  ...((warningSummary.draftGenericItemCount + warningSummary.issuedGenericItemCount) > 0
                    ? [{ value: 'generic_item', label: `Tên mặc định (${warningSummary.draftGenericItemCount + warningSummary.issuedGenericItemCount})` }]
                    : []),
                  { value: 'issued_without_cash', label: unifiedTotals.issuedWithoutCashCount > 0 ? `Chưa xác định thanh toán (${unifiedTotals.issuedWithoutCashCount})` : 'Chưa xác định thanh toán' },
                  { value: 'draft', label: unifiedTotals.apiPendingDraftCount > 0 ? `Chờ phát hành (${unifiedTotals.apiPendingDraftCount})` : 'Chờ phát hành' },
                  ...(unifiedTotals.failedCount > 0 ? [{ value: 'failed', label: 'Lỗi phát hành' }] : []),
                  { value: 'voided_draft', label: 'Không xuất' },
                ]}
              />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Segmented
                value={listSourceFilter}
                onChange={(v: any) => { setListSourceFilter(v); setUnifiedPage(1); }}
                options={[
                  { value: 'all', label: 'Tất cả' },
                  { value: 'synced', label: 'Đồng bộ API' },
                  { value: 'internal', label: 'Nội bộ' },
                ]}
              />
              {listSourceFilter !== 'synced' && (
                <>
                  <Select
                    aria-label="Lọc trạng thái pháp lý"
                    value={legalStatusFilter}
                    style={{ width: 255 }}
                    onChange={(v: string) => { setLegalStatusFilter(v); setSelectedUnifiedKeys([]); setUnifiedPage(1); }}
                    options={[
                      { value: 'all', label: 'Tất cả trạng thái' },
                      { value: 'intermediary_buyer', label: 'Sai người mua - Ví / Trung gian thanh toán' },
                      { value: 'non_default_buyer', label: 'Người mua khác mặc định' },
                      { value: 'generic_item', label: 'Tên mặc định - cần kiểm tra' },
                      { value: 'issued_all', label: 'Đã phát hành / chờ CQT' },
                      { value: 'issued_with_cqt', label: 'Đã phát hành có mã CQT' },
                      { value: 'issued_pending_cqt', label: 'Đã cấp số, chờ mã CQT' },
                      { value: 'issued_without_cash', label: 'Chưa xác định thanh toán' },
                      { value: 'draft', label: 'Chờ phát hành' },
                      { value: 'failed', label: 'Lỗi phát hành' },
                      { value: 'voided_draft', label: 'Không xuất' },
                      { value: 'adjusted', label: 'Đã điều chỉnh' },
                      { value: 'replaced', label: 'Đã thay thế' },
                      { value: 'cancelled', label: 'Đã hủy' },
                    ]}
                  />
                  <Select
                    aria-label="Lọc theo ứng dụng"
                    value={appFilter}
                    style={{ width: 165 }}
                    onChange={(v: string) => { setAppFilter(v); setUnifiedPage(1); }}
                    options={[
                      { value: 'all', label: 'Tất cả ứng dụng' },
                      ...availableAppCodes.map((code) => ({ value: code, label: code })),
                    ]}
                  />
                  <Select
                    aria-label="Lọc theo Nguồn thu"
                    value={shopFilter}
                    style={{ width: 205 }}
                    onChange={(v: string) => { setShopFilter(v); setUnifiedPage(1); }}
                    options={[
                      { value: 'all', label: 'Tất cả Nguồn thu' },
                      { value: '__none__', label: 'Chưa có Nguồn thu' },
                      ...shopSources.map((s) => ({ value: s.id, label: `${s.code} - ${s.name}` })),
                    ]}
                  />
                  <Input
                    prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                    placeholder="Tìm số HĐ, mã tham chiếu, CQT, người mua, MST..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    onPressEnter={() => { setUnifiedPage(1); void loadSyncedData({ page: 1, search: searchText }); }}
                    style={{ width: 300, borderRadius: 6 }}
                    allowClear
                  />
                  <Button icon={<SearchOutlined />} onClick={() => { setUnifiedPage(1); void loadSyncedData({ page: 1, search: searchText }); }}>
                    Tìm
                  </Button>
                </>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {usingSePay && (
                <Button
                  icon={<UploadOutlined />}
                  onClick={() => {
                    setSepayImportPreview(null);
                    setSepayImportFileName('');
                    setSepayImportOpen(true);
                  }}
                >
                  Nhập
                </Button>
              )}
              <Button icon={<SyncOutlined />} loading={syncingDraftsFromCash} onClick={() => void handleSyncDraftsFromCash()}>
                Tạo nháp từ Thu chi
              </Button>
              <Button icon={<SyncOutlined />} loading={syncingFromSePay} onClick={() => void handleSyncFromSePay()}>
                Đồng bộ từ SePay
              </Button>
              <Button icon={<SyncOutlined />} onClick={() => void loadSyncedData()}>Làm mới</Button>
              <Button icon={<DownloadOutlined />} onClick={exportInvoiceList} disabled={!unifiedRows.length && !filteredData.length}>
                Xuất bảng kê nội bộ
              </Button>
              {(unifiedTotals.apiPendingDraftCount > 0 || unifiedTotals.failedCount > 0) && (
                <>
                <Button
                  disabled={syncedBusy}
                  onClick={() => openNormalizeDraftsModal()}
                >
                  Chuẩn hóa dữ liệu
                </Button>
                <Button
                  icon={<SendOutlined />}
                  disabled={syncedBusy}
                  onClick={() => {
                    const scopeText = appFilter !== 'all' ? `ứng dụng ${appFilter}` : 'tất cả ứng dụng';
                    void openPreIssueReview({
                      mode: 'batch',
                      appCode: appFilter !== 'all' ? appFilter : undefined,
                      limit: 50,
                      title: `Kiểm tra trước khi phát hành tối đa 50 hóa đơn (${scopeText})`,
                    });
                  }}
                >
                  Phát hành nhanh
                </Button>
                </>
              )}
              <Button
                type="primary"
                icon={<SendOutlined />}
                onClick={openBankIssueModal}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Xuất hóa đơn từ ngân hàng
              </Button>
              <Button
                icon={<PlusOutlined />}
                onClick={() => {
                  form.resetFields();
                  setEditingRecord(null);
                  setInvoiceLines([blankInvoiceLine()]);
                  setModalOpen(true);
                }}
              >
                Lập bản nháp nội bộ
              </Button>
            </div>
          </div>

          {listSourceFilter === 'all' && (() => {
            const keySet = new Set(selectedUnifiedKeys.map(String));
            const selectedIssuableIds = unifiedRows
              .filter((r) => keySet.has(r.rowKey) && r.source === 'synced' && r.synced && ['draft', 'failed'].includes(r.synced.status))
              .map((r) => r.synced!.id);
            const selectedReplaceableIds = unifiedRows
              .filter((r) => (
                keySet.has(r.rowKey)
                && r.source === 'synced'
                && r.synced
                && r.synced.status === 'issued'
                && Boolean(r.synced.cqtCode)
                && !(r.links?.replacedByIds && r.links.replacedByIds.length > 0)
              ))
              .map((r) => r.synced!.id);
            return (
            <>
            {(selectedIssuableIds.length > 0 || selectedReplaceableIds.length > 0) && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {selectedIssuableIds.length > 0 && (
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    disabled={syncedBusy}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    onClick={() => {
                      void openPreIssueReview({
                        mode: 'batch',
                        ids: selectedIssuableIds,
                        title: `Kiểm tra trước khi phát hành ${selectedIssuableIds.length} hóa đơn đã chọn`,
                      });
                    }}
                  >
                    Phát hành đã chọn
                  </Button>
                )}
                {selectedReplaceableIds.length > 0 && (
                  <Button
                    disabled={syncedBusy}
                    onClick={() => openBatchReplaceModal(selectedReplaceableIds)}
                  >
                    Thay thế đã chọn
                  </Button>
                )}
              </div>
            )}
            <div className="transparent-table-card">
              <KTable
                rowKey="rowKey"
                loading={unifiedLoading}
                dataSource={unifiedRows}
                rowSelection={{
                  selectedRowKeys: selectedUnifiedKeys,
                  onChange: (keys) => setSelectedUnifiedKeys(keys),
                }}
                locale={{ emptyText: 'Chưa có hóa đơn điện tử hoặc bản nháp.' }}
                columns={[
                  {
                    title: 'Số HĐ hoặc mã tham chiếu',
                    key: 'code',
                    width: 210,
                    render: (_: unknown, row: UnifiedEInvoiceRow) => (
                      <div>
                        <div style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <FileDoneOutlined /> {row.code}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{row.subCode}</div>
                      </div>
                    ),
                  },
                  {
                    title: 'Nguồn thu',
                    key: 'shopSource',
                    width: 175,
                    render: (_: unknown, row: UnifiedEInvoiceRow) => (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {row.hasShopSource && (row.shopCode || row.shopName) ? (
                          <Tag color={row.shopActive === false ? 'error' : 'cyan'}>
                            {`${row.shopCode ? `${row.shopCode}${row.shopName ? ` - ${row.shopName}` : ''}` : row.shopName}${row.shopActive === false ? ' (Ngừng)' : ''}`}
                          </Tag>
                        ) : (
                          <Tag color="error">Chưa có Nguồn thu</Tag>
                        )}
                        {row.salesDocCode && (
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>Đơn: {row.salesDocCode}</span>
                        )}
                      </div>
                    ),
                  },
                  {
                    title: 'Nguồn',
                    key: 'source',
                    width: 135,
                    render: (_: unknown, row: UnifiedEInvoiceRow) => (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <Tag color={row.source === 'synced' ? 'cyan' : 'default'}>
                          {row.sources.length > 1 ? 'Hợp nhất' : row.source === 'synced' ? 'Đồng bộ API' : 'Nháp nội bộ'}
                        </Tag>
                        {row.links?.ledgerEntryKey && (
                          <span style={{ fontSize: 11, color: '#009688' }}>Sổ cái: {row.links.ledgerEntryKey}</span>
                        )}
                      </div>
                    ),
                  },
                  {
                    title: 'Khách hàng và MST',
                    key: 'buyer',
                    render: (_: unknown, row: UnifiedEInvoiceRow) => {
                      const isActive = !['replaced', 'cancelled', 'voided_draft'].includes(row.legalStatus || '')
                        && !(row.links?.replacedByIds && row.links.replacedByIds.length > 0);
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <div style={{ color: row.hasIntermediaryBuyer && isActive ? '#B91C1C' : 'var(--text-primary, #0F172A)' }}>
                            {row.buyerName}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                            MST: {row.buyerTaxCode || 'Không có'}
                            {row.synced?.buyer?.internalUsername ? ` - Tài khoản đối soát: ${row.synced.buyer.internalUsername}` : ''}
                            {row.links?.crmCustomerCode ? ` - CRM: ${row.links.crmCustomerCode}` : ''}
                          </div>
                          {isActive && row.hasIntermediaryBuyer && (
                            <div>
                              <Tag color="error" title="Tên người mua đang ghi là ví điện tử hoặc đơn vị trung gian thanh toán">
                                Cảnh báo đỏ - {row.intermediaryProvider || 'Trung gian thanh toán'}
                              </Tag>
                            </div>
                          )}
                          {isActive && !row.hasIntermediaryBuyer && row.hasNonDefaultBuyerName && !row.buyerTaxCode && (
                            <div>
                              <Tag color="warning" title='Tên người mua khác mặc định "Bán cho người tiêu dùng" và chưa có MST'>
                                Người mua khác mặc định
                              </Tag>
                            </div>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    title: 'Hàng hóa và thuế GTGT',
                    key: 'item',
                    width: 245,
                    render: (_: unknown, row: UnifiedEInvoiceRow) => (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 13 }}>
                          {row.primaryItemName}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                          {row.primaryItemCode ? `${row.primaryItemCode} - ` : ''}
                          {row.primaryUnit || 'Lần'} - VAT {row.primaryVatRate === -2 ? 'KCT' : row.primaryVatRate === -1 ? 'KKKNT' : `${row.primaryVatRate}%`}
                        </div>
                        {row.hasGenericItemName
                          && !['replaced', 'cancelled', 'voided_draft'].includes(row.legalStatus || '')
                          && !(row.links?.replacedByIds && row.links.replacedByIds.length > 0) && (
                          <Tag color="warning" title={row.itemWarnings?.[0]?.message || 'Tên hàng hóa đang là mặc định chung chung'}>
                            Tên mặc định - cần kiểm tra
                          </Tag>
                        )}
                      </div>
                    ),
                  },
                  {
                    title: 'Tổng thanh toán',
                    dataIndex: 'amount',
                    key: 'amount',
                    width: 145,
                    render: (val: number) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{Number(val || 0).toLocaleString('vi-VN')} ₫</span>,
                  },
                  {
                    title: 'Ngày lập',
                    dataIndex: 'date',
                    key: 'date',
                    width: 115,
                    render: (d: string) => <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>{d || 'Chưa cấp'}</span>,
                  },
                  {
                    title: 'Trạng thái',
                    key: 'status',
                    width: 270,
                    render: (_: unknown, row: UnifiedEInvoiceRow) => {
                      const payTag = PAYMENT_STATUS_TAG[row.paymentStatus] || PAYMENT_STATUS_TAG.unpaid;
                      const postTag = POSTING_STATUS_TAG[row.postingStatus] || POSTING_STATUS_TAG.pending;
                      const isUndetermined = row.issuedWithoutCash && !['pending_cash_approval', 'bank_only_no_cash'].includes(row.cashSyncStatus || '');
                      const cashStatusNode = row.paymentDetermination === 'netted_settlement' ? (
                        <Tag color="success">{row.paymentDeterminationLabel || 'Đã đối trừ / cấn trừ sàn'}</Tag>
                      ) : isUndetermined ? (
                        <Tag color="warning" title={row.paymentDeterminationHint || ''}>
                          {row.paymentDeterminationLabel || 'Chưa xác định cách thanh toán'}
                        </Tag>
                      ) : row.cashSyncStatus === 'synced' ? (
                        <Tag color="success">
                          {row.links?.cashTransactionCode ? `Đã thu chi (${row.links.cashTransactionCode})` : 'Đã đồng bộ thu chi'}
                        </Tag>
                      ) : row.cashSyncStatus === 'pending_cash_approval' ? (
                        <Tag color="processing">Thu chi chờ duyệt</Tag>
                      ) : row.cashSyncStatus === 'bank_only_no_cash' ? (
                        <Tag color="warning">Có ngân hàng, chưa thu chi</Tag>
                      ) : (
                        <Tag color="default">Chưa gắn ngân hàng và thu chi</Tag>
                      );
                      const showSeparatePayTag = !isUndetermined && row.paymentDetermination !== 'netted_settlement';
                      if (row.source === 'synced' && row.synced) {
                        const meta = getSyncedEInvoiceStatusMeta(row.synced);
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <Tag color={meta.color}>{meta.label}</Tag>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                              {cashStatusNode}
                              {showSeparatePayTag && <Tag color={payTag.color}>{payTag.label}</Tag>}
                              <Tag color={postTag.color}>{postTag.label}</Tag>
                            </div>
                            {row.links?.parentInvoiceNumber && (
                              <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                                Thay thế cho số {row.links.parentInvoiceNumber}
                              </div>
                            )}
                            {row.synced.status === 'failed' && row.synced.lastError && (
                              <div style={{ fontSize: 11.5, color: '#DC2626' }}>{row.synced.lastError}</div>
                            )}
                          </div>
                        );
                      }
                      const inv = row.internal!;
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {inv.externalStatus === 'CQT đã cấp mã'
                            ? <Tag color="success">CQT đã xác nhận</Tag>
                            : inv.status === 'Đã hủy'
                              ? <Tag color="error">Đã hủy nội bộ</Tag>
                              : inv.status.includes('phát hành')
                                ? <Tag color="warning">Dữ liệu cũ - Chưa xác minh CQT</Tag>
                                : <Tag color="warning">Nháp nội bộ - Chưa phát hành</Tag>}
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {cashStatusNode}
                            {showSeparatePayTag && <Tag color={payTag.color}>{payTag.label}</Tag>}
                            <Tag color={postTag.color}>{postTag.label}</Tag>
                          </div>
                        </div>
                      );
                    },
                  },
                  {
                    title: 'Thao tác',
                    key: 'actions',
                    width: 300,
                    render: (_: unknown, row: UnifiedEInvoiceRow) => {
                      if (row.source === 'synced' && row.synced) {
                        const inv = row.synced;
                        const linkedBankTxId = row.links?.bankTxId;
                        const linkedBankId = row.links?.bankAccountId;
                        const missingShopOrFlow = !row.hasShopSource || row.shopActive === false || !row.readyToIssue;
                        const blockedByCashGate = ['draft', 'failed'].includes(inv.status) && missingShopOrFlow;
                        const blockReason = !row.hasShopSource || row.shopActive === false
                          ? 'Bắt buộc gắn Nguồn thu đang hoạt động trước khi phát hành.'
                          : row.hasValidSourceDoc === false
                            ? 'Bắt buộc có Chứng từ bán hàng hoặc Sao kê ngân hàng -> Phiếu Thu hoàn thành.'
                            : 'Chỉ được phát hành sau khi đồng bộ đầy đủ dữ liệu Nguồn thu và chứng từ nguồn.';
                        return (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                            {row.cashSyncStatus === 'bank_only_no_cash' && linkedBankTxId && (
                              <Button
                                disabled={syncedBusy}
                                onClick={() => void handlePostBankTxForInvoice(linkedBankTxId, linkedBankId)}
                              >
                                Ghi thu chi
                              </Button>
                            )}
                            {['draft', 'failed'].includes(inv.status) && (
                              <>
                                <Button
                                  icon={<EditOutlined />}
                                  disabled={syncedBusy}
                                  onClick={() => openSyncedDraftEditor(inv)}
                                >
                                  Sửa
                                </Button>
                                <Button
                                  type="primary"
                                  icon={<SendOutlined />}
                                  disabled={syncedBusy || blockedByCashGate}
                                  title={blockedByCashGate ? blockReason : 'Phát hành hóa đơn lên SePay'}
                                  style={blockedByCashGate ? undefined : { backgroundColor: '#009688', borderColor: '#009688' }}
                                  onClick={() => handleSyncedAction(inv, 'issue')}
                                >
                                  Phát hành
                                </Button>
                              </>
                            )}
                            {inv.status === 'voided_draft' && <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Không xuất HĐ</span>}
                            {inv.status === 'issued' && (
                              <>
                                <Button
                                  disabled={syncedBusy}
                                  onClick={() => {
                                    const first: any = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items[0] : {};
                                    setSyncedReason('');
                                    setSyncedReasonItemName(String(first.item_name || first.name || ''));
                                    setSyncedReasonUnit(String(first.unit || ''));
                                    setSyncedReasonVatRate(String(first.tax_rate ?? inv.vatRate ?? ''));
                                    setSyncedReasonModal({ id: inv.id, referenceCode: inv.referenceCode, action: 'adjust' });
                                  }}
                                >
                                  Điều chỉnh
                                </Button>
                                <Button
                                  disabled={syncedBusy}
                                  onClick={() => {
                                    const first: any = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items[0] : {};
                                    setSyncedReason('');
                                    setSyncedReasonItemName(String(first.item_name || first.name || ''));
                                    setSyncedReasonUnit(String(first.unit || ''));
                                    setSyncedReasonVatRate(String(first.tax_rate ?? inv.vatRate ?? ''));
                                    setSyncedReasonResetBuyer(true);
                                    setSyncedReasonModal({ id: inv.id, referenceCode: inv.referenceCode, action: 'replace' });
                                  }}
                                >
                                  Thay thế
                                </Button>
                              </>
                            )}
                            {inv.pdfUrl && <Button onClick={() => void openStoredEInvoiceFile(inv.id, 'pdf')}>PDF</Button>}
                            {inv.xmlUrl && <Button onClick={() => void openStoredEInvoiceFile(inv.id, 'xml')}>XML</Button>}
                            <Button
                              icon={<LinkOutlined />}
                              onClick={() => setInspectingLinkTarget({
                                entityType: 'tax_hub_einvoice',
                                entityId: inv.id,
                                title: `Liên kết hóa đơn ${inv.invoiceNumber || inv.referenceCode}`,
                              })}
                            >
                              Xem liên kết
                            </Button>
                          </div>
                        );
                      }
                      const record = row.internal!;
                      return (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {record.status === 'Hóa đơn nháp' && <Button icon={<EditOutlined />} onClick={() => openDraftEditor(record)}>Sửa nháp</Button>}
                          {record.status === 'Hóa đơn nháp' && <Button icon={<CopyOutlined />} onClick={() => copyDraft(record)}>Sao chép</Button>}
                          <Button icon={<EyeOutlined />} onClick={() => setPreviewRecord(record)}>Xem</Button>
                          <Button icon={<FilePdfOutlined />} onClick={() => exportInvoicePdf(record)}>PDF nháp</Button>
                          <Button
                            icon={<LinkOutlined />}
                            onClick={() => setInspectingLinkTarget({
                              entityType: 'finance_einvoice',
                              entityId: record.key,
                              title: `Liên kết hóa đơn ${record.invoiceNumber || record.key}`,
                            })}
                          >
                            Xem liên kết
                          </Button>
                          {record.status === 'Hóa đơn nháp' && <Button danger icon={<DeleteOutlined />} aria-label={`Xóa bản nháp ${record.invoiceNumber}`} title="Xóa bản nháp" onClick={() => void deleteDraft(record)} />}
                        </div>
                      );
                    },
                  },
                ]}
                pagination={false}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
              <span>
                Hiển thị {unifiedRows.length} / {unifiedPagination.total} hóa đơn hợp nhất (Trang {unifiedPagination.page} / {unifiedPagination.totalPages})
                {unifiedTotals.deduplicatedCount > 0 ? ` - Đã khử trùng ${unifiedTotals.deduplicatedCount} bản ghi giữa Tax Hub và sổ nội bộ` : ''}
              </span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Select
                  value={unifiedPageSize}
                  style={{ width: 138 }}
                  onChange={(val: number) => { setUnifiedPageSize(val); setUnifiedPage(1); }}
                  options={[10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((size) => ({ value: size, label: `${size} / trang` }))}
                />
                <Button disabled={unifiedLoading || unifiedPagination.page <= 1} onClick={() => setUnifiedPage((p) => Math.max(1, p - 1))}>Trang trước</Button>
                <Button disabled={unifiedLoading || unifiedPagination.page >= unifiedPagination.totalPages} onClick={() => setUnifiedPage((p) => Math.min(unifiedPagination.totalPages, p + 1))}>Trang sau</Button>
              </div>
            </div>
            </>
            );
          })()}

          {listSourceFilter === 'synced' && (
            <SyncedEInvoiceQueue showEmpty onChanged={() => void loadSyncedData()} />
          )}

          {listSourceFilter === 'internal' && (
            <div className="transparent-table-card">
              <KTable
                dataSource={filteredData}
                locale={{ emptyText: 'Chưa có bản nháp nội bộ.' }}
                columns={[
                  {
                    title: 'Mã bản ghi',
                    dataIndex: 'invoiceNumber',
                    key: 'invoiceNumber',
                    render: (num: string) => (
                      <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <FileDoneOutlined /> {num}
                      </span>
                    ),
                  },
                  {
                    title: 'Ký hiệu và mẫu',
                    key: 'sym',
                    render: (_: any, r: EInvoice) => <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{[r.templateCode, r.symbol].filter(Boolean).join(' - ') || 'Chưa gắn mẫu'}</span>,
                  },
                  {
                    title: 'Khách hàng và MST',
                    key: 'buyer',
                    render: (_: any, r: EInvoice) => {
                      const interProv = detectIntermediaryBuyerClient(r.buyerName || '');
                      const nonDef = !interProv && isNonDefaultBuyerClient(r.buyerName || '') && !r.buyerTaxCode;
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <div style={{ color: interProv ? '#B91C1C' : 'var(--text-primary, #0F172A)' }}>{r.buyerName}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>MST: {r.buyerTaxCode || 'Chưa khai báo'}</div>
                          {interProv && <div><Tag color="error">Cảnh báo đỏ - {interProv}</Tag></div>}
                          {nonDef && <div><Tag color="warning">Người mua khác mặc định</Tag></div>}
                        </div>
                      );
                    },
                  },
                  {
                    title: 'Tổng thanh toán',
                    dataIndex: 'finalAmount',
                    key: 'finalAmount',
                    render: (val: number) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{Number(val || 0).toLocaleString('vi-VN')} ₫</span>,
                  },
                  {
                    title: 'Ngày lập',
                    dataIndex: 'issueDate',
                    key: 'issueDate',
                    render: (d: string) => <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{d}</span>,
                  },
                  {
                    title: 'Trạng thái',
                    dataIndex: 'status',
                    key: 'status',
                    render: (status: string, record: EInvoice) => (
                      <Tag color={record.externalStatus === 'CQT đã cấp mã' ? 'success' : status === 'Đã hủy' ? 'error' : 'warning'}>
                        {record.externalStatus === 'CQT đã cấp mã' ? 'CQT đã xác nhận' : status.includes('phát hành') ? 'Dữ liệu cũ - Chưa xác minh CQT' : status === 'Hóa đơn nháp' ? 'Nháp nội bộ - Chưa phát hành' : status}
                      </Tag>
                    ),
                  },
                  {
                    title: 'Thao tác',
                    key: 'actions',
                    render: (_: unknown, record: EInvoice) => (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {record.status === 'Hóa đơn nháp' && <Button icon={<EditOutlined />} onClick={() => openDraftEditor(record)}>Sửa nháp</Button>}
                        {record.status === 'Hóa đơn nháp' && <Button icon={<CopyOutlined />} onClick={() => copyDraft(record)}>Sao chép</Button>}
                        <Button icon={<EyeOutlined />} onClick={() => setPreviewRecord(record)}>Xem</Button>
                        <Button icon={<FilePdfOutlined />} onClick={() => exportInvoicePdf(record)}>PDF nháp</Button>
                      </div>
                    ),
                  },
                ]}
                pagination={{ pageSize: 10 }}
              />
            </div>
          )}
        </div>
      )}

      <Modal
        title={editingSyncedDraft ? `Sửa bản nháp ${editingSyncedDraft.referenceCode}` : 'Sửa bản nháp hóa đơn'}
        open={Boolean(editingSyncedDraft)}
        onCancel={() => !syncedBusy && setEditingSyncedDraft(null)}
        footer={null}
        width={760}
      >
        <Form form={syncedDraftForm} layout="vertical" onFinish={submitSyncedDraftEditor} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, alignItems: 'end', marginBottom: 14 }}>
            <Form.Item name="shopId" label="Nguồn thu" rules={[{ required: true, message: 'Chọn Nguồn thu cho hóa đơn' }]} style={{ marginBottom: 0 }}>
              <ShopSourceSelect
                allowClear
                placeholder="Chọn nguồn thu"
                onChange={(sid) => setEditingSyncedShopId(sid || '')}
              />
            </Form.Item>
            <Button
              disabled={!editingSyncedShopId}
              onClick={() => {
                const shop = shopSources.find((s) => s.id === editingSyncedShopId);
                if (!shop) return;
                syncedDraftForm.setFieldsValue({
                  ...(shop.defaultItemName ? { itemName: shop.defaultItemName } : {}),
                  ...(shop.defaultItemCode ? { itemCode: shop.defaultItemCode } : {}),
                  ...(shop.defaultUnit ? { unit: shop.defaultUnit } : {}),
                  ...(shop.defaultVatRate !== undefined && shop.defaultVatRate !== null ? { vatRate: String(shop.defaultVatRate) } : {}),
                });
              }}
            >
              Điền theo Nguồn thu
            </Button>
          </div>
          {(() => {
            const interProv = detectIntermediaryBuyerClient(watchedSyncedBuyer);
            if (interProv) {
              return (
                <div style={{ marginBottom: 14 }}>
                  <Alert
                    type="error"
                    showIcon
                    message={`Không dùng tên ví thanh toán (${interProv}) làm người mua`}
                  />
                </div>
              );
            }
            if (isNonDefaultBuyerClient(watchedSyncedBuyer)) {
              return (
                <div style={{ marginBottom: 14 }}>
                  <Alert
                    type="warning"
                    showIcon
                    message='Tên người mua khác mặc định "Bán cho người tiêu dùng"'
                  />
                </div>
              );
            }
            return null;
          })()}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 14 }}>
            <Form.Item name="buyerType" label="Đối tượng mua" style={{ marginBottom: 0 }}>
              <Select options={[{ value: 'individual', label: 'Cá nhân / Người tiêu dùng' }, { value: 'organization', label: 'Doanh nghiệp / Tổ chức' }]} />
            </Form.Item>
            <Form.Item name="buyerName" label="Tên người mua / đơn vị" rules={[{ required: true, message: 'Nhập tên người mua' }]} style={{ marginBottom: 0 }}>
              <Input placeholder="Bán cho người tiêu dùng" onChange={(e) => setWatchedSyncedBuyer(e.target.value)} />
            </Form.Item>
            <Form.Item name="buyerTaxCode" label="Mã số thuế" style={{ marginBottom: 0 }}>
              <Input placeholder="Mã số thuế nếu có" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14, marginTop: 14 }}>
            <Form.Item name="buyerAddress" label="Địa chỉ người mua" style={{ marginBottom: 0 }}>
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
            <Button disabled={syncedBusy} onClick={() => setEditingSyncedDraft(null)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={syncedBusy} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu thay đổi</Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title={preIssueTarget?.title || 'Kiểm tra trước khi phát hành hóa đơn điện tử'}
        open={preIssueModalOpen}
        onCancel={() => !syncedBusy && setPreIssueModalOpen(false)}
        footer={null}
        width={760}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          {preIssueLoading ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted, #64748B)' }}>
              Đang kiểm tra tên hàng hóa, thuế suất và điều kiện pháp lý trước khi gửi CQT...
            </div>
          ) : preIssueCheck ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Tag color="cyan">Số lượng gửi: {preIssueCheck.totalCandidates} hóa đơn</Tag>
                {preIssueCheck.vatDistribution.map((v) => (
                  <Tag key={v.vatRate} color={v.vatRate === 8 ? 'processing' : 'default'}>
                    Thuế GTGT {v.vatRate === -2 ? 'KCT' : v.vatRate === -1 ? 'KKKNT' : `${v.vatRate}%`}: {v.count} hóa đơn
                  </Tag>
                ))}
              </div>
              {(preIssueCheck.blockingCount || 0) > 0 && (
                <Alert
                  type="error"
                  showIcon
                  message={`Bị chặn phát hành (${preIssueCheck.blockingCount}/${preIssueCheck.totalCandidates} hóa đơn chưa đủ điều kiện Nguồn thu hoặc chứng từ nguồn)`}
                  description={(
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {(preIssueCheck.blockingReasons || []).map((reason, idx) => (
                        <div key={idx}>{reason}</div>
                      ))}
                    </div>
                  )}
                />
              )}
              {(preIssueCheck.intermediaryBuyerCount || 0) > 0 && (
                <Alert
                  type="error"
                  showIcon
                  message={`${preIssueCheck.intermediaryBuyerCount}/${preIssueCheck.totalCandidates} hóa đơn ghi nhầm tên ví thanh toán`}
                />
              )}
              {preIssueCheck.warnings.length > 0 && (
                <Alert
                  type={(preIssueCheck.intermediaryBuyerCount || 0) > 0 ? 'error' : 'warning'}
                  showIcon
                  message={preIssueCheck.genericItemCount > 0
                    ? `Phát hiện ${preIssueCheck.genericItemCount}/${preIssueCheck.totalCandidates} hóa đơn chưa có tên hàng hóa cụ thể`
                    : (preIssueCheck.nonDefaultBuyerCount || 0) > 0
                      ? `Phát hiện ${preIssueCheck.nonDefaultBuyerCount}/${preIssueCheck.totalCandidates} hóa đơn có tên người mua khác mặc định "Bán cho người tiêu dùng"`
                      : 'Phát hiện chênh lệch cần kiểm tra trước khi phát hành'}
                  description={(
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {preIssueCheck.warnings.map((w, idx) => (
                        <div key={idx}>{w}</div>
                      ))}
                      {preIssueCheck.dominantSpecificItem && (
                        <div>
                          Mặt hàng hay xuất gần đây của doanh nghiệp: {preIssueCheck.dominantSpecificItem.itemName} (mã {preIssueCheck.dominantSpecificItem.itemCode}, VAT {preIssueCheck.dominantSpecificItem.vatRate}%).
                        </div>
                      )}
                    </div>
                  )}
                />
              )}
              <div className="transparent-table-card">
                <KTable
                  rowKey="id"
                  dataSource={preIssueCheck.sampleCandidates}
                  pagination={false}
                  locale={{ emptyText: 'Không có bản nháp hợp lệ.' }}
                  columns={[
                    { title: 'Mã tham chiếu', dataIndex: 'referenceCode', key: 'ref', width: 155 },
                    {
                      title: 'Người mua',
                      key: 'buyer',
                      width: 190,
                      render: (_: any, c: any) => (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={{ color: c.hasIntermediaryBuyer ? '#B91C1C' : 'var(--text-primary, #0F172A)' }}>
                            {c.buyerName || DEFAULT_CONSUMER_BUYER_NAME}
                          </span>
                          {c.hasShopSource === false && <Tag color="error">Thiếu Nguồn thu</Tag>}
                          {c.hasValidSourceDoc === false && <Tag color="error">Thiếu chứng từ nguồn</Tag>}
                          {c.hasIntermediaryBuyer && <Tag color="error">Sai người mua - {c.intermediaryProvider || 'Trung gian'}</Tag>}
                          {!c.hasIntermediaryBuyer && c.hasNonDefaultBuyerName && <Tag color="warning">Khác mặc định</Tag>}
                        </div>
                      ),
                    },
                    {
                      title: 'Hàng hóa, dịch vụ',
                      key: 'item',
                      render: (_: any, c: any) => (
                        <div>
                          <div>{c.primaryItemName}</div>
                          {c.hasGenericItemName && <Tag color="warning">Tên mặc định</Tag>}
                        </div>
                      ),
                    },
                    {
                      title: 'Thuế GTGT',
                      dataIndex: 'primaryVatRate',
                      key: 'vat',
                      width: 85,
                      render: (v: number) => `${v}%`,
                    },
                    {
                      title: 'Số tiền',
                      dataIndex: 'totalAmount',
                      key: 'amt',
                      width: 115,
                      render: (v: number) => `${Number(v || 0).toLocaleString('vi-VN')} ₫`,
                    },
                  ]}
                />
              </div>
              {preIssueCheck.requiresConfirmation && (
                <Checkbox
                  checked={preIssueConfirmed}
                  onChange={(e: any) => setPreIssueConfirmed(Boolean(e?.target?.checked))}
                >
                  Tôi xác nhận đã kiểm tra đúng tên người mua, tên hàng hóa dịch vụ và thuế suất GTGT trên các hóa đơn này
                </Checkbox>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Button
                  disabled={syncedBusy}
                  onClick={() => {
                    setPreIssueModalOpen(false);
                    openNormalizeDraftsModal(preIssueTarget?.ids);
                  }}
                >
                  Sửa tên hàng hóa và thuế suất bản nháp
                </Button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button disabled={syncedBusy} onClick={() => setPreIssueModalOpen(false)}>Hủy</Button>
                  <Button
                    type="primary"
                    loading={syncedBusy}
                    disabled={(preIssueCheck.blockingCount || 0) > 0 || preIssueCheck.totalCandidates === 0 || (preIssueCheck.requiresConfirmation && !preIssueConfirmed)}
                    style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    onClick={() => void confirmAndRunPreIssue()}
                  >
                    Gửi phát hành CQT
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </Modal>

      <Modal
        title="Cập nhật hàng loạt bản nháp hóa đơn"
        open={normalizeModalOpen}
        onCancel={() => !syncedBusy && setNormalizeModalOpen(false)}
        footer={null}
        width={680}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Chỉ áp dụng cho hóa đơn nháp hoặc lỗi chưa phát hành (giữ nguyên tổng tiền thanh toán; tuyệt đối không sửa hóa đơn đã cấp mã CQT). Tự động chuẩn hóa tên người mua theo NĐ 254/2026/NĐ-CP.
          </div>
          {warningSummary.suggestions.length > 0 && (
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Chọn nhanh từ lịch sử xuất hóa đơn hoặc danh mục dịch vụ</div>
              <Select
                allowClear
                placeholder="Chọn mặt hàng gợi ý để điền nhanh"
                style={{ width: '100%' }}
                options={warningSummary.suggestions.map((s) => ({
                  value: `${s.itemName}:::${s.itemCode}:::${s.unit}:::${s.vatRate}`,
                  label: `${s.itemName} (${s.itemCode} - ${s.unit} - VAT ${s.vatRate}%${s.count > 0 ? ` - ${s.count} HĐ` : ''})`,
                }))}
                onChange={(val: string) => {
                  if (!val) return;
                  const [name, code, unit, vat] = String(val).split(':::');
                  setNormalizeItemName(name || '');
                  setNormalizeItemCode(code || '');
                  setNormalizeUnit(unit || '');
                  if (vat !== undefined && vat !== '') setNormalizeVatRate(vat);
                }}
              />
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên hàng hóa, dịch vụ mới</div>
              <Input
                value={normalizeItemName}
                onChange={(e: any) => setNormalizeItemName(e.target.value)}
                placeholder="Để trống nếu chỉ chuẩn hóa người mua"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã hàng</div>
              <Input
                value={normalizeItemCode}
                onChange={(e: any) => setNormalizeItemCode(e.target.value)}
                placeholder="DV1"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính</div>
              <Input
                value={normalizeUnit}
                onChange={(e: any) => setNormalizeUnit(e.target.value)}
                placeholder="Lần, Gói..."
              />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14, alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế suất GTGT</div>
              <Select
                value={normalizeVatRate}
                style={{ width: '100%' }}
                onChange={(v: string) => setNormalizeVatRate(v || 'keep')}
                options={[
                  { value: 'keep', label: 'Giữ nguyên thuế suất hiện tại' },
                  { value: '8', label: '8% (NĐ 174/2025/NĐ-CP)' },
                  { value: '10', label: '10%' },
                  { value: '5', label: '5%' },
                  { value: '0', label: '0%' },
                  { value: '-2', label: 'Không chịu thuế' },
                ]}
              />
            </div>
            <div style={{ paddingTop: 20 }}>
              <Checkbox
                checked={normalizeOnlyGeneric}
                onChange={(e: any) => setNormalizeOnlyGeneric(Boolean(e?.target?.checked))}
              >
                Chỉ đổi tên đối với bản nháp đang dùng tên chung chung
              </Checkbox>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={syncedBusy} onClick={() => setNormalizeModalOpen(false)}>Hủy</Button>
            <Button type="primary" loading={syncedBusy} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void submitNormalizeDrafts()}>
              Áp dụng cho bản nháp
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        title={`Thay thế hàng loạt ${batchReplaceTargetIds.length} hóa đơn đã phát hành`}
        open={batchReplaceModalOpen}
        onCancel={() => !syncedBusy && setBatchReplaceModalOpen(false)}
        footer={null}
        width={680}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Hệ thống sẽ lập hóa đơn thay thế mới qua SePay eInvoice (giữ nguyên tổng tiền thanh toán và lưu lịch sử hóa đơn gốc). Mỗi hóa đơn thay thế dùng 1 số trong gói hóa đơn.
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do thay thế</div>
            <Input value={batchReplaceReason} onChange={(e: any) => setBatchReplaceReason(e.target.value)} />
          </div>
          {warningSummary.suggestions.length > 0 && (
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Chọn nhanh mặt hàng từ lịch sử xuất</div>
              <Select
                allowClear
                placeholder="Chọn mặt hàng để thay thế"
                style={{ width: '100%' }}
                options={warningSummary.suggestions.map((s) => ({
                  value: `${s.itemName}:::${s.itemCode}:::${s.unit}:::${s.vatRate}`,
                  label: `${s.itemName} (${s.itemCode} - ${s.unit} - VAT ${s.vatRate}%)`,
                }))}
                onChange={(val: string) => {
                  if (!val) return;
                  const [name, code, unit, vat] = String(val).split(':::');
                  setBatchReplaceItemName(name || '');
                  setBatchReplaceItemCode(code || '');
                  setBatchReplaceUnit(unit || '');
                  if (vat !== undefined && vat !== '') setBatchReplaceVatRate(vat);
                }}
              />
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên hàng hóa mới</div>
              <Input value={batchReplaceItemName} onChange={(e: any) => setBatchReplaceItemName(e.target.value)} placeholder="Giữ nguyên hoặc nhập mới" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã hàng</div>
              <Input value={batchReplaceItemCode} onChange={(e: any) => setBatchReplaceItemCode(e.target.value)} placeholder="DV1" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính</div>
              <Input value={batchReplaceUnit} onChange={(e: any) => setBatchReplaceUnit(e.target.value)} placeholder="Lần" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế GTGT mới</div>
              <Select
                value={batchReplaceVatRate}
                style={{ width: '100%' }}
                onChange={(v: string) => setBatchReplaceVatRate(v || '10')}
                options={[
                  { value: '8', label: '8%' },
                  { value: '10', label: '10%' },
                  { value: '5', label: '5%' },
                  { value: '0', label: '0%' },
                  { value: '-2', label: 'Không chịu thuế' },
                ]}
              />
            </div>
          </div>
          <Checkbox
            checked={batchReplaceResetBuyer}
            onChange={(e: any) => setBatchReplaceResetBuyer(Boolean(e?.target?.checked))}
          >
            Đặt lại tên người mua thành "Bán cho người tiêu dùng" (xóa tên Ví MoMo, ShopeePay, ZaloPay / Zion nếu hóa đơn gốc bị ghi sai)
          </Checkbox>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={syncedBusy} onClick={() => setBatchReplaceModalOpen(false)}>Hủy</Button>
            <Button type="primary" loading={syncedBusy} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void submitBatchReplaceModal()}>
              Bắt đầu thay thế hàng loạt
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        title={syncedReasonModal?.action === 'replace' ? `Thay thế hóa đơn ${syncedReasonModal.referenceCode}` : `Điều chỉnh hóa đơn ${syncedReasonModal?.referenceCode || ''}`}
        open={Boolean(syncedReasonModal)}
        onCancel={() => !syncedBusy && setSyncedReasonModal(null)}
        footer={null}
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            {syncedReasonModal?.action === 'replace'
              ? 'Yêu cầu thay thế sẽ được gửi tới nhà cung cấp hóa đơn điện tử để lập hóa đơn thay thế theo quy định.'
              : 'Yêu cầu điều chỉnh sẽ được gửi tới nhà cung cấp hóa đơn điện tử để lập hóa đơn điều chỉnh theo quy định.'}
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do</div>
            <Input
              value={syncedReason}
              onChange={(e: any) => setSyncedReason(e.target.value)}
              placeholder={syncedReasonModal?.action === 'replace' ? 'Nhập lý do thay thế hóa đơn' : 'Nhập lý do điều chỉnh hóa đơn'}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Tên hàng hóa, dịch vụ mới</div>
            <Input
              value={syncedReasonItemName}
              onChange={(e: any) => setSyncedReasonItemName(e.target.value)}
              placeholder="Giữ nguyên hoặc nhập tên hàng hóa, dịch vụ mới"
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính</div>
              <Input
                value={syncedReasonUnit}
                onChange={(e: any) => setSyncedReasonUnit(e.target.value)}
                placeholder="Gói, Lần..."
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế suất GTGT</div>
              <Select
                value={syncedReasonVatRate || undefined}
                placeholder="Giữ theo hóa đơn gốc"
                style={{ width: '100%' }}
                onChange={(val: string) => setSyncedReasonVatRate(val || '')}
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
          {syncedReasonModal?.action === 'replace' && (
            <Checkbox
              checked={syncedReasonResetBuyer}
              onChange={(e: any) => setSyncedReasonResetBuyer(Boolean(e?.target?.checked))}
            >
              Đặt lại tên người mua thành "Bán cho người tiêu dùng" trên hóa đơn thay thế
            </Checkbox>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={syncedBusy} onClick={() => setSyncedReasonModal(null)}>Hủy</Button>
            <Button type="primary" loading={syncedBusy} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void submitSyncedReason()}>Gửi nhà cung cấp</Button>
          </div>
        </div>
      </Modal>

      <Modal
        title="Xuất hóa đơn từ giao dịch ngân hàng và thu chi"
        open={bankIssueModalOpen}
        onCancel={() => !bankIssueSubmitting && setBankIssueModalOpen(false)}
        footer={null}
        width={780}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tài khoản ngân hàng</span>
              <Select
                allowClear
                value={selectedIssueBankId || undefined}
                placeholder={bankCandidatesLoading ? 'Đang tải ngân hàng...' : 'Tất cả tài khoản ngân hàng'}
                style={{ width: '100%' }}
                onChange={(val: string) => {
                  const nextId = val || '';
                  setSelectedIssueBankId(nextId);
                  setSelectedBankTxId('');
                  setSelectedBankCandidateCache(null);
                  setBankCandidatesPage(1);
                  void loadBankCandidates(nextId, { page: 1, pageSize: bankCandidatesPageSize, search: bankCandidatesSearch });
                }}
                options={[
                  { value: '', label: 'Tất cả tài khoản ngân hàng' },
                  ...bankAccountsForIssue.map((b) => ({
                    value: b.id,
                    label: b.displayName || `${b.bankName}${b.accountNumber ? ` - ${b.accountNumber}` : ''}`,
                  })),
                ]}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                {`Giao dịch ngân hàng chưa xuất hóa đơn (Trang ${bankCandidatesPage}/${bankCandidatesTotalPages} - Tổng ${bankCandidatesTotal.toLocaleString('vi-VN')})`}
              </span>
              <Select
                showSearch
                optionFilterProp="label"
                value={selectedBankTxId || undefined}
                placeholder={bankCandidatesLoading ? 'Đang tải giao dịch trang 1...' : bankCandidates.length ? 'Chọn giao dịch tiền vào từ ngân hàng' : 'Không có giao dịch ngân hàng phù hợp'}
                style={{ width: '100%' }}
                onChange={(val: string) => {
                  const id = val || '';
                  setSelectedBankTxId(id);
                  const found = bankCandidates.find((item) => item.bankTxId === id) || null;
                  if (found) {
                    setSelectedBankCandidateCache(found);
                    if (found.shopId) {
                      setBankSelectedShopId(found.shopId);
                      bankIssueForm.setFieldsValue({
                        shopId: found.shopId,
                        ...(found.shopDefaultItemName ? { itemName: found.shopDefaultItemName } : {}),
                        ...(found.shopDefaultUnit ? { unit: found.shopDefaultUnit } : {}),
                        ...(found.shopDefaultVatRate !== undefined && found.shopDefaultVatRate !== null ? { vatRate: found.shopDefaultVatRate } : {}),
                      });
                    }
                  }
                }}
                options={[
                  ...(selectedBankCandidateCache && selectedBankCandidateCache.bankTxId === selectedBankTxId && !bankCandidates.some((c) => c.bankTxId === selectedBankTxId)
                    ? [selectedBankCandidateCache]
                    : []),
                  ...bankCandidates,
                ].map((c) => ({
                  value: c.bankTxId,
                  label: `${c.transactionDate} - +${Number(c.amount || 0).toLocaleString('vi-VN')} ₫ - ${c.paymentCode || c.bankTxId.slice(0, 8)} - ${c.cashSynced ? `Đã thu chi (${c.cashTransactionCode})` : 'Chưa thu chi'}${c.invoiceStatus === 'draft' ? ' - Nháp chờ xuất' : ''}`,
                }))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 220 }}>
              <Input
                placeholder="Tìm mã thanh toán, nội dung chuyển khoản..."
                value={bankCandidatesSearch}
                onChange={(e) => setBankCandidatesSearch(e.target.value)}
                onPressEnter={() => void loadBankCandidates(selectedIssueBankId, { page: 1, pageSize: bankCandidatesPageSize, search: bankCandidatesSearch })}
                allowClear
              />
              <Button
                loading={bankCandidatesLoading}
                onClick={() => void loadBankCandidates(selectedIssueBankId, { page: 1, pageSize: bankCandidatesPageSize, search: bankCandidatesSearch })}
              >
                Tìm
              </Button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Select
                style={{ width: 120 }}
                value={bankCandidatesPageSize}
                onChange={(size: number) => {
                  const nextSize = Number(size || 20);
                  setBankCandidatesPage(1);
                  setBankCandidatesPageSize(nextSize);
                  void loadBankCandidates(selectedIssueBankId, { page: 1, pageSize: nextSize, search: bankCandidatesSearch });
                }}
                options={[
                  { value: 10, label: '10 dòng/trang' },
                  { value: 20, label: '20 dòng/trang' },
                  { value: 50, label: '50 dòng/trang' },
                  { value: 100, label: '100 dòng/trang' },
                ]}
              />
              <Button
                disabled={bankCandidatesLoading || bankCandidatesPage <= 1}
                onClick={() => void loadBankCandidates(selectedIssueBankId, { page: bankCandidatesPage - 1, pageSize: bankCandidatesPageSize, search: bankCandidatesSearch })}
              >
                Trang trước
              </Button>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', whiteSpace: 'nowrap' }}>
                {`${bankCandidatesPage} / ${bankCandidatesTotalPages}`}
              </span>
              <Button
                disabled={bankCandidatesLoading || bankCandidatesPage >= bankCandidatesTotalPages}
                onClick={() => void loadBankCandidates(selectedIssueBankId, { page: bankCandidatesPage + 1, pageSize: bankCandidatesPageSize, search: bankCandidatesSearch })}
              >
                Trang sau
              </Button>
            </div>
          </div>

          {selectedBankCandidate && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                <Tag color="cyan">{selectedBankCandidate.bankAccountName}{selectedBankCandidate.accountNumber ? ` - ${selectedBankCandidate.accountNumber}` : ''}</Tag>
                <span>Số tiền: {Number(selectedBankCandidate.amount || 0).toLocaleString('vi-VN')} ₫</span>
                <span>Ngày: {selectedBankCandidate.transactionDate}</span>
                {selectedBankCandidate.cashSynced ? (
                  <Tag color="success">Đã thu chi ({selectedBankCandidate.cashTransactionCode})</Tag>
                ) : (
                  <Tag color="warning">Chưa có phiếu thu chi hoàn thành</Tag>
                )}
                {bankSelectedShopId || selectedBankCandidate.shopId ? (
                  <Tag color="success">{`Nguồn thu: ${selectedBankCandidate.shopCode || selectedBankCandidate.shopName || 'Đã chọn'}`}</Tag>
                ) : (
                  <Tag color="error">Chưa gắn Nguồn thu</Tag>
                )}
              </div>
              {!selectedBankCandidate.cashSynced && (
                <Button
                  loading={syncedBusy}
                  onClick={() => void handlePostBankTxForInvoice(selectedBankCandidate.bankTxId, selectedBankCandidate.bankAccountId)}
                >
                  Ghi thu chi ngay
                </Button>
              )}
            </div>
          )}

          <Form form={bankIssueForm} layout="vertical">
            <Form.Item
              name="shopId"
              label="Nguồn thu"
              rules={[{ required: true, message: 'Bắt buộc chọn Nguồn thu đang hoạt động' }]}
              style={{ marginBottom: 14 }}
            >
              <ShopSourceSelect
                allowClear
                placeholder="Chọn Nguồn thu cho giao dịch ngân hàng này"
                onChange={(sid, shop) => {
                  setBankSelectedShopId(sid || '');
                  if (shop) {
                    bankIssueForm.setFieldsValue({
                      ...(shop.defaultItemName ? { itemName: shop.defaultItemName } : {}),
                      ...(shop.defaultUnit ? { unit: shop.defaultUnit } : {}),
                      ...(shop.defaultVatRate !== undefined && shop.defaultVatRate !== null ? { vatRate: Number(shop.defaultVatRate) } : {}),
                    });
                  }
                }}
              />
            </Form.Item>
            {(() => {
              const interProv = detectIntermediaryBuyerClient(watchedBankBuyer);
              if (interProv) {
                return (
                  <div style={{ marginBottom: 14 }}>
                    <Alert
                      type="error"
                      showIcon
                      message={`Không dùng tên ví thanh toán (${interProv}) làm người mua`}
                    />
                  </div>
                );
              }
              if (isNonDefaultBuyerClient(watchedBankBuyer)) {
                return (
                  <div style={{ marginBottom: 14 }}>
                    <Alert
                      type="warning"
                      showIcon
                      message='Tên người mua khác mặc định "Bán cho người tiêu dùng"'
                    />
                  </div>
                );
              }
              return null;
            })()}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 14 }}>
              <Form.Item name="buyerType" label="Đối tượng mua" style={{ marginBottom: 0 }}>
                <Select
                  options={[
                    { value: 'individual', label: 'Cá nhân / Người tiêu dùng' },
                    { value: 'organization', label: 'Doanh nghiệp / Tổ chức' },
                  ]}
                />
              </Form.Item>
              <Form.Item name="buyerName" label="Tên người mua / đơn vị" rules={[{ required: true, message: 'Nhập tên người mua' }]} style={{ marginBottom: 0 }}>
                <Input placeholder="Bán cho người tiêu dùng" onChange={(e) => setWatchedBankBuyer(e.target.value)} />
              </Form.Item>
              <Form.Item name="buyerTaxCode" label="Mã số thuế" style={{ marginBottom: 0 }}>
                <Input placeholder="Mã số thuế nếu có" />
              </Form.Item>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14, marginTop: 14 }}>
              <Form.Item name="buyerAddress" label="Địa chỉ người mua" style={{ marginBottom: 0 }}>
                <Input placeholder="Địa chỉ xuất hóa đơn" />
              </Form.Item>
              <Form.Item name="buyerEmail" label="Email nhận hóa đơn" style={{ marginBottom: 0 }}>
                <Input placeholder="Email nhận hóa đơn" />
              </Form.Item>
              <Form.Item name="buyerPhone" label="Số điện thoại" style={{ marginBottom: 0 }}>
                <Input placeholder="Số điện thoại" />
              </Form.Item>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 14, marginTop: 14 }}>
              <Form.Item name="itemName" label="Tên hàng hóa, dịch vụ" rules={[{ required: true, message: 'Nhập tên hàng hóa, dịch vụ' }]} style={{ marginBottom: 0 }}>
                <Input placeholder="Nhập tên sản phẩm hoặc dịch vụ thực tế" />
              </Form.Item>
              <Form.Item name="unit" label="Đơn vị tính" rules={[{ required: true, message: 'Nhập đơn vị tính' }]} style={{ marginBottom: 0 }}>
                <Input placeholder="Lần" />
              </Form.Item>
              <Form.Item name="vatRate" label="Thuế suất GTGT" rules={[{ required: true, message: 'Chọn thuế suất' }]} style={{ marginBottom: 0 }}>
                <Select options={vatRateOptions(selectedBankCandidate?.transactionDate || new Date().toISOString().slice(0, 10))} />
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
          </Form>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={bankIssueSubmitting} onClick={() => setBankIssueModalOpen(false)}>Hủy</Button>
            <Button
              disabled={bankIssueSubmitting || !selectedBankCandidate || !selectedBankCandidate.cashSynced || !bankSelectedShopId}
              onClick={() => void handleCreateFromBankSubmit(false)}
            >
              Lưu nháp gắn ngân hàng
            </Button>
            <Button
              type="primary"
              loading={bankIssueSubmitting}
              disabled={!selectedBankCandidate || !selectedBankCandidate.cashSynced || !bankSelectedShopId}
              style={selectedBankCandidate?.cashSynced && bankSelectedShopId ? { backgroundColor: '#009688', borderColor: '#009688' } : undefined}
              onClick={() => void handleCreateFromBankSubmit(true)}
            >
              Xuất hóa đơn ngay
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Add Invoice */}
      <Modal
        title={editingRecord ? `Sửa bản nháp ${editingRecord.invoiceNumber}` : 'Lập bản nháp hóa đơn điện tử'}
        open={modalOpen}
        onCancel={closeDraftEditor}
        footer={null}
        width={960}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 16 }}>
          <Form.Item name="invoiceNumber" label="Mã bản nháp nội bộ" initialValue={formatStandardCode('HDN')} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="templateKey" label="Mẫu tham chiếu nội bộ">
            <Select allowClear placeholder="Chọn hồ sơ mẫu đã lưu" options={templates.map(template => ({ value: template.key, label: `${template.templateName} - ${template.templateType} - ${template.providerName}` }))} />
          </Form.Item>
          <Form.Item name="shopId" label="Nguồn thu" rules={[{ required: true, message: 'Vui lòng chọn Nguồn thu đang hoạt động' }]}>
            <ShopSourceSelect
              allowClear
              placeholder="Chọn nguồn thu cho bản nháp hóa đơn"
              onChange={(_sid, shop) => {
                if (shop && invoiceLines.length > 0 && !invoiceLines[0].name.trim()) {
                  setInvoiceLines((curr) => curr.map((ln, idx) => idx === 0 ? {
                    ...ln,
                    sku: shop.defaultItemCode || ln.sku || '',
                    name: shop.defaultItemName || ln.name || '',
                    unit: shop.defaultUnit || ln.unit || 'Lần',
                    vatRate: shop.defaultVatRate !== undefined && shop.defaultVatRate !== null ? String(shop.defaultVatRate) : ln.vatRate,
                  } : ln));
                }
              }}
            />
          </Form.Item>
          {renderBuyerCustomerField(form)}
          <Form.Item name="buyerType" label="Loại khách hàng" initialValue="organization" rules={[{ required: true }]}>
            <Select options={[{ value: 'organization', label: 'Doanh nghiệp' }, { value: 'person', label: 'Cá nhân' }, { value: 'other', label: 'Khác' }]} />
          </Form.Item>
          <Form.Item name="buyerName" label="Tên người mua / Doanh nghiệp" rules={[{ required: true, message: 'Nhập tên khách hàng' }]}>
            <Input placeholder="Ví dụ: Công Ty TNHH Dịch Vụ Mạng" />
          </Form.Item>
          <Form.Item name="buyerEntityName" label="Tên đơn vị">
            <Input />
          </Form.Item>
          <Form.Item name="buyerTaxCode" label="Mã số thuế hoặc mã định danh">
            <Input />
          </Form.Item>
          <Form.Item name="buyerAddress" label="Địa chỉ người mua"><Input /></Form.Item>
          <Form.Item name="buyerEmail" label="Email nhận hóa đơn"><Input type="email" /></Form.Item>
          <Form.Item name="paymentMethod" label="Hình thức thanh toán"><Select allowClear options={PAYMENT_METHOD_OPTIONS} /></Form.Item>
          <Form.Item name="note" label="Ghi chú trên hóa đơn"><Input maxLength={500} /></Form.Item>
          <Form.Item name="buyerPhone" label="Số điện thoại"><Input /></Form.Item>
          <EInvoiceItemsEditor lines={invoiceLines} products={products} issueDate={editingRecord?.issueDate || vietnamToday()} onChange={updateInvoiceLine}
            onAdd={() => setInvoiceLines(current => [...current, blankInvoiceLine()])}
            onRemove={key => setInvoiceLines(current => current.filter(line => line.key !== key))} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <Button onClick={closeDraftEditor}>Hủy</Button>
            <Button onClick={() => void validateDraft(form, editingRecord)}>Kiểm tra hợp lệ</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingRecord ? 'Lưu thay đổi' : 'Lưu bản nháp'}
            </Button>
          </div>
        </Form>
      </Modal>
      <Modal title={`Xem bản ghi hóa đơn ${previewRecord?.invoiceNumber || ''}`} open={Boolean(previewRecord)} onCancel={() => setPreviewRecord(null)} footer={null} width={520}>
        {previewRecord && <div style={{ display: 'grid', gap: 8 }}>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Trạng thái:</span> {previewRecord.externalStatus || 'Chưa xác minh với CQT'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Người mua:</span> {previewRecord.buyerName}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Loại khách hàng:</span> {previewRecord.buyerType === 'organization' ? 'Doanh nghiệp' : previewRecord.buyerType === 'person' ? 'Cá nhân' : 'Khác'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Tên đơn vị:</span> {previewRecord.buyerEntityName || 'Chưa khai báo'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Mã số thuế hoặc mã định danh:</span> {previewRecord.buyerTaxCode || 'Chưa khai báo'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Địa chỉ:</span> {previewRecord.buyerAddress || 'Chưa khai báo'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Email:</span> {previewRecord.buyerEmail || 'Chưa khai báo'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Điện thoại:</span> {previewRecord.buyerPhone || 'Chưa khai báo'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Người bán:</span> {previewRecord.sellerName || 'Chưa khai báo'}{previewRecord.sellerTaxCode ? ` - MST ${previewRecord.sellerTaxCode}` : ''}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Địa chỉ người bán:</span> {previewRecord.sellerAddress || 'Chưa khai báo'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Hình thức thanh toán:</span> {previewRecord.paymentMethod || 'Chưa chọn'}</div>
          {previewRecord.note && <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Ghi chú:</span> {previewRecord.note}</div>}
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Ngày lập nháp:</span> {previewRecord.issueDate}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Tiền trước thuế:</span> {Number(previewRecord.totalAmount).toLocaleString('vi-VN')} ₫</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Thuế GTGT:</span> {Number(previewRecord.vatAmount).toLocaleString('vi-VN')} ₫</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Tổng thanh toán:</span> {Number(previewRecord.finalAmount).toLocaleString('vi-VN')} ₫</div>
          {previewRecord.vatBreakdown?.map(row => (
            <div key={row.rate}><span style={{ color: 'var(--text-muted, #64748B)' }}>Thuế suất {row.rate}%:</span> tiền hàng {(Number(row.base) || 0).toLocaleString('vi-VN')} ₫, thuế {(Number(row.vat) || 0).toLocaleString('vi-VN')} ₫</div>
          ))}
          {previewRecord.finalAmountInWords && <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Số tiền viết bằng chữ:</span> {previewRecord.finalAmountInWords}</div>}
          {previewRecord.contentIssues && previewRecord.contentIssues.length > 0 && (
            <Alert type="warning" showIcon message="Nội dung bắt buộc còn thiếu trước khi phát hành" description={previewRecord.contentIssues.join(' ')} />
          )}
        </div>}
      </Modal>
      <Modal title="Tạo nhanh khách hàng" open={quickCustomerOpen} onCancel={() => { setQuickCustomerOpen(false); setQuickCustomerTargetForm(null); }} footer={null} width={680}>
        <Form form={quickCustomerForm} layout="vertical" onFinish={createQuickCustomer} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="entityKind" label="Loại khách hàng" initialValue="organization" rules={[{ required: true }]}>
              <Select options={[{ value: 'organization', label: 'Doanh nghiệp' }, { value: 'person', label: 'Cá nhân' }]} />
            </Form.Item>
            <Form.Item name="name" label="Tên hồ sơ khách hàng" rules={[{ required: true, whitespace: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="personalName" label="Họ và tên người mua">
              <Input />
            </Form.Item>
            <Form.Item name="taxCode" label="Mã số thuế hoặc mã định danh">
              <Input />
            </Form.Item>
            <Form.Item name="contactPerson" label="Người liên hệ">
              <Input />
            </Form.Item>
            <Form.Item name="phone" label="Số điện thoại">
              <Input />
            </Form.Item>
            <Form.Item name="email" label="Email liên hệ" rules={[{ type: 'email', message: 'Email không đúng định dạng.' }]}>
              <Input type="email" />
            </Form.Item>
            <Form.Item name="invoiceRecipientPhone" label="Điện thoại nhận hóa đơn">
              <Input />
            </Form.Item>
          </div>
          <Form.Item name="address" label="Địa chỉ">
            <Input />
          </Form.Item>
          <Form.Item name="invoiceRecipientEmails" label="Email nhận hóa đơn">
            <Input placeholder="Có thể nhập nhiều email, phân cách bằng dấu ;" />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button onClick={() => { setQuickCustomerOpen(false); setQuickCustomerTargetForm(null); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={quickCustomerSaving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu khách hàng</Button>
          </div>
        </Form>
      </Modal>
      <Modal title={editingTemplate ? 'Sửa hồ sơ mẫu nội bộ' : 'Thêm hồ sơ mẫu nội bộ'} open={templateModalOpen} onCancel={() => { setTemplateModalOpen(false); setEditingTemplate(null); templateForm.resetFields(); }} footer={null} width={780}>
        <Alert message="Hồ sơ chỉ để theo dõi nội bộ; chưa được nhà cung cấp hoặc cơ quan thuế xác minh." type="warning" showIcon />
        <Form form={templateForm} layout="vertical" onFinish={saveTemplate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 14, rowGap: 3 }}>
            <Form.Item name="templateName" label="Tên hồ sơ mẫu" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
            <Form.Item name="providerTaxId" label="Nhà cung cấp hóa đơn điện tử" rules={[{ required: true, message: 'Chọn nhà cung cấp.' }]}>
              <Select showSearch placeholder="Tìm theo tên hoặc mã số thuế" options={[...new Map(providerCatalog.map(provider => [provider.taxId, provider])).values()].map(provider => ({ value: provider.taxId, label: `${provider.name} - ${provider.taxId}` }))} />
            </Form.Item>
            <Form.Item name="templateType" label="Loại mẫu" rules={[{ required: true, whitespace: true }]}><Input placeholder="Ghi theo thông tin nhà cung cấp" /></Form.Item>
            <Form.Item name="version" label="Phiên bản" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
            <Form.Item name="templateCode" label="Mẫu số" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
            <Form.Item name="symbol" label="Ký hiệu" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
            <Form.Item name="effectiveFrom" label="Ngày áp dụng từ"><DatePicker allowClear placeholder="Chọn ngày" style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="effectiveTo" label="Ngày áp dụng đến"><DatePicker allowClear placeholder="Chọn ngày" style={{ width: '100%' }} /></Form.Item>
          </div>
          <Form.Item name="internalNote" label="Ghi chú nội bộ"><Input.TextArea rows={3} maxLength={1000} /></Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}><Button onClick={() => { setTemplateModalOpen(false); setEditingTemplate(null); templateForm.resetFields(); }}>Hủy</Button><Button type="primary" htmlType="submit" loading={templateSaving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu hồ sơ</Button></div>
        </Form>
      </Modal>
      <Modal
        title="Nhập hóa đơn điện tử từ SePay"
        open={sepayImportOpen}
        onCancel={() => {
          if (!sepayImporting) {
            setSepayImportOpen(false);
            setSepayImportPreview(null);
            setSepayImportFileName('');
          }
        }}
        footer={null}
        width={860}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ color: 'var(--text-secondary, #475569)', fontSize: 13 }}>
            Hỗ trợ tệp xuất SePay (.xlsx, .xls, .csv).
            {syncSchedule?.autoSyncEnabled && syncSchedule.lastBackfillAt
              ? ` Tự động đồng bộ mỗi ${syncSchedule.intervalSec}s (gần nhất: ${syncSchedule.lastBackfillAt.replace('T', ' ').slice(0, 19)}).`
              : ''}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <input
              ref={sepayFileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void handleSePayFilePick(file);
              }}
            />
            <Button
              icon={<UploadOutlined />}
              loading={sepayImportParsing}
              onClick={() => sepayFileInputRef.current?.click()}
            >
              Chọn tệp từ SePay
            </Button>
            <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
              {sepayImportFileName || 'Chưa chọn tệp'}
            </span>
          </div>
          {sepayImportPreview && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Tag color="blue">{sepayImportPreview.formatLabel}</Tag>
                <Tag color="green">Tổng hóa đơn: {sepayImportPreview.totalInvoices}</Tag>
                <Tag>Hóa đơn mới: {sepayImportPreview.newCount}</Tag>
                <Tag color="gold">Bị thay thế: {sepayImportPreview.replacedCount}</Tag>
                <Tag color="purple">Thay thế: {sepayImportPreview.replacementChildCount}</Tag>
                <Tag color="cyan">Có mã CQT: {sepayImportPreview.withCqtCount}</Tag>
                <Tag>Tổng giá trị: {(Number(sepayImportPreview.totalAmountSum) || 0).toLocaleString('vi-VN')} ₫</Tag>
              </div>
              <KTable
                dataSource={sepayImportPreview.invoices}
                rowKey="referenceCode"
                pagination={{ pageSize: 10, showSizeChanger: true }}
                disableCache
                columns={[
                  { title: 'Ký hiệu và số', key: 'num', render: (_: unknown, r: any) => `${r.invoiceSeries}${r.invoiceNumber || ''}` },
                  { title: 'Hóa đơn gốc', dataIndex: 'originalInvoiceRaw', key: 'orig', render: (v: string) => v || 'Không có' },
                  { title: 'Ngày hóa đơn', dataIndex: 'issuedDate', key: 'date', render: (v: string) => (v || '').slice(0, 16) },
                  { title: 'Người mua', key: 'buyer', render: (_: unknown, r: any) => r.buyer?.name || 'Bán cho người tiêu dùng' },
                  { title: 'VAT', key: 'vat', render: (_: unknown, r: any) => `${r.vatRate}%` },
                  { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'total', render: (v: number) => `${Number(v || 0).toLocaleString('vi-VN')} ₫` },
                  { title: 'Trạng thái', dataIndex: 'status', key: 'status', render: (v: string) => (v === 'replaced' ? 'Đã thay thế' : (v === 'adjusted' ? 'Đã điều chỉnh' : (v === 'issued' ? 'Đã phát hành' : v))) },
                  { title: 'Mã CQT', dataIndex: 'cqtCode', key: 'cqt', render: (v: string) => (v ? `${v.slice(0, 12)}...` : 'Chờ CQT') },
                ]}
              />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button
              disabled={sepayImporting}
              onClick={() => {
                setSepayImportOpen(false);
                setSepayImportPreview(null);
                setSepayImportFileName('');
              }}
            >
              Hủy
            </Button>
            <Button
              type="primary"
              loading={sepayImporting}
              disabled={!sepayImportPreview?.invoices?.length}
              onClick={() => void handleSePayImportSubmit()}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Nhập vào hệ thống
            </Button>
          </div>
        </div>
      </Modal>
      <Modal title="Chi tiết hồ sơ mẫu nội bộ" open={Boolean(previewTemplate)} onCancel={() => setPreviewTemplate(null)} footer={null} width={600}>
        {previewTemplate && <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Tên hồ sơ:</span> {previewTemplate.templateName}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Nhà cung cấp:</span> {previewTemplate.providerName} - MST {previewTemplate.providerTaxId}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Loại mẫu:</span> {previewTemplate.templateType}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Mẫu số, ký hiệu, phiên bản:</span> {previewTemplate.templateCode} - {previewTemplate.symbol} - {previewTemplate.version}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Thời hạn ghi nhận:</span> {previewTemplate.effectiveFrom || 'Chưa ghi nhận'} – {previewTemplate.effectiveTo || 'Chưa ghi nhận'}</div>
          <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Ghi chú:</span> {previewTemplate.internalNote || 'Không có'}</div>
          <Tag color="warning">Nháp nội bộ - chưa xác minh</Tag>
          <div style={{ color: 'var(--text-muted, #64748B)' }}>Không dùng hồ sơ này để phát hành hóa đơn.</div>
        </div>}
      </Modal>
      {isList && liveJob && (liveJob.active
        ? liveJob.startedAt !== jobDismissedAt
        : (liveJob.total > 0 && Boolean(liveJob.finishedAt) && liveJob.finishedAt !== jobDismissedAt)) && (() => {
        const pct = liveJob.total > 0 ? Math.min(100, Math.round((liveJob.processed / liveJob.total) * 100)) : 0;
        const isRunning = Boolean(liveJob.active);
        const barColor = liveJob.failed > 0 && liveJob.succeeded === 0 ? '#DC2626' : '#009688';
        const titleText = isRunning
          ? (liveJob.label || 'Đang xử lý hóa đơn')
          : 'Hoàn tất xử lý';
        return (
          <div
            data-keep-table-selection="true"
            style={{
              position: 'fixed',
              right: 16,
              bottom: 16,
              width: 340,
              maxWidth: 'calc(100vw - 32px)',
              margin: 0,
              zIndex: 1100,
              background: 'var(--color-white, #FFFFFF)',
              border: '1px solid rgba(0, 0, 0, 0.14)',
              borderRadius: 10,
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.22), 0 2px 10px rgba(0, 0, 0, 0.12)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderBottom: '1px solid var(--color-border, #E0E0E0)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--color-text, #212121)', fontSize: 13 }}>
                {isRunning
                  ? <SyncOutlined spin style={{ color: 'var(--antd-primary, #009688)', fontSize: 14 }} />
                  : <CheckCircleOutlined style={{ color: 'var(--antd-primary, #009688)', fontSize: 14 }} />}
                <span>{titleText}</span>
              </div>
              <button
                type="button"
                aria-label="Đóng tiến trình"
                onClick={() => {
                  setJobDismissedAt(liveJob.finishedAt || liveJob.startedAt || 'dismissed');
                  if (!isRunning) setLiveJob(null);
                }}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--color-text-sub, #757575)',
                  cursor: 'pointer',
                  padding: 4,
                  lineHeight: 1,
                  borderRadius: 'var(--antd-radius-sm, 4px)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CloseOutlined style={{ fontSize: 12 }} />
              </button>
            </div>
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {liveJob.total > 0 && (
                <div style={{ width: '100%', height: 4, background: 'var(--color-bg-sub, #F5F5F5)', borderRadius: 2, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: barColor, transition: 'width 0.3s ease' }} />
                </div>
              )}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  border: '1px solid var(--color-border, #E0E0E0)',
                  borderRadius: 'var(--antd-radius-sm, 4px)',
                  overflow: 'hidden',
                }}
              >
                <div style={{ padding: '7px 10px', borderRight: '1px solid var(--color-border, #E0E0E0)' }}>
                  <div style={{ fontSize: 11, color: 'var(--color-text-sub, #757575)' }}>Tiến độ</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text, #212121)' }}>{liveJob.processed} / {liveJob.total}</div>
                </div>
                <div style={{ padding: '7px 10px', borderRight: '1px solid var(--color-border, #E0E0E0)' }}>
                  <div style={{ fontSize: 11, color: 'var(--color-text-sub, #757575)' }}>Tốc độ</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text, #212121)' }}>{liveJob.ratePerSec > 0 ? `${liveJob.ratePerSec} HĐ/giây` : 'Đang đo'}</div>
                </div>
                <div style={{ padding: '7px 10px' }}>
                  <div style={{ fontSize: 11, color: 'var(--color-text-sub, #757575)' }}>Thời gian</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text, #212121)' }}>{liveJob.elapsedSec > 0 ? `${liveJob.elapsedSec}s` : '0s'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Tag color="success" style={{ margin: 0, flex: 1, display: 'flex', justifyContent: 'space-between', padding: '3px 8px' }}>
                  <span>Thành công</span>
                  <span>{liveJob.succeeded}</span>
                </Tag>
                <Tag color={liveJob.failed > 0 ? 'error' : 'default'} style={{ margin: 0, flex: 1, display: 'flex', justifyContent: 'space-between', padding: '3px 8px' }}>
                  <span>Lỗi</span>
                  <span>{liveJob.failed}</span>
                </Tag>
              </div>
              {liveJob.lastError && (
                <div style={{ fontSize: 12, color: 'var(--antd-danger, #ff4d4f)', border: '1px solid #ffccc7', background: '#fff2f0', borderRadius: 'var(--antd-radius-sm, 4px)', padding: '6px 8px', wordBreak: 'break-word' }}>
                  {liveJob.lastError}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <DocumentLinkInspectorModal
        open={Boolean(inspectingLinkTarget)}
        entityType={inspectingLinkTarget?.entityType || ''}
        entityId={inspectingLinkTarget?.entityId || ''}
        title={inspectingLinkTarget?.title}
        onClose={() => setInspectingLinkTarget(null)}
        onChanged={() => void loadSyncedData()}
      />

      <AlertQuickResolveModal
        open={Boolean(quickAlertCode)}
        alertCode={quickAlertCode}
        onClose={() => setQuickAlertCode(null)}
        onResolved={() => void loadSyncedData()}
      />
    </div>
  );
};
