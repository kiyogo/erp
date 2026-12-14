import React, { useEffect, useMemo, useState } from 'react';
import {
  CloudServerOutlined,
  SafetyCertificateOutlined,
  RobotOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  ThunderboltOutlined,
  DownloadOutlined,
  PlusOutlined,
  AppstoreOutlined,
  BarsOutlined,
  SearchOutlined,
  EyeOutlined,
  TagsOutlined,
} from '@ant-design/icons';
import { Modal, Form, Input, Button, Select, message, Tag, Drawer, Radio, Checkbox } from '../../custom-ui';
import { exportRowsToXlsx } from '../../utils/fileExporter';
import { KTable } from '../../components/KTable';
import api from '../../api/axios';
import { collectionsApi, crmContactsApi, financeDocumentsApi, taxHubApi, type TaxHubPolicy } from '../../api/endpoints';

type TaxHubServiceCatalogItem = TaxHubPolicy['serviceCatalog'][number];

export interface EnterpriseServicePackage {
  id: string;
  code: string;
  name: string;
  category: string;
  taxHubServiceCode?: string;
  taxCatalogId?: string;
  iconType?: string;
  description: string;
  features: string[];
  specs: { label: string; value: string }[];
  slaTarget: string;
  priceMonthly: number;
  activeContracts: number;
  status: 'Đang cung cấp' | 'Bảo trì nâng cấp' | 'Thử nghiệm Beta';
}

const formatVatMode = (item: TaxHubServiceCatalogItem): string => {
  if (item.vatMode === 'fixed' && item.fixedVatRate !== null && item.fixedVatRate !== undefined) {
    return `${item.fixedVatRate}% cố định`;
  }
  if (item.vatMode === 'reduced_eligible') {
    return 'Thuế suất ưu đãi theo kỳ';
  }
  return 'Thuế suất tiêu chuẩn';
};

export const EnterpriseServicesModule: React.FC = () => {
  const [services, setServices] = useState<EnterpriseServicePackage[]>([]);
  const [catalogServices, setCatalogServices] = useState<TaxHubServiceCatalogItem[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedService, setSelectedService] = useState<EnterpriseServicePackage | null>(null);
  const [form] = Form.useForm();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [service360, setService360] = useState<{
    customers: any[];
    contracts: any[];
    documents: any[];
    tickets: any[];
    totalRevenue: number;
    loading: boolean;
  }>({ customers: [], contracts: [], documents: [], tickets: [], totalRevenue: 0, loading: false });

  useEffect(() => {
    if (!drawerOpen || !selectedService) return;
    let active = true;
    const svcId = selectedService.id;
    const svcCodeLower = String(selectedService.code || '').trim().toLowerCase();
    const svcNameLower = String(selectedService.name || '').trim().toLowerCase();
    setService360({ customers: [], contracts: [], documents: [], tickets: [], totalRevenue: 0, loading: true });
    void Promise.allSettled([
      crmContactsApi.getAll('customer'),
      api.get('/contracts'),
      financeDocumentsApi.getAll(),
      collectionsApi.get<any>('tickets'),
    ]).then(([custRes, contractRes, docRes, ticketRes]) => {
      if (!active) return;
      const allCustomers = custRes.status === 'fulfilled' && Array.isArray(custRes.value.data?.data) ? custRes.value.data.data : [];
      const customers = allCustomers.filter((c: any) =>
        c.details?.serviceId === svcId
        || (svcCodeLower && String(c.details?.serviceCode || c.details?.note || '').toLowerCase().includes(svcCodeLower))
      );
      const allContracts = contractRes.status === 'fulfilled' && Array.isArray(contractRes.value.data?.data) ? contractRes.value.data.data : [];
      const contracts = allContracts.filter((c: any) =>
        c.serviceId === svcId
        || (svcCodeLower && `${c.serviceCode || ''} ${c.title || ''} ${c.notes || ''}`.toLowerCase().includes(svcCodeLower))
        || (svcNameLower && `${c.title || ''}`.toLowerCase().includes(svcNameLower))
      );
      const allDocs = docRes.status === 'fulfilled' && Array.isArray(docRes.value.data?.data) ? docRes.value.data.data : [];
      const documents = allDocs.filter((d: any) =>
        (d.documentType === 'sale' || d.documentType === 'invoice')
        && (
          (svcCodeLower && `${d.description || ''} ${d.subtype || ''}`.toLowerCase().includes(svcCodeLower))
          || (svcNameLower && `${d.description || ''}`.toLowerCase().includes(svcNameLower))
        )
      );
      const allTickets = ticketRes.status === 'fulfilled' && Array.isArray(ticketRes.value.data?.data) ? ticketRes.value.data.data : [];
      const tickets = allTickets.filter((t: any) =>
        t.serviceId === svcId
        || (svcCodeLower && `${t.serviceCode || ''} ${t.title || ''} ${t.description || ''}`.toLowerCase().includes(svcCodeLower))
      );
      const totalRevenue = documents.reduce((sum: number, d: any) => sum + Number(d.amount || 0), 0);
      setService360({ customers, contracts, documents, tickets, totalRevenue, loading: false });
    });
    return () => { active = false; };
  }, [drawerOpen, selectedService]);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<EnterpriseServicePackage | null>(null);
  const [selectedCatalogCode, setSelectedCatalogCode] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [editForm] = Form.useForm();

  const loadServices = async () => {
    setLoading(true);
    try {
      const [servicesResult, policyResult] = await Promise.allSettled([
        collectionsApi.get<EnterpriseServicePackage>('enterprise_services'),
        taxHubApi.getPolicy(),
      ]);

      if (servicesResult.status === 'fulfilled') {
        const rows = Array.isArray(servicesResult.value.data.data)
          ? servicesResult.value.data.data.map((item: any) => ({
              ...item,
              id: item.key || item.id,
              features: Array.isArray(item.features) ? item.features : [],
              specs: Array.isArray(item.specs) ? item.specs : [],
            }))
          : [];
        setServices(rows);
      } else {
        const err: any = servicesResult.reason;
        message.error(err?.response?.data?.message || 'Không thể tải dữ liệu dịch vụ doanh nghiệp.');
      }

      if (policyResult.status === 'fulfilled') {
        const rawCatalog = policyResult.value.data?.policy?.serviceCatalog;
        const activeCatalog = Array.isArray(rawCatalog)
          ? rawCatalog.filter((item) => item && item.active !== false)
          : [];
        setCatalogServices(activeCatalog);
        setCatalogError(null);
      } else {
        const err: any = policyResult.reason;
        setCatalogServices([]);
        setCatalogError(
          err?.response?.data?.message ||
            'Không thể tải danh mục dịch vụ chuẩn từ Tax Hub. Kiểm tra quyền truy cập hoặc cấu hình chính sách thuế.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadServices();
  }, []);

  const catalogByCode = useMemo(() => {
    const map = new Map<string, TaxHubServiceCatalogItem>();
    for (const item of catalogServices) {
      if (item.code) map.set(String(item.code).toUpperCase(), item);
    }
    return map;
  }, [catalogServices]);

  const resolveCatalogItem = (service: EnterpriseServicePackage): TaxHubServiceCatalogItem | undefined => {
    if (service.taxHubServiceCode) {
      const byCode = catalogByCode.get(String(service.taxHubServiceCode).toUpperCase());
      if (byCode) return byCode;
    }
    return catalogServices.find(
      (item) =>
        item.code === service.category ||
        item.name === service.category ||
        String(item.code).toUpperCase() === String(service.category || '').toUpperCase()
    );
  };

  const categoryTabs = useMemo(() => {
    const tabs: Array<{ key: string; label: string; catalogCode?: string; catalogName?: string }> = [
      { key: 'all', label: 'Tất cả giải pháp' },
    ];
    const seenNames = new Set<string>();
    const seenCodes = new Set<string>();

    for (const item of catalogServices) {
      const code = String(item.code || '').trim();
      const name = String(item.name || code).trim();
      if (!code) continue;
      tabs.push({ key: code, label: name, catalogCode: code, catalogName: name });
      seenCodes.add(code.toUpperCase());
      seenNames.add(name);
    }

    for (const svc of services) {
      const cat = String(svc.category || '').trim();
      if (!cat) continue;
      const matched = resolveCatalogItem(svc);
      if (matched) continue;
      if (!seenNames.has(cat) && !seenCodes.has(cat.toUpperCase())) {
        tabs.push({ key: `legacy:${cat}`, label: cat });
        seenNames.add(cat);
      }
    }

    return tabs;
  }, [catalogServices, services, catalogByCode]);

  const categorySelectOptions = useMemo(() => {
    const options = catalogServices.map((item) => ({
      label: `${item.name} - ${item.code}`,
      value: item.code,
    }));
    if (editing && editing.category) {
      const matched = resolveCatalogItem(editing);
      if (!matched) {
        options.unshift({
          label: `Danh mục hiện tại: ${editing.category}`,
          value: `legacy:${editing.category}`,
        });
      }
    }
    return options;
  }, [catalogServices, editing, catalogByCode]);

  const selectedCatalogItem = useMemo(() => {
    if (!selectedCatalogCode || selectedCatalogCode.startsWith('legacy:')) return undefined;
    return catalogByCode.get(selectedCatalogCode.toUpperCase());
  }, [selectedCatalogCode, catalogByCode]);

  const openEdit = (service: EnterpriseServicePackage | null) => {
    setEditing(service);
    editForm.resetFields();
    if (service) {
      const matched = resolveCatalogItem(service);
      const initialCatalogChoice = matched
        ? matched.code
        : service.category
          ? `legacy:${service.category}`
          : undefined;
      setSelectedCatalogCode(initialCatalogChoice || '');
      editForm.setFieldsValue({
        ...service,
        catalogChoice: initialCatalogChoice,
        features: service.features.join('\n'),
        specs: service.specs.map((item) => `${item.label}: ${item.value}`).join('\n'),
      });
    } else {
      const defaultCode = catalogServices[0]?.code || '';
      setSelectedCatalogCode(defaultCode);
      editForm.setFieldsValue({
        catalogChoice: defaultCode || undefined,
        status: 'Đang cung cấp',
        priceMonthly: 0,
        activeContracts: 0,
      });
    }
    setEditOpen(true);
  };

  // Thêm, sửa gói dịch vụ trong danh mục (đồng bộ nhóm dịch vụ chuẩn Tax Hub).
  const handleSaveService = async (values: any) => {
    if (saving) return;
    const specs = String(values.specs || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const index = line.indexOf(':');
        return index > 0
          ? { label: line.slice(0, index).trim(), value: line.slice(index + 1).trim() }
          : { label: line, value: '' };
      });
    if (specs.some((item) => !item.value)) {
      message.error('Mỗi dòng thông số phải có dạng "Tên: giá trị".');
      return;
    }

    const choice = String(values.catalogChoice || '').trim();
    if (!choice) {
      message.error('Vui lòng chọn nhóm dịch vụ từ danh mục chuẩn Tax Hub.');
      return;
    }

    let category = '';
    let taxHubServiceCode: string | undefined;
    if (choice.startsWith('legacy:')) {
      category = choice.slice('legacy:'.length);
    } else {
      const matched = catalogByCode.get(choice.toUpperCase());
      if (!matched) {
        message.error('Nhóm dịch vụ Tax Hub đã chọn không còn hoạt động. Vui lòng tải lại danh mục.');
        return;
      }
      category = matched.name;
      taxHubServiceCode = matched.code;
    }

    const payload: Record<string, unknown> = {
      code: values.code,
      name: values.name,
      category,
      description: values.description || '',
      features: String(values.features || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      specs,
      slaTarget: values.slaTarget || '',
      priceMonthly: Number(values.priceMonthly || 0),
      activeContracts: Number(values.activeContracts || 0),
      status: values.status,
    };
    if (taxHubServiceCode) {
      payload.taxHubServiceCode = taxHubServiceCode;
      payload.taxCatalogId = taxHubServiceCode;
    }

    setSaving(true);
    try {
      if (editing) {
        await collectionsApi.update('enterprise_services', editing.id, payload);
      } else {
        const recordKey = `service-${crypto.randomUUID()}`;
        await collectionsApi.create('enterprise_services', { key: recordKey, ...payload }, recordKey);
      }
      message.success(`Đã lưu dịch vụ ${String(values.code).toUpperCase()}.`);
      setEditOpen(false);
      setDrawerOpen(false);
      await loadServices();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lưu được dịch vụ.');
    } finally {
      setSaving(false);
    }
  };

  const totalContracts = services.reduce((sum, item) => sum + Number(item.activeContracts || 0), 0);
  const totalMRR = services.reduce(
    (sum, item) => sum + Number(item.priceMonthly || 0) * Number(item.activeContracts || 0),
    0
  );
  const activeServiceCount = services.filter((item) => item.status === 'Đang cung cấp').length;

  // Đăng ký dịch vụ lưu thành khách hàng tiềm năng trong CRM (nguồn "Đăng ký dịch vụ"), kèm ghi nhận đồng ý xử lý dữ liệu cá nhân.
  const handleRegister = async (values: any) => {
    if (!selectedService || saving) return;
    if (!values.dataConsent) {
      message.error('Cần xác nhận người đăng ký đã đồng ý cho xử lý dữ liệu cá nhân để liên hệ tư vấn.');
      return;
    }
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    setSaving(true);
    try {
      const { data } = await crmContactsApi.create({
        type: 'customer',
        name: String(values.companyName).trim(),
        taxCode: String(values.taxCode || '').trim(),
        contactPerson: String(values.contactPerson).trim(),
        phone: String(values.phone).trim(),
        email: String(values.email).trim(),
        status: 'Đang hoạt động',
        details: {
          entityKind: 'organization',
          customerSource: 'Đăng ký dịch vụ',
          serviceId: selectedService.id,
          serviceCode: selectedService.code,
          taxHubServiceCode: selectedService.taxHubServiceCode || selectedService.taxCatalogId || '',
          dataConsent: true,
          dataConsentDate: today,
          dataConsentPurposes: 'Liên hệ tư vấn, báo giá dịch vụ',
          note: `Đăng ký dịch vụ ${selectedService.code} - ${selectedService.name}, thời hạn ${values.duration || '12 tháng'}${values.note ? `. Ghi chú: ${values.note}` : ''}`,
        },
      } as any);
      message.success(`Đã lưu khách hàng tiềm năng ${data.contact.code || ''} trong Khách hàng và đối tác.`);
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không lưu được đăng ký dịch vụ.');
    } finally {
      setSaving(false);
    }
  };

  const filteredServices = services.filter((item) => {
    let matchCategory = activeCategory === 'all';
    if (!matchCategory) {
      if (activeCategory.startsWith('legacy:')) {
        matchCategory = item.category === activeCategory.slice('legacy:'.length);
      } else {
        const matchedCatalog = resolveCatalogItem(item);
        matchCategory =
          matchedCatalog?.code === activeCategory ||
          item.taxHubServiceCode === activeCategory ||
          item.category === activeCategory;
      }
    }

    const q = searchText.trim().toLowerCase();
    const matchSearch =
      !q ||
      (item.name || '').toLowerCase().includes(q) ||
      (item.code || '').toLowerCase().includes(q) ||
      (item.category || '').toLowerCase().includes(q) ||
      (item.taxHubServiceCode || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q);

    return matchCategory && matchSearch;
  });

  const getIcon = (type?: string) => {
    switch (type) {
      case 'cloud':
        return <CloudServerOutlined style={{ fontSize: 22, color: '#009688' }} />;
      case 'ai':
        return <RobotOutlined style={{ fontSize: 22, color: '#009688' }} />;
      case 'sec':
        return <SafetyCertificateOutlined style={{ fontSize: 22, color: '#16A34A' }} />;
      case 'network':
        return <ThunderboltOutlined style={{ fontSize: 22, color: '#7C3AED' }} />;
      case 'service':
        return <TagsOutlined style={{ fontSize: 22, color: '#009688' }} />;
      default:
        return <AuditOutlined style={{ fontSize: 22, color: '#D97706' }} />;
    }
  };

  const columns = [
    {
      title: 'Mã và tên dịch vụ',
      key: 'name',
      render: (_: any, r: EnterpriseServicePackage) => {
        const matchedCatalog = resolveCatalogItem(r);
        return (
          <div>
            <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
              {getIcon(r.iconType)}
              <span>{r.name}</span>
            </div>
            <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
              Mã: <code>{r.code}</code> · Phân loại: {r.category}
              {matchedCatalog ? ` · Tax Hub: ${matchedCatalog.code}` : ''}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Cam kết SLA',
      dataIndex: 'slaTarget',
      key: 'slaTarget',
      width: 150,
      render: (sla: string) => (sla ? <Tag color="green">{sla}</Tag> : <span style={{ color: '#94A3B8' }}>Chưa khai báo</span>),
    },
    {
      title: 'Đơn giá thuê mỗi tháng',
      dataIndex: 'priceMonthly',
      key: 'priceMonthly',
      width: 180,
      render: (price: number) => (
        <span style={{ color: '#16A34A', fontSize: 14 }}>{Number(price || 0).toLocaleString('vi-VN')} ₫</span>
      ),
    },
    {
      title: 'Hợp đồng hoạt động',
      dataIndex: 'activeContracts',
      key: 'activeContracts',
      width: 160,
      render: (count: number) => <span style={{ color: '#009688' }}>{Number(count || 0)} doanh nghiệp</span>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 140,
      render: (st: string) => <Tag color={st === 'Đang cung cấp' ? 'success' : 'processing'}>{st}</Tag>,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 210,
      render: (_: any, r: EnterpriseServicePackage) => (
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedService(r);
              setDrawerOpen(true);
            }}
          >
            Thông số
          </Button>
          <Button
            type="primary"
            onClick={() => {
              setSelectedService(r);
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Đăng ký
          </Button>
        </div>
      ),
    },
  ];

  const selectedServiceCatalog = selectedService ? resolveCatalogItem(selectedService) : undefined;

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Gói giải pháp doanh nghiệp</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>{services.length} dịch vụ đã cấu hình</div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
            Liên kết {catalogServices.length} nhóm dịch vụ chuẩn Tax Hub
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Dịch vụ đang hoạt động</div>
          <div style={{ fontSize: 22, color: '#009688', marginTop: 4 }}>{activeServiceCount}</div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
            {totalContracts} hợp đồng dịch vụ đang được ghi nhận
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chỉ số SLA được khai báo</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>
            {services.filter((item) => item.slaTarget).length}
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', marginTop: 2 }}>
            Dịch vụ có khai báo mức cam kết vận hành
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Doanh thu dịch vụ định kỳ</div>
          <div style={{ fontSize: 22, color: '#7C3AED', marginTop: 4 }}>
            {totalMRR.toLocaleString('vi-VN')} ₫
          </div>
          <div style={{ fontSize: 12, color: '#7C3AED', marginTop: 2 }}>
            Tổng hợp từ đơn giá và số hợp đồng đang có dữ liệu
          </div>
        </div>
      </div>

      {catalogError && (
        <div
          style={{
            background: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid #F59E0B',
            borderRadius: 6,
            padding: '10px 14px',
            marginBottom: 14,
            color: '#92400E',
            fontSize: 13,
          }}
        >
          {catalogError}
        </div>
      )}

      {/* Filter Tabs and View Mode Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 14,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {categoryTabs.map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setActiveCategory(tab.key)}
              style={{
                backgroundColor: activeCategory === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: activeCategory === tab.key ? '#009688' : '#CBD5E1',
                color: activeCategory === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo tên dịch vụ, mã, mã Tax Hub..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 260 }}
            allowClear
          />

          <Radio.Group
            value={viewMode}
            onChange={(e) => setViewMode(e.target.value)}
            optionType="button"
            buttonStyle="solid"
          >
            <Radio.Button value="grid">
              <AppstoreOutlined /> Lưới
            </Radio.Button>
            <Radio.Button value="table">
              <BarsOutlined /> Bảng
            </Radio.Button>
          </Radio.Group>

          <Button
            icon={<DownloadOutlined />}
            onClick={() => {
              if (!filteredServices.length) {
                message.warning('Không có dịch vụ để xuất.');
                return;
              }
              const count = exportRowsToXlsx(
                'Bao_cao_dich_vu',
                [
                  { title: 'Mã dịch vụ', dataIndex: 'code' },
                  { title: 'Tên dịch vụ', dataIndex: 'name' },
                  { title: 'Nhóm dịch vụ', dataIndex: 'category' },
                  { title: 'Mã nhóm Tax Hub', dataIndex: 'taxHubServiceCode' },
                  { title: 'Mô tả', dataIndex: 'description' },
                  { title: 'Cam kết SLA', dataIndex: 'slaTarget' },
                  { title: 'Giá mỗi tháng', dataIndex: 'priceMonthly' },
                  { title: 'Hợp đồng đang chạy', dataIndex: 'activeContracts' },
                  { title: 'Trạng thái', dataIndex: 'status' },
                  { title: 'Tính năng', dataIndex: 'features' },
                ],
                filteredServices
              );
              message.success(`Đã xuất ${count} dịch vụ ra tệp Excel.`);
            }}
            disabled={!services.length}
          >
            Xuất báo cáo
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => openEdit(null)}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm dịch vụ
          </Button>
        </div>
      </div>

      {loading ? (
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 24, color: 'var(--text-muted, #64748B)' }}>
          Đang tải dữ liệu dịch vụ...
        </div>
      ) : filteredServices.length === 0 ? (
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 24, color: 'var(--text-muted, #64748B)' }}>
          Chưa có dữ liệu dịch vụ doanh nghiệp để hiển thị.
        </div>
      ) : null}

      {/* VIEW MODE 1: GRID CARDS */}
      {viewMode === 'grid' && filteredServices.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(350px, 1fr))', gap: 16 }}>
          {filteredServices.map((svc) => {
            const matchedCatalog = resolveCatalogItem(svc);
            return (
              <div
                key={svc.id}
                style={{
                  background: 'var(--bg-surface, #FFFFFF)',
                  border: '1px solid var(--border-color, #E2E8F0)',
                  borderRadius: 6,
                  padding: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 16,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 6,
                        background: 'var(--bg-surface, #FFFFFF)',
                        border: '1px solid var(--border-color, #E2E8F0)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {getIcon(svc.iconType)}
                    </div>
                    <Tag color={svc.status === 'Đang cung cấp' ? 'success' : 'processing'}>{svc.status}</Tag>
                  </div>

                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 12 }}>{svc.name}</div>
                  <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
                    {svc.code} · {svc.category}
                    {matchedCatalog ? ` · Tax Hub: ${matchedCatalog.code}` : ''}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginTop: 6, lineHeight: 1.45 }}>{svc.description}</div>

                  <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {svc.features.map((feat, fIdx) => (
                      <div key={fIdx} style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <CheckCircleOutlined style={{ color: '#009688', fontSize: 13 }} />
                        {feat}
                      </div>
                    ))}
                  </div>
                </div>

                <div
                  style={{
                    borderTop: '1px solid var(--border-color, #E2E8F0)',
                    paddingTop: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Đơn giá thuê tháng</div>
                    <div style={{ fontSize: 15, color: '#16A34A' }}>
                      {Number(svc.priceMonthly || 0).toLocaleString('vi-VN')} ₫
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                      onClick={() => {
                        setSelectedService(svc);
                        setDrawerOpen(true);
                      }}
                    >
                      Thông số
                    </Button>
                    <Button
                      type="primary"
                      onClick={() => {
                        setSelectedService(svc);
                        setModalOpen(true);
                      }}
                      style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    >
                      Đăng ký
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW MODE 2: TABLE */}
      {viewMode === 'table' && filteredServices.length > 0 && (
        <div className="transparent-table-card">
          <KTable dataSource={filteredServices} columns={columns} pagination={{ pageSize: 8 }} />
        </div>
      )}

      {/* MODAL: Đăng ký dịch vụ */}
      <Modal
        title={selectedService ? `Đăng ký khởi tạo dịch vụ: ${selectedService.name}` : 'Đăng ký dịch vụ'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={560}
      >
        <Form form={form} layout="vertical" onFinish={handleRegister} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <Form.Item
              name="companyName"
              label="Tên doanh nghiệp"
              rules={[{ required: true, message: 'Nhập tên doanh nghiệp' }]}
            >
              <Input />
            </Form.Item>
            <Form.Item name="taxCode" label="Mã số thuế">
              <Input />
            </Form.Item>
          </div>
          <Form.Item
            name="contactPerson"
            label="Người đại diện doanh nghiệp"
            rules={[{ required: true, message: 'Nhập họ tên' }]}
          >
            <Input placeholder="Ví dụ: Nguyễn Văn Minh" />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="phone" label="Số điện thoại liên hệ" rules={[{ required: true }]}>
              <Input placeholder="0912 888 999" />
            </Form.Item>
            <Form.Item name="email" label="Email công việc" rules={[{ required: true, type: 'email' }]}>
              <Input placeholder="ceo@doanhnghiep.com" />
            </Form.Item>
          </div>
          <Form.Item name="duration" label="Thời hạn hợp đồng cam kết" initialValue="12 tháng">
            <Select
              options={[
                { label: '6 tháng', value: '6 tháng' },
                { label: '12 tháng', value: '12 tháng' },
                { label: '24 tháng', value: '24 tháng' },
                { label: '36 tháng', value: '36 tháng' },
              ]}
            />
          </Form.Item>
          <Form.Item name="note" label="Ghi chú yêu cầu kiến trúc hoặc dung lượng">
            <Input.TextArea rows={2} placeholder="Yêu cầu riêng về địa chỉ IP, RAM, băng thông..." />
          </Form.Item>
          <Form.Item name="dataConsent" valuePropName="checked">
            <Checkbox>
              Người đăng ký đã đồng ý cho công ty xử lý dữ liệu cá nhân để liên hệ tư vấn, báo giá
            </Checkbox>
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              disabled={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              {saving ? 'Đang lưu...' : 'Lưu khách hàng tiềm năng'}
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DRAWER: Thông số kỹ thuật và chi tiết dịch vụ */}
      <Drawer
        title="Thông số kỹ thuật và cam kết chất lượng SLA"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={600}
      >
        {selectedService && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 16, borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 13, color: '#009688' }}>{selectedService.code}</div>
              <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{selectedService.name}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Phân loại: {selectedService.category} · SLA:{' '}
                <Tag color="green">{selectedService.slaTarget || 'Chưa khai báo'}</Tag>
              </div>
              {selectedServiceCatalog && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', marginTop: 8 }}>
                  Danh mục Tax Hub: {selectedServiceCatalog.code} · Đơn vị: {selectedServiceCatalog.unit} · VAT:{' '}
                  {formatVatMode(selectedServiceCatalog)} · TK doanh thu: {selectedServiceCatalog.revenueAccount}
                  {selectedServiceCatalog.deferredAccount
                    ? ` · TK chưa thực hiện: ${selectedServiceCatalog.deferredAccount}`
                    : ''}
                </div>
              )}
            </div>

            {/* Specs Grid */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 14, background: 'var(--bg-surface, #FFFFFF)' }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>
                Thông số phần cứng và cấu hình triển khai
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13 }}>
                {selectedService.specs.map((sp, i) => (
                  <div key={i}>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>{sp.label}:</span>
                    <div style={{ color: 'var(--text-primary, #0F172A)' }}>{sp.value}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Price and Contracts */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 14, background: 'var(--bg-surface, #FFFFFF)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Đơn giá thuê định kỳ</span>
                  <div style={{ fontSize: 17, color: '#16A34A' }}>
                    {Number(selectedService.priceMonthly || 0).toLocaleString('vi-VN')} ₫ mỗi tháng
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>Hợp đồng hoạt động</span>
                  <div style={{ fontSize: 17, color: '#009688' }}>
                    {Number(selectedService.activeContracts || 0)} doanh nghiệp
                  </div>
                </div>
              </div>
            </div>

            {/* 360° Service Lifecycle Linkage (Customers -> Contracts -> Orders/Invoices -> Revenue -> SLA/Tickets) */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 14, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Chuỗi liên kết dịch vụ (Khách hàng, Hợp đồng, Hóa đơn, Doanh thu, SLA)</div>
              {service360.loading && <div style={{ color: 'var(--text-muted, #64748B)' }}>Đang tổng hợp dữ liệu liên kết từ các phân hệ chính thức...</div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                <div style={{ background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, padding: 10 }}>
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>Khách hàng đăng ký (CRM)</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{service360.customers.length}</div>
                </div>
                <div style={{ background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, padding: 10 }}>
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>Hợp đồng liên kết</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{service360.contracts.length}</div>
                </div>
                <div style={{ background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, padding: 10 }}>
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>Chứng từ bán và hóa đơn</div>
                  <div style={{ fontSize: 16, color: '#009688' }}>{service360.documents.length} ({service360.totalRevenue.toLocaleString('vi-VN')} ₫)</div>
                </div>
                <div style={{ background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 6, padding: 10 }}>
                  <div style={{ color: 'var(--text-muted, #64748B)' }}>Phiếu hỗ trợ / SLA</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{service360.tickets.length}</div>
                </div>
              </div>
              {!selectedServiceCatalog && (
                <div style={{ color: '#D97706' }}>
                  Cảnh báo: Gói dịch vụ chưa gắn mã phân loại thuế Tax Hub chính thức; vui lòng chỉnh sửa để đồng bộ thuế suất và tài khoản doanh thu từ Tax Hub.
                </div>
              )}
            </div>

            {/* Action */}
            <Button onClick={() => openEdit(selectedService)}>Sửa dịch vụ</Button>
            <Button
              type="primary"
              onClick={() => {
                setDrawerOpen(false);
                setModalOpen(true);
              }}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Đăng ký gói dịch vụ này
            </Button>
          </div>
        )}
      </Drawer>

      <Modal
        title={editing ? `Sửa dịch vụ ${editing.code}` : 'Thêm dịch vụ'}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        footer={null}
        width={640}
      >
        <Form form={editForm} layout="vertical" onFinish={handleSaveService} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
            <Form.Item name="code" label="Mã dịch vụ" rules={[{ required: true }]}>
              <Input placeholder="Ví dụ: CLOUD-PRO-01" />
            </Form.Item>
            <Form.Item name="name" label="Tên dịch vụ" rules={[{ required: true }]}>
              <Input placeholder="Nhập tên gói dịch vụ" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item
              name="catalogChoice"
              label="Nhóm dịch vụ chuẩn Tax Hub"
              rules={[{ required: true, message: 'Vui lòng chọn nhóm dịch vụ từ danh mục Tax Hub' }]}
            >
              <Select
                placeholder={
                  catalogServices.length
                    ? 'Chọn nhóm dịch vụ chuẩn Tax Hub'
                    : 'Chưa tải được danh mục Tax Hub'
                }
                options={categorySelectOptions}
                onChange={(val) => setSelectedCatalogCode(String(val || ''))}
              />
            </Form.Item>
            <Form.Item name="status" label="Trạng thái" rules={[{ required: true }]}>
              <Select
                options={['Đang cung cấp', 'Bảo trì nâng cấp', 'Thử nghiệm Beta'].map((item) => ({
                  label: item,
                  value: item,
                }))}
              />
            </Form.Item>
          </div>

          {selectedCatalogItem && (
            <div
              style={{
                border: '1px solid var(--border-color, #E2E8F0)',
                borderRadius: 6,
                padding: '10px 12px',
                marginBottom: 14,
                fontSize: 13,
                color: 'var(--text-secondary, #475569)',
                background: 'var(--bg-surface, #FFFFFF)',
              }}
            >
              Chính sách thuế Tax Hub: Mã {selectedCatalogItem.code} · Đơn vị {selectedCatalogItem.unit} · VAT{' '}
              {formatVatMode(selectedCatalogItem)} · TK doanh thu {selectedCatalogItem.revenueAccount}
              {selectedCatalogItem.deferredAccount
                ? ` · TK doanh thu chưa thực hiện ${selectedCatalogItem.deferredAccount}`
                : ''}
            </div>
          )}

          <Form.Item name="description" label="Mô tả">
            <Input.TextArea rows={2} placeholder="Mô tả phạm vi và đối tượng áp dụng dịch vụ" />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Form.Item name="slaTarget" label="Cam kết SLA">
              <Input placeholder="Ví dụ: 99,9%" />
            </Form.Item>
            <Form.Item name="priceMonthly" label="Đơn giá mỗi tháng" rules={[{ required: true }]}>
              <Input type="number" min={0} step={1} placeholder="Số tiền theo VNĐ" />
            </Form.Item>
            <Form.Item name="activeContracts" label="Hợp đồng đang chạy">
              <Input type="number" min={0} step={1} placeholder="Số lượng hợp đồng" />
            </Form.Item>
          </div>
          <Form.Item name="features" label="Tính năng nổi bật">
            <Input.TextArea rows={3} placeholder="Nhập mỗi dòng một tính năng" />
          </Form.Item>
          <Form.Item name="specs" label="Thông số kỹ thuật">
            <Input.TextArea rows={3} placeholder="Mỗi dòng dạng Tên: giá trị, ví dụ CPU: 8 vCPU" />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setEditOpen(false)}>Hủy</Button>
            <Button
              type="primary"
              htmlType="submit"
              disabled={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              {saving ? 'Đang lưu...' : 'Lưu dịch vụ'}
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
