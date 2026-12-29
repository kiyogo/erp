import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PlusOutlined,
  SearchOutlined,
  ReloadOutlined,
  FileDoneOutlined,
  SendOutlined,
  DollarOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { Modal, Form, Input, Select, DatePicker, Button, message, Tag, Progress, Segmented, Checkbox, Switch, Alert } from '../../custom-ui';
import { ContactSelect } from '../crm/ContactSelect';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { TradeAdjustmentsModule } from './TradeAdjustmentsModule';
import { TradeTermsFields } from './TradeTermsFields';
import { TaxCodeLookupButton } from './TaxCodeLookupModal';
import { CustomerCreditLimitsModal, MultiOptionQuoteAndHandoverModal } from './TradeAndLoanDepthModals';
import { PosAndWarrantyRmaPanel } from './PosAndWarrantyRmaPanel';
import { DeferredRevenueAndClearingPanel } from './DeferredRevenueAndClearingPanel';
import { SalesPricePolicyPanel } from './SalesPricePolicyPanel';
import { EcommerceChannelsPanel } from './EcommerceChannelsPanel';
import { DocumentLinesEditor, DocumentLinesLink, DocumentLinesModal } from './DocumentLinesEditor';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { LiveTransformSvgPreview } from '../../components/common/HelpVisualScene';
import { emitLocalDomainInvalidation, useDomainEventInvalidation } from '../../services/domainEvents';
import { linesDraftProblem, linesNet, subtotalAfterEdit, linesPayload, type DocumentLineDraft } from './documentLines';
import { isAdjustment, netTradeTotals } from './tradeAdjustments';
import { LedgerPostingModal, isLedgerPosted, ledgerPostingColumn, useLedgerPostings } from './LedgerPostingModal';
import { BankAccountSelect, UnifiedShopProductSelect, formatShopSourceLabel, type FinanceInventoryRecord } from './FinanceMasterSelects';
import { dataService } from '../../services/dataService';
import { DocumentPaymentModal, documentPaymentColumn } from './DocumentPaymentModal';
import type { FinanceDocument as PayableDocument, FinancePaymentAccount } from '../../api/endpoints';
import type { LedgerSourceKind } from '../../api/endpoints';
import { termsFromValues, vatOf } from './tradeTerms';
import { vatRateOptions, vatRateForDate } from './vatRateRules';
import {
  alertsApi,
  collectionsApi,
  crmContactsApi,
  crmPromotionsApi,
  documentLinksApi,
  financeDocumentsApi,
  financeLedgerPostingApi,
  financePaymentAccountsApi,
  generalLedgerApi,
  inventoryApi,
  taxHubApi,
  type CrmContact,
  type CrmPromotion,
  type FinanceDocument,
  type SalePromotionPreview,
} from '../../api/endpoints';
import { AccountingProcessFlow } from './AccountingProcessFlow';
import { useTradeDocuments } from '../../hooks/useTradeDocuments';
import { DebtReconciliationPanel } from './DebtReconciliationPanel';
import {
  suggestSaleVoucherAccounts,
  type SaleBusinessMode,
  type VoucherPaymentChannel,
  type VoucherPaymentMode,
} from './accountingVoucherRules.mts';

const formatMoney = (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const currentBusinessDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const salesStatusOptions = [
  { label: 'Báo giá', value: 'Báo giá' },
  { label: 'Đang triển khai', value: 'Đang triển khai' },
  { label: 'Đã bàn giao', value: 'Đã bàn giao' },
  { label: 'Đã hủy', value: 'Đã hủy' },
];

const SalesDocumentsModule: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname.replace(/^\/admin/, '');
  const resolveSalesViewMode = (path: string): 'list' | 'process' | 'debt' | 'pos' | 'rma' | 'deferred3387' | 'pricePolicies' | 'ecommerce' => {
    if (path === '/finance/sales/process') return 'process';
    if (path === '/finance/sales/debt') return 'debt';
    if (path === '/finance/sales/pos') return 'pos';
    if (path === '/finance/sales/rma') return 'rma';
    if (path === '/finance/sales/deferred-revenue') return 'deferred3387';
    if (path === '/finance/sales/price-policies') return 'pricePolicies';
    if (path === '/finance/sales/ecommerce') return 'ecommerce';
    return 'list';
  };
  const [viewMode, setViewMode] = useState<'list' | 'process' | 'debt' | 'pos' | 'rma' | 'deferred3387' | 'pricePolicies' | 'ecommerce'>(() =>
    resolveSalesViewMode(currentPath),
  );
  useEffect(() => {
    setViewMode(resolveSalesViewMode(currentPath));
  }, [currentPath]);

  const { data, loading, error, loadData } = useTradeDocuments('sale', viewMode === 'debt');
  useDomainEventInvalidation(['sales', 'einvoices', 'cash', 'alerts', 'shops'], () => { void loadData(); });
  const [saving, setSaving] = useState(false);
  const [customers, setCustomers] = useState<CrmContact[]>([]);
  const [promotions, setPromotions] = useState<CrmPromotion[]>([]);
  const [paymentAccounts, setPaymentAccounts] = useState<FinancePaymentAccount[]>([]);
  const [saleMode, setSaleMode] = useState<SaleBusinessMode>('domestic_goods');
  const [paymentMode, setPaymentMode] = useState<VoucherPaymentMode>('credit');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [includeStockOut, setIncludeStockOut] = useState(false);
  const [includeEInvoiceDraft, setIncludeEInvoiceDraft] = useState(false);
  const [autoPostLedger, setAutoPostLedger] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedPromotions, setSelectedPromotions] = useState<string[]>([]);
  const [promotionPreview, setPromotionPreview] = useState<(SalePromotionPreview & { context: string }) | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [requestId, setRequestId] = useState('');
  const [subTotal, setSubTotal] = useState(0);
  const [vatRate, setVatRate] = useState(0);
  const [documentDate, setDocumentDate] = useState(currentBusinessDate());
  const [lines, setLines] = useState<DocumentLineDraft[]>([]);
  const [linesTarget, setLinesTarget] = useState<FinanceDocument | null>(null);
  const [linkTarget, setLinkTarget] = useState<FinanceDocument | null>(null);
  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();
  const { posted: ledgerPosted, reload: reloadLedgerPostings } = useLedgerPostings();
  const [ledgerTarget, setLedgerTarget] = useState<{ kind: LedgerSourceKind; key: string; title: string } | null>(null);
  const [payTarget, setPayTarget] = useState<PayableDocument | null>(null);
  const [linkForm] = Form.useForm();
  const [editingDoc, setEditingDoc] = useState<FinanceDocument | null>(null);
  const [cancelTarget, setCancelTarget] = useState<FinanceDocument | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [inventoryItems, setInventoryItems] = useState<FinanceInventoryRecord[]>([]);
  const [creditLimitsOpen, setCreditLimitsOpen] = useState(false);
  const [quoteOptionsTarget, setQuoteOptionsTarget] = useState<FinanceDocument | null>(null);
  const [creditCheckAlert, setCreditCheckAlert] = useState<any | null>(null);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [selectedShopProductId, setSelectedShopProductId] = useState('');
  const [creatingEInvoiceDocId, setCreatingEInvoiceDocId] = useState('');

  useEffect(() => {
    if (!modalOpen || !selectedCustomerId) {
      setCreditCheckAlert(null);
      return;
    }
    const netAmt = lines.length > 0 ? linesNet(lines) : Number(subTotal || 0);
    const grossAmt = netAmt + vatOf(netAmt, vatRate);
    void generalLedgerApi.evaluateCustomerCreditLimit({
      customerKey: selectedCustomerId,
      customerName: String(form.getFieldValue('partnerName') || ''),
      pendingOrderAmountVnd: grossAmt,
    }).then(({ data: res }) => setCreditCheckAlert(res)).catch(() => setCreditCheckAlert(null));
  }, [modalOpen, selectedCustomerId, lines, subTotal, vatRate]);

  const isCharts = currentPath === '/finance/sales/charts';
  const isQuotes = currentPath === '/finance/sales/quotes';
  const isContracts = currentPath === '/finance/sales/contracts';

  const loadCustomers = async () => {
    try {
      const response = await crmContactsApi.getAll('customer');
      setCustomers(response.data.data || []);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được danh bạ khách hàng.');
    }
  };

  const loadPromotions = async () => {
    try {
      const response = await crmPromotionsApi.getAll();
      setPromotions(response.data.data || []);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được chương trình khuyến mại.');
    }
  };

  useEffect(() => {
    void loadCustomers();
    void loadPromotions();
    void financePaymentAccountsApi.getAccounts()
      .then((res) => setPaymentAccounts(res.data?.accounts || []))
      .catch(() => {
        setPaymentAccounts([]);
      });
    void dataService.refreshGenericData('finance_inventory')
      .then((rows) => setInventoryItems(Array.isArray(rows) ? rows as FinanceInventoryRecord[] : []))
      .catch(() => setInventoryItems([]));
  }, []);

  const filteredData = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return data.filter((item) => {
      const matchSearch =
        !keyword ||
        (item.code || '').toLowerCase().includes(keyword) ||
        (item.partnerName || '').toLowerCase().includes(keyword) ||
        (item.shopCode || '').toLowerCase().includes(keyword) ||
        (item.shopName || '').toLowerCase().includes(keyword) ||
        (item.description || '').toLowerCase().includes(keyword);
      if (isAdjustment(item)) return false;
      if (isQuotes) return matchSearch && item.subtype === 'Báo giá';
      if (isContracts) return matchSearch && item.subtype !== 'Báo giá';
      return matchSearch;
    });
  }, [data, searchText, isQuotes, isContracts]);

  const { total: totalSales, paid: totalCollected, remaining: totalReceivable } = netTradeTotals(data);

  const bySubtype = useMemo(() => {
    const totals = new Map<string, number>();
    data.filter((item) => item.status !== 'Đã hủy' && !isAdjustment(item)).forEach((item) => totals.set(item.subtype, (totals.get(item.subtype) || 0) + item.amount - (item.adjustedAmount || 0)));
    return Array.from(totals, ([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  }, [data]);

  const vatAmount = vatOf(subTotal, vatRate);
  const selectedPaymentAccount = paymentAccounts.find((a) => a.key === paymentAccountId);
  const paymentChannel: VoucherPaymentChannel = paymentAccountId === 'petty:Quỹ tiền mặt' || selectedPaymentAccount?.source === 'petty' ? 'cash' : 'bank';
  const estimatedCogs = useMemo(
    () =>
      lines.reduce((sum, line) => {
        if (!line.itemKey) return sum;
        const item = inventoryItems.find((inv) => inv.key === line.itemKey);
        const unitCost = Number(item?.costPrice ?? 0);
        return sum + Math.round((Number(line.quantity) || 0) * unitCost);
      }, 0),
    [lines, inventoryItems],
  );
  const suggestedJournal = useMemo(
    () =>
      suggestSaleVoucherAccounts({
        mode: saleMode,
        paymentMode,
        paymentChannel,
        netAmount: subTotal,
        vatAmount,
        includeStockOut,
        estimatedCogs,
      }),
    [saleMode, paymentMode, paymentChannel, subTotal, vatAmount, includeStockOut, estimatedCogs],
  );

  const promotionContext = (values: any) => {
    const rate = Number(values.vatRate) || 0;
    const vat = vatOf(Number(values.subTotal) || 0, rate);
    return {
      customerId: String(values.customerId || ''), promotionKeys: Array.isArray(values.promotionKeys) ? values.promotionKeys : [],
      subtype: String(values.subtype || ''), status: String(values.status || ''), amount: (Number(values.subTotal) || 0) + vat,
      documentDate: String(values.documentDate || ''), vatRate: rate, vatAmount: vat,
    };
  };

  const calculatePromotions = async () => {
    if (previewing) return;
    try {
      const values = await form.validateFields(['subtype', 'subTotal', 'vatRate', 'documentDate', 'status']);
      const context = promotionContext(values);
      if (!context.customerId || !context.promotionKeys.length) {
        message.error('Chọn khách hàng trong danh bạ và chương trình khuyến mại.');
        return;
      }
      setPreviewing(true);
      const response = await financeDocumentsApi.previewSalePromotions(context);
      if (JSON.stringify(promotionContext(form.getFieldsValue())) !== JSON.stringify(context)) {
        message.warning('Thông tin chứng từ đã thay đổi. Vui lòng tính lại khuyến mại.');
        return;
      }
      setPromotionPreview({ ...response.data, context: JSON.stringify(context) });
    } catch (error: any) {
      setPromotionPreview(null);
      message.error(error?.response?.data?.message || error?.message || 'Không thể tính khuyến mại.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleCreate = async (values: any) => {
    if (saving) return;
    const context = promotionContext(values);
    if (!editingDoc && context.promotionKeys.length && (!promotionPreview || promotionPreview.context !== JSON.stringify(context))) {
      message.error('Vui lòng tính lại khuyến mại trước khi lưu chứng từ.');
      return;
    }
    const amount = context.amount;
    const linesProblem = linesDraftProblem(lines);
    if (linesProblem) {
      message.error(linesProblem);
      return;
    }
    if (!editingDoc && includeEInvoiceDraft && (values.subtype || 'Đơn bán hàng') !== 'Báo giá' && !values.shopId) {
      message.error('Vui lòng chọn Nguồn thu trước khi lập kèm Hóa đơn điện tử.');
      return;
    }
    if (!editingDoc && paymentMode === 'immediate' && !paymentAccountId) {
      message.error('Chọn tài khoản tiền mặt hoặc ngân hàng để thu tiền ngay.');
      return;
    }
    setSaving(true);
    try {
      const docDate = values.documentDate || currentBusinessDate();
      if (editingDoc) {
        await financeDocumentsApi.update(editingDoc.key, {
          subtype: values.subtype || editingDoc.subtype,
          partnerName: values.partnerName,
          description: values.description || '',
          amount,
          documentDate: docDate,
          dueDate: values.dueDate || '',
          status: values.status || editingDoc.status,
          taxCode: values.taxCode || '',
          vatRate: context.vatRate,
          vatAmount: context.vatAmount,
          shopId: values.shopId || '',
          terms: { ...termsFromValues(values), saleMode },
          lines: lines.length ? linesPayload(lines) : [],
        });
        message.success(`Đã cập nhật chứng từ ${editingDoc.code}.`);
        setModalOpen(false);
        setEditingDoc(null);
        form.resetFields();
        await loadData();
        return;
      }
      const createdRes = await financeDocumentsApi.create({
        documentType: 'sale',
        subtype: values.subtype || 'Đơn bán hàng',
        partnerName: values.partnerName,
        description: values.description || '',
        amount,
        paidAmount: 0,
        documentDate: docDate,
        dueDate: values.dueDate || '',
        status: values.status || 'Đang triển khai',
        taxCode: values.taxCode || '',
        vatRate: context.vatRate,
        vatAmount: context.vatAmount,
        shopId: values.shopId || '',
        terms: { ...termsFromValues(values), saleMode },
        ...(lines.length ? { lines: linesPayload(lines) } : {}),
        ...(values.customerId ? { customerId: values.customerId } : {}),
        ...(values.salespersonId ? { salespersonId: values.salespersonId } : {}),
        ...(context.promotionKeys.length && promotionPreview ? { promotionKeys: context.promotionKeys, promotionFingerprint: promotionPreview.fingerprint, requestId } : {}),
      });
      const createdDoc = createdRes.data?.document;
      const completedSteps: string[] = [`Chứng từ ${createdDoc?.code || 'bán hàng'}`];
      const followUpErrors: string[] = [];

      if (createdDoc && paymentMode === 'immediate' && paymentAccountId && createdDoc.subtype !== 'Báo giá' && createdDoc.status !== 'Đã hủy') {
        try {
          const payRes = await financeDocumentsApi.pay(createdDoc.key, {
            amount: createdDoc.amount,
            date: docDate,
            sourceAccountId: paymentAccountId,
            reference: createdDoc.code,
            note: `Thu tiền ngay theo ${createdDoc.code}`,
          });
          completedSteps.push(`Phiếu thu ${payRes.data?.transaction?.code || ''}`.trim());
        } catch (err: any) {
          followUpErrors.push(`Thu tiền ngay: ${err?.response?.data?.message || 'chưa thực hiện được'}`);
        }
      }

      if (createdDoc && includeStockOut && lines.some((l) => l.itemKey)) {
        const stockLines = lines.filter((l) => l.itemKey);
        for (const line of stockLines) {
          const invItem = inventoryItems.find((inv) => inv.key === line.itemKey);
          const cogsUnitPrice = Number(invItem?.costPrice ?? 0) || Number(line.unitPrice) || 0;
          try {
            await inventoryApi.createTransaction({
              type: 'Xuất kho',
              itemKey: line.itemKey,
              quantity: Number(line.quantity) || 1,
              unitPrice: cogsUnitPrice,
              date: docDate,
              partner: values.partnerName,
              reference: createdDoc.code,
              notes: `Xuất kho kiêm theo ${createdDoc.code}`,
            });
            completedSteps.push(`Xuất kho ${line.name}`);
          } catch (err: any) {
            followUpErrors.push(`Xuất kho ${line.name}: ${err?.response?.data?.message || 'chưa tạo được phiếu'}`);
          }
        }
      }

      if (createdDoc && includeEInvoiceDraft && createdDoc.subtype !== 'Báo giá') {
        try {
          await taxHubApi.createEInvoiceFromSalesDoc({
            salesDocId: createdDoc.key,
            shopId: createdDoc.shopId || values.shopId || undefined,
            vatRate: Number(context.vatRate),
            itemName: lines.length === 0 ? (values.description || createdDoc.description || undefined) : undefined,
            items: lines.length > 0
              ? lines.map((l) => {
                const inv = l.itemKey ? inventoryItems.find((i) => i.key === l.itemKey) : undefined;
                const qty = Number(l.quantity) || 1;
                const unitPrice = Number(l.unitPrice) || 0;
                const netLineAmt = Math.max(0, Math.round(qty * unitPrice) - (Number(l.discount) || 0));
                return {
                  item_code: inv?.sku || '',
                  item_name: l.name,
                  unit: l.unit || 'Lần',
                  quantity: qty,
                  unit_price: unitPrice,
                  amount: netLineAmt,
                  tax_rate: Number(context.vatRate),
                };
              })
              : undefined,
            buyer: {
              name: values.partnerName,
              taxCode: values.taxCode || '',
              type: values.taxCode ? 'organization' : 'individual',
            },
            issueNow: false,
          });
          completedSteps.push('Hóa đơn điện tử nháp');
        } catch (err: any) {
          followUpErrors.push(`Hóa đơn nháp: ${err?.response?.data?.message || 'chưa tạo được'}`);
        }
      }

      if (createdDoc && autoPostLedger && createdDoc.subtype !== 'Báo giá' && createdDoc.status !== 'Đã hủy') {
        try {
          const accountMap = saleMode === 'service' ? { '511': '5113' } : undefined;
          await financeLedgerPostingApi.post('documents', createdDoc.key, accountMap);
          completedSteps.push('Đã ghi Sổ cái');
          await reloadLedgerPostings();
        } catch (err: any) {
          followUpErrors.push(`Ghi sổ cái: ${err?.response?.data?.message || 'chưa ghi được'}`);
        }
      }

      if (followUpErrors.length > 0) {
        message.warning(`Đã lưu ${completedSteps.join(', ')}. Còn bước cần xử lý lại: ${followUpErrors.join('; ')}.`);
      } else {
        message.success(`Đã hoàn tất đồng bộ: ${completedSteps.join(' - ')}.`);
      }
      setModalOpen(false);
      setSelectedCustomerId('');
      setSelectedPromotions([]);
      setPromotionPreview(null);
      setLines([]);
      setPaymentMode('credit');
      setPaymentAccountId('');
      setIncludeStockOut(false);
      setIncludeEInvoiceDraft(false);
      setAutoPostLedger(false);
      setSelectedShopId('');
      setSelectedShopProductId('');
      form.resetFields();
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu chứng từ bán hàng.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOrIssueEInvoice = async (record: FinanceDocument, issueNow: boolean) => {
    if (record.subtype === 'Báo giá' || isAdjustment(record) || record.status === 'Đã hủy') return;
    if (!record.shopId) {
      message.error(`Chứng từ ${record.code} chưa chọn Nguồn thu. Vui lòng gắn Nguồn thu trước khi lập hoặc xuất Hóa đơn điện tử.`);
      return;
    }
    setCreatingEInvoiceDocId(record.key);
    try {
      if (record.einvoiceId && record.einvoiceSource === 'tax_hub' && issueNow) {
        await taxHubApi.issueEInvoice(record.einvoiceId, {});
      } else {
        await taxHubApi.createEInvoiceFromSalesDoc({
          salesDocId: record.key,
          shopId: record.shopId,
          vatRate: record.vatRate,
          itemName: !record.lines?.length ? (record.description || undefined) : undefined,
          issueNow,
        });
      }
      message.success(issueNow ? `Đã gửi phát hành Hóa đơn ĐT cho ${record.code}.` : `Đã tạo bản nháp Hóa đơn ĐT từ ${record.code}.`);
      await loadData();
    } catch (error: any) {
      const errData = error?.response?.data || {};
      if (errData.requiresConfirmation && !errData.cannotBypass) {
        message.warning(errData.message || `Hóa đơn từ ${record.code} cần xác nhận thêm thông tin tại mục Hóa đơn điện tử.`);
      } else {
        message.error(errData.message || `Không thể ${issueNow ? 'phát hành' : 'lập nháp'} Hóa đơn ĐT từ ${record.code}.`);
      }
      await loadData();
    } finally {
      setCreatingEInvoiceDocId('');
    }
  };

  const normalizeName = (name: string) => String(name || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
  const linkOptions = linkTarget ? customers.filter((item) => !item.status.toLocaleLowerCase().includes('tạm') && normalizeName(item.name) === normalizeName(linkTarget.partnerName)) : [];
  const linkCustomer = async (values: { customerId: string }) => {
    if (!linkTarget || saving) return;
    setSaving(true);
    try {
      await financeDocumentsApi.linkSaleCustomer(linkTarget.key, values.customerId);
      setLinkTarget(null);
      linkForm.resetFields();
      await loadData();
      message.success('Đã liên kết chứng từ với khách hàng.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể liên kết khách hàng với chứng từ.');
    } finally {
      setSaving(false);
    }
  };

  // Gán hoặc đổi nhân viên bán hàng cho chứng từ đã lập (doanh số theo nhân viên, đơn vị ở CRM Tổng quan).
  const [sellerTarget, setSellerTarget] = useState<FinanceDocument | null>(null);
  const [sellerId, setSellerId] = useState('');
  const saveSalesperson = async () => {
    if (!sellerTarget || saving) return;
    setSaving(true);
    try {
      await financeDocumentsApi.setSalesperson(sellerTarget.key, sellerId);
      setSellerTarget(null);
      await loadData();
      message.success(sellerId ? 'Đã gán nhân viên bán hàng.' : 'Đã bỏ nhân viên bán hàng của chứng từ.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lưu được nhân viên bán hàng.');
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    {
      title: 'Mã chứng từ',
      dataIndex: 'code',
      key: 'code',
      render: (code: string, record: FinanceDocument) => (
        <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
          {record.subtype === 'Báo giá' ? <SendOutlined /> : <FileDoneOutlined />} {code}
        </span>
      ),
    },
    {
      title: 'Khách hàng và nội dung',
      key: 'partnerName',
      render: (_: any, record: FinanceDocument) => {
        const folded = String(record.partnerName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
        const isIntermediary = record.status !== 'Đã hủy' && /\b(?:vi\s+)?momo\b|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|\bshopeepay\b|\bairpay\b|\bzalopay\b|cong\s+ty\s+(?:co\s+phan\s+)?zion\b|\bvnpay\b|vnpt[\s-]*(?:media|pay|money)|viettel\s*(?:pay|money)|\bpayoo\b|\bbaokim\b|\bnganluong\b|\bonepay\b|\b9pay\b|\bpay2s\b|\bsepay\b|\bnapas\b|\bthesieure\b|\bgachthe1s\b/i.test(folded);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ color: isIntermediary ? '#B91C1C' : 'var(--text-primary, #0F172A)' }}>{record.partnerName}{record.customerCode ? ` - ${record.customerCode}` : ''}</div>
            {isIntermediary && (
              <div>
                <Tag color="error">Cảnh báo đỏ - Sai khách hàng (Ví / Trung gian thanh toán)</Tag>
              </div>
            )}
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{record.description || 'Không có diễn giải'}</div>
            <DocumentLinesLink document={record} onOpen={setLinesTarget} />
            {record.terms?.contractNo && <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Hợp đồng {record.terms.contractNo}</div>}
            {(record.termWarnings || []).map((warning) => <div key={warning} style={{ fontSize: 12, color: '#D97706' }}>{warning}</div>)}
          </div>
        );
      },
    },
    { title: 'Phân loại', dataIndex: 'subtype', key: 'subtype', render: (value: string) => <Tag color={value === 'Báo giá' ? 'warning' : 'processing'}>{value}</Tag> },
    {
      title: 'Nguồn thu',
      key: 'shopId',
      width: 185,
      render: (_: unknown, record: FinanceDocument) => {
        if (record.shopCode || record.shopName) {
          return <Tag color="cyan">{formatShopSourceLabel(record.shopCode, record.shopName)}</Tag>;
        }
        if (record.status !== 'Đã hủy' && record.subtype !== 'Báo giá') {
          return <Tag color="warning">Chưa chọn Nguồn thu</Tag>;
        }
        return <span style={{ color: 'var(--text-muted, #94A3B8)' }}>-</span>;
      },
    },
    { title: 'Ngày', dataIndex: 'documentDate', key: 'documentDate', width: 120 },
    { title: 'Thuế GTGT', dataIndex: 'vatAmount', key: 'vatAmount', width: 140, render: (value: number, record: FinanceDocument) => <span>{formatMoney(value)} ({record.vatRate}%)</span> },
    { title: 'Tổng tiền', dataIndex: 'amount', key: 'amount', width: 150, render: (value: number) => <span>{formatMoney(value)}</span> },
    { title: 'Khuyến mại', key: 'promotion', width: 180, render: (_: unknown, record: FinanceDocument) => record.appliedPromotions?.length ? <span>{record.appliedPromotions.map((item) => item.code).join(', ')}<br /><span style={{ color: '#16A34A' }}>−{formatMoney(record.discountAmount || 0)}</span></span> : '-' },
    { title: 'Đã thu', dataIndex: 'paidAmount', key: 'paidAmount', width: 150, render: (value: number) => <span style={{ color: '#16A34A' }}>{formatMoney(value)}</span> },
    { title: 'Còn phải thu', dataIndex: 'remainingAmount', key: 'remainingAmount', width: 150, render: (value: number) => <span style={{ color: value > 0 ? '#DC2626' : '#16A34A' }}>{formatMoney(value)}</span> },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 140, render: (value: string) => <Tag color={value === 'Đã hủy' ? 'error' : value === 'Đã bàn giao' ? 'success' : 'processing'}>{value}</Tag> },
    { title: 'Nhân viên bán', key: 'salesperson', width: 170, render: (_: unknown, record: FinanceDocument) => (
      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>{record.salespersonName || '-'}</span>
        {record.status !== 'Đã hủy' && <Button onClick={() => { setSellerId(record.salespersonId || ''); setSellerTarget(record); }}>{record.salespersonId ? 'Đổi' : 'Gán'}</Button>}
      </span>
    ) },
    { title: 'Khách hàng CRM', key: 'customerLink', width: 150, render: (_: unknown, record: FinanceDocument) => record.customerId ? 'Đã liên kết' : record.status !== 'Đã hủy' ? <Button onClick={() => { linkForm.resetFields(); setLinkTarget(record); }}>Liên kết</Button> : '-' },
    documentPaymentColumn((record) => setPayTarget(record)),
    ledgerPostingColumn('documents', ledgerPosted, (key, title) => setLedgerTarget({ kind: 'documents', key, title }), (record) => record.code),
    {
      title: 'Hóa đơn ĐT',
      key: 'einvoiceStatus',
      width: 220,
      render: (_: unknown, record: FinanceDocument) => {
        if (record.subtype === 'Báo giá' || isAdjustment(record) || record.status === 'Đã hủy') {
          return <span style={{ color: 'var(--text-muted, #94A3B8)' }}>-</span>;
        }
        const st = String(record.einvoiceStatus || '').toLowerCase();
        const isIssued = st === 'issued' || st === 'adjusted';
        const isProcessing = st === 'processing';
        const hasShop = Boolean(String(record.shopId || '').trim());
        const locked = record.status === 'Đã hủy' || record.paidAmount > 0 || isLedgerPosted(ledgerPosted, 'documents', record.key);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
            {isIssued ? (
              <Tag color="success">{`Đã xuất ${record.einvoiceNumber || record.einvoiceReferenceCode || ''}`.trim()}</Tag>
            ) : isProcessing ? (
              <Tag color="processing">{`Đang xử lý ${record.einvoiceReferenceCode || ''}`.trim()}</Tag>
            ) : record.einvoiceId ? (
              <Tag color={st === 'failed' ? 'error' : 'warning'}>{`${st === 'failed' ? 'Lỗi' : 'Nháp'} ${record.einvoiceReferenceCode || ''}`.trim()}</Tag>
            ) : !hasShop ? (
              <Tag color="warning">Chưa có Nguồn thu</Tag>
            ) : (
              <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Chưa lập HĐĐT</span>
            )}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {isIssued ? (
                <Button onClick={() => navigate('/admin/finance/e-invoice/list')}>Xem HĐĐT</Button>
              ) : !hasShop ? (
                !locked ? <Button onClick={() => openEditModal(record)}>Gắn Nguồn thu</Button> : null
              ) : record.einvoiceId && record.einvoiceSource === 'tax_hub' ? (
                <Button
                  type="primary"
                  loading={creatingEInvoiceDocId === record.key}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => void handleCreateOrIssueEInvoice(record, true)}
                >
                  Xuất HĐĐT
                </Button>
              ) : !record.einvoiceId ? (
                <Button
                  loading={creatingEInvoiceDocId === record.key}
                  onClick={() => void handleCreateOrIssueEInvoice(record, false)}
                >
                  Lập HĐĐT
                </Button>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 140,
      render: (_: unknown, record: FinanceDocument) => {
        const locked = record.status === 'Đã hủy' || record.paidAmount > 0 || isLedgerPosted(ledgerPosted, 'documents', record.key);
        return (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button onClick={() => setQuoteOptionsTarget(record)}>Phương án và Bàn giao</Button>
            {!locked && <Button onClick={() => openEditModal(record)}>Sửa</Button>}
            {!locked && <Button danger onClick={() => { setCancelReason(''); setCancelTarget(record); }}>Hủy</Button>}
          </div>
        );
      },
    },
  ];

  const renderDynamicChart = () => (
    <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
      <h3 style={{ margin: '0 0 14px', fontSize: 16 }}>Cơ cấu doanh số theo chứng từ đã lưu</h3>
      {bySubtype.length ? bySubtype.map((item) => {
        const percent = totalSales > 0 ? Math.round((item.amount / totalSales) * 1000) / 10 : 0;
        return (
          <div key={item.name} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 4, fontSize: 13 }}>
              <span>{item.name}</span>
              <span style={{ color: '#009688' }}>{formatMoney(item.amount)} ({percent}%)</span>
            </div>
            <Progress percent={percent} strokeColor="#009688" showInfo={false} />
          </div>
        );
      }) : <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có chứng từ bán hàng để phân tích.</div>}
    </div>
  );

  const openEditModal = (record: FinanceDocument) => {
    setEditingDoc(record);
    form.resetFields();
    const net = Math.max(0, record.amount - (record.vatAmount || 0));
    setSubTotal(net);
    setVatRate(record.vatRate || 0);
    setDocumentDate(record.documentDate || currentBusinessDate());
    setLines(Array.isArray(record.lines) ? record.lines.map((l, idx) => ({
      id: `${record.key}-${idx}`,
      itemKey: l.itemKey,
      name: l.name,
      unit: l.unit || '',
      quantity: String(l.quantity),
      unitPrice: String(l.unitPrice),
      discount: l.discount ? String(l.discount) : '',
    })) : []);
    setSaleMode((record.terms as any)?.saleMode || 'domestic_goods');
    setPaymentMode('credit');
    setPaymentAccountId('');
    setIncludeStockOut(false);
    setIncludeEInvoiceDraft(false);
    setAutoPostLedger(false);
    setSelectedShopId(record.shopId || '');
    setSelectedShopProductId('');
    form.setFieldsValue({
      subtype: record.subtype,
      partnerName: record.partnerName,
      taxCode: record.taxCode,
      description: record.description,
      documentDate: record.documentDate,
      dueDate: record.dueDate,
      subTotal: net,
      vatRate: record.vatRate,
      shopId: record.shopId || '',
      status: record.status,
      ...(record.terms || {}),
    });
    setModalOpen(true);
  };

  const openCreateModal = (defaultSubtype?: string) => {
    setEditingDoc(null);
    form.resetFields();
    setSelectedCustomerId('');
    setSelectedPromotions([]);
    setPromotionPreview(null);
    setRequestId(crypto.randomUUID());
    setSubTotal(0);
    setLines([]);
    setVatRate(0);
    setSaleMode('domestic_goods');
    setPaymentMode('credit');
    setPaymentAccountId('');
    setIncludeStockOut(false);
    setIncludeEInvoiceDraft(false);
    setAutoPostLedger(false);
    setSelectedShopId('');
    setSelectedShopProductId('');
    setDocumentDate(currentBusinessDate());
    form.setFieldsValue({
      subtype: defaultSubtype || (isQuotes ? 'Báo giá' : 'Đơn bán hàng'),
      documentDate: currentBusinessDate(),
      vatRate: undefined,
      shopId: '',
      promotionKeys: [],
    });
    setModalOpen(true);
  };

  useLayoutEffect(() => {
    const sp = new URLSearchParams(location.search || '');
    if (sp.get('openCreate') === '1') {
      openCreateModal();
      sp.delete('openCreate');
      const nextSearch = sp.toString();
      navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="sales" /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <Segmented
          value={viewMode === 'process' ? 'process' : viewMode === 'debt' ? 'debt' : viewMode === 'pos' ? 'pos' : viewMode === 'rma' ? 'rma' : viewMode === 'deferred3387' ? 'deferred3387' : viewMode === 'pricePolicies' ? 'pricePolicies' : viewMode === 'ecommerce' ? 'ecommerce' : isQuotes ? 'quotes' : isContracts ? 'contracts' : isCharts ? 'charts' : 'orders'}
          onChange={(val) => {
            const v = String(val);
            if (v === 'process') { setViewMode('process'); navigate('/admin/finance/sales/process'); return; }
            if (v === 'debt') { setViewMode('debt'); navigate('/admin/finance/sales/debt'); return; }
            if (v === 'pos') { setViewMode('pos'); navigate('/admin/finance/sales/pos'); return; }
            if (v === 'rma') { setViewMode('rma'); navigate('/admin/finance/sales/rma'); return; }
            if (v === 'deferred3387') { setViewMode('deferred3387'); navigate('/admin/finance/sales/deferred-revenue'); return; }
            if (v === 'pricePolicies') { setViewMode('pricePolicies'); navigate('/admin/finance/sales/price-policies'); return; }
            if (v === 'ecommerce') { setViewMode('ecommerce'); navigate('/admin/finance/sales/ecommerce'); return; }
            setViewMode('list');
            if (v === 'quotes') navigate('/admin/finance/sales/quotes');
            else if (v === 'contracts') navigate('/admin/finance/sales/contracts');
            else if (v === 'charts') navigate('/admin/finance/sales/charts');
            else navigate('/admin/finance/sales/orders');
          }}
          options={[
            { value: 'process', label: 'Quy trình bán hàng' },
            { value: 'quotes', label: 'Báo giá' },
            { value: 'orders', label: 'Chứng từ bán hàng' },
            { value: 'contracts', label: 'Hợp đồng bán' },
            { value: 'pricePolicies', label: 'Chính sách giá' },
            { value: 'deferred3387', label: 'Doanh thu nhận trước 3387' },
            { value: 'pos', label: 'Bán quầy POS' },
            { value: 'ecommerce', label: 'Sàn TMĐT' },
            { value: 'rma', label: 'Bảo hành RMA' },
            { value: 'debt', label: 'Đối chiếu công nợ' },
            { value: 'charts', label: 'Biểu đồ' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExportMenuButton
            label="Xuất"
            fileName="Danh_sach_chung_tu_ban_hang"
            title="Danh sách chứng từ bán hàng"
            disabled={filteredData.length === 0}
            getMatrix={() => ({
              headers: ['Số CT', 'Phân loại', 'Nguồn thu', 'Ngày CT', 'Khách hàng', 'MST', 'Nội dung', 'Thuế suất (%)', 'Tiền thuế', 'Tổng cộng', 'Đã thu', 'Trạng thái'],
              rows: filteredData.map((d) => [
                d.code, d.subtype, formatShopSourceLabel(d.shopCode, d.shopName), d.documentDate, d.partnerName, d.taxCode || '', d.description || '',
                d.vatRate || 0, d.vatAmount || 0, d.amount || 0, d.paidAmount || 0, d.status,
              ]),
            })}
          />
          <Button onClick={() => setCreditLimitsOpen(true)}>Hạn mức tín dụng</Button>
          <Button onClick={() => navigate('/admin/finance/e-invoice')}>Hóa đơn điện tử</Button>
          <Button onClick={() => navigate('/admin/finance/sales/returns')}>Trả lại hàng bán</Button>
          <Button onClick={() => navigate('/admin/finance/sales/discounts')}>Giảm giá hàng bán</Button>
          <HelpGuideButton guideKey="sales_orders" />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng doanh số đã ghi nhận</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>{formatMoney(totalSales)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đã thu từ khách hàng</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>{formatMoney(totalCollected)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Còn phải thu (TK 131)</div>
          <div style={{ fontSize: 22, color: '#DC2626', marginTop: 4 }}>{formatMoney(totalReceivable)}</div>
        </div>
      </div>

      {viewMode === 'process' ? (
        <AccountingProcessFlow
          title="Quy trình bán hàng, xuất kho, lập hóa đơn và thu tiền"
          subtitle="Luồng báo giá, đơn bán, xuất kho, hóa đơn và thu tiền."
          steps={[
            {
              key: 'quote',
              stepNo: 1,
              title: 'Báo giá khách hàng',
              description: 'Gửi báo giá dịch vụ, hàng hóa và chiết khấu theo bảng giá.',
              count: data.filter((d) => d.subtype === 'Báo giá' && d.status !== 'Đã hủy').length,
              actionLabel: 'Lập báo giá',
              onClick: () => openCreateModal('Báo giá'),
            },
            {
              key: 'sale',
              stepNo: 2,
              title: 'Chứng từ bán hàng hợp nhất',
              description: 'Chọn thu tiền ngay hay ghi nợ TK 131, kiêm xuất kho và lập kèm hóa đơn nháp.',
              count: data.filter((d) => d.subtype !== 'Báo giá' && !isAdjustment(d) && d.status !== 'Đã hủy').length,
              actionLabel: 'Lập chứng từ bán',
              onClick: () => openCreateModal('Đơn bán hàng'),
            },
            {
              key: 'einvoice',
              stepNo: 3,
              title: 'Phát hành Hóa đơn điện tử',
              description: 'Rà soát hóa đơn nháp và phát hành qua nhà cung cấp để nhận mã CQT.',
              actionLabel: 'Mở Hóa đơn điện tử',
              onClick: () => navigate('/admin/finance/e-invoice'),
            },
            {
              key: 'collect',
              stepNo: 4,
              title: 'Thu tiền và đối chiếu công nợ',
              description: 'Ghi nhận phiếu thu tiền mặt hoặc báo có ngân hàng tất toán TK 131.',
              actionLabel: 'Mở Thu, chi tiền',
              onClick: () => navigate('/admin/finance/cash/transactions'),
            },
            {
              key: 'gl',
              stepNo: 5,
              title: 'Ghi sổ cái và khai thuế',
              description: 'Đối chiếu doanh thu TK 511, thuế GTGT đầu ra TK 33311 và tờ khai 01/GTGT.',
              actionLabel: 'Mở Sổ cái',
              onClick: () => navigate('/admin/finance/general/ledger'),
            },
          ]}
          masterLinks={[
            { label: 'Khách hàng (CRM)', path: '/admin/crm/customers' },
            { label: 'Danh mục hàng hóa', path: '/admin/finance/inventory/catalog' },
            { label: 'Dịch vụ doanh nghiệp', path: '/admin/services' },
            { label: 'Chương trình khuyến mại', path: '/admin/crm/promotions' },
          ]}
          reportLinks={[
            { label: 'Đối chiếu sổ cái', path: '/admin/finance/general/ledger?tab=reconcile' },
            { label: 'Khai thuế GTGT', path: '/admin/finance/tax/declaration' },
            { label: 'Tổng quan dòng tiền', path: '/admin/finance/cash/flow' },
          ]}
        />
      ) : viewMode === 'pricePolicies' ? (
        <SalesPricePolicyPanel />
      ) : viewMode === 'deferred3387' ? (
        <DeferredRevenueAndClearingPanel mode="deferred3387" />
      ) : viewMode === 'ecommerce' ? (
        <EcommerceChannelsPanel />
      ) : viewMode === 'pos' ? (
        <PosAndWarrantyRmaPanel mode="pos" />
      ) : viewMode === 'rma' ? (
        <PosAndWarrantyRmaPanel mode="rma" />
      ) : viewMode === 'debt' ? (
        <DebtReconciliationPanel side="receivable" documents={data} loading={loading} error={error} onReload={loadData} />
      ) : isCharts ? renderDynamicChart() : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#bbb' }} />}
              placeholder="Tìm mã chứng từ, khách hàng, nội dung..."
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              style={{ width: 340, borderRadius: 6 }}
              allowClear
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { void loadData(); void loadCustomers(); void loadPromotions(); }}>Làm mới</Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => openCreateModal()}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Thêm chứng từ bán
              </Button>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable dataSource={filteredData} columns={columns} loading={loading} enableExport={false} pagination={{ pageSize: 10 }} locale={{ emptyText: 'Chưa có chứng từ bán hàng.' }} />
          </div>
        </div>
      )}

      <DocumentLinesModal document={linesTarget} onClose={() => setLinesTarget(null)} />
      <DocumentPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onPaid={() => void loadData()} />
      <LedgerPostingModal target={ledgerTarget} onClose={() => setLedgerTarget(null)} onPosted={() => void reloadLedgerPostings()} />
      <Modal title="Chứng từ bán hàng hợp nhất" open={modalOpen} onCancel={() => { setModalOpen(false); setSelectedCustomerId(''); }} footer={null} width={1000}>
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Nghiệp vụ bán hàng</div>
              <Select
                value={saleMode}
                style={{ width: '100%' }}
                onChange={(val) => setSaleMode(val as SaleBusinessMode)}
                options={[
                  { value: 'domestic_goods', label: '1. Bán hàng hóa trong nước' },
                  { value: 'service', label: '2. Bán dịch vụ trong nước' },
                  { value: 'export', label: '3. Bán hàng hóa, dịch vụ xuất khẩu' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Trạng thái thu tiền</div>
              <Segmented
                value={paymentMode}
                onChange={(val) => setPaymentMode(val as VoucherPaymentMode)}
                options={[
                  { value: 'credit', label: 'Chưa thu tiền (Công nợ)' },
                  { value: 'immediate', label: 'Thu tiền ngay' },
                ]}
              />
            </div>
            {paymentMode === 'immediate' && !editingDoc && (
              <div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Tài khoản nhận tiền ngay</div>
                <BankAccountSelect
                  includePettyCash
                  value={paymentAccountId || undefined}
                  placeholder="Chọn quỹ tiền mặt hoặc ngân hàng"
                  onChange={(val) => setPaymentAccountId(val)}
                />
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', marginBottom: 14 }}>
            <Checkbox checked={includeStockOut} onChange={(e) => setIncludeStockOut(Boolean(e.target.checked))}>Kiêm phiếu xuất kho (theo dòng mặt hàng kho)</Checkbox>
            <Checkbox checked={includeEInvoiceDraft} onChange={(e) => setIncludeEInvoiceDraft(Boolean(e.target.checked))}>Lập kèm hóa đơn điện tử nháp</Checkbox>
            <Checkbox checked={autoPostLedger} onChange={(e) => setAutoPostLedger(Boolean(e.target.checked))}>Tự động ghi Sổ cái sau khi lưu</Checkbox>
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Hiển thị định khoản</span>
              <Switch checked={showAccounts} onChange={(checked) => setShowAccounts(Boolean(checked))} />
            </div>
          </div>

          <Form.Item name="subtype" label="Phân loại chứng từ" rules={[{ required: true }]}>
            <Select options={[{ label: 'Báo giá', value: 'Báo giá' }, { label: 'Đơn bán hàng', value: 'Đơn bán hàng' }, { label: 'Hợp đồng bán', value: 'Hợp đồng bán' }]} onChange={() => setPromotionPreview(null)} />
          </Form.Item>
          <Form.Item name="customerId" label="Khách hàng trong danh bạ">
            <ContactSelect type="customer" allowClear
              onCreated={(created) => setCustomers((current) => [...current.filter((item) => item.key !== created.key), created])}
              onSelectContact={(selected) => {
                setSelectedCustomerId(selected?.key || '');
                setPromotionPreview(null);
                if (selected) {
                  form.setFieldsValue({ partnerName: selected.name, taxCode: selected.taxCode || '' });
                } else {
                  form.setFieldsValue({ partnerName: '', taxCode: '' });
                  setCreditCheckAlert(null);
                }
              }} />
          </Form.Item>
          {creditCheckAlert && (creditCheckAlert.status === 'exceeded' || creditCheckAlert.status === 'warning') && (
            <div style={{ marginBottom: 12 }}>
              <Alert
                type={creditCheckAlert.status === 'exceeded' ? 'error' : 'warning'}
                showIcon
                message={
                  creditCheckAlert.status === 'exceeded'
                    ? `Vượt hạn mức tín dụng ${(Number(creditCheckAlert.exceededByVnd) || 0).toLocaleString('vi-VN')} ₫ (Công nợ dự kiến ${(Number(creditCheckAlert.projectedReceivableVnd) || 0).toLocaleString('vi-VN')} ₫ / Hạn mức ${(Number(creditCheckAlert.creditLimitVnd) || 0).toLocaleString('vi-VN')} ₫)`
                    : `Cảnh báo hạn mức tín dụng: đã sử dụng ${creditCheckAlert.utilizationPct}% hạn mức (${(Number(creditCheckAlert.projectedReceivableVnd) || 0).toLocaleString('vi-VN')} ₫ / ${(Number(creditCheckAlert.creditLimitVnd) || 0).toLocaleString('vi-VN')} ₫)`
                }
              />
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="salespersonId" label="Nhân viên bán hàng">
              <EmployeeSelect valueKey="id" allowClear placeholder="Chọn nhân viên phụ trách chứng từ" />
            </Form.Item>
            <Form.Item
              name="shopId"
              label="Sản phẩm"
              rules={includeEInvoiceDraft ? [{ required: true, message: 'Chọn sản phẩm để lập Hóa đơn điện tử' }] : undefined}
            >
              <UnifiedShopProductSelect
                allowClear
                placeholder="Chọn sản phẩm"
                shopId={selectedShopId || ''}
                productId={selectedShopProductId || ''}
                onChange={(pid, sid, prod, shop) => {
                  setSelectedShopId(sid || '');
                  setSelectedShopProductId(pid || '');
                  form.setFieldsValue({ shopId: sid || '' });
                  if (prod) {
                    const prodVat = vatRateForDate(prod.vatRate, documentDate);
                    setVatRate(prodVat ?? 0);
                    form.setFieldsValue({
                      vatRate: prodVat,
                      description: prod.name,
                    });
                    if (Number(prod.unitPrice || 0) > 0 && lines.length === 0) {
                      const price = Math.round(Number(prod.unitPrice || 0));
                      const nextLines: DocumentLineDraft[] = [{
                        id: crypto.randomUUID(),
                        name: prod.name,
                        unit: prod.unit || 'Lần',
                        quantity: '1',
                        unitPrice: String(price),
                        discount: '',
                      }];
                      setLines(nextLines);
                      setSubTotal(price);
                      form.setFieldsValue({ subTotal: price });
                    }
                    setPromotionPreview(null);
                  } else if (shop) {
                    const nextVat = vatRateForDate(shop.defaultVatRate, documentDate);
                    if (!lines.length && nextVat !== undefined) {
                      setVatRate(nextVat ?? 0);
                      form.setFieldsValue({ vatRate: nextVat });
                      setPromotionPreview(null);
                    }
                    const curDesc = String(form.getFieldValue('description') || '').trim();
                    if (!curDesc && shop.defaultItemName) {
                      form.setFieldsValue({ description: shop.defaultItemName });
                    }
                  }
                }}
              />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="partnerName" label="Tên khách hàng" rules={[{ required: true, whitespace: true }]}>
              <Input disabled={!!selectedCustomerId} />
            </Form.Item>
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
              <Form.Item name="taxCode" label="Mã số thuế khách hàng" style={{ flex: 1 }}>
                <Input placeholder="10 số, 13 số hoặc số định danh 12 số" />
              </Form.Item>
              <div style={{ marginBottom: 14 }}>
                <TaxCodeLookupButton
                  getTaxCode={() => String(form.getFieldValue('taxCode') || '')}
                  onApply={(found) => {
                    form.setFieldsValue({
                      taxCode: found.mst,
                      ...(found.name && !selectedCustomerId ? { partnerName: found.name } : {}),
                    });
                  }}
                />
              </div>
            </div>
          </div>
          <Form.Item name="description" label="Nội dung hàng hóa / dịch vụ">
            <Input.TextArea rows={2} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="documentDate" label="Ngày chứng từ" rules={[{ required: true }]}>
              <DatePicker placeholder="Chọn ngày chứng từ" onChange={(dateStr) => { setDocumentDate(dateStr); setPromotionPreview(null); if (vatRateForDate(form.getFieldValue('vatRate'), dateStr) === undefined) { form.setFieldValue('vatRate', undefined); setVatRate(0); } }} />
            </Form.Item>
            <Form.Item name="dueDate" label="Hạn thanh toán">
              <DatePicker placeholder="Chọn hạn thanh toán" />
            </Form.Item>
          </div>
          <DocumentLinesEditor value={lines} onChange={(next) => {
            setLines(next);
            const updated = subtotalAfterEdit(next);
            setSubTotal(updated ?? 0);
            form.setFieldValue('subTotal', updated);
            setPromotionPreview(null);
          }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="subTotal" label={lines.length ? 'Tiền hàng chưa thuế theo các dòng hàng' : 'Tiền hàng chưa thuế, trước khuyến mại'} rules={[{ required: true }]}>
              <Input type="number" min={1} disabled={lines.length > 0} onChange={(event: React.ChangeEvent<HTMLInputElement>) => { setSubTotal(Number(event.target.value) || 0); setPromotionPreview(null); }} />
            </Form.Item>
            <Form.Item name="vatRate" label="Thuế suất GTGT" rules={[{ required: true, message: 'Chọn thuế suất.' }, { enum: vatRateOptions(documentDate).map(o => o.value), message: 'Chọn lại thuế suất theo ngày chứng từ.' }]}>
              <Select placeholder="Chọn theo hóa đơn" options={vatRateOptions(documentDate)} onChange={(value: number) => { setVatRate(Number(value) || 0); setPromotionPreview(null); }} />
            </Form.Item>
          </div>
          <div style={{ marginBottom: 14, color: 'var(--text-muted, #64748B)' }}>
            Thuế GTGT {formatMoney(vatAmount)}, tổng thanh toán <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(subTotal + vatAmount)}</span>.
          </div>
          {showAccounts && suggestedJournal.lines.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>Xem trước định khoản kế toán (TT133 / TT99)</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ color: 'var(--text-muted, #64748B)', textAlign: 'left', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                    <th style={{ padding: '4px 0', fontWeight: 400 }}>Tài khoản</th>
                    <th style={{ padding: '4px 0', fontWeight: 400 }}>Diễn giải</th>
                    <th style={{ padding: '4px 0', fontWeight: 400, textAlign: 'right' }}>Nợ</th>
                    <th style={{ padding: '4px 0', fontWeight: 400, textAlign: 'right' }}>Có</th>
                  </tr>
                </thead>
                <tbody>
                  {suggestedJournal.lines.map((line, idx) => (
                    <tr key={`${line.account}-${idx}`} style={{ borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                      <td style={{ padding: '5px 0', color: '#009688' }}>{line.account}</td>
                      <td style={{ padding: '5px 0', color: 'var(--text-secondary, #475569)' }}>{line.label}</td>
                      <td style={{ padding: '5px 0', textAlign: 'right' }}>{line.debit ? formatMoney(line.debit) : '-'}</td>
                      <td style={{ padding: '5px 0', textAlign: 'right' }}>{line.credit ? formatMoney(line.credit) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {includeEInvoiceDraft && (
            <Alert
              type={selectedShopId ? 'info' : 'warning'}
              showIcon
              style={{ marginBottom: 14 }}
              message={
                selectedShopId
                  ? 'Hóa đơn điện tử tạo kèm sẽ lưu thành bản nháp trong mục Hóa đơn điện tử theo đúng Nguồn thu và dữ liệu chứng từ đã chọn.'
                  : 'Cần chọn Nguồn thu ở trên mới có thể lập kèm Hóa đơn điện tử cho chứng từ bán hàng này.'
              }
            />
          )}
          <Form.Item name="status" label="Trạng thái" initialValue="Đang triển khai">
            <Select options={salesStatusOptions} onChange={() => setPromotionPreview(null)} />
          </Form.Item>
          <Form.Item name="promotionKeys" label="Chương trình khuyến mại">
            <Select mode="multiple" placeholder="Chọn chương trình" options={promotions.filter((item) => item.enabled && item.promotionType === 'Chiết khấu').map((item) => ({ value: item.key, label: `${item.code} - ${item.name}` }))} onChange={(value) => { setSelectedPromotions(Array.isArray(value) ? value : []); setPromotionPreview(null); }} />
          </Form.Item>
          <TradeTermsFields />
          {selectedPromotions.length > 0 && <div style={{ marginBottom: 14 }}>
            <Button onClick={() => void calculatePromotions()} loading={previewing}>Tính khuyến mại</Button>
            {promotionPreview && <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              {promotionPreview.applications.map((item) => <div key={item.key}>{item.code} - {item.name}: −{formatMoney(item.discount)}</div>)}
              <div style={{ marginTop: 4, color: '#16A34A' }}>Tổng chiết khấu: {formatMoney(promotionPreview.discountAmount)}</div>
              <div style={{ color: 'var(--text-primary, #0F172A)' }}>Tổng tiền sau khuyến mại: {formatMoney(promotionPreview.netAmount)}</div>
            </div>}
          </div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, marginTop: 14 }}>
            <HelpGuideButton guideKey="sales_form" />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setModalOpen(false)}>Hủy</Button>
              <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
                Lưu chứng từ
              </Button>
            </div>
          </div>
        </Form>
      </Modal>
      <Modal title="Nhân viên bán hàng của chứng từ" open={!!sellerTarget} onCancel={() => setSellerTarget(null)} footer={null} width={520}>
        <div style={{ margin: '14px 0' }}>{sellerTarget?.code} - {sellerTarget?.partnerName}</div>
        <EmployeeSelect valueKey="id" allowClear value={sellerId} onChange={(value: string) => setSellerId(value || '')} placeholder="Chọn nhân viên bán hàng" />
        <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12, marginTop: 8 }}>Để trống rồi lưu để bỏ nhân viên bán hàng của chứng từ.</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, marginTop: 16 }}>
          <Button onClick={() => setSellerTarget(null)}>Hủy</Button>
          <Button type="primary" loading={saving} onClick={() => void saveSalesperson()} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu</Button>
        </div>
      </Modal>
      <Modal title="Liên kết khách hàng với chứng từ" open={!!linkTarget} onCancel={() => setLinkTarget(null)} footer={null} width={560}>
        <Form form={linkForm} layout="vertical" onFinish={linkCustomer} style={{ marginTop: 14 }}>
          <div style={{ marginBottom: 14 }}>{linkTarget?.code} - {linkTarget?.partnerName}</div>
          <Form.Item name="customerId" label="Khách hàng trong danh bạ" rules={[{ required: true }]}>
            <ContactSelect
              type="customer"
              placeholder="Chọn hoặc thêm khách hàng trong danh bạ"
              onCreated={(c) => setCustomers((prev) => [...prev.filter((item) => item.key !== c.key), c])}
            />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setLinkTarget(null)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu liên kết</Button>
          </div>
        </Form>
      </Modal>
      <Modal
        title={`Hủy chứng từ ${cancelTarget?.code || ''}`}
        open={Boolean(cancelTarget)}
        onCancel={() => !saving && setCancelTarget(null)}
        onOk={async () => {
          if (!cancelTarget || !cancelReason.trim()) {
            message.error('Nhập lý do hủy chứng từ.');
            return;
          }
          setSaving(true);
          try {
            await financeDocumentsApi.cancel(cancelTarget.key, cancelReason.trim());
            message.success(`Đã hủy chứng từ ${cancelTarget.code}.`);
            setCancelTarget(null);
            await loadData();
          } catch (err: any) {
            message.error(err?.response?.data?.message || 'Không thể hủy chứng từ.');
          } finally {
            setSaving(false);
          }
        }}
        okText="Xác nhận hủy"
        okButtonProps={{ danger: true }}
        confirmLoading={saving}
      >
        <div style={{ marginBottom: 10 }}>Chứng từ {cancelTarget?.code} ({cancelTarget?.partnerName}) sẽ chuyển sang trạng thái Đã hủy và lưu lịch sử kiểm toán.</div>
        <Input.TextArea rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Nhập lý do hủy chứng từ..." />
      </Modal>
      <CustomerCreditLimitsModal open={creditLimitsOpen} onClose={() => setCreditLimitsOpen(false)} />
      <MultiOptionQuoteAndHandoverModal document={quoteOptionsTarget} onClose={() => setQuoteOptionsTarget(null)} />
    </div>
  );
};

export interface SalesVoucherAlertBridge {
  alertId: string;
  alertCode: string;
  sourceCashId?: string;
  sourceBankTxId?: string;
  sourceEinvoiceId?: string;
  disableAutoEInvoiceDraft?: boolean;
  sourceCashLabel?: string;
}

export interface SalesVoucherModalProps {
  open: boolean;
  initialPreset?: {
    subtype?: string;
    partnerName?: string;
    taxCode?: string;
    description?: string;
    documentDate?: string;
    dueDate?: string;
    subTotal?: number;
    vatRate?: number;
    vatAmount?: number;
    totalAmount?: number;
    shopId?: string;
    productId?: string;
    status?: string;
  } | null;
  alertBridge?: SalesVoucherAlertBridge | null;
  onCancel: () => void;
  onSaved?: (doc?: FinanceDocument) => void;
}

/** Dialog gốc Chứng từ bán hàng hợp nhất (dùng khi mở từ Cảnh báo tạo Đơn bán hàng). */
export const SalesVoucherModal: React.FC<SalesVoucherModalProps> = ({
  open,
  initialPreset = null,
  alertBridge = null,
  onCancel,
  onSaved,
}) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [saleMode, setSaleMode] = useState<SaleBusinessMode>('domestic_goods');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedShopId, setSelectedShopId] = useState('');
  const [selectedShopProductId, setSelectedShopProductId] = useState('');
  const [subTotal, setSubTotal] = useState(0);
  const [vatRate, setVatRate] = useState(0);
  const [documentDate, setDocumentDate] = useState(currentBusinessDate());
  const [lines, setLines] = useState<DocumentLineDraft[]>([]);
  const [includeEInvoiceDraft, setIncludeEInvoiceDraft] = useState(true);
  const [autoPostLedger, setAutoPostLedger] = useState(false);
  const [watchedPartner, setWatchedPartner] = useState('');

  useEffect(() => {
    if (!open) return;
    const p = initialPreset || {};
    const initDate = p.documentDate || currentBusinessDate();
    const initVat = vatRateForDate(p.vatRate, initDate);
    const initNet = Number(p.subTotal || 0);
    setSaleMode('domestic_goods');
    setSelectedCustomerId('');
    setSelectedShopId(p.shopId || '');
    setSelectedShopProductId(p.productId || '');
    setSubTotal(initNet);
    setVatRate(initVat ?? 0);
    setDocumentDate(initDate);
    setLines([]);
    setIncludeEInvoiceDraft(Boolean(p.shopId) && !alertBridge?.disableAutoEInvoiceDraft && !alertBridge?.sourceEinvoiceId);
    setAutoPostLedger(false);
    setWatchedPartner(p.partnerName || 'Bán cho người tiêu dùng');
    form.resetFields();
    form.setFieldsValue({
      subtype: p.subtype || 'Đơn bán hàng',
      partnerName: p.partnerName || 'Bán cho người tiêu dùng',
      taxCode: p.taxCode || '',
      description: p.description || '',
      documentDate: initDate,
      dueDate: p.dueDate || initDate,
      subTotal: initNet > 0 ? initNet : undefined,
      vatRate: initVat,
      shopId: p.shopId || '',
      status: p.status || 'Đã duyệt',
    });
  }, [open, initialPreset, form]);

  const usePresetExactVat = (netVal: number, rateVal: number) => (
    initialPreset?.vatAmount !== undefined
    && Number.isFinite(Number(initialPreset.vatAmount))
    && Number(netVal) === Number(initialPreset.subTotal || 0)
    && Number(rateVal) === Number(initialPreset.vatRate || 0)
  );
  const vatAmount = usePresetExactVat(subTotal, vatRate)
    ? Math.round(Number(initialPreset?.vatAmount || 0))
    : vatOf(subTotal, vatRate);

  const handleSave = async (values: any) => {
    if (saving) return;
    const net = Number(values.subTotal) || 0;
    const rate = Number(values.vatRate) || 0;
    const vat = usePresetExactVat(net, rate)
      ? Math.round(Number(initialPreset?.vatAmount || 0))
      : vatOf(net, rate);
    const amount = net + vat;
    const linesProblem = linesDraftProblem(lines);
    if (linesProblem) {
      message.error(linesProblem);
      return;
    }
    if (includeEInvoiceDraft && (values.subtype || 'Đơn bán hàng') !== 'Báo giá' && !values.shopId) {
      message.error('Vui lòng chọn Nguồn thu trước khi lập kèm Hóa đơn điện tử.');
      return;
    }
    setSaving(true);
    try {
      const docDate = values.documentDate || currentBusinessDate();
      const createdRes = await financeDocumentsApi.create({
        documentType: 'sale',
        subtype: values.subtype || 'Đơn bán hàng',
        partnerName: values.partnerName,
        description: values.description || '',
        amount,
        paidAmount: 0,
        documentDate: docDate,
        dueDate: values.dueDate || docDate,
        status: values.status || 'Đã duyệt',
        taxCode: values.taxCode || '',
        vatRate: rate,
        vatAmount: vat,
        shopId: values.shopId || '',
        terms: { ...termsFromValues(values), saleMode },
        ...(lines.length ? { lines: linesPayload(lines) } : {}),
        ...(values.customerId ? { customerId: values.customerId } : {}),
        ...(values.salespersonId ? { salespersonId: values.salespersonId } : {}),
      });
      const createdDoc = createdRes.data?.document;
      const followUpErrors: string[] = [];
      if (createdDoc && (alertBridge?.sourceCashId || alertBridge?.sourceBankTxId)) {
        try {
          await documentLinksApi.confirm({
            direction: 'in',
            sourceType: alertBridge.sourceCashId ? 'cash_transaction' : 'bank_transaction',
            sourceId: alertBridge.sourceCashId || alertBridge.sourceBankTxId || '',
            targetType: 'finance_document',
            targetId: createdDoc.key,
            linkType: 'payment_settlement',
            allocatedAmount: createdDoc.amount,
            certainty: 'confirmed',
            matchRule: 'manual_sales_modal',
            note: `Đối trừ thanh toán chứng từ bán hàng ${createdDoc.code}`,
          });
        } catch (linkErr: any) {
          followUpErrors.push(`Liên kết chứng từ thu tiền: ${linkErr?.response?.data?.message || 'chưa gắn được'}`);
        }
      }
      if (createdDoc && alertBridge?.sourceEinvoiceId) {
        try {
          await documentLinksApi.confirm({
            direction: 'in',
            sourceType: 'finance_document',
            sourceId: createdDoc.key,
            targetType: 'tax_hub_einvoice',
            targetId: alertBridge.sourceEinvoiceId,
            linkType: 'order_to_invoice',
            allocatedAmount: createdDoc.amount,
            certainty: 'confirmed',
            matchRule: 'manual_sales_modal',
            note: `Gắn chứng từ bán hàng ${createdDoc.code} vào hóa đơn đã xuất`,
          });
        } catch (invLinkErr: any) {
          followUpErrors.push(`Liên kết hóa đơn điện tử: ${invLinkErr?.response?.data?.message || 'chưa gắn được'}`);
        }
      }
      if (createdDoc && includeEInvoiceDraft && createdDoc.subtype !== 'Báo giá' && (createdDoc.shopId || values.shopId)) {
        try {
          await taxHubApi.createEInvoiceFromSalesDoc({
            salesDocId: createdDoc.key,
            shopId: createdDoc.shopId || values.shopId || undefined,
            vatRate: Number(rate),
            itemName: lines.length === 0 ? (values.description || createdDoc.description || undefined) : undefined,
            items: lines.length > 0
              ? lines.map((l) => {
                const qty = Number(l.quantity) || 1;
                const unitPrice = Number(l.unitPrice) || 0;
                return {
                  item_code: '',
                  item_name: l.name,
                  unit: l.unit || 'Lần',
                  quantity: qty,
                  unit_price: unitPrice,
                  amount: Math.max(0, Math.round(qty * unitPrice) - (Number(l.discount) || 0)),
                  tax_rate: Number(rate),
                };
              })
              : undefined,
            buyer: {
              name: values.partnerName,
              taxCode: values.taxCode || '',
              type: values.taxCode ? 'organization' : 'individual',
            },
            issueNow: false,
          });
        } catch (einvErr: any) {
          followUpErrors.push(`Hóa đơn nháp: ${einvErr?.response?.data?.message || 'chưa tạo được'}`);
        }
      }
      if (createdDoc && autoPostLedger && createdDoc.subtype !== 'Báo giá' && createdDoc.status !== 'Đã hủy') {
        try {
          const accountMap = saleMode === 'service' ? { '511': '5113' } : undefined;
          await financeLedgerPostingApi.post('documents', createdDoc.key, accountMap);
        } catch (glErr: any) {
          followUpErrors.push(`Ghi sổ cái: ${glErr?.response?.data?.message || 'chưa ghi được'}`);
        }
      }
      if (alertBridge) {
        try {
          await alertsApi.evaluate();
        } catch (evalErr) {
          console.warn('Không cập nhật được trạng thái cảnh báo sau khi lưu đơn bán:', evalErr);
        }
        emitLocalDomainInvalidation(['alerts', 'sales', 'cash', 'einvoices', 'overviews']);
      }
      if (followUpErrors.length > 0) {
        message.warning(`Đã tạo chứng từ bán hàng ${createdDoc?.code || ''}, nhưng còn mục cần kiểm tra: ${followUpErrors.join('; ')}.`);
      } else {
        message.success(`Đã tạo chứng từ bán hàng ${createdDoc?.code || ''}.`);
      }
      onSaved?.(createdDoc);
      onCancel();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu chứng từ bán hàng.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Chứng từ bán hàng hợp nhất" open={open} onCancel={() => !saving && onCancel()} footer={null} width={1000} destroyOnClose>
      <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 10 }}>
        {alertBridge && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
            {alertBridge.sourceCashLabel && (
              <div style={{ fontSize: 13.5, color: '#0F172A' }}>{alertBridge.sourceCashLabel}</div>
            )}
            <LiveTransformSvgPreview
              beforeTitle="Hiện tại"
              beforeRows={[
                { label: 'Phiếu thu', value: alertBridge.sourceCashLabel || 'Khoản thu bán hàng', isError: false },
                { label: 'Đơn bán hàng', value: 'Chưa gắn chứng từ bán hàng', isError: true },
              ]}
              afterTitle="Sau khi lưu"
              afterRows={[
                { label: 'Phiếu thu', value: `${watchedPartner || 'Bán cho người tiêu dùng'} (${formatMoney(subTotal + vatAmount)})`, isSuccess: true },
                { label: 'Đơn bán hàng', value: includeEInvoiceDraft && selectedShopId ? 'Tạo Đơn bán + Nháp HĐĐT' : 'Đã lập và gắn Đơn bán', isSuccess: true },
              ]}
            />
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Nghiệp vụ bán hàng</div>
            <Select
              value={saleMode}
              style={{ width: '100%' }}
              onChange={(val) => setSaleMode(val as SaleBusinessMode)}
              options={[
                { value: 'domestic_goods', label: '1. Bán hàng hóa trong nước' },
                { value: 'service', label: '2. Bán dịch vụ trong nước' },
                { value: 'export', label: '3. Bán hàng hóa, dịch vụ xuất khẩu' },
              ]}
            />
          </div>
          <Form.Item name="subtype" label="Phân loại chứng từ" rules={[{ required: true }]} style={{ marginBottom: 0 }}>
            <Select options={[{ label: 'Đơn bán hàng', value: 'Đơn bán hàng' }, { label: 'Hợp đồng bán', value: 'Hợp đồng bán' }, { label: 'Báo giá', value: 'Báo giá' }]} />
          </Form.Item>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', marginBottom: 14 }}>
          <Checkbox checked={includeEInvoiceDraft} onChange={(e) => setIncludeEInvoiceDraft(Boolean(e.target.checked))}>Lập kèm hóa đơn điện tử nháp</Checkbox>
          <Checkbox checked={autoPostLedger} onChange={(e) => setAutoPostLedger(Boolean(e.target.checked))}>Tự động ghi Sổ cái sau khi lưu</Checkbox>
        </div>
        <Form.Item name="customerId" label="Khách hàng trong danh bạ">
          <ContactSelect
            type="customer"
            allowClear
            onSelectContact={(selected) => {
              setSelectedCustomerId(selected?.key || '');
              if (selected) {
                setWatchedPartner(selected.name);
                form.setFieldsValue({ partnerName: selected.name, taxCode: selected.taxCode || '' });
              } else {
                setWatchedPartner('Bán cho người tiêu dùng');
                form.setFieldsValue({ partnerName: 'Bán cho người tiêu dùng', taxCode: '' });
              }
            }}
          />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Form.Item name="salespersonId" label="Nhân viên bán hàng">
            <EmployeeSelect valueKey="id" allowClear placeholder="Chọn nhân viên phụ trách chứng từ" />
          </Form.Item>
          <Form.Item
            name="shopId"
            label="Sản phẩm"
            rules={includeEInvoiceDraft ? [{ required: true, message: 'Chọn sản phẩm để lập Hóa đơn điện tử' }] : undefined}
          >
            <UnifiedShopProductSelect
              allowClear
              placeholder="Chọn sản phẩm"
              shopId={selectedShopId || ''}
              productId={selectedShopProductId || ''}
              onChange={(pid, sid, prod, shop) => {
                setSelectedShopId(sid || '');
                setSelectedShopProductId(pid || '');
                form.setFieldsValue({ shopId: sid || '' });
                if (prod) {
                  const prodVat = vatRateForDate(prod.vatRate, documentDate);
                  setVatRate(prodVat ?? 0);
                  form.setFieldsValue({ vatRate: prodVat, description: prod.name });
                  if (Number(prod.unitPrice || 0) > 0 && lines.length === 0) {
                    const price = Math.round(Number(prod.unitPrice || 0));
                    setLines([{ id: crypto.randomUUID(), name: prod.name, unit: prod.unit || 'Lần', quantity: '1', unitPrice: String(price), discount: '' }]);
                    setSubTotal(price);
                    form.setFieldsValue({ subTotal: price });
                  }
                } else if (shop) {
                  const nextVat = vatRateForDate(shop.defaultVatRate, documentDate);
                  if (!lines.length && nextVat !== undefined) {
                    setVatRate(nextVat ?? 0);
                    form.setFieldsValue({ vatRate: nextVat });
                  }
                  if (!String(form.getFieldValue('description') || '').trim() && shop.defaultItemName) {
                    form.setFieldsValue({ description: shop.defaultItemName });
                  }
                }
              }}
            />
          </Form.Item>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Form.Item name="partnerName" label="Tên khách hàng" rules={[{ required: true, whitespace: true }]}>
            <Input disabled={!!selectedCustomerId} onChange={(e) => setWatchedPartner(e.target.value)} />
          </Form.Item>
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
            <Form.Item name="taxCode" label="Mã số thuế khách hàng" style={{ flex: 1 }}>
              <Input placeholder="10 số, 13 số hoặc số định danh 12 số" />
            </Form.Item>
            <div style={{ marginBottom: 14 }}>
              <TaxCodeLookupButton
                getTaxCode={() => String(form.getFieldValue('taxCode') || '')}
                onApply={(found) => {
                  if (found.name && !selectedCustomerId) setWatchedPartner(found.name);
                  form.setFieldsValue({ taxCode: found.mst, ...(found.name && !selectedCustomerId ? { partnerName: found.name } : {}) });
                }}
              />
            </div>
          </div>
        </div>
        <Form.Item name="description" label="Nội dung hàng hóa / dịch vụ">
          <Input.TextArea rows={2} />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Form.Item name="documentDate" label="Ngày chứng từ" rules={[{ required: true }]}>
            <DatePicker placeholder="Chọn ngày chứng từ" onChange={(dateStr) => { setDocumentDate(dateStr); if (vatRateForDate(form.getFieldValue('vatRate'), dateStr) === undefined) { form.setFieldValue('vatRate', undefined); setVatRate(0); } }} />
          </Form.Item>
          <Form.Item name="dueDate" label="Hạn thanh toán">
            <DatePicker placeholder="Chọn hạn thanh toán" />
          </Form.Item>
        </div>
        <DocumentLinesEditor value={lines} onChange={(next) => {
          setLines(next);
          const updated = subtotalAfterEdit(next);
          setSubTotal(updated ?? 0);
          form.setFieldValue('subTotal', updated);
        }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Form.Item name="subTotal" label={lines.length ? 'Tiền hàng chưa thuế theo các dòng hàng' : 'Tiền hàng chưa thuế'} rules={[{ required: true }]}>
            <Input type="number" min={1} disabled={lines.length > 0} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSubTotal(Number(e.target.value) || 0)} />
          </Form.Item>
          <Form.Item name="vatRate" label="Thuế suất GTGT" rules={[{ required: true, message: 'Chọn thuế suất.' }, { enum: vatRateOptions(documentDate).map(o => o.value), message: 'Chọn lại thuế suất theo ngày chứng từ.' }]}>
            <Select placeholder="Chọn theo hóa đơn" options={vatRateOptions(documentDate)} onChange={(value: number) => setVatRate(Number(value) || 0)} />
          </Form.Item>
        </div>
        <div style={{ marginBottom: 14, color: 'var(--text-muted, #64748B)' }}>
          Thuế GTGT {formatMoney(vatAmount)}, tổng thanh toán <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(subTotal + vatAmount)}</span>.
        </div>
        <Form.Item name="status" label="Trạng thái" initialValue="Đã duyệt">
          <Select options={salesStatusOptions} />
        </Form.Item>
        <TradeTermsFields />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <Button htmlType="button" disabled={saving} onClick={onCancel}>Hủy</Button>
          <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
            Lưu chứng từ
          </Button>
        </div>
      </Form>
    </Modal>
  );
};

export const SalesModule: React.FC = () => {
  const location = useLocation();
  const currentPath = location.pathname.replace(/^\/admin/, '');
  if (currentPath === '/finance/sales/returns') return <TradeAdjustmentsModule side="sale" kind="return" />;
  if (currentPath === '/finance/sales/discounts') return <TradeAdjustmentsModule side="sale" kind="discount" />;
  return <SalesDocumentsModule />;
};
