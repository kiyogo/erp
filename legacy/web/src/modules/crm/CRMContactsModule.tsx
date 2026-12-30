import React, { useEffect, useMemo, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { CoaAccountSelect } from '../finance/FinanceMasterSelects';
import {
  ApartmentOutlined,
  BuildOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  ShopOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Tabs, Checkbox, Alert } from '../../custom-ui';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import api from '../../api/axios';
import { CrmContact, CrmContactDuplicateMatch, CrmContactType, crmContactsApi, collectionsApi, financeDocumentsApi, financeCashApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { useNavigate } from 'react-router-dom';
import { crmContactExportRows } from './crmContactExports';
import { PROVINCE_OPTIONS } from '../../services/addressService';

type ContactFilter = CrmContactType | 'all';

const formatMoney = (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;

const typeMeta: Record<CrmContactType, { label: string; title: string; icon: React.ReactNode; accent: string; tagColor: string }> = {
  customer: { label: 'Khách hàng', title: 'Khách hàng và công nợ phải thu', icon: <UserOutlined />, accent: '#16A34A', tagColor: 'success' },
  supplier: { label: 'Nhà cung cấp', title: 'Nhà cung cấp và công nợ phải trả', icon: <ShopOutlined />, accent: '#2563EB', tagColor: 'blue' },
  partner: { label: 'Đối tác', title: 'Đối tác phân phối', icon: <ApartmentOutlined />, accent: '#7C3AED', tagColor: 'purple' },
};

const ALL_CONTACT_ROLES: CrmContactType[] = ['customer', 'supplier', 'partner'];

const getContactRoles = (contact: CrmContact): CrmContactType[] => {
  if (Array.isArray(contact.roles) && contact.roles.length) {
    const valid = contact.roles.filter((r): r is CrmContactType => ALL_CONTACT_ROLES.includes(r));
    if (valid.length) return valid;
  }
  const roles: CrmContactType[] = [contact.type];
  if (contact.details?.isSupplier && !roles.includes('supplier')) roles.push('supplier');
  return roles;
};

const statusOptions = [
  { label: 'Đang hoạt động', value: 'Đang hoạt động' },
  { label: 'Đang hợp tác', value: 'Đang hợp tác' },
  { label: 'Tạm dừng', value: 'Tạm dừng' },
];

export const CRMContactsModule: React.FC<{ type?: ContactFilter; createDialogOpen?: boolean; onCreateDialogClose?: () => void; onCreated?: (contact: CrmContact) => void }> = ({ type = 'all', createDialogOpen, onCreateDialogClose, onCreated }) => {
  const navigate = useNavigate();
  const [data, setData] = useState<CrmContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState<ContactFilter>(type);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
  const [contact360Loading, setContact360Loading] = useState(false);
  const [contact360, setContact360] = useState<{
    documents: any[];
    cashTxs: any[];
    einvoices: any[];
    contracts: any[];
    tickets: any[];
  }>({ documents: [], cashTxs: [], einvoices: [], contracts: [], tickets: [] });

  useEffect(() => {
    if (!drawerOpen || !selectedContact) return;
    let active = true;
    const contactId = selectedContact.id || selectedContact.key;
    const contactNameLower = String(selectedContact.name || '').trim().toLowerCase();
    const contactTaxLower = String(selectedContact.taxCode || '').trim().toLowerCase();
    const contactCodeLower = String(selectedContact.code || '').trim().toLowerCase();
    setContact360Loading(true);
    void Promise.allSettled([
      financeDocumentsApi.getAll(),
      financeCashApi.getPage({ page: 1, limit: 50, counterpartyId: contactId }),
      api.get('/tax-hub/einvoices/unified', { params: { search: selectedContact.taxCode || selectedContact.name, page: 1, pageSize: 20 } }),
      api.get('/contracts'),
      collectionsApi.get<any>('tickets'),
    ]).then(([docsRes, cashRes, einvRes, contractsRes, ticketsRes]) => {
      if (!active) return;
      const allDocs = docsRes.status === 'fulfilled' && Array.isArray(docsRes.value.data?.data) ? docsRes.value.data.data : [];
      const documents = allDocs.filter((d: any) =>
        (d.contactId && d.contactId === contactId)
        || (contactTaxLower && String(d.taxCode || '').trim().toLowerCase() === contactTaxLower)
        || (contactNameLower && String(d.partnerName || '').trim().toLowerCase() === contactNameLower)
      );
      const cashTxs = cashRes.status === 'fulfilled' && Array.isArray(cashRes.value.data?.data) ? cashRes.value.data.data : [];
      const allEinv = einvRes.status === 'fulfilled' && Array.isArray(einvRes.value.data?.data) ? einvRes.value.data.data : [];
      const einvoices = allEinv.filter((inv: any) =>
        (inv.links?.crmCustomerId && inv.links.crmCustomerId === contactId)
        || (contactTaxLower && String(inv.buyer?.taxCode || '').trim().toLowerCase() === contactTaxLower)
        || (contactNameLower && String(inv.buyer?.name || '').trim().toLowerCase() === contactNameLower)
      );
      const allContracts = contractsRes.status === 'fulfilled' && Array.isArray(contractsRes.value.data?.data) ? contractsRes.value.data.data : [];
      const contracts = allContracts.filter((c: any) =>
        (c.contactId && c.contactId === contactId)
        || (contactCodeLower && String(c.partnerCode || '').trim().toLowerCase() === contactCodeLower)
        || (contactNameLower && String(c.partnerName || c.partyB || '').trim().toLowerCase().includes(contactNameLower))
      );
      const allTickets = ticketsRes.status === 'fulfilled' && Array.isArray(ticketsRes.value.data?.data) ? ticketsRes.value.data.data : [];
      const tickets = allTickets.filter((t: any) =>
        (t.contactId && t.contactId === contactId)
        || (t.customerId && t.customerId === contactId)
        || (contactNameLower && String(t.customerName || t.requester || '').trim().toLowerCase().includes(contactNameLower))
      );
      setContact360({ documents, cashTxs, einvoices, contracts, tickets });
      setContact360Loading(false);
    });
    return () => { active = false; };
  }, [drawerOpen, selectedContact]);
  const [editingContact, setEditingContact] = useState<CrmContact | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<CrmContactType[]>(() => [type === 'all' ? 'customer' : type]);
  const [duplicateMatches, setDuplicateMatches] = useState<CrmContactDuplicateMatch[]>([]);
  const [form] = Form.useForm();
  const [bankRows, setBankRows] = useState<Array<{ accountNumber: string; bankName: string; branch: string; province: string }>>([]);
  const [addressRows, setAddressRows] = useState<string[]>([]);
  const [customRows, setCustomRows] = useState<Array<{ name: string; value: string }>>([]);
  const [paymentTerms, setPaymentTerms] = useState<Array<{ key: string; code: string; name: string; creditDays: number; discountDays: number; discountRate: number }>>([]);
  const [paymentTermsError, setPaymentTermsError] = useState(false);
  const [paymentTermOpen, setPaymentTermOpen] = useState(false);
  const [paymentTermForm] = Form.useForm();

  useEffect(() => {
    setTypeFilter(type);
  }, [type]);

  useEffect(() => {
    if (!createDialogOpen) return;
    const defaultRole: CrmContactType = type === 'all' ? 'customer' : type;
    setEditingContact(null);
    setSelectedRoles([defaultRole]);
    setDuplicateMatches([]);
    form.resetFields();
    setBankRows([{ accountNumber: '', bankName: '', branch: '', province: '' }]);
    setAddressRows([]);
    setCustomRows(Array.from({ length: 5 }, (_, index) => ({ name: `Trường mở rộng ${index + 1}`, value: '' })));
    form.setFieldsValue({ type: defaultRole, status: 'Đang hoạt động', debtBalance: 0, totalValue: 0, creditLimit: 0, details: { entityKind: 'organization', isSupplier: defaultRole === 'supplier' } });
    setModalOpen(true);
  }, [createDialogOpen, type]);

  const closeContactDialog = () => { setModalOpen(false); setEditingContact(null); setDuplicateMatches([]); onCreateDialogClose?.(); };

  const checkDuplicateIdentity = async (overrideTaxCode?: string, overrideCitizenId?: string) => {
    const taxCode = String(overrideTaxCode ?? form.getFieldValue('taxCode') ?? '').trim();
    const citizenId = String(overrideCitizenId ?? form.getFieldValue(['details', 'citizenId']) ?? '').trim();
    if (!taxCode && !citizenId) {
      setDuplicateMatches([]);
      return;
    }
    try {
      const { data: result } = await crmContactsApi.checkDuplicate({
        taxCode: taxCode || undefined,
        citizenId: citizenId || undefined,
        excludeId: editingContact?.id || editingContact?.key,
      });
      setDuplicateMatches(Array.isArray(result?.matches) ? result.matches : []);
    } catch {
      // Fallback kiểm tra cục bộ theo MST hoặc số căn cước nếu chưa gọi được API kiểm tra trùng.
      const excludeKey = editingContact?.id || editingContact?.key;
      const localMatches: CrmContactDuplicateMatch[] = [];
      for (const item of data) {
        if (item.key === excludeKey || item.id === excludeKey) continue;
        if (taxCode && item.taxCode && item.taxCode.trim().toLowerCase() === taxCode.toLowerCase()) {
          localMatches.push({ id: item.id || item.key, key: item.key, code: item.code, name: item.name, type: item.type, roles: getContactRoles(item), taxCode: item.taxCode, matchedBy: 'taxCode' });
        } else if (citizenId && item.details?.citizenId && item.details.citizenId.trim().toLowerCase() === citizenId.toLowerCase()) {
          localMatches.push({ id: item.id || item.key, key: item.key, code: item.code, name: item.name, type: item.type, roles: getContactRoles(item), taxCode: item.taxCode, matchedBy: 'identityNumber' });
        }
      }
      setDuplicateMatches(localMatches);
    }
  };

  const openExistingMatchForRoles = async (matchId: string) => {
    const local = data.find((item) => item.key === matchId || item.id === matchId);
    if (local) {
      openEdit(local);
      return;
    }
    try {
      const response = await crmContactsApi.getAll();
      const found = (response.data?.data || []).find((item) => item.key === matchId || item.id === matchId);
      if (found) {
        openEdit(found);
      } else {
        message.error('Không tìm thấy hồ sơ pháp nhân trùng khớp.');
      }
    } catch {
      message.error('Không tải được hồ sơ pháp nhân hiện có.');
    }
  };

  const toggleRole = (role: CrmContactType, checked: boolean) => {
    setSelectedRoles((current) => {
      const next = checked
        ? (current.includes(role) ? current : [...current, role])
        : current.filter((item) => item !== role);
      form.setFieldsValue({
        ...(next[0] ? { type: next[0] } : {}),
        details: { ...(form.getFieldValue('details') || {}), isSupplier: next.includes('supplier') },
      });
      return next;
    });
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const response = await crmContactsApi.getAll(type === 'all' ? undefined : type);
      if (!Array.isArray(response.data?.data)) throw new Error('Dữ liệu danh sách đối tác không hợp lệ.');
      setData(response.data.data);
    } catch (error: any) {
      setData([]);
      message.error(error?.response?.data?.message || 'Không tải được danh sách đối tác.');
    } finally {
      setLoading(false);
    }
  };

  const loadPaymentTerms = async () => {
    try {
      const response = await collectionsApi.get<{ key: string; code: string; name: string; creditDays: number; discountDays: number; discountRate: number }>('crm_payment_terms', { limit: 500 });
      if (!Array.isArray(response.data?.data)) throw new Error('Dữ liệu điều khoản thanh toán không hợp lệ.');
      setPaymentTerms(response.data.data);
      setPaymentTermsError(false);
    } catch {
      // Preserve previously loaded payment terms so editing other fields cannot silently wipe them.
      setPaymentTermsError(true);
    }
  };

  useEffect(() => {
    void loadData();
    void loadPaymentTerms();
  }, [type]);

  const savePaymentTerm = async (values: any) => {
    const term = { key: crypto.randomUUID(), code: String(values.code).trim(), name: String(values.name).trim(), creditDays: Number(values.creditDays) || 0, discountDays: Number(values.discountDays) || 0, discountRate: Number(values.discountRate) || 0 };
    if (paymentTerms.some(item => item.code.toLowerCase() === term.code.toLowerCase())) { message.error('Mã điều khoản thanh toán đã tồn tại.'); return; }
    try {
      await collectionsApi.create('crm_payment_terms', term, term.key);
      setPaymentTerms(current => [...current, term]);
      form.setFieldsValue({ details: { ...form.getFieldValue('details'), paymentTerm: term.code, creditDays: term.creditDays } });
      paymentTermForm.resetFields();
      setPaymentTermOpen(false);
      message.success('Đã thêm điều khoản thanh toán.');
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể thêm điều khoản thanh toán.'); }
  };

  const visibleData = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return data.filter((item) => {
      const matchType = typeFilter === 'all' || getContactRoles(item).includes(typeFilter);
      const matchSearch =
        !keyword ||
        (item.code || '').toLowerCase().includes(keyword) ||
        (item.name || '').toLowerCase().includes(keyword) ||
        (item.taxCode || '').toLowerCase().includes(keyword) ||
        (item.contactPerson || '').toLowerCase().includes(keyword) ||
        (item.phone || '').toLowerCase().includes(keyword) ||
        (item.email || '').toLowerCase().includes(keyword);
      return matchType && matchSearch;
    });
  }, [data, searchText, typeFilter]);

  const totalValue = visibleData.reduce((sum, item) => sum + item.totalValue, 0);
  const totalDebt = visibleData.reduce((sum, item) => sum + item.debtBalance, 0);
  const activeCount = visibleData.filter((item) => !item.status.includes('Tạm')).length;
  const pageTitle = type === 'all' ? 'Khách hàng và đối tác' : typeMeta[type].title;

  const handleSave = async (values: any) => {
    if (saving) return;
    const rolesToSave: CrmContactType[] = selectedRoles.length ? selectedRoles : [editingContact?.type || (type === 'all' ? 'customer' : type)];
    if (!selectedRoles.length) {
      message.error('Chọn ít nhất một vai trò pháp nhân (Khách hàng, Nhà cung cấp hoặc Đối tác).');
      return;
    }
    setSaving(true);
    try {
      const fields = {
        name: values.name,
        taxCode: values.taxCode || '',
        industry: values.industry || '',
        contactPerson: values.contactPerson || '',
        phone: values.phone || '',
        email: values.email || '',
        address: values.address || '',
        bankAccount: values.bankAccount || '',
        roles: rolesToSave,
        details: {
          ...(values.details || {}),
          isSupplier: rolesToSave.includes('supplier'),
          bankAccounts: bankRows.filter(row => row.accountNumber || row.bankName || row.branch || row.province),
          addresses: addressRows.filter(Boolean),
          customFields: customRows,
        },
        creditLimit: Number(values.creditLimit) || 0,
        totalValue: Number(values.totalValue) || 0,
        debtBalance: Number(values.debtBalance) || 0,
        tier: values.tier || 'Tiêu chuẩn',
        accountManager: values.accountManager || '',
        status: values.status || 'Đang hoạt động',
      };
      if (editingContact) {
        const response = await crmContactsApi.update(editingContact.key, fields);
        setSelectedContact(response.data.contact);
        message.success('Đã cập nhật hồ sơ pháp nhân và vai trò.');
      } else {
        const primaryType = rolesToSave[0];
        const response = await crmContactsApi.create({ ...fields, type: primaryType });
        onCreated?.(response.data.contact);
        const createdTypeLabel = rolesToSave.map((r) => typeMeta[r].label.toLowerCase()).join(', ');
        message.success(`Đã lưu pháp nhân (${createdTypeLabel}) vào dữ liệu hệ thống.`);
      }
      closeContactDialog();
      form.resetFields();
      await loadData();
    } catch (error: any) {
      const duplicateContact = error?.response?.data?.duplicateContact;
      if (error?.response?.status === 409 && duplicateContact) {
        setDuplicateMatches([{
          id: duplicateContact.id || duplicateContact.key,
          key: duplicateContact.key || duplicateContact.id,
          code: duplicateContact.code,
          name: duplicateContact.name,
          type: duplicateContact.type || 'customer',
          roles: duplicateContact.roles,
          taxCode: duplicateContact.taxCode || '',
          matchedBy: duplicateContact.matchedBy || 'taxCode',
        }]);
      }
      message.error(error?.response?.data?.message || 'Không thể lưu hồ sơ đối tác.');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (contact: CrmContact) => {
    const roles = getContactRoles(contact);
    setEditingContact(contact);
    setSelectedRoles(roles);
    setDuplicateMatches([]);
    form.setFieldsValue({
      ...contact,
      details: {
        ...(contact.details || {}),
        isSupplier: roles.includes('supplier'),
      },
    });
    setBankRows(contact.details?.bankAccounts?.length ? contact.details.bankAccounts.map(row => ({ ...row })) : [{ accountNumber: '', bankName: '', branch: '', province: '' }]);
    setAddressRows(contact.details?.addresses?.length ? [...contact.details.addresses] : []);
    setCustomRows(contact.details?.customFields?.length ? contact.details.customFields.map(row => ({ ...row })) : Array.from({ length: 5 }, (_, index) => ({ name: `Trường mở rộng ${index + 1}`, value: '' })));
    setDrawerOpen(false);
    setModalOpen(true);
  };

  const exportContacts = () => downloadFile('Danh_ba_khach_hang_doi_tac.xlsx', generateValidXlsxBlob(crmContactExportRows(visibleData)));

  const columns = [
    {
      title: 'Mã và vai trò',
      key: 'code',
      width: 210,
      render: (_: any, record: CrmContact) => {
        const roles = getContactRoles(record);
        return (
          <div>
            <div style={{ color: typeMeta[record.type].accent, display: 'flex', alignItems: 'center', gap: 6 }}>
              {typeMeta[record.type].icon} {record.code}
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
              {roles.map((role) => (
                <Tag key={role} color={typeMeta[role].tagColor}>
                  {typeMeta[role].label}
                </Tag>
              ))}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Tên đối tác và liên hệ',
      key: 'name',
      render: (_: any, record: CrmContact) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)' }}>{record.name}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {record.contactPerson || 'Chưa có người liên hệ'} - {record.phone || 'Chưa có SĐT'}
          </div>
        </div>
      ),
    },
    { title: 'MST', dataIndex: 'taxCode', key: 'taxCode', width: 120, render: (value: string) => value || 'Chưa nhập' },
    { title: 'Ngành/Lĩnh vực', dataIndex: 'industry', key: 'industry', render: (value: string) => value || 'Chưa nhập' },
    { title: 'Giá trị giao dịch', dataIndex: 'totalValue', key: 'totalValue', width: 155, render: (value: number) => <span>{formatMoney(value)}</span> },
    { title: 'Công nợ', dataIndex: 'debtBalance', key: 'debtBalance', width: 140, render: (value: number) => <span style={{ color: value > 0 ? '#DC2626' : '#64748B' }}>{formatMoney(value)}</span> },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130, render: (value: string) => <Tag color={value.includes('Tạm') ? 'error' : 'success'}>{value}</Tag> },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 90,
      render: (_: any, record: CrmContact) => (
        <Button icon={<EyeOutlined />} onClick={() => { setSelectedContact(record); setDrawerOpen(true); }}>
          Xem
        </Button>
      ),
    },
  ];

  return (
    <div style={{ padding: onCreateDialogClose ? 0 : '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {!onCreateDialogClose && <>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="crm" /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>{pageTitle}</h1>
          <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
            Dữ liệu lưu qua backend, dùng chung cho CRM, bán/mua hàng và công nợ.
          </div>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Làm mới</Button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng bản ghi</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>{visibleData.length}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đang hoạt động</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>{activeCount}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Giá trị giao dịch</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>{formatMoney(totalValue)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Công nợ hiện tại</div>
          <div style={{ fontSize: 22, color: totalDebt > 0 ? '#DC2626' : '#64748B', marginTop: 4 }}>{formatMoney(totalDebt)}</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {type === 'all' && (
            <Select
              value={typeFilter}
              onChange={(value) => setTypeFilter(value)}
              style={{ width: 170 }}
              options={[
                { label: 'Tất cả', value: 'all' },
                { label: 'Khách hàng', value: 'customer' },
                { label: 'Nhà cung cấp', value: 'supplier' },
                { label: 'Đối tác', value: 'partner' },
              ]}
            />
          )}
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm mã, tên, MST, liên hệ..."
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            style={{ width: 300 }}
            allowClear
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <HelpGuideButton guideKey="crm_contacts" />
          <Button disabled={!visibleData.length} onClick={exportContacts}>Xuất Excel</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              const defaultRole: CrmContactType = type === 'all' ? 'customer' : type;
              setEditingContact(null);
              setSelectedRoles([defaultRole]);
              setDuplicateMatches([]);
              form.resetFields();
              setBankRows([{ accountNumber: '', bankName: '', branch: '', province: '' }]);
              setAddressRows([]);
              setCustomRows(Array.from({ length: 5 }, (_, index) => ({ name: `Trường mở rộng ${index + 1}`, value: '' })));
              form.setFieldsValue({ type: defaultRole, status: 'Đang hoạt động', debtBalance: 0, totalValue: 0, creditLimit: 0, details: { entityKind: 'organization', isSupplier: defaultRole === 'supplier' } });
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm mới
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable dataSource={visibleData} columns={columns} loading={loading} pagination={{ pageSize: 10 }} locale={{ emptyText: 'Chưa có dữ liệu đối tác.' }} />
      </div>

      </>}
      <Modal className="crm-contact-dialog" title={editingContact ? 'Cập nhật hồ sơ pháp nhân' : 'Thông tin pháp nhân và đối tác'} open={modalOpen} onCancel={closeContactDialog} footer={null} width="min(1120px, calc(100vw - 32px))">
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 14 }}>
          <div className="crm-contact-header-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.35fr) minmax(0, 1.15fr)', gap: 14, alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <Form.Item name={['details', 'entityKind']} initialValue="organization" style={{ marginBottom: 0, flex: 1 }}>
                <Select options={[{ label: 'Tổ chức', value: 'organization' }, { label: 'Cá nhân', value: 'person' }]} />
              </Form.Item>
              {editingContact && <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>{editingContact.code}</span>}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              {ALL_CONTACT_ROLES.map((role) => (
                <Checkbox
                  key={role}
                  checked={selectedRoles.includes(role)}
                  onChange={(event) => toggleRole(role, event.target.checked)}
                >
                  {typeMeta[role].label}
                </Checkbox>
              ))}
              <Form.Item name={['details', 'isMember']} valuePropName="checked" style={{ marginBottom: 0 }}><Checkbox>Thành viên</Checkbox></Form.Item>
              <Form.Item name={['details', 'isInternal']} valuePropName="checked" style={{ marginBottom: 0 }}><Checkbox>Nội bộ</Checkbox></Form.Item>
            </div>
            <Form.Item name="name" label="Tên khách hàng / đối tác" rules={[{ required: true, whitespace: true }]} style={{ marginBottom: 0 }}><Input /></Form.Item>
          </div>
          {duplicateMatches.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <Alert
                type="warning"
                showIcon
                message="Phát hiện hồ sơ trùng mã số thuế hoặc số căn cước"
                description={
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {duplicateMatches.map((match) => (
                      <div key={match.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span>
                          {match.code} - {match.name} ({(match.roles?.length ? match.roles : [match.type]).map((r) => typeMeta[r].label).join(', ')}) - Trùng {match.matchedBy === 'taxCode' ? 'MST' : 'CCCD'}
                        </span>
                        <Button onClick={() => void openExistingMatchForRoles(match.id || match.key)}>
                          Mở hồ sơ hiện có
                        </Button>
                      </div>
                    ))}
                  </div>
                }
              />
            </div>
          )}
          <div className="crm-contact-fields-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '3px 14px', marginTop: 10 }}>
            <Form.Item name="taxCode" label="Mã số thuế">
              <Input onBlur={(e: any) => void checkDuplicateIdentity(e.target.value, undefined)} />
            </Form.Item>
            <Form.Item name="industry" label="Ngành/Lĩnh vực">
              <Input />
            </Form.Item>
            <Form.Item name="contactPerson" label="Người liên hệ">
              <Input />
            </Form.Item>
            <Form.Item name="phone" label="Số điện thoại"><Input /></Form.Item>
            <Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Email không đúng định dạng.' }]}><Input /></Form.Item>
            <Form.Item name={['details', 'website']} label="Website"><Input /></Form.Item>
            <Form.Item name={['details', 'customerGroup']} label="Nhóm khách hàng"><Input /></Form.Item>
            <Form.Item name="address" label="Địa chỉ"><Input /></Form.Item>
            <Form.Item name={['details', 'province']} label="Tỉnh, thành phố"><Select showSearch allowClear options={PROVINCE_OPTIONS.map(option => ({ label: option.label, value: option.label }))} /></Form.Item>
            <Form.Item name={['details', 'ward']} label="Xã, phường, đặc khu"><Input /></Form.Item>
            <Form.Item name={['details', 'customerSource']} label="Nguồn khách hàng"><Input /></Form.Item>
          </div>
          <div className="crm-contact-fields-grid crm-contact-money-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '3px 14px' }}>
            <Form.Item name="creditLimit" label="Hạn mức">
              <Input type="number" min={0} />
            </Form.Item>
            <Form.Item name="totalValue" label="Giá trị giao dịch">
              <Input type="number" min={0} />
            </Form.Item>
            <Form.Item name="debtBalance" label="Công nợ">
              <Input type="number" min={0} />
            </Form.Item>
          </div>
          <Form.Item name="tier" label="Hạng đối tác" initialValue="Tiêu chuẩn" style={{ display: 'none' }}><Input /></Form.Item>
          <Form.Item name="status" initialValue="Đang hoạt động" style={{ display: 'none' }}><Select options={statusOptions} /></Form.Item>
          <Form.Item name="accountManager" style={{ display: 'none' }}><Input /></Form.Item>
          <Tabs items={[
            { key: 'contact', label: 'Thông tin liên hệ', children: <div className="crm-contact-tab-panel crm-contact-tab-grid">
              <div className="crm-contact-salutation-grid"><Form.Item name={['details', 'salutation']} label="Xưng hô"><Select options={['Anh', 'Bà', 'Bạn', 'Chị', 'Miss', 'Ông'].map(value => ({ label: value, value }))} /></Form.Item><Form.Item name={['details', 'personalName']} label="Họ và tên"><Input /></Form.Item></div>
              <div><Form.Item name={['details', 'invoiceRecipientName']} label="Người nhận hóa đơn điện tử"><Input /></Form.Item><Form.Item name={['details', 'invoiceRecipientEmails']} label="Email nhận hóa đơn"><Input placeholder="Có thể nhập nhiều email, phân cách bằng dấu ;" /></Form.Item></div>
              <div className="crm-contact-id-grid"><Form.Item name={['details', 'citizenId']} label="Số căn cước"><Input maxLength={12} placeholder="12 số" onBlur={(e: any) => void checkDuplicateIdentity(undefined, e.target.value)} /></Form.Item><Form.Item name={['details', 'idIssueDate']} label="Ngày cấp"><Input type="date" /></Form.Item><Form.Item name={['details', 'idIssuePlace']} label="Nơi cấp"><Input /></Form.Item><Form.Item name={['details', 'passportNo']} label="Số hộ chiếu"><Input /></Form.Item></div>
              <div><Form.Item name={['details', 'invoiceRecipientPhone']} label="Điện thoại nhận hóa đơn"><Input /></Form.Item><Form.Item name={['details', 'socialInsuranceCode']} label="Mã số ĐVQHNS / BHXH"><Input /></Form.Item></div>
            </div> },
            { key: 'identity', label: 'Thông tin pháp lý', children: <div className="crm-contact-tab-panel crm-contact-tab-grid">
              <div><Form.Item name={['details', 'representative']} label="Người đại diện pháp luật"><Input /></Form.Item><Form.Item name={['details', 'representativeTitle']} label="Chức danh người đại diện"><Input /></Form.Item></div>
              <div><Form.Item name={['details', 'dateOfBirth']} label="Ngày sinh"><Input type="date" /></Form.Item><Form.Item name={['details', 'gender']} label="Giới tính"><Select allowClear options={['Nam', 'Nữ', 'Khác'].map(value => ({ label: value, value }))} /></Form.Item></div>
              <div><Form.Item name={['details', 'nationality']} label="Quốc tịch"><Input /></Form.Item></div>
            </div> },
            { key: 'privacy', label: 'Dữ liệu cá nhân', children: <div className="crm-contact-tab-panel crm-contact-tab-grid">
              <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>Ghi nhận sự đồng ý xử lý dữ liệu cá nhân của khách hàng.</div>
              <div><Form.Item name={['details', 'dataConsent']} valuePropName="checked"><Checkbox>Khách hàng đã đồng ý xử lý dữ liệu cá nhân</Checkbox></Form.Item><Form.Item name={['details', 'dataConsentDate']} label="Ngày đồng ý"><Input type="date" /></Form.Item></div>
              <div><Form.Item name={['details', 'dataConsentPurposes']} label="Mục đích đã đồng ý"><Input placeholder="Ví dụ: chăm sóc khách hàng, giao hàng" /></Form.Item><Form.Item name={['details', 'marketingOptIn']} valuePropName="checked"><Checkbox>Đồng ý nhận tin quảng cáo, khuyến mại</Checkbox></Form.Item></div>
            </div> },
            { key: 'payment', label: 'Điều khoản thanh toán', children: <div className="crm-contact-tab-panel crm-contact-payment-grid">
              <Form.Item label="Điều khoản thanh toán">
                <div style={{ display: 'flex', gap: 4 }}>
                  <Form.Item name={['details', 'paymentTerm']} style={{ flex: 1, marginBottom: 0 }}>
                    <Select showSearch placeholder={paymentTermsError ? 'Thiếu dữ liệu thanh toán' : 'Chọn điều khoản'} options={paymentTerms.map(term => ({ value: term.code, label: `${term.code} - ${term.name}` }))} onChange={(value: string) => { const term = paymentTerms.find(item => item.code === value); if (term) form.setFieldsValue({ details: { ...form.getFieldValue('details'), creditDays: term.creditDays } }); }} />
                  </Form.Item>
                  <Button aria-label="Thêm điều khoản thanh toán" icon={<PlusOutlined />} onClick={() => { paymentTermForm.resetFields(); setPaymentTermOpen(true); }} />
                </div>
                {paymentTermsError && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 12, color: '#B45309' }}>
                    <span>Thiếu dữ liệu thanh toán. Điều khoản đã lưu vẫn được giữ nguyên.</span>
                    <Button onClick={() => void loadPaymentTerms()}>Tải lại</Button>
                  </div>
                )}
              </Form.Item>
              <Form.Item name={['details', 'creditDays']} label="Số ngày được nợ"><Input type="number" min={0} /></Form.Item>
              <Form.Item name={['details', 'maxDebt']} label="Số nợ tối đa"><Input type="number" min={0} /></Form.Item>
              <Form.Item name={['details', 'receivableAccount']} label="Tài khoản công nợ phải thu"><CoaAccountSelect placeholder="131" /></Form.Item>
              <Form.Item name={['details', 'memberType']} label="Loại thành viên"><Select options={['Thành viên chính thức', 'Thành viên liên kết góp vốn', 'Thành viên liên kết không góp vốn'].map(value => ({ label: value, value }))} /></Form.Item>
              <Form.Item name={['details', 'memberGroup']} label="Đội, tổ"><Input /></Form.Item>
            </div> },
            { key: 'banks', label: 'Tài khoản ngân hàng', children: <div className="crm-contact-tab-panel crm-bank-panel">
              <div className="crm-bank-grid crm-bank-header"><span>Số tài khoản</span><span>Tên ngân hàng</span><span>Chi nhánh</span><span>Tỉnh/TP của ngân hàng</span><span /></div>
              {bankRows.map((row, index) => <div key={index} className="crm-bank-grid crm-bank-row">{(['accountNumber', 'bankName', 'branch', 'province'] as const).map(field => <Input key={field} aria-label={`${field} ngân hàng ${index + 1}`} value={row[field]} onChange={event => setBankRows(current => current.map((item, rowIndex) => rowIndex === index ? { ...item, [field]: event.target.value } : item))} />)}<Button aria-label={`Xóa tài khoản ngân hàng ${index + 1}`} onClick={() => setBankRows(current => current.filter((_, rowIndex) => rowIndex !== index))}>×</Button></div>)}
              <div className="crm-bank-actions"><Button onClick={() => setBankRows(current => [...current, { accountNumber: '', bankName: '', branch: '', province: '' }])}>Thêm dòng</Button><Button onClick={() => setBankRows([])}>Xóa hết dòng</Button></div>
            </div> },
            { key: 'addresses', label: 'Địa chỉ khác', children: <div className="crm-contact-tab-panel"><Checkbox checked={form.getFieldValue(['details', 'sameAsCustomer'])} onChange={event => form.setFieldsValue({ details: { ...form.getFieldValue('details'), sameAsCustomer: event.target.checked } })}>Giống địa chỉ khách hàng</Checkbox>{addressRows.map((value, index) => <div key={index} style={{ display: 'flex', gap: 8, marginTop: 8 }}><Input value={value} onChange={event => setAddressRows(current => current.map((row, rowIndex) => rowIndex === index ? event.target.value : row))} /><Button onClick={() => setAddressRows(current => current.filter((_, rowIndex) => rowIndex !== index))}>Xóa</Button></div>)}<Button style={{ marginTop: 8 }} onClick={() => setAddressRows(current => [...current, ''])}>Thêm dòng</Button><Button style={{ margin: '8px 0 0 8px' }} onClick={() => setAddressRows([])}>Xóa hết dòng</Button></div> },
            { key: 'notes', label: 'Ghi chú', children: <div className="crm-contact-tab-panel"><Form.Item name={['details', 'note']} label="Ghi chú"><Input.TextArea rows={7} /></Form.Item></div> },
            { key: 'custom', label: 'Thông tin bổ sung', children: <div className="crm-contact-tab-panel"><div style={{ color: 'var(--text-muted, #64748B)', fontStyle: 'italic', marginBottom: 8 }}>Thông tin bổ sung dùng để quản lý trường dữ liệu riêng của đơn vị.</div>{customRows.map((row, index) => <div key={index} className="crm-custom-field-row"><Input value={row.name} onChange={event => setCustomRows(current => current.map((item, rowIndex) => rowIndex === index ? { ...item, name: event.target.value } : item))} /><Input value={row.value} onChange={event => setCustomRows(current => current.map((item, rowIndex) => rowIndex === index ? { ...item, value: event.target.value } : item))} /></div>)}</div> },
          ]} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={closeContactDialog}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingContact ? 'Lưu thay đổi' : 'Lưu đối tác'}
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal title="Thêm điều khoản thanh toán" open={paymentTermOpen} onCancel={() => setPaymentTermOpen(false)} footer={null} width="min(650px, calc(100vw - 32px))">
        <Form form={paymentTermForm} layout="vertical" onFinish={savePaymentTerm} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14 }}>
            <Form.Item name="code" label="Mã" rules={[{ required: true, whitespace: true }]}><Input maxLength={40} /></Form.Item>
            <Form.Item name="name" label="Tên" rules={[{ required: true, whitespace: true }]}><Input maxLength={160} /></Form.Item>
            <Form.Item name="creditDays" label="Số ngày được nợ" initialValue={0}><Input type="number" min={0} max={3650} /></Form.Item>
            <Form.Item name="discountDays" label="Thời hạn hưởng chiết khấu" initialValue={0}><Input type="number" min={0} max={3650} /></Form.Item>
            <Form.Item name="discountRate" label="Tỷ lệ chiết khấu" initialValue={0}><Input type="number" min={0} max={100} step="0.01" /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}><Button onClick={() => setPaymentTermOpen(false)}>Hủy</Button><Button type="primary" htmlType="submit">Cất và Thêm</Button></div>
        </Form>
      </Modal>

      <Drawer title="Hồ sơ 360° đối tác" open={drawerOpen} onClose={() => setDrawerOpen(false)} width={680}>
        {selectedContact && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 13, color: typeMeta[selectedContact.type].accent }}>{selectedContact.code}</div>
              <div style={{ fontSize: 18, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{selectedContact.name}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
                {getContactRoles(selectedContact).map((role) => (
                  <Tag key={role} color={typeMeta[role].tagColor}>{typeMeta[role].label}</Tag>
                ))}
                <Tag color={selectedContact.status.includes('Tạm') ? 'error' : 'success'}>{selectedContact.status}</Tag>
              </div>
            </div>
            <Tabs
              defaultActiveKey="overview"
              items={[
                {
                  key: 'overview',
                  label: 'Tổng quan',
                  children: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Người liên hệ:</span> {selectedContact.contactPerson || 'Chưa nhập'}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Điện thoại:</span> {selectedContact.phone || 'Chưa nhập'}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Email:</span> {selectedContact.email || 'Chưa nhập'}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>MST:</span> {selectedContact.taxCode || 'Chưa nhập'}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Địa chỉ:</span> {selectedContact.address || 'Chưa nhập'}</div>
                      </div>
                      <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Giá trị giao dịch:</span> {formatMoney(selectedContact.totalValue)}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Công nợ:</span> {formatMoney(selectedContact.debtBalance)}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Hạn mức:</span> {formatMoney(selectedContact.creditLimit)}</div>
                        <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Ngân hàng:</span> {selectedContact.bankAccount || 'Chưa nhập'}</div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'documents',
                  label: 'Chứng từ và HĐĐT',
                  children: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5 }}>
                      {contact360Loading && <div style={{ color: 'var(--text-muted, #64748B)' }}>Đang tải dữ liệu liên kết...</div>}
                      <div style={{ color: 'var(--text-primary, #0F172A)' }}>Chứng từ mua bán và hóa đơn tài chính</div>
                      {contact360.documents.length === 0 ? (
                        <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có chứng từ tài chính liên kết.</div>
                      ) : contact360.documents.slice(0, 12).map((doc: any) => (
                        <div key={doc.id || doc.key || doc.code} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 10, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <div>
                            <div style={{ color: '#009688' }}>{doc.code} - {doc.subtype}</div>
                            <div style={{ color: 'var(--text-muted, #64748B)' }}>{doc.documentDate} - {doc.status}</div>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <div>{formatMoney(Number(doc.amount || 0))}</div>
                            <div style={{ color: 'var(--text-muted, #64748B)' }}>Đã TT: {formatMoney(Number(doc.paidAmount || 0))}</div>
                          </div>
                        </div>
                      ))}
                      <div style={{ color: 'var(--text-primary, #0F172A)', marginTop: 6 }}>Hóa đơn điện tử hợp nhất</div>
                      {contact360.einvoices.length === 0 ? (
                        <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có hóa đơn điện tử liên kết.</div>
                      ) : contact360.einvoices.slice(0, 10).map((inv: any) => (
                        <div key={inv.canonicalId || inv.id} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 10, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <div>
                            <div style={{ color: 'var(--text-primary, #0F172A)' }}>{inv.invoiceNumber || inv.referenceCode}</div>
                            <div style={{ color: 'var(--text-muted, #64748B)' }}>{inv.issuedDate || 'Chưa cấp'} - {inv.cqtCode ? `CQT: ${inv.cqtCode}` : inv.legalStatus}</div>
                          </div>
                          <div>{formatMoney(Number(inv.totalAmount || 0))}</div>
                        </div>
                      ))}
                    </div>
                  ),
                },
                {
                  key: 'cash',
                  label: 'Thu chi',
                  children: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
                      {contact360Loading && <div style={{ color: 'var(--text-muted, #64748B)' }}>Đang tải phiếu thu chi...</div>}
                      {contact360.cashTxs.length === 0 ? (
                        <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có phiếu thu chi liên kết.</div>
                      ) : contact360.cashTxs.slice(0, 15).map((tx: any) => (
                        <div key={tx.id || tx.key || tx.code} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 10, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <div>
                            <div style={{ color: 'var(--text-primary, #0F172A)' }}>{tx.code} - {tx.category}</div>
                            <div style={{ color: 'var(--text-muted, #64748B)' }}>{tx.date} - {tx.status}</div>
                          </div>
                          <div style={{ color: tx.type === 'Thu' ? '#16A34A' : '#DC2626' }}>
                            {tx.type === 'Thu' ? '+' : '-'}{formatMoney(Number(tx.amount || 0))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ),
                },
                {
                  key: 'contracts_tickets',
                  label: 'Hợp đồng và Hỗ trợ',
                  children: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5 }}>
                      <div style={{ color: 'var(--text-primary, #0F172A)' }}>Hợp đồng</div>
                      {contact360.contracts.length === 0 ? (
                        <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có hợp đồng liên kết.</div>
                      ) : contact360.contracts.slice(0, 10).map((c: any) => (
                        <div key={c.id || c.code} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 10 }}>
                          <div style={{ color: '#009688' }}>{c.code} - {c.title || c.name}</div>
                          <div style={{ color: 'var(--text-muted, #64748B)' }}>{c.status} - Giá trị: {formatMoney(Number(c.value || c.totalValue || 0))}</div>
                        </div>
                      ))}
                      <div style={{ color: 'var(--text-primary, #0F172A)', marginTop: 6 }}>Yêu cầu hỗ trợ / SLA</div>
                      {contact360.tickets.length === 0 ? (
                        <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có phiếu hỗ trợ liên kết.</div>
                      ) : contact360.tickets.slice(0, 10).map((t: any) => (
                        <div key={t.id || t.key} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 10 }}>
                          <div style={{ color: 'var(--text-primary, #0F172A)' }}>{t.code || t.key} - {t.title || t.subject}</div>
                          <div style={{ color: 'var(--text-muted, #64748B)' }}>{t.status} - {t.priority || ''}</div>
                        </div>
                      ))}
                    </div>
                  ),
                },
              ]}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<EditOutlined />} onClick={() => openEdit(selectedContact)}>
                Chỉnh sửa hồ sơ
              </Button>
              <Button icon={<BuildOutlined />} onClick={() => navigate('/admin/documents/contracts', { state: { crmContactDraft: selectedContact } })}>
                Tạo hợp đồng đối tác
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
