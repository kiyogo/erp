import React, { useState, useEffect, useLayoutEffect } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useLocation, useNavigate } from 'react-router-dom';
import { DepartmentSelect, PartnerNameField, PositionSelect } from '../finance/FinanceMasterSelects';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  FileProtectOutlined,
  DeleteOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  ClockCircleOutlined,
  UploadOutlined,
  FilePdfOutlined,
  FileTextOutlined,
  BankOutlined,
  EditOutlined,
  ShopOutlined,
  SafetyCertificateOutlined,
  DollarOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer, Radio, Upload, Checkbox } from '../../custom-ui';
import { ContractTemplate, dataService } from '../../services/dataService';
import { emitLocalDomainInvalidation } from '../../services/domainEvents';
import { contractsApi, employeesApi, filesApi, systemApi, type EnterpriseEmployee } from '../../api/endpoints';
import { downloadFile, exportRowsToXlsx } from '../../utils/fileExporter';
import { nowVietnamDateTime, todayVietnamIso } from '../../utils/vnDate';

export interface ContractSignedSnapshot {
  capturedAt: string;
  employeeId?: string;
  employeeCode?: string;
  employeeName?: string;
  partyBType?: 'organization' | 'individual' | 'employee';
  partyBName?: string;
  partyBTaxCode?: string;
  partyBRepresentative?: string;
  partyBPosition?: string;
  partyBIdNumber?: string;
  partyBPhone?: string;
  partyBEmail?: string;
  partyBBank?: string;
  partyBAddress?: string;
  department?: string;
  position?: string;
  contractCategory?: string;
  contractTemplate?: string;
  code?: string;
  name?: string;
  type?: string;
  workLocation?: string;
  startDate?: string;
  endDate?: string;
  probationCategory?: string;
  probationDays?: number;
  probationSalary?: number;
  contractValue?: number;
  salary?: number;
  allowance?: number;
  stockSharesPercent?: string;
  paymentMethod?: string;
  paymentDay?: number;
  signerName?: string;
  signerPosition?: string;
}

export interface EnterpriseContractItem {
  key: string;
  id?: string;
  fileNodeId?: string | null;
  code: string;
  name: string;
  contractCategory?: 'partner' | 'service' | 'nda' | 'consultant' | 'equity' | 'labor' | 'custom' | string;
  contractTemplate: string;
  partyBType?: 'organization' | 'individual' | 'employee';
  partyBName?: string;
  partyBTaxCode?: string;
  partyBRepresentative?: string;
  partyBPosition?: string;
  partyBIdNumber?: string;
  partyBPhone?: string;
  partyBEmail?: string;
  partyBBank?: string;
  partyBAddress?: string;

  employeeId?: string;
  employeeUserId?: string;
  employeeCode: string;
  employeeName: string;
  employeeIdNumber?: string;
  employeePhone?: string;
  employeeEmail?: string;
  employeeBank?: string;

  type: string;
  position: string;
  department: string;
  jobLevel?: string;
  workLocation?: string;
  startDate: string;
  endDate: string;
  probationMonths?: number;
  probationDays?: number;
  probationCategory?: string;
  probationSalary?: number;
  contractValue?: number;
  salary: number;
  allowance?: number;
  stockSharesPercent?: string;
  paymentMethod?: string;
  paymentDay?: number;
  workingHours?: string;
  annualLeaveDays?: number;
  insuranceType?: string;
  ndaClause?: boolean;
  nonCompeteClause?: boolean;
  status: 'Dự thảo' | 'Chờ ký' | 'Chờ duyệt' | 'Còn hiệu lực' | 'Đã hết hạn';

  employeeSignStatus?: 'Chưa ký' | 'Đã ký';
  employeeSignDate?: string;
  employeeSignMethod?: 'digital' | 'upload';
  employeeCertName?: string;
  employeeSignedFileName?: string;
  employeeSignedFileData?: string;

  companySignStatus?: 'Chưa ký' | 'Đã ký';
  companySignDate?: string;
  companySignMethod?: 'digital' | 'upload';
  companyCertId?: string;
  companyCertName?: string;
  companySignedFileName?: string;
  companySignedFileData?: string;
  attachedFileNames?: string[];

  signerName?: string;
  signerPosition?: string;
  note?: string;
  signedSnapshot?: ContractSignedSnapshot;
  customFieldValues?: Record<string, string | number>;
}

const generateDraftContractCode = (prefix: string) =>
  `${prefix}-${new Date().getFullYear()}/${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

const isContractSigned = (contract?: EnterpriseContractItem | null): boolean =>
  Boolean(contract && (contract.employeeSignStatus === 'Đã ký' || contract.companySignStatus === 'Đã ký'));

const resolveContractEmployeeId = (contract?: EnterpriseContractItem | null): string => {
  if (!contract) return '';
  if (contract.employeeId) return String(contract.employeeId).trim();
  if (contract.employeeUserId) return String(contract.employeeUserId).trim();
  const customEmpId = contract.customFieldValues?.__employeeId ?? contract.customFieldValues?.employeeId;
  return typeof customEmpId === 'string' ? customEmpId.trim() : '';
};

const readSignedSnapshot = (contract?: EnterpriseContractItem | null): ContractSignedSnapshot | null => {
  if (!contract) return null;
  if (contract.signedSnapshot && typeof contract.signedSnapshot === 'object') return contract.signedSnapshot;
  const raw = contract.customFieldValues?.__signedSnapshot;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as ContractSignedSnapshot;
    } catch {}
  }
  return null;
};

const buildSignedSnapshot = (contract: EnterpriseContractItem): ContractSignedSnapshot => ({
  capturedAt: new Date().toISOString(),
  employeeId: resolveContractEmployeeId(contract) || undefined,
  employeeCode: contract.employeeCode || '',
  employeeName: contract.employeeName || '',
  partyBType: contract.partyBType,
  partyBName: contract.partyBName || '',
  partyBTaxCode: contract.partyBTaxCode || '',
  partyBRepresentative: contract.partyBRepresentative || '',
  partyBPosition: contract.partyBPosition || '',
  partyBIdNumber: contract.partyBIdNumber || '',
  partyBPhone: contract.partyBPhone || '',
  partyBEmail: contract.partyBEmail || '',
  partyBBank: contract.partyBBank || '',
  partyBAddress: contract.partyBAddress || '',
  department: contract.department || '',
  position: contract.position || '',
  contractCategory: contract.contractCategory,
  contractTemplate: contract.contractTemplate,
  code: contract.code,
  name: contract.name,
  type: contract.type,
  workLocation: contract.workLocation || '',
  startDate: contract.startDate || '',
  endDate: contract.endDate || '',
  probationCategory: contract.probationCategory || '',
  probationDays: Number(contract.probationDays) || 0,
  probationSalary: Number(contract.probationSalary) || 0,
  contractValue: Number(contract.contractValue) || 0,
  salary: Number(contract.salary) || 0,
  allowance: Number(contract.allowance) || 0,
  stockSharesPercent: contract.stockSharesPercent || '',
  paymentMethod: contract.paymentMethod || '',
  paymentDay: Number(contract.paymentDay) || 5,
  signerName: contract.signerName || '',
  signerPosition: contract.signerPosition || '',
});

const isSuperAdminEmployee = (item: any) =>
  item?.role === 'ADMIN' ||
  item?.role === 'Super Admin' ||
  item?.code === 'ADMIN-001' ||
  item?.employeeCode === 'ADMIN-001';

const BANK_OPTIONS = [
  { value: 'Ngân hàng TMCP Ngoại Thương VN (Vietcombank)', label: 'Vietcombank - Ngân hàng Ngoại Thương VN' },
  { value: 'Ngân hàng TMCP Quân Đội (MB Bank)', label: 'MB Bank - Ngân hàng Quân Đội' },
  { value: 'Ngân hàng TMCP Kỹ Thương VN (Techcombank)', label: 'Techcombank - Ngân hàng Kỹ Thương VN' },
  { value: 'Ngân hàng TMCP Đầu Tư và Phát Triển VN (BIDV)', label: 'BIDV - Ngân hàng Đầu Tư và Phát Triển VN' },
  { value: 'Ngân hàng Nông nghiệp và Phát triển Nông thôn (Agribank)', label: 'Agribank - Ngân hàng Nông nghiệp và Phát triển Nông thôn' },
  { value: 'Ngân hàng TMCP Á Châu (ACB)', label: 'ACB - Ngân hàng TMCP Á Châu' },
  { value: 'Ngân hàng TMCP Việt Nam Thịnh Vượng (VPBank)', label: 'VPBank - Ngân hàng Việt Nam Thịnh Vượng' },
  { value: 'Ngân hàng TMCP Tiên Phong (TPBank)', label: 'TPBank - Ngân hàng Tiên Phong' },
  { value: 'Ngân hàng TMCP Sài Gòn Thương Tín (Sacombank)', label: 'Sacombank - Sài Gòn Thương Tín' },
  { value: 'Ngân hàng Quốc tế (VIB)', label: 'VIB - Ngân hàng Quốc tế' },
  { value: 'Ngân hàng TMCP Phát triển TP.HCM (HDBank)', label: 'HDBank - Ngân hàng Phát triển TP.HCM' },
  { value: 'Ngân hàng TMCP Phương Đông (OCB)', label: 'OCB - Ngân hàng Phương Đông' },
  { value: 'Ngân hàng TNHH MTV Shinhan Việt Nam', label: 'Shinhan Bank Việt Nam' },
];

interface CompanyCertOption {
  value: string;
  label: string;
}

interface CompanyCertCheckResult {
  options: CompanyCertOption[];
  notYetValidCount: number;
  unverifiedExpiryCount: number;
}

// Chứng thư ký của doanh nghiệp lấy từ sổ Chữ ký số (finance_digital_signatures):
// - So sánh ngày theo múi giờ Việt Nam (UTC+7), không dùng UTC.
// - Kiểm tra cả ngày bắt đầu (validFrom) và ngày hết hạn (validTo); phân biệt chứng thư chưa đến ngày hiệu lực với chưa xác minh (thiếu ngày hết hạn).
// - Dùng mã định danh ổn định (id/key) làm value, lưu nhãn hiển thị riêng khi ký.
const activeCompanyCertOptions = (): CompanyCertCheckResult => {
  const today = todayVietnamIso();
  const raw = (dataService.getGenericData('finance_digital_signatures') as any[]) || [];
  const options: CompanyCertOption[] = [];
  let notYetValidCount = 0;
  let unverifiedExpiryCount = 0;

  for (const cert of raw) {
    if (!cert || ['revoked', 'suspended'].includes(cert.lifecycle)) continue;
    const validFrom = cert.validFrom ? String(cert.validFrom).slice(0, 10) : '';
    const validTo = cert.validTo ? String(cert.validTo).slice(0, 10) : '';

    if (validFrom && validFrom > today) {
      notYetValidCount += 1;
      continue;
    }
    if (!validTo) {
      unverifiedExpiryCount += 1;
      continue;
    }
    if (validTo < today) {
      continue;
    }

    const stableId = String(cert.id || cert.key || cert.certNumber || '').trim();
    const label = [
      cert.subjectName,
      cert.provider,
      cert.certNumber && `Serial ${cert.certNumber}`,
      `hiệu lực đến ${validTo}`,
    ].filter(Boolean).join(' - ');
    if (!stableId || !label) continue;
    options.push({ value: stableId, label });
  }

  return { options, notYetValidCount, unverifiedExpiryCount };
};

interface ContractsModuleProps {
  scope?: 'hr' | 'documents';
}

const normalizeContractText = (value?: string) =>
  (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

const isLaborContract = (contract: EnterpriseContractItem) => {
  const text = normalizeContractText([
    contract.contractCategory,
    contract.partyBType,
    contract.contractTemplate,
    contract.name,
    contract.type,
  ].filter(Boolean).join(' '));

  return (
    contract.contractCategory === 'labor' ||
    contract.partyBType === 'employee' ||
    text.includes('lao dong') ||
    text.includes('thu viec') ||
    text.includes('nhan su')
  );
};

export const ContractsModule: React.FC<ContractsModuleProps> = ({ scope = 'documents' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const laborOnly = scope === 'hr';
  const [contracts, setContracts] = useState<EnterpriseContractItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Modal Create / Edit Contract
  const [modalOpen, setModalOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<EnterpriseContractItem | null>(null);
  const [form] = Form.useForm();

  // Template View Dialog
  const [templateViewerOpen, setTemplateViewerOpen] = useState(false);
  const [activePreviewTemplate, setActivePreviewTemplate] = useState('Hợp đồng lao động tính theo cổ phần');
  const [contractTemplates, setContractTemplates] = useState<ContractTemplate[]>([]);

  // Employee Selection Dialog (admin/hr/history/bank)
  const [employeeSelectOpen, setEmployeeSelectOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [missingEmployeeFields, setMissingEmployeeFields] = useState<string[]>([]);

  // View Contract Detail Drawer / Modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedContract, setSelectedContract] = useState<EnterpriseContractItem | null>(null);

  // Bank Accounts Management State & Modal
  const [bankAccounts, setBankAccounts] = useState<any[]>(() => {
    try {
      return dataService.getEmployeeBankAccounts() || [];
    } catch {
      return [];
    }
  });
  const [isAddBankModalOpen, setIsAddBankModalOpen] = useState(false);
  const [bankForm, setBankForm] = useState({
    employeeId: '',
    employeeCode: '',
    employeeName: '',
    bankName: 'Ngân hàng TMCP Ngoại Thương VN',
    accountNumber: '',
    accountHolder: '',
    branch: '',
    status: 'Đã duyệt',
    isPrimary: true,
    note: '',
  });

  // Form State
  const [contractSourceType, setContractSourceType] = useState<'template' | 'upload'>('template');
  const [selectedTemplateName, setSelectedTemplateName] = useState('');
  const [uploadedTemplateFiles, setUploadedTemplateFiles] = useState<string[]>([]);
  const [partyBType, setPartyBType] = useState<'organization' | 'individual' | 'employee'>('organization');

  // Company Signature in Edit Modal
  const [companySignMethod, setCompanySignMethod] = useState<'digital' | 'upload'>('digital');
  const [selectedCompanyCert, setSelectedCompanyCert] = useState('');
  const [companyCertOptions, setCompanyCertOptions] = useState<CompanyCertOption[]>([]);
  const [companyCertMeta, setCompanyCertMeta] = useState<{ notYetValidCount: number; unverifiedExpiryCount: number }>({
    notYetValidCount: 0,
    unverifiedExpiryCount: 0,
  });
  // Bên A của hợp đồng: tên doanh nghiệp, người đại diện theo pháp luật và chức danh lấy từ hồ sơ doanh nghiệp.
  const [company, setCompany] = useState<{ name: string; representative: string; title: string }>({ name: '', representative: '', title: '' });
  const [uploadedCompanyFile, setUploadedCompanyFile] = useState<string | null>(null);
  const [orgUnitOptions, setOrgUnitOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [positionOptions, setPositionOptions] = useState<Array<{ label: string; value: string }>>([]);

  const loadData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const [response, units, posOpts, empRes] = await Promise.all([
        contractsApi.getAll(),
        dataService.fetchOrgUnitsList(),
        dataService.fetchDropdownOptions('positions'),
        employeesApi.getAll().catch(() => ({ data: { data: [] as EnterpriseEmployee[] } })),
      ]);
      void dataService.refreshGenericData('finance_digital_signatures')
        .then(() => {
          const check = activeCompanyCertOptions();
          setCompanyCertOptions(check.options);
          setCompanyCertMeta({ notYetValidCount: check.notYetValidCount, unverifiedExpiryCount: check.unverifiedExpiryCount });
        })
        .catch(() => {
          const check = activeCompanyCertOptions();
          setCompanyCertOptions(check.options);
          setCompanyCertMeta({ notYetValidCount: check.notYetValidCount, unverifiedExpiryCount: check.unverifiedExpiryCount });
        });
      void systemApi.getCompanyProfile().then((res) => { const profile: any = res.data.profile || {}; setCompany({ name: profile.companyName || profile.fullName || '', representative: profile.representative || '', title: profile.representativeTitle || '' }); }).catch(() => undefined);
      setOrgUnitOptions(units.map((u) => ({ label: u, value: u })));
      setPositionOptions(posOpts.filter((p) => p.isActive !== false).map((p) => ({ label: p.name, value: p.name })));
      const loadedEmps = (empRes.data?.data || []).filter((item: any) => !isSuperAdminEmployee(item) && item?.id);
      setEmployees(loadedEmps);
      if (response.data?.data && Array.isArray(response.data.data)) {
        setContracts((response.data.data as any[]).map((item) => ({
          ...item,
          key: item.id || item.key,
          employeeId: resolveContractEmployeeId(item) || undefined,
          signedSnapshot: readSignedSnapshot(item) || undefined,
        })));
      } else {
        throw new Error('Danh sách hợp đồng trả về không hợp lệ.');
      }
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải danh sách hợp đồng.');
    } finally {
      setLoading(false);
    }
    setContractTemplates(dataService.getContractTemplates());
    try {
      setBankAccounts(dataService.getEmployeeBankAccounts() || []);
    } catch {}
  };

  useEffect(() => {
    let active = true;
    void loadData(true);
    const unsub = dataService.subscribe(() => {
      if (active) {
        void loadData(false);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const isEditingSigned = isContractSigned(editingContract);
  const selectedTemplate = contractTemplates.find((item) => item.name === selectedTemplateName);
  const activePreviewTemplateData = contractTemplates.find((item) => item.name === activePreviewTemplate);
  const visibleContractField = (fieldKey: string) => {
    if (contractSourceType === 'template') {
      return !!selectedTemplate && selectedTemplate.fieldKeys.includes(fieldKey);
    }
    const cat = laborOnly ? 'labor' : form.getFieldValue('contractCategory') || 'partner';
    const pType = laborOnly ? 'employee' : partyBType || form.getFieldValue('partyBType') || 'organization';

    if (['salary', 'allowance', 'stockSharesPercent'].includes(fieldKey)) {
      return cat === 'equity' || cat === 'labor' || pType === 'employee';
    }
    if (['department', 'position'].includes(fieldKey)) {
      return pType === 'employee' || cat === 'labor' || cat === 'equity';
    }
    return true;
  };
  const visibleCustomFields = contractSourceType === 'template' && selectedTemplate ? selectedTemplate.customFields || [] : [];

  const getPreferredTemplate = () => {
    if (laborOnly) {
      return (
        contractTemplates.find((item) => item.isActive && (item.category === 'labor' || item.partyType === 'employee')) ||
        contractTemplates.find((item) => item.isActive && normalizeContractText(item.name).includes('lao dong')) ||
        contractTemplates.find((item) => item.name === 'Hợp đồng lao động tính theo cổ phần')
      );
    }

    return (
      contractTemplates.find((item) => item.isActive && item.name === 'Hợp đồng lao động tính theo cổ phần') ||
      contractTemplates.find((item) => item.isActive) ||
      contractTemplates[0]
    );
  };

  const renderTemplateContent = (content: string, values: Record<string, any>) =>
    content.replace(/{{\s*([\w]+)\s*}}/g, (_match, field: string) => {
      const value = values[field];
      if (value === undefined || value === null || value === '') return '................................';
      if (typeof value === 'number' && ['contractValue', 'salary', 'allowance'].includes(field)) return (Number(value) || 0).toLocaleString('vi-VN');
      return String(value);
    });

  // Statistics
  const scopedContracts = laborOnly ? contracts.filter(isLaborContract) : contracts;
  const totalCount = scopedContracts.length;
  const partnerCount = laborOnly
    ? scopedContracts.length
    : scopedContracts.filter((c) => c.contractCategory === 'partner' || c.partyBType === 'organization').length;
  const activeCount = scopedContracts.filter((c) => c.status === 'Còn hiệu lực').length;
  const awaitingApprovalCount = scopedContracts.filter((c) => c.status === 'Chờ duyệt').length;

  const handleOpenUploadModal = () => {
    setEditingContract(null);
    setSelectedEmployeeId('');
    setMissingEmployeeFields([]);
    setContractSourceType('upload');
    setSelectedTemplateName('');
    setActivePreviewTemplate('');
    setUploadedTemplateFiles([]);
    setPartyBType('organization');
    setCompanySignMethod('digital');
    setUploadedCompanyFile(null);

    const newCode = generateDraftContractCode('HDB2B');
    form.resetFields();
    form.setFieldsValue({
      code: newCode,
      name: '',
      contractCategory: 'partner',
      partyBType: 'organization',
      partyBName: '',
      partyBTaxCode: '',
      partyBRepresentative: '',
      partyBPosition: '',
      partyBPhone: '',
      partyBEmail: '',
      partyBBank: undefined,
      partyBAddress: '',
      employeeId: '',
      employeeCode: '',
      employeeName: '',
      partyBIdNumber: '',
      department: '',
      position: '',
      contractValue: undefined,
      salary: undefined,
      allowance: undefined,
      stockSharesPercent: '',
      startDate: new Date().toISOString().split('T')[0],
      endDate: 'Không thời hạn',
      paymentMethod: 'Chuyển khoản ngân hàng',
      workLocation: '',
      status: 'Chờ duyệt',
      signerName: company.representative,
      signerPosition: company.title,
    });
    setModalOpen(true);
  };

  useEffect(() => {
    const contact = (location.state as any)?.crmContactDraft;
    if (!contact || laborOnly) return;
    handleOpenUploadModal();
    form.setFieldsValue({
      name: `Hợp đồng với ${contact.name || 'đối tác'}`,
      contractCategory: 'partner',
      partyBType: 'organization',
      partyBName: contact.name || '',
      partyBTaxCode: contact.taxCode || '',
      partyBRepresentative: contact.contactPerson || '',
      partyBPhone: contact.phone || '',
      partyBEmail: contact.email || '',
      partyBBank: contact.bankAccount || '',
      partyBAddress: contact.address || '',
    });
    navigate(location.pathname, { replace: true, state: null });
  }, [location.key]);

  const handleOpenCreateModal = () => {
    setEditingContract(null);
    setSelectedEmployeeId('');
    setMissingEmployeeFields([]);
    setContractSourceType('template');
    setSelectedTemplateName('');
    setActivePreviewTemplate('');
    setUploadedTemplateFiles([]);
    setPartyBType('employee');
    setCompanySignMethod('digital');
    setUploadedCompanyFile(null);

    form.resetFields();
    form.setFieldsValue({
      code: '',
      name: '',
      contractCategory: laborOnly ? 'labor' : undefined,
      contractTemplate: undefined,
      partyBType: 'employee',
      partyBName: '',
      employeeId: '',
      employeeCode: '',
      employeeName: '',
      type: '',
      department: '',
      position: '',
      contractValue: undefined,
      salary: undefined,
      allowance: undefined,
      stockSharesPercent: '',
      startDate: '',
      endDate: '',
      paymentMethod: undefined,
      paymentDay: 10,
      status: 'Chờ duyệt',
      signerName: company.representative,
      signerPosition: company.title,
    });
    setModalOpen(true);
  };

  useLayoutEffect(() => {
    const sp = new URLSearchParams(location.search || '');
    if (sp.get('openCreate') === '1') {
      handleOpenCreateModal();
      sp.delete('openCreate');
      const nextSearch = sp.toString();
      navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const handleOpenEditModal = (record: EnterpriseContractItem) => {
    setEditingContract(record);
    setMissingEmployeeFields([]);
    const snapshot = readSignedSnapshot(record);
    const sourceRecord = snapshot && isContractSigned(record) ? { ...record, ...snapshot } : record;
    const canonicalEmpId = resolveContractEmployeeId(record) ||
      employees.find((emp) => (emp.employeeCode || emp.code) && (emp.employeeCode || emp.code) === record.employeeCode)?.id ||
      '';
    setSelectedEmployeeId(canonicalEmpId);
    const isTpl = contractTemplates.some((item) => item.name === sourceRecord.contractTemplate);
    const uploadedFiles = !isTpl
      ? (record.attachedFileNames && record.attachedFileNames.length > 0 ? record.attachedFileNames : [sourceRecord.name].filter(Boolean))
      : [];
    setContractSourceType(isTpl ? 'template' : 'upload');
    setSelectedTemplateName(isTpl ? sourceRecord.contractTemplate : '');
    setActivePreviewTemplate(isTpl ? sourceRecord.contractTemplate : '');
    setUploadedTemplateFiles(uploadedFiles);
    const inferredPartyType = sourceRecord.partyBType || (canonicalEmpId || sourceRecord.employeeCode?.startsWith('NV') ? 'employee' : 'organization');
    setPartyBType(inferredPartyType);
    setCompanySignMethod(record.companySignMethod || 'digital');
    setSelectedCompanyCert('');
    setUploadedCompanyFile(record.companySignedFileName || null);

    form.setFieldsValue({
      ...sourceRecord,
      ...(record.customFieldValues || {}),
      employeeId: canonicalEmpId,
      partyBType: inferredPartyType,
      partyBName: sourceRecord.partyBName || sourceRecord.employeeName,
      partyBRepresentative: sourceRecord.partyBRepresentative || sourceRecord.employeeName,
      partyBIdNumber: sourceRecord.partyBIdNumber || sourceRecord.employeeIdNumber,
      partyBPhone: sourceRecord.partyBPhone || sourceRecord.employeePhone,
      partyBEmail: sourceRecord.partyBEmail || sourceRecord.employeeEmail,
      partyBBank: sourceRecord.partyBBank || sourceRecord.employeeBank,
    });
    setModalOpen(true);
  };

  const handleSelectEmployee = async (emp: EnterpriseEmployee) => {
    if (!emp?.id) {
      message.error('Hồ sơ nhân sự thiếu mã định danh hệ thống hợp lệ.');
      return;
    }
    let fullEmp: any = emp;
    try {
      const detailRes = await employeesApi.getOne(emp.id);
      if (detailRes.data?.employee) {
        fullEmp = { ...emp, ...detailRes.data.employee };
      }
    } catch {
      // Giữ thông tin hiện có từ danh sách nhân sự nếu không tải được chi tiết
    }

    const details = (fullEmp.details && typeof fullEmp.details === 'object') ? fullEmp.details : {};
    const empCode = String(fullEmp.employeeCode || fullEmp.code || '').trim();
    const empName = String(fullEmp.name || fullEmp.fullName || '').trim();
    const empIdNumber = String(details.docNumber || details.idNumber || fullEmp.identityNumber || '').trim();
    const empPhone = String(fullEmp.phone || details.mobilePhone || '').trim();
    const empEmail = String(fullEmp.email || details.workEmail || details.personalEmail || '').trim();
    const empAddress = String(details.residencePlace || details.permanentAddress || details.currentAddress || details.hkttAddress || fullEmp.address || '').trim();
    const empDepartment = String(fullEmp.department || details.workUnit || '').trim();
    const empPosition = String(fullEmp.position || '').trim();

    const detailBanks = Array.isArray(details.bankAccounts) ? details.bankAccounts : [];
    const primaryBank = detailBanks.find((b: any) => b?.isPrimary) || detailBanks[0];
    const bankAccountNumber = String(primaryBank?.accountNumber || fullEmp.bankAccount || '').trim();
    const bankNameRaw = String(primaryBank?.bankName || fullEmp.bankName || '').trim();
    const formattedBank = bankAccountNumber
      ? `${bankNameRaw ? `${bankNameRaw} - ` : ''}${bankAccountNumber}`
      : '';

    const missing: string[] = [];
    if (!empName) missing.push('Họ và tên');
    if (!empCode) missing.push('Mã nhân viên');
    if (!empDepartment) missing.push('Phòng ban');
    if (!empPosition) missing.push('Vị trí công tác');
    if (!empIdNumber) missing.push('Số căn cước công dân');
    if (!empAddress) missing.push('Địa chỉ');
    setMissingEmployeeFields(missing);
    setSelectedEmployeeId(fullEmp.id);

    form.setFieldsValue({
      partyBType: 'employee',
      employeeId: fullEmp.id,
      employeeCode: empCode,
      employeeName: empName,
      partyBName: empName,
      partyBRepresentative: empName,
      partyBIdNumber: empIdNumber,
      partyBPhone: empPhone,
      partyBEmail: empEmail,
      partyBBank: formattedBank || undefined,
      partyBAddress: empAddress,
      department: empDepartment,
      position: empPosition,
    });
    setPartyBType('employee');
    setEmployeeSelectOpen(false);
    if (missing.length > 0) {
      message.warning(`Đã chọn nhân sự ${empName} (${empCode}). Hồ sơ nhân sự đang thiếu: ${missing.join(', ')}. Vui lòng bổ sung dữ liệu thật trước khi lưu.`);
    } else {
      message.success(`Đã chọn nhân sự: ${empName} (${empCode})`);
    }
  };

  const handleTemplateChange = (val: string) => {
    setSelectedTemplateName(val);
    setActivePreviewTemplate(val);
    const tpl = contractTemplates.find((item) => item.name === val);
    if (tpl) {
      const nextPartyType = laborOnly ? 'employee' : tpl.partyType;
      setPartyBType(nextPartyType);
      form.setFieldsValue({
        code: generateDraftContractCode('HD'),
        name: tpl.name,
        contractTemplate: val,
        contractCategory: laborOnly ? 'labor' : tpl.category,
        type: val,
        partyBType: nextPartyType,
        startDate: todayVietnamIso(),
        endDate: 'Không thời hạn',
        paymentMethod: 'Chuyển khoản ngân hàng',
        status: 'Chờ duyệt',
      });
    }
  };

  const handleOpenAddBankModal = () => {
    const currentEmpId = selectedEmployeeId || form.getFieldValue('employeeId') || '';
    const currentEmpCode = form.getFieldValue('employeeCode') || '';
    const currentEmpName = form.getFieldValue('partyBName') || form.getFieldValue('employeeName') || '';
    const selectedEmp = employees.find((e) => (currentEmpId && e.id === currentEmpId) || (currentEmpCode && (e.employeeCode || e.code) === currentEmpCode));
    if (partyBType === 'employee' && !selectedEmp) {
      message.warning('Vui lòng chọn nhân sự trong hệ thống trước khi thêm tài khoản ngân hàng.');
      return;
    }

    setBankForm({
      employeeId: selectedEmp ? selectedEmp.id : currentEmpId,
      employeeCode: selectedEmp ? (selectedEmp.employeeCode || selectedEmp.code) : currentEmpCode,
      employeeName: selectedEmp ? (selectedEmp.name || selectedEmp.fullName) : currentEmpName,
      bankName: 'Ngân hàng TMCP Ngoại Thương VN',
      accountNumber: '',
      accountHolder: '',
      branch: '',
      status: 'Đã duyệt',
      isPrimary: true,
      note: '',
    });
    setIsAddBankModalOpen(true);
  };

  const handleSaveBank = () => {
    if (partyBType === 'employee' && !bankForm.employeeId && !bankForm.employeeCode) {
      message.error('Vui lòng chọn nhân sự hợp lệ trong hệ thống.');
      return;
    }
    if (!bankForm.bankName?.trim()) {
      message.error('Vui lòng chọn tên ngân hàng.');
      return;
    }
    if (!bankForm.accountNumber?.trim()) {
      message.error('Vui lòng nhập số tài khoản.');
      return;
    }
    if (!bankForm.accountHolder?.trim()) {
      message.error('Vui lòng nhập tên chủ tài khoản.');
      return;
    }

    const newBankItem = {
      id: `ba-${crypto.randomUUID()}`,
      employeeId: bankForm.employeeId || undefined,
      employeeCode: bankForm.employeeCode,
      employeeName: bankForm.employeeName,
      bankName: bankForm.bankName,
      accountNumber: bankForm.accountNumber.trim(),
      accountHolder: bankForm.accountHolder.trim().toUpperCase(),
      branch: bankForm.branch.trim(),
      status: bankForm.status,
      isPrimary: bankForm.isPrimary,
      accountType: bankForm.isPrimary ? 'Tài khoản nhận lương chính' : 'Tài khoản phụ',
      note: bankForm.note.trim(),
    };

    const updated = dataService.saveEmployeeBankAccount(newBankItem, false);
    setBankAccounts(updated);

    const bankNameStr = newBankItem?.bankName || '';
    const shortBank = bankNameStr.includes('(') ? bankNameStr.split('(')[0].trim() : bankNameStr;
    const formattedBankVal = `${shortBank} - ${newBankItem?.accountNumber || ''}`;
    form.setFieldsValue({ partyBBank: formattedBankVal });

    message.success('Đã thêm tài khoản ngân hàng thành công.');
    setIsAddBankModalOpen(false);
  };

  const handleSaveContract = () => {
    form.validateFields().then((values) => {
      const alreadySigned = isContractSigned(editingContract);
      const existingSnapshot = readSignedSnapshot(editingContract);

      // Chỉ ghi nhận doanh nghiệp ký khi đã chọn chứng thư còn hiệu lực hoặc tải tệp đã ký; hợp đồng đã ký giữ nguyên thông tin ký cũ.
      const isCompanySigning = (companySignMethod === 'digital' && !!selectedCompanyCert) || (companySignMethod === 'upload' && !!uploadedCompanyFile);

      let updatedCompanySignStatus = editingContract?.companySignStatus || 'Chưa ký';
      let updatedCompanySignDate = editingContract?.companySignDate;
      let updatedCompanyCertId = editingContract?.companyCertId;
      let updatedCompanyCertName = editingContract?.companyCertName;
      let updatedCompanySignedFileName = editingContract?.companySignedFileName;
      let updatedStatus = alreadySigned && editingContract ? editingContract.status : values.status;

      if (isCompanySigning && editingContract?.companySignStatus !== 'Đã ký') {
        const matchedCertOption = companyCertOptions.find((opt) => opt.value === selectedCompanyCert);
        updatedCompanySignStatus = 'Đã ký';
        updatedCompanySignDate = updatedCompanySignDate || nowVietnamDateTime();
        updatedCompanyCertId = companySignMethod === 'digital' ? (matchedCertOption?.value || selectedCompanyCert) : undefined;
        updatedCompanyCertName = companySignMethod === 'digital'
          ? (matchedCertOption?.label || selectedCompanyCert)
          : 'Tệp chữ ký số doanh nghiệp tải lên';
        updatedCompanySignedFileName = companySignMethod === 'digital'
          ? `${(editingContract?.code || values.code)}_Company_Signed.pdf`
          : (uploadedCompanyFile || `${(editingContract?.code || values.code)}_Company_Signed.pdf`);

        if (editingContract?.employeeSignStatus === 'Đã ký' || updatedStatus === 'Chờ duyệt') {
          updatedStatus = 'Còn hiệu lực';
        }
      }

      const enforcedPartyType = alreadySigned && editingContract
        ? (editingContract.partyBType || 'employee')
        : (laborOnly ? 'employee' : partyBType);
      const enforcedCategory = alreadySigned && editingContract
        ? (editingContract.contractCategory || 'labor')
        : (laborOnly ? 'labor' : values.contractCategory || 'partner');

      // Kiểm tra bắt buộc dữ liệu thật và liên kết canonical employeeId đối với hợp đồng nhân sự
      let resolvedEmployeeId = alreadySigned
        ? resolveContractEmployeeId(editingContract)
        : (selectedEmployeeId || String(values.employeeId || '').trim());

      if (!alreadySigned && enforcedPartyType === 'employee') {
        if (!resolvedEmployeeId && values.employeeCode) {
          const matchedByCode = employees.find(
            (emp) => (emp.employeeCode || emp.code || '').toLowerCase() === String(values.employeeCode).trim().toLowerCase()
          );
          if (matchedByCode?.id) resolvedEmployeeId = matchedByCode.id;
        }
        if (!resolvedEmployeeId) {
          message.error('Vui lòng chọn nhân sự thật trong danh sách nhân sự để liên kết mã định danh nhân sự.');
          return;
        }
        const matchedEmp = employees.find((emp) => emp.id === resolvedEmployeeId);
        const partyBNameVal = String(values.partyBName || values.employeeName || '').trim();
        const empCodeVal = String(values.employeeCode || matchedEmp?.employeeCode || matchedEmp?.code || '').trim();
        const deptVal = String(values.department || '').trim();
        const posVal = String(values.position || '').trim();

        const missingRequired: string[] = [];
        if (!partyBNameVal) missingRequired.push('Họ và tên nhân sự');
        if (!empCodeVal) missingRequired.push('Mã nhân viên');
        if (!deptVal) missingRequired.push('Phòng ban');
        if (!posVal) missingRequired.push('Vị trí công tác');
        if (missingRequired.length > 0) {
          message.error(`Thiếu thông tin bắt buộc từ hồ sơ nhân sự: ${missingRequired.join(', ')}. Vui lòng bổ sung dữ liệu thật.`);
          return;
        }
      }

      if (!alreadySigned && enforcedPartyType === 'organization') {
        const missingOrg: string[] = [];
        if (!String(values.partyBName || '').trim()) missingOrg.push('Tên đối tác');
        if (!String(values.partyBTaxCode || '').trim()) missingOrg.push('Mã số thuế');
        if (!String(values.partyBRepresentative || '').trim()) missingOrg.push('Người đại diện pháp luật');
        if (missingOrg.length > 0) {
          message.error(`Vui lòng nhập đầy đủ thông tin đối tác: ${missingOrg.join(', ')}.`);
          return;
        }
      }

      if (!alreadySigned && enforcedPartyType === 'individual' && !String(values.partyBName || '').trim()) {
        message.error('Vui lòng nhập họ và tên cá nhân ký kết.');
        return;
      }

      const customFieldValues: Record<string, string | number> = visibleCustomFields.reduce<Record<string, string | number>>((result, field) => {
        const value = alreadySigned ? editingContract?.customFieldValues?.[field.key] : values[field.key];
        if (value !== undefined && value !== null && value !== '') result[field.key] = value;
        return result;
      }, { ...(editingContract?.customFieldValues || {}) });

      if (resolvedEmployeeId) {
        customFieldValues.__employeeId = resolvedEmployeeId;
      }

      const frozenSource = alreadySigned && editingContract ? { ...editingContract, ...(existingSnapshot || {}) } : null;
      const partyName = frozenSource
        ? String(frozenSource.partyBName || frozenSource.employeeName || '').trim()
        : String(values.partyBName || values.employeeName || '').trim();

      const contractItem: EnterpriseContractItem = {
        key: editingContract ? editingContract.key : `contract-${crypto.randomUUID()}`,
        code: frozenSource ? frozenSource.code : String(values.code || '').trim(),
        name: frozenSource
          ? frozenSource.name
          : String(values.name || (contractSourceType === 'template' ? selectedTemplateName : (uploadedTemplateFiles[0] || ''))).trim(),
        contractCategory: enforcedCategory,
        contractTemplate: frozenSource
          ? frozenSource.contractTemplate
          : (contractSourceType === 'template' ? selectedTemplateName : 'Tải lên mới'),
        partyBType: enforcedPartyType,
        partyBName: partyName,
        partyBTaxCode: frozenSource ? frozenSource.partyBTaxCode : String(values.partyBTaxCode || '').trim(),
        partyBRepresentative: frozenSource ? frozenSource.partyBRepresentative : String(values.partyBRepresentative || partyName).trim(),
        partyBPosition: frozenSource ? frozenSource.partyBPosition : String(values.partyBPosition || '').trim(),
        partyBIdNumber: frozenSource ? frozenSource.partyBIdNumber : String(values.partyBIdNumber || values.employeeIdNumber || '').trim(),
        partyBPhone: frozenSource ? frozenSource.partyBPhone : String(values.partyBPhone || values.employeePhone || '').trim(),
        partyBEmail: frozenSource ? frozenSource.partyBEmail : String(values.partyBEmail || values.employeeEmail || '').trim(),
        partyBBank: frozenSource ? frozenSource.partyBBank : String(values.partyBBank || values.employeeBank || '').trim(),
        partyBAddress: frozenSource ? frozenSource.partyBAddress : String(values.partyBAddress || '').trim(),

        employeeId: resolvedEmployeeId || undefined,
        employeeCode: frozenSource ? frozenSource.employeeCode : String(values.employeeCode || '').trim(),
        employeeName: partyName,
        employeeIdNumber: frozenSource ? frozenSource.employeeIdNumber : String(values.partyBIdNumber || values.employeeIdNumber || '').trim(),
        employeePhone: frozenSource ? frozenSource.employeePhone : String(values.partyBPhone || values.employeePhone || '').trim(),
        employeeEmail: frozenSource ? frozenSource.employeeEmail : String(values.partyBEmail || values.employeeEmail || '').trim(),
        employeeBank: frozenSource ? frozenSource.employeeBank : String(values.partyBBank || values.employeeBank || '').trim(),

        type: frozenSource ? frozenSource.type : String(values.type || enforcedCategory || '').trim(),
        position: frozenSource ? frozenSource.position : String(values.position || values.partyBPosition || '').trim(),
        department: frozenSource ? frozenSource.department : String(values.department || '').trim(),
        jobLevel: frozenSource ? frozenSource.jobLevel : values.jobLevel,
        probationCategory: frozenSource ? (frozenSource.probationCategory || '') : (values.probationCategory || ''),
        probationDays: frozenSource ? (Number(frozenSource.probationDays) || 0) : (Number(values.probationDays) || 0),
        probationSalary: frozenSource ? (Number(frozenSource.probationSalary) || 0) : (Number(values.probationSalary) || 0),
        workLocation: frozenSource ? (frozenSource.workLocation || '') : String(values.workLocation || '').trim(),
        startDate: frozenSource ? frozenSource.startDate : values.startDate,
        endDate: frozenSource ? frozenSource.endDate : values.endDate,
        contractValue: frozenSource ? (Number(frozenSource.contractValue) || 0) : (Number(values.contractValue) || 0),
        salary: frozenSource ? (Number(frozenSource.salary) || 0) : (Number(values.salary) || 0),
        allowance: frozenSource ? (Number(frozenSource.allowance) || 0) : (Number(values.allowance) || 0),
        stockSharesPercent: frozenSource ? frozenSource.stockSharesPercent : values.stockSharesPercent,
        paymentMethod: frozenSource ? frozenSource.paymentMethod : (values.paymentMethod || ''),
        paymentDay: frozenSource ? (Number(frozenSource.paymentDay) || 5) : (Number(values.paymentDay) || 5),
        status: updatedStatus,

        employeeSignStatus: editingContract?.employeeSignStatus || 'Chưa ký',
        employeeSignDate: editingContract?.employeeSignDate,
        employeeSignMethod: editingContract?.employeeSignMethod,
        employeeCertName: editingContract?.employeeCertName,
        employeeSignedFileName: editingContract?.employeeSignedFileName,

        companySignStatus: updatedCompanySignStatus as any,
        companySignDate: updatedCompanySignDate,
        companySignMethod: companySignMethod,
        companyCertId: updatedCompanyCertId,
        companyCertName: updatedCompanyCertName,
        companySignedFileName: updatedCompanySignedFileName,
        attachedFileNames: contractSourceType === 'upload' && !alreadySigned ? uploadedTemplateFiles : editingContract?.attachedFileNames,

        signerName: frozenSource ? (frozenSource.signerName || '') : (values.signerName || ''),
        signerPosition: frozenSource ? (frozenSource.signerPosition || '') : (values.signerPosition || ''),
        note: values.note,
        customFieldValues,
      };

      // Bảo toàn bản chụp bất biến ngay khi hợp đồng đã ký hoặc bắt đầu ký
      const willBeSigned = contractItem.employeeSignStatus === 'Đã ký' || contractItem.companySignStatus === 'Đã ký';
      if (willBeSigned) {
        const immutableSnapshot = existingSnapshot || buildSignedSnapshot(contractItem);
        contractItem.signedSnapshot = immutableSnapshot;
        contractItem.customFieldValues = {
          ...customFieldValues,
          __signedSnapshot: JSON.stringify(immutableSnapshot),
        };
      }

      void (async () => {
        try {
          if (editingContract?.id || editingContract?.key) {
            const targetId = editingContract.id || editingContract.key;
            const res = await contractsApi.update(targetId, contractItem as any);
            if (res.data?.contract) {
              const saved = res.data.contract as any;
              Object.assign(contractItem, saved, {
                key: saved.id || contractItem.key,
                employeeId: resolveContractEmployeeId(saved) || contractItem.employeeId,
                signedSnapshot: readSignedSnapshot(saved) || contractItem.signedSnapshot,
              });
            }
            message.success(`Đã cập nhật hợp đồng: ${contractItem.code}`);
          } else {
            const res = await contractsApi.create(contractItem as any);
            if (res.data?.contract) {
              const saved = res.data.contract as any;
              Object.assign(contractItem, saved, {
                key: saved.id || contractItem.key,
                employeeId: resolveContractEmployeeId(saved) || contractItem.employeeId,
                signedSnapshot: readSignedSnapshot(saved) || contractItem.signedSnapshot,
              });
            }
            message.success(`Đã tạo thành công hợp đồng mới: ${contractItem.code}`);
          }
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể lưu hợp đồng. Vui lòng thử lại.');
          return;
        }

        let updatedList: EnterpriseContractItem[] = [];
        if (editingContract) {
          updatedList = contracts.map((c) => (c.key === editingContract.key ? contractItem : c));
        } else {
          updatedList = [contractItem, ...contracts];
        }

        setContracts(updatedList);
        setModalOpen(false);
        void loadData();
      })();
    }).catch((error: any) => {
      if (!error?.errorFields) message.error(error?.message || 'Không thể kiểm tra biểu mẫu hợp đồng.');
    });
  };

  const handleDelete = (contract: EnterpriseContractItem) => {
    Modal.confirm({
      title: 'Xác nhận xóa hợp đồng?',
      content: `Bạn có chắc chắn muốn xóa hợp đồng "${contract.code}" của ${contract.partyBName || contract.employeeName}?`,
      okText: 'Xóa hợp đồng',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await contractsApi.remove(contract.id || contract.key);
          setContracts(current => current.filter(c => (c.id || c.key) !== (contract.id || contract.key)));
          void dataService.refreshNotifications();
          emitLocalDomainInvalidation(['alerts', 'contracts', 'hr']);
          message.success('Đã xóa hợp đồng thành công!');
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể xóa hợp đồng.');
          throw error;
        }
      },
    });
  };

  const handleDownloadContract = async (contract: EnterpriseContractItem) => {
    try {
      const fileId = contract.fileNodeId || (await contractsApi.getOne(contract.id || contract.key)).data.contract?.fileNodeId;
      if (!fileId) { message.warning('Hợp đồng chưa có bản Word trên máy chủ. Có thể xuất nội dung TXT trong hồ sơ.'); return; }
      const response = await filesApi.download(fileId);
      downloadFile(`${contract.code.replace(/[^a-z0-9_-]/gi, '_')}.docx`, response.data);
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không tải được tệp Word hợp đồng.'); }
  };

  const handleExportContractText = (contract: EnterpriseContractItem) => {
    const snapshot = isContractSigned(contract) ? readSignedSnapshot(contract) : null;
    const effective = snapshot ? { ...contract, ...snapshot } : contract;
    const tpl = contractTemplates.find((item) => item.name === effective.contractTemplate);
    const content = tpl
      ? renderTemplateContent(tpl.content, { ...effective, ...(contract.customFieldValues || {}) })
      : `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n\n${effective.name.toUpperCase()}\nSố: ${effective.code}\n\nBÊN A: ${company.name || 'Chưa khai báo tên doanh nghiệp trong hồ sơ doanh nghiệp'}\nĐại diện: ${effective.signerName || 'Chưa khai báo'} - Chức vụ: ${effective.signerPosition || 'Chưa khai báo'}\n\nBÊN B: ${effective.partyBName || effective.employeeName}\nĐại diện: ${effective.partyBRepresentative || effective.employeeName}\nSố điện thoại: ${effective.partyBPhone || effective.employeePhone}\nEmail: ${effective.partyBEmail || effective.employeeEmail}\n\nĐIỀU 1: NỘI DUNG VÀ THỜI HẠN\n- Danh mục: ${effective.type}\n- Thời hạn: Từ ${effective.startDate} đến ${effective.endDate}\n\nĐIỀU 2: GIÁ TRỊ HỢP ĐỒNG VÀ THANH TOÁN\n- Giá trị hợp đồng: ${(effective.contractValue || effective.salary || 0).toLocaleString('vi-VN')} VNĐ\n- Hình thức chi trả: ${effective.paymentMethod || 'Chưa khai báo'}\n\nĐIỀU 3: THÔNG TIN GHI NHẬN KÝ\n- Phía Bên B: ${contract.employeeSignStatus === 'Đã ký' ? `ĐÃ GHI NHẬN KÝ (${contract.employeeCertName})` : 'CHƯA KÝ'}\n- Phía Bên A: ${contract.companySignStatus === 'Đã ký' ? `ĐÃ GHI NHẬN KÝ DOANH NGHIỆP (${contract.companyCertName})` : 'CHƯA KÝ'}`;

    downloadFile(`${effective.code}_${(effective.partyBName || effective.employeeName).replace(/\s+/g, '_')}.txt`, content);
    message.success(`Đã tải xuống hợp đồng ${effective.code}`);
  };

  const filteredData = scopedContracts.filter((item) => {
    const matchSearch =
      (item.code || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.employeeName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.partyBName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.name || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase());

    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchCategory = laborOnly || categoryFilter === 'all' || item.contractCategory === categoryFilter || item.type === categoryFilter;

    return matchSearch && matchStatus && matchCategory;
  });

  const getStatusTag = (status: string) => {
    switch (status) {
      case 'Còn hiệu lực':
        return (
          <Tag color="success">
            <CheckCircleOutlined style={{ marginRight: 4 }} />
            Còn hiệu lực
          </Tag>
        );
      case 'Chờ duyệt':
        return (
          <Tag color="warning">
            <ClockCircleOutlined style={{ marginRight: 4 }} />
            Chờ duyệt
          </Tag>
        );
      case 'Chờ ký':
        return (
          <Tag color="processing">
            <ClockCircleOutlined style={{ marginRight: 4 }} />
            Chờ ký
          </Tag>
        );
      case 'Dự thảo':
        return <Tag color="default">Dự thảo</Tag>;
      default:
        return <Tag color="error">Đã hết hạn</Tag>;
    }
  };

  const columns = [
    {
      title: 'Thông tin hợp đồng',
      key: 'name',
      render: (_: any, record: EnterpriseContractItem) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 6,
              background: record.partyBType === 'organization' ? '#EFF6FF' : '#E0F2F1',
              color: record.partyBType === 'organization' ? '#2563EB' : '#009688',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 16,
            }}
          >
            {record.partyBType === 'organization' ? <ShopOutlined /> : <FileProtectOutlined />}
          </div>
          <div>
            <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{record.name}</div>
            <div style={{ fontSize: 12, color: '#009688', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <code>{record.code}</code>
              <Tag color={record.partyBType === 'organization' ? 'blue' : 'cyan'} style={{ margin: 0, fontSize: 11, lineHeight: '18px' }}>{record.type}</Tag>
            </div>
          </div>
        </div>
      ),
    },
    {
      title: 'Chủ thể ký kết',
      key: 'partyB',
      render: (_: any, record: EnterpriseContractItem) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>
            {record.partyBName || record.employeeName}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            {record.partyBTaxCode ? (
              <span>MST: <span style={{ color: '#009688' }}>{record.partyBTaxCode}</span> - ĐD: {record.partyBRepresentative}</span>
            ) : (
              <span>Mã: <span style={{ color: '#009688' }}>{record.employeeCode}</span> {record.partyBIdNumber || record.employeeIdNumber ? `- CCCD: ${record.partyBIdNumber || record.employeeIdNumber}` : ''}</span>
            )}
          </div>
        </div>
      ),
    },

    {
      title: 'Chữ ký',
      key: 'signatures',
      width: 170,
      render: (_: any, record: EnterpriseContractItem) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ fontSize: 12 }}>
            <span style={{ color: 'var(--text-muted, #64748B)' }}>Đối tác </span>
            {record.employeeSignStatus === 'Đã ký' ? (
              <span style={{ color: '#16A34A' }}>
                <CheckCircleOutlined style={{ marginRight: 3 }} />
                Đã ký
              </span>
            ) : (
              <span style={{ color: '#D97706' }}>
                <ClockCircleOutlined style={{ marginRight: 3 }} />
                Chưa ký
              </span>
            )}
          </div>
          <div style={{ fontSize: 12 }}>
            <span style={{ color: 'var(--text-muted, #64748B)' }}>Doanh nghiệp </span>
            {record.companySignStatus === 'Đã ký' ? (
              <span style={{ color: '#16A34A' }}>
                <CheckCircleOutlined style={{ marginRight: 3 }} />
                Đã duyệt
              </span>
            ) : (
              <span style={{ color: '#D97706' }}>
                <ClockCircleOutlined style={{ marginRight: 3 }} />
                Chờ ký
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status: string) => getStatusTag(status),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 240,
      render: (_: any, record: EnterpriseContractItem) => (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Button
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedContract(record);
              setDetailOpen(true);
            }}
          >
            Hồ sơ
          </Button>
          <Button
            type="primary"
            icon={<EditOutlined />}
            onClick={() => handleOpenEditModal(record)}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Sửa
          </Button>
          <Button
            icon={<DownloadOutlined />}
            onClick={() => handleDownloadContract(record)}
          />
          <Button
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record)}
          />
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="hr" /></div>
      {/* 4 KPI Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            {laborOnly ? 'Tổng hợp đồng lao động' : 'Tổng hợp đồng và văn bản'}
          </div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {totalCount} Hợp đồng
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            {laborOnly ? 'Hợp đồng lao động nội bộ' : 'Hợp đồng đối tác B2B và dịch vụ'}
          </div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {partnerCount} {laborOnly ? 'Lao động' : 'Đối tác'}
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Hợp đồng đang còn hiệu lực</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
            {activeCount} ({totalCount ? Math.round((activeCount / totalCount) * 100) : 0}%)
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Hợp đồng chờ phê duyệt và ký</div>
          <div style={{ fontSize: 24, color: '#D97706', marginTop: 4 }}>
            {awaitingApprovalCount} Văn bản
          </div>
        </div>
      </div>

      {/* Sub-Tabs Filter & Action Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {!laborOnly && (
            <Select
              value={categoryFilter}
              onChange={setCategoryFilter}
              style={{ width: 220 }}
              options={[
                { value: 'all', label: 'Tất cả văn bản' },
                { value: 'partner', label: 'Hợp tác đối tác B2B' },
                { value: 'service', label: 'Cung cấp dịch vụ' },
                { value: 'nda', label: 'Bảo mật thông tin' },
                { value: 'consultant', label: 'Chuyên gia cố vấn' },
                { value: 'equity', label: 'Cổ phần và ESOP' },
                { value: 'labor', label: 'Lao động nội bộ' },
              ]}
            />
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm mã HĐ, đối tác, MST, nhân sự..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 290 }}
            allowClear
          />

          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 160 }}
            options={[
              { label: 'Tất cả trạng thái', value: 'all' },
              { label: 'Còn hiệu lực', value: 'Còn hiệu lực' },
              { label: 'Chờ duyệt', value: 'Chờ duyệt' },
              { label: 'Chờ ký', value: 'Chờ ký' },
              { label: 'Dự thảo', value: 'Dự thảo' },
            ]}
          />

          <Button icon={<DownloadOutlined />} onClick={() => { if (!filteredData.length) { message.warning('Không có hợp đồng để xuất.'); return; } const count = exportRowsToXlsx('Danh_sach_hop_dong', [{ title: 'Số hợp đồng', dataIndex: 'code' }, { title: 'Tên hợp đồng', dataIndex: 'name' }, { title: 'Loại', dataIndex: 'contractCategory' }, { title: 'Mẫu hợp đồng', dataIndex: 'contractTemplate' }, { title: 'Bên B', dataIndex: 'partyBName' }, { title: 'Bắt đầu', dataIndex: 'startDate' }, { title: 'Kết thúc', dataIndex: 'endDate' }, { title: 'Trạng thái', dataIndex: 'status' }], filteredData); message.success(`Đã xuất ${count} hợp đồng ra tệp Excel.`); }}>
            Xuất Excel
          </Button>

          <Button icon={<FileTextOutlined />} onClick={() => navigate('/admin/documents/settings/contract-templates')}>
            Mẫu hợp đồng
          </Button>
          <HelpGuideButton guideKey="contracts" />

          {!laborOnly && (
            <Button
              icon={<UploadOutlined />}
              onClick={handleOpenUploadModal}
            >
              Tải lên hợp đồng
            </Button>
          )}

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleOpenCreateModal}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            {laborOnly ? 'Lập hợp đồng lao động' : 'Lập hợp đồng mẫu'}
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable
          loading={loading}
          dataSource={filteredData}
          columns={columns as any}
          rowKey="key"
          enableExport={false}
          pagination={{ pageSize: 8 }}
        />
      </div>

      {/* ========================================================================= */}
      {/* FULL-SIZE CREATE / EDIT CONTRACT MODAL DIALOG */}
      {/* ========================================================================= */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: 6, background: '#E0F2F1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#009688', fontSize: 16 }}>
              <FileProtectOutlined />
            </div>
            <div>
              <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>
                {editingContract
                  ? `Chỉnh sửa và phê duyệt hợp đồng: ${editingContract.code}`
                  : laborOnly
                    ? 'Lập hợp đồng lao động'
                    : 'Lập hợp đồng đối tác và văn bản pháp lý mới'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                {laborOnly
                  ? 'Thiết lập thông tin nhân sự, điều khoản lao động và ghi nhận ký doanh nghiệp'
                  : 'Thiết lập thông tin chủ thể ký kết, điều khoản tài chính và ghi nhận ký doanh nghiệp'}
              </div>
            </div>
          </div>
        }
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        width={1050}
        style={{ top: 20 }}
        bodyStyle={{ maxHeight: 'calc(100vh - 180px)', overflowY: 'auto', padding: '16px 20px' }}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8 }}>
            <HelpGuideButton guideKey="contract_form" />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button key="cancel" onClick={() => setModalOpen(false)} style={{ borderRadius: 6 }}>
                Đóng
              </Button>
              <Button
                key="save"
                type="primary"
                onClick={handleSaveContract}
                style={{ backgroundColor: '#009688', borderColor: '#009688', borderRadius: 6, padding: '0 24px' }}
              >
                {editingContract ? 'Lưu và cập nhật hợp đồng' : 'Xác nhận tạo hợp đồng'}
              </Button>
            </div>
          </div>
        }
      >
        <Form form={form} layout="vertical">
          {isEditingSigned && (
            <div style={{ marginBottom: 14, padding: '10px 14px', border: '1px solid #F59E0B', borderRadius: 6, background: '#FFFBEB', color: '#92400E', fontSize: 13 }}>
              Hợp đồng này đã ký nên không sửa được nội dung chính (thông tin hai bên, lương và thời hạn); chỉ được thêm ghi chú hoặc hoàn tất chữ ký của bên còn lại.
            </div>
          )}
          {!isEditingSigned && missingEmployeeFields.length > 0 && (
            <div style={{ marginBottom: 14, padding: '10px 14px', border: '1px solid #F59E0B', borderRadius: 6, background: '#FFFBEB', color: '#92400E', fontSize: 13 }}>
              Hồ sơ nhân sự được chọn hiện đang thiếu: {missingEmployeeFields.join(', ')}. Hệ thống không tự điền dữ liệu mặc định giả; vui lòng bổ sung thông tin thật trước khi lưu.
            </div>
          )}
          {/* PHẦN 1: MẪU HỢP ĐỒNG VÀ TỆP ĐÍNH KÈM */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <FileTextOutlined style={{ color: '#009688' }} /> Mẫu văn bản hợp đồng và tệp đính kèm
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Select
                  disabled={isEditingSigned}
                  value={contractSourceType}
                  onChange={(val) => {
                    setContractSourceType(val);
                    setSelectedEmployeeId('');
                    setMissingEmployeeFields([]);
                    if (val === 'upload') {
                      setPartyBType('organization');
                      form.setFieldsValue({
                        code: generateDraftContractCode('HDB2B'),
                        name: uploadedTemplateFiles[0] ? uploadedTemplateFiles[0].replace(/\.[^/.]+$/, '') : '',
                        contractCategory: 'partner',
                        partyBType: 'organization',
                        partyBName: '',
                        partyBTaxCode: '',
                        partyBRepresentative: '',
                        partyBPosition: '',
                        partyBPhone: '',
                        partyBEmail: '',
                        partyBBank: undefined,
                        partyBAddress: '',
                        employeeId: '',
                        employeeCode: '',
                        employeeName: '',
                        partyBIdNumber: '',
                        department: '',
                        position: '',
                        contractValue: undefined,
                        salary: undefined,
                        allowance: undefined,
                        stockSharesPercent: '',
                        startDate: todayVietnamIso(),
                        endDate: 'Không thời hạn',
                        workLocation: '',
                        paymentMethod: 'Chuyển khoản ngân hàng',
                        status: 'Chờ duyệt',
                      });
                    } else {
                      setSelectedTemplateName('');
                      setActivePreviewTemplate('');
                      setPartyBType('employee');
                      form.setFieldsValue({
                        code: '',
                        name: '',
                        contractCategory: laborOnly ? 'labor' : undefined,
                        contractTemplate: undefined,
                        partyBType: 'employee',
                        partyBName: '',
                        employeeId: '',
                        employeeCode: '',
                        employeeName: '',
                        partyBIdNumber: '',
                        partyBPhone: '',
                        partyBEmail: '',
                        partyBBank: undefined,
                        partyBAddress: '',
                        department: '',
                        position: '',
                        contractValue: undefined,
                        salary: undefined,
                        allowance: undefined,
                        stockSharesPercent: '',
                        startDate: '',
                        endDate: '',
                        workLocation: '',
                        paymentMethod: undefined,
                        status: 'Chờ duyệt',
                      });
                    }
                  }}
                  style={{ width: 235 }}
                  options={laborOnly
                    ? [{ value: 'template', label: 'Mẫu hợp đồng lao động' }]
                    : [
                        { value: 'template', label: 'Mẫu có sẵn trong hệ thống' },
                        { value: 'upload', label: 'Tải lên tệp hợp đồng mới' },
                      ]}
                />
              </div>
            </div>

            {contractSourceType === 'template' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 300 }}>
                  <Form.Item
                    name="contractTemplate"
                    label="Danh sách văn bản"
                    rules={[{ required: true, message: 'Vui lòng chọn mẫu hợp đồng' }]}
                    style={{ marginBottom: 0 }}
                  >
                    <Select
                      disabled={isEditingSigned}
                      value={selectedTemplateName}
                      onChange={handleTemplateChange}
                      options={contractTemplates
                        .filter((template) => template.isActive)
                        .filter((template) => !laborOnly || template.category === 'labor' || template.partyType === 'employee' || normalizeContractText(template.name).includes('lao dong'))
                        .map((template) => ({ value: template.name, label: template.name }))}
                      style={{ width: '100%' }}
                    />
                  </Form.Item>
                </div>

                <div style={{ marginTop: 28 }}>
                  <Button
                    type="primary"
                    icon={<EyeOutlined />}
                    onClick={() => {
                      setActivePreviewTemplate(selectedTemplateName);
                      setTemplateViewerOpen(true);
                    }}
                    disabled={!selectedTemplateName}
                    style={{
                      backgroundColor: '#0F766E',
                      borderColor: '#0F766E',
                      borderRadius: 6,
                      height: 32,
                    }}
                  >
                    Xem trước nội dung
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <Upload.Dragger
                  disabled={isEditingSigned}
                  accept=".pdf,.docx,.doc"
                  maxCount={5}
                  multiple
                  beforeUpload={(file) => {
                    setUploadedTemplateFiles((prev) => {
                      const next = prev.includes(file.name) ? prev : [...prev, file.name];
                      form.setFieldsValue({ name: next[0]?.replace(/\.[^/.]+$/, '') || '' });
                      return next;
                    });
                    message.success(`Đã tải lên tệp hợp đồng: ${file.name}`);
                    return false;
                  }}
                  style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 12 }}
                >
                  <p className="ant-upload-drag-icon">
                    <UploadOutlined style={{ color: '#009688', fontSize: 28 }} />
                  </p>
                  <p className="ant-upload-text" style={{ fontSize: 14 }}>
                    Kéo thả tệp hợp đồng vào đây hoặc nhấn để tải lên
                  </p>
                  <p className="ant-upload-hint" style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                    Hỗ trợ kéo nhiều tệp định dạng PDF, Word
                  </p>
                </Upload.Dragger>
                {uploadedTemplateFiles.length > 0 && (
                  <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                    {uploadedTemplateFiles.map((fileName) => (
                      <div
                        key={fileName}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '8px 10px',
                          border: '1px solid #D9E2EC',
                          borderRadius: 6,
                          background: 'var(--bg-surface, #FFFFFF)',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary, #475569)', fontSize: 14 }}>
                          <FileTextOutlined style={{ color: '#009688' }} />
                          {fileName}
                        </span>
                        {!isEditingSigned && (
                          <Button
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() => {
                              setUploadedTemplateFiles((prev) => {
                                const next = prev.filter((item) => item !== fileName);
                                form.setFieldsValue({ name: next[0]?.replace(/\.[^/.]+$/, '') || '' });
                                return next;
                              });
                            }}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {contractSourceType === 'template' && selectedTemplate && (
            <>
              {/* PHẦN 2: THÔNG TIN CHỦ THỂ KÝ KẾT */}
              <div style={{ marginBottom: 20 }}>
                <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <UserOutlined style={{ color: '#009688' }} /> Thông tin chủ thể ký kết
                  </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {partyBType === 'employee' && !isEditingSigned && (
                  <Button
                    type="primary"
                    icon={<BankOutlined />}
                    onClick={() => setEmployeeSelectOpen(true)}
                    style={{
                      backgroundColor: '#009688',
                      borderColor: '#009688',
                      borderRadius: 6,
                      height: 32,
                      fontSize: 14,
                    }}
                  >
                    Chọn nhân sự
                  </Button>
                )}

                <Select
                  value={partyBType}
                  onChange={(val) => {
                    setPartyBType(laborOnly ? 'employee' : val);
                    setSelectedEmployeeId('');
                    setMissingEmployeeFields([]);
                  }}
                  style={{ width: 140 }}
                  disabled={laborOnly || isEditingSigned}
                  options={
                    laborOnly
                      ? [{ value: 'employee', label: 'Nhân sự' }]
                      : contractSourceType === 'template'
                      ? [
                          { value: 'employee', label: 'Nhân sự' },
                          { value: 'individual', label: 'Cá nhân' },
                        ]
                      : [
                          { value: 'organization', label: 'Doanh nghiệp đối tác' },
                          { value: 'individual', label: 'Cá nhân' },
                          { value: 'employee', label: 'Nhân sự' },
                        ]
                  }
                />
              </div>
            </div>

            {partyBType === 'organization' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 14 }}>
                <Form.Item
                  name="partyBName"
                  label="Tên công ty hoặc tổ chức đối tác"
                  rules={[{ required: true, message: 'Vui lòng nhập tên đối tác' }]}
                >
                  <PartnerNameField
                    type="partner"
                    allowWalkIn
                    disabled={isEditingSigned}
                    placeholder="Chọn công ty hoặc tổ chức đối tác"
                    onSelectContact={(contact) => {
                      if (!contact) return;
                      form.setFieldsValue({
                        ...(contact.taxCode ? { partyBTaxCode: contact.taxCode } : {}),
                        ...(contact.contactPerson ? { partyBRepresentative: contact.contactPerson } : {}),
                        ...(contact.phone ? { partyBPhone: contact.phone } : {}),
                        ...(contact.email ? { partyBEmail: contact.email } : {}),
                        ...(contact.address ? { partyBAddress: contact.address } : {}),
                      });
                    }}
                  />
                </Form.Item>

                <Form.Item
                  name="partyBTaxCode"
                  label="Mã số thuế doanh nghiệp"
                  rules={[{ required: true, message: 'Vui lòng nhập mã số thuế' }]}
                >
                  <Input disabled={isEditingSigned} placeholder="Nhập mã số thuế" />
                </Form.Item>

                <Form.Item
                  name="partyBRepresentative"
                  label="Người đại diện pháp luật"
                  rules={[{ required: true, message: 'Vui lòng nhập người đại diện' }]}
                >
                  <Input disabled={isEditingSigned} placeholder="Nhập tên người đại diện" />
                </Form.Item>

                <Form.Item name="partyBPosition" label="Chức vụ đại diện">
                  <Input disabled={isEditingSigned} placeholder="Nhập chức vụ đại diện" />
                </Form.Item>

                <Form.Item name="partyBPhone" label="Số điện thoại liên hệ">
                  <Input disabled={isEditingSigned} placeholder="Nhập số điện thoại" />
                </Form.Item>

                <Form.Item name="partyBEmail" label="Email đối tác">
                  <Input disabled={isEditingSigned} placeholder="Nhập email đối tác" />
                </Form.Item>

                <Form.Item
                  name="partyBBank"
                  label={
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', whiteSpace: 'nowrap', gap: 8 }}>
                      <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Tài khoản ngân hàng</span>
                      {!isEditingSigned && (
                        <span
                          onClick={handleOpenAddBankModal}
                          style={{
                            color: '#009688',
                            fontSize: 12,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            userSelect: 'none',
                          }}
                        >
                          Thêm ngân hàng
                        </span>
                      )}
                    </div>
                  }
                >
                  <Select
                    disabled={isEditingSigned}
                    allowClear
                    placeholder="Chọn tài khoản ngân hàng"
                    options={(() => {
                      const empId = selectedEmployeeId || form.getFieldValue('employeeId') || resolveContractEmployeeId(editingContract);
                      const empCode = form.getFieldValue('employeeCode') || editingContract?.employeeCode || '';
                      const matched = (bankAccounts || []).filter((b: any) => {
                        if (!b) return false;
                        if (empId && b.employeeId && String(b.employeeId) === String(empId)) return true;
                        if (empCode && b.employeeCode && String(b.employeeCode).toLowerCase() === String(empCode).toLowerCase()) return true;
                        return false;
                      });
                      const opts = matched.map((b: any) => {
                        const bName = b?.bankName || '';
                        const shortBank = bName && bName.includes('(') ? bName.split('(')[0].trim() : (bName || 'Ngân hàng');
                        const val = `${shortBank} - ${b?.accountNumber || ''}`;
                        return { value: val, label: val };
                      });
                      const currentVal = form.getFieldValue('partyBBank');
                      if (currentVal && !opts.some((o: any) => o.value === currentVal)) {
                        opts.unshift({ value: currentVal, label: currentVal });
                      }
                      return opts;
                    })()}
                  />
                </Form.Item>

                <Form.Item name="partyBAddress" label="Địa chỉ trụ sở chính">
                  <Input disabled={isEditingSigned} placeholder="Nhập địa chỉ trụ sở chính" />
                </Form.Item>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 14 }}>
                <Form.Item
                  name="partyBName"
                  label="Họ và tên"
                  rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
                >
                  <Input disabled={isEditingSigned} placeholder="Nhập họ và tên" />
                </Form.Item>

                <Form.Item
                  name="employeeCode"
                  label="Mã định danh"
                  rules={[{ required: true, message: 'Vui lòng nhập mã định danh' }]}
                >
                  <Input disabled={isEditingSigned || partyBType === 'employee'} placeholder="Chọn nhân sự để lấy mã định danh" />
                </Form.Item>

                <Form.Item name="partyBIdNumber" label="Số căn cước công dân">
                  <Input disabled={isEditingSigned} placeholder="Nhập số căn cước công dân" />
                </Form.Item>

                <Form.Item name="partyBPhone" label="Số điện thoại">
                  <Input disabled={isEditingSigned} placeholder="Nhập số điện thoại" />
                </Form.Item>

                <Form.Item name="partyBEmail" label="Email liên hệ">
                  <Input disabled={isEditingSigned} placeholder="Nhập email liên hệ" />
                </Form.Item>

                <Form.Item name="partyBAddress" label="Địa chỉ thường trú">
                  <Input disabled={isEditingSigned} placeholder="Nhập địa chỉ từ hồ sơ nhân sự" />
                </Form.Item>

                <Form.Item
                  name="partyBBank"
                  label={
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', whiteSpace: 'nowrap', gap: 8 }}>
                      <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Tài khoản ngân hàng</span>
                      {!isEditingSigned && (
                        <span
                          onClick={handleOpenAddBankModal}
                          style={{
                            color: '#009688',
                            fontSize: 12,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            userSelect: 'none',
                          }}
                        >
                          Thêm ngân hàng
                        </span>
                      )}
                    </div>
                  }
                >
                  <Select
                    disabled={isEditingSigned}
                    allowClear
                    placeholder="Chọn tài khoản ngân hàng"
                    options={(() => {
                      const empId = selectedEmployeeId || form.getFieldValue('employeeId') || resolveContractEmployeeId(editingContract);
                      const empCode = form.getFieldValue('employeeCode') || editingContract?.employeeCode || '';
                      const matched = (bankAccounts || []).filter((b: any) => {
                        if (!b) return false;
                        if (empId && b.employeeId && String(b.employeeId) === String(empId)) return true;
                        if (empCode && b.employeeCode && String(b.employeeCode).toLowerCase() === String(empCode).toLowerCase()) return true;
                        return false;
                      });
                      const opts = matched.map((b: any) => {
                        const bName = b?.bankName || '';
                        const shortBank = bName && bName.includes('(') ? bName.split('(')[0].trim() : (bName || 'Ngân hàng');
                        const val = `${shortBank} - ${b?.accountNumber || ''}`;
                        return { value: val, label: val };
                      });
                      const currentVal = form.getFieldValue('partyBBank');
                      if (currentVal && !opts.some((o: any) => o.value === currentVal)) {
                        opts.unshift({ value: currentVal, label: currentVal });
                      }
                      return opts;
                    })()}
                  />
                </Form.Item>
              </div>
            )}
              </div>

              {/* PHẦN 3: CHI TIẾT */}
              <div style={{ marginBottom: 20 }}>
                <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <DollarOutlined style={{ color: '#009688' }} /> Chi tiết
                </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 14 }}>
              <Form.Item name="code" label="Mã số hợp đồng" rules={[{ required: true }]}>
                <Input disabled={isEditingSigned} placeholder="Nhập mã số hợp đồng" />
              </Form.Item>

              <Form.Item name="name" label="Tên văn bản hợp đồng" rules={[{ required: true }]}>
                <Input disabled={isEditingSigned} placeholder="Nhập tên văn bản hợp đồng" />
              </Form.Item>

              <Form.Item name="contractCategory" label="Danh mục hợp đồng" rules={[{ required: true }]}>
                <Select
                  disabled={laborOnly || isEditingSigned}
                  options={laborOnly
                    ? [{ value: 'labor', label: 'Lao động nội bộ' }]
                    : [
                        { value: 'partner', label: 'Hợp tác đối tác B2B' },
                        { value: 'service', label: 'Cung cấp dịch vụ' },
                        { value: 'nda', label: 'Thỏa thuận bảo mật' },
                        { value: 'consultant', label: 'Chuyên gia cố vấn' },
                        { value: 'equity', label: 'Cổ phần và ESOP' },
                        { value: 'labor', label: 'Lao động nội bộ' },
                        { value: 'custom', label: 'Hợp đồng tùy chỉnh khác' },
                      ]}
                />
              </Form.Item>

              {visibleContractField('department') && <Form.Item name="department" label="Phòng ban hoặc đơn vị phụ trách" rules={[{ required: true, message: 'Vui lòng chọn phòng ban phụ trách' }]}>
                <DepartmentSelect disabled={isEditingSigned} placeholder="Chọn phòng ban hoặc đơn vị" />
              </Form.Item>}

              {visibleContractField('position') && <Form.Item name="position" label="Vị trí hoặc vai trò hợp tác" rules={[{ required: true, message: 'Vui lòng chọn vị trí công tác' }]}>
                <PositionSelect disabled={isEditingSigned} placeholder="Chọn vị trí hoặc vai trò" />
              </Form.Item>}

              {visibleContractField('contractValue') && <Form.Item name="contractValue" label="Tổng giá trị hợp đồng">
                <Input disabled={isEditingSigned} type="number" placeholder="Nhập tổng giá trị (VNĐ)" />
              </Form.Item>}

              {visibleContractField('salary') && <Form.Item name="salary" label="Mức lương hoặc thù lao định kỳ">
                <Input disabled={isEditingSigned} type="number" placeholder="Nhập mức lương hoặc thù lao (VNĐ)" />
              </Form.Item>}

              {visibleContractField('allowance') && <Form.Item name="allowance" label="Phụ cấp trách nhiệm">
                <Input disabled={isEditingSigned} type="number" placeholder="Nhập phụ cấp (VNĐ)" />
              </Form.Item>}

              {visibleContractField('stockSharesPercent') && <Form.Item name="stockSharesPercent" label="Tỷ lệ cổ phần thưởng ESOP">
                <Input disabled={isEditingSigned} placeholder="Nhập tỷ lệ cổ phần ESOP" />
              </Form.Item>}

              {visibleContractField('startDate') && <Form.Item name="startDate" label="Ngày bắt đầu hiệu lực" rules={[{ required: true }]}>
                <Input disabled={isEditingSigned} type="date" />
              </Form.Item>}

              {visibleContractField('endDate') && <Form.Item name="endDate" label="Ngày hết hạn" rules={[{ required: true }]}>
                <Input disabled={isEditingSigned} placeholder="Không thời hạn hoặc YYYY-MM-DD" />
              </Form.Item>}

              {visibleContractField('paymentMethod') && <Form.Item name="paymentMethod" label="Hình thức chi trả">
                <Select
                  disabled={isEditingSigned}
                  options={[
                    { value: 'Chuyển khoản ngân hàng', label: 'Chuyển khoản ngân hàng' },
                    { value: 'Tiền mặt', label: 'Tiền mặt' },
                  ]}
                />
              </Form.Item>}

              {visibleContractField('workLocation') && <Form.Item name="workLocation" label="Địa điểm thực hiện hoặc làm việc">
                <Input disabled={isEditingSigned} placeholder="Nhập địa điểm thực hiện hoặc làm việc" />
              </Form.Item>}

              {visibleContractField('status') && <Form.Item name="status" label="Trạng thái hợp đồng" rules={[{ required: true }]}>
                <Select
                  disabled={isEditingSigned}
                  options={[
                    { value: 'Chờ duyệt', label: 'Chờ duyệt' },
                    { value: 'Còn hiệu lực', label: 'Còn hiệu lực' },
                    { value: 'Chờ ký', label: 'Chờ ký' },
                    { value: 'Dự thảo', label: 'Dự thảo' },
                    { value: 'Đã hết hạn', label: 'Đã hết hạn' },
                  ]}
                />
              </Form.Item>}

              {(laborOnly || form.getFieldValue('contractCategory') === 'labor') && (
                <>
                  <Form.Item name="probationCategory" label="Loại công việc thử việc">
                    <Select
                      disabled={isEditingSigned}
                      placeholder="Không thử việc"
                      options={[
                        { value: '', label: 'Không thử việc' },
                        { value: 'manager', label: 'Người quản lý doanh nghiệp (tối đa 180 ngày)' },
                        { value: 'college', label: 'Từ cao đẳng trở lên (tối đa 60 ngày)' },
                        { value: 'intermediate', label: 'Trung cấp, công nhân kỹ thuật, nhân viên nghiệp vụ (tối đa 30 ngày)' },
                        { value: 'other', label: 'Công việc khác (tối đa 6 ngày làm việc)' },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item name="probationDays" label="Số ngày thử việc trong hợp đồng">
                    <Input disabled={isEditingSigned} type="number" min={0} placeholder="Bỏ trống nếu là hợp đồng thử việc riêng" />
                  </Form.Item>
                  <Form.Item name="probationSalary" label="Lương thử việc">
                    <Input disabled={isEditingSigned} type="number" min={0} placeholder="VNĐ, ít nhất 85% lương công việc" />
                  </Form.Item>
                </>
              )}

              {visibleCustomFields.map((field) => (
                <Form.Item
                  key={field.key}
                  name={field.key}
                  label={field.label}
                  rules={field.required ? [{ required: true, message: `Vui lòng nhập ${field.label}` }] : undefined}
                >
                  {field.type === 'select' ? (
                    <Select
                      disabled={isEditingSigned}
                      allowClear
                      placeholder={field.placeholder || `Chọn ${(field.label || '').toLowerCase()}`}
                      options={(field.options || []).map((option) => ({ value: option, label: option }))}
                    />
                  ) : (
                    <Input disabled={isEditingSigned} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} placeholder={field.placeholder || `Nhập ${(field.label || '').toLowerCase()}`} />
                  )}
                </Form.Item>
              ))}
            </div>
              </div>
            </>
          )}

          {/* PHẦN 4: KÝ SỐ DOANH NGHIỆP */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <SafetyCertificateOutlined style={{ color: '#16A34A' }} /> Phê duyệt và ký số doanh nghiệp
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Select
                  value={companySignMethod}
                  onChange={(val) => setCompanySignMethod(val)}
                  style={{ width: 235 }}
                  options={[
                    { value: 'digital', label: 'Ký số điện tử trực tiếp' },
                    { value: 'upload', label: 'Tải lên tệp đã ký đóng dấu' },
                  ]}
                />
              </div>
            </div>

            {companySignMethod === 'digital' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                    Chọn chữ ký số hoặc chứng thư số doanh nghiệp
                  </label>
                  <Select
                    value={selectedCompanyCert}
                    onChange={(val) => setSelectedCompanyCert(val)}
                    options={companyCertOptions}
                    allowClear
                    placeholder={companyCertOptions.length ? 'Chọn chứng thư để ký (để trống nếu chưa ký)' : 'Chưa có chứng thư số đủ điều kiện hiệu lực trong sổ Chữ ký số'}
                    style={{ width: '100%' }}
                  />
                  {(companyCertMeta.notYetValidCount > 0 || companyCertMeta.unverifiedExpiryCount > 0) && (
                    <div style={{ marginTop: 6, fontSize: 12, color: '#B45309' }}>
                      {[
                        companyCertMeta.notYetValidCount > 0 ? `${companyCertMeta.notYetValidCount} chứng thư chưa đến ngày hiệu lực` : '',
                        companyCertMeta.unverifiedExpiryCount > 0 ? `${companyCertMeta.unverifiedExpiryCount} chứng thư chưa xác minh (thiếu ngày hết hạn)` : '',
                      ].filter(Boolean).join('; ')} nên không được chọn để ký.
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <Upload.Dragger
                  accept=".pdf"
                  maxCount={1}
                  beforeUpload={(file) => {
                    setUploadedCompanyFile(file.name);
                    message.success(`Đã chọn tệp đã ký công ty: ${file.name}`);
                    return false;
                  }}
                  style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 10 }}
                >
                  <p className="ant-upload-drag-icon">
                    <UploadOutlined style={{ color: '#16A34A', fontSize: 24 }} />
                  </p>
                  <p className="ant-upload-text" style={{ fontSize: 14 }}>
                    Tải lên tệp PDF hợp đồng đã ký và đóng dấu đỏ của công ty
                  </p>
                </Upload.Dragger>
                {uploadedCompanyFile && (
                  <div style={{ marginTop: 8, fontSize: 13, color: '#16A34A' }}>
                    Đã chọn tệp: {uploadedCompanyFile}
                  </div>
                )}
              </div>
            )}
          </div>
        </Form>
      </Modal>

      {/* ========================================================================= */}
      {/* DIALOG 2: CHỌN NHÂN SỰ */}
      {/* ========================================================================= */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <BankOutlined style={{ color: '#009688', fontSize: 18 }} />
            <span style={{ fontSize: 15 }}>
              Danh sách nhân sự
            </span>
          </div>
        }
        open={employeeSelectOpen}
        onCancel={() => setEmployeeSelectOpen(false)}
        width="min(1350px, 96vw)"
        bodyStyle={{
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          height: 600,
          maxHeight: 'calc(88vh - 60px)',
          borderBottomLeftRadius: 8,
          borderBottomRightRadius: 8,
          overflow: 'hidden',
        }}
        footer={null}
      >
        <div style={{ padding: '16px 20px 14px 20px', flexShrink: 0, background: 'var(--bg-surface, #FFFFFF)' }}>
          <Input
            placeholder="Tìm kiếm nhân sự theo tên, mã NV, CCCD, STK ngân hàng..."
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            value={empSearch}
            onChange={(e) => setEmpSearch(e.target.value)}
            allowClear
          />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'auto', borderBottomLeftRadius: 8, borderBottomRightRadius: 8, margin: 0, padding: 0 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
              <tr style={{ background: 'var(--bg-surface, #FFFFFF)', borderBottom: '1px solid var(--border-color, #E2E8F0)', textAlign: 'left', color: 'var(--text-secondary, #475569)' }}>
                <th style={{ padding: '12px 20px', background: 'var(--bg-surface, #FFFFFF)' }}>Mã NV</th>
                <th style={{ padding: '12px 16px', background: 'var(--bg-surface, #FFFFFF)' }}>Họ và tên</th>
                <th style={{ padding: '12px 16px', background: 'var(--bg-surface, #FFFFFF)' }}>Chức vụ và phòng ban</th>
                <th style={{ padding: '12px 16px', background: 'var(--bg-surface, #FFFFFF)' }}>CCCD và SĐT</th>
                <th style={{ padding: '12px 16px', background: 'var(--bg-surface, #FFFFFF)' }}>Tài khoản ngân hàng</th>
                <th style={{ padding: '12px 20px', textAlign: 'right', background: 'var(--bg-surface, #FFFFFF)' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {employees
                .filter(
                  (e: any) =>
                    !empSearch ||
                    (e.name || e.fullName || '').toLowerCase().includes(empSearch.toLowerCase()) ||
                    (e.employeeCode || e.code || '').toLowerCase().includes(empSearch.toLowerCase()) ||
                    (e.identityNumber || '').includes(empSearch) ||
                    (e.bankAccount || '').includes(empSearch)
                )
                .map((emp: any) => (
                  <tr
                    key={emp.id}
                    style={{ borderBottom: '1px solid var(--border-color, #E2E8F0)', transition: 'background 0.2s' }}
                    className="hover:bg-slate-50"
                  >
                    <td style={{ padding: '12px 20px', color: '#009688', fontFamily: 'monospace' }}>
                      {emp.employeeCode || emp.code || 'Chưa cập nhật'}
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--text-primary, #0F172A)' }}>
                      {emp.name || emp.fullName || 'Chưa cập nhật'}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontSize: 13, color: '#009688' }}>{emp.position || 'Chưa cập nhật'}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{emp.department || 'Chưa cập nhật'}</div>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: 'var(--text-secondary, #475569)' }}>
                      <div>CCCD: {emp.identityNumber || 'Chưa cập nhật'}</div>
                      <div style={{ color: 'var(--text-muted, #64748B)' }}>SĐT: {emp.phone || 'Chưa cập nhật'}</div>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 12, color: '#0F766E' }}>
                      {emp.bankAccount ? `${emp.bankName ? `${emp.bankName} - ` : ''}${emp.bankAccount}` : 'Chưa cập nhật'}
                    </td>
                    <td style={{ padding: '12px 20px', textAlign: 'right' }}>
                      <Button
                        type="primary"
                        onClick={() => void handleSelectEmployee(emp)}
                        style={{ backgroundColor: '#009688', borderColor: '#009688', borderRadius: 6 }}
                      >
                        Chọn nhân sự này
                      </Button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* DIALOG 3: XEM TRƯỚC VĂN BẢN MẪU */}
      {/* ========================================================================= */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <FilePdfOutlined style={{ color: '#EF4444', fontSize: 20 }} />
            <span style={{ fontSize: 15 }}>
              Xem trước văn bản mẫu: {activePreviewTemplateData?.name || activePreviewTemplate}
            </span>
          </div>
        }
        open={templateViewerOpen}
        onCancel={() => setTemplateViewerOpen(false)}
        width={900}
        bodyStyle={{ maxHeight: 'calc(100vh - 200px)', overflowY: 'auto', background: 'var(--bg-surface, #FFFFFF)', padding: 24 }}
        footer={[
          <Button key="close" type="primary" onClick={() => setTemplateViewerOpen(false)} style={{ backgroundColor: '#009688', borderColor: '#009688', borderRadius: 6 }}>
            Đóng xem trước
          </Button>,
        ]}
      >
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: '32px 40px', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, boxShadow: '0 2px 8px rgba(0,0,0,0.06)', fontFamily: 'Times New Roman, serif', color: 'var(--text-primary, #0F172A)', lineHeight: 1.7, whiteSpace: 'pre-line' }}>
          {activePreviewTemplateData ? renderTemplateContent(activePreviewTemplateData.content, form.getFieldsValue()) : 'Nội dung văn bản hợp đồng'}
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* DRAWER XEM CHI TIẾT */}
      {/* ========================================================================= */}
      <Drawer
        title={`Chi tiết Hợp đồng: ${selectedContract?.code || ''}`}
        placement="right"
        width={540}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        extra={
          selectedContract && (
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              onClick={() => handleDownloadContract(selectedContract)}
              style={{ backgroundColor: '#009688', borderColor: '#009688', borderRadius: 6 }}
            >
              Tải Word
            </Button>
          )
        }
      >
        {selectedContract && (() => {
          const snapshot = isContractSigned(selectedContract) ? readSignedSnapshot(selectedContract) : null;
          const displayContract = snapshot ? { ...selectedContract, ...snapshot } : selectedContract;
          return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Button icon={<DownloadOutlined />} onClick={() => handleExportContractText(selectedContract)}>Xuất nội dung TXT theo mẫu</Button>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 14, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{displayContract.name}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                <Tag color="cyan">{displayContract.type}</Tag>
                {getStatusTag(selectedContract.status)}
                {snapshot && <Tag color="blue">Bản chụp bất biến lúc ký</Tag>}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>CHỦ THỂ KÝ KẾT</div>
                <div style={{ color: 'var(--text-primary, #0F172A)' }}>{displayContract.partyBName || displayContract.employeeName || 'Chưa cập nhật'}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>MÃ ĐỊNH DANH</div>
                <div style={{ color: '#009688' }}>{displayContract.employeeCode || 'Chưa cập nhật'}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>PHÒNG BAN</div>
                <div style={{ color: 'var(--text-secondary, #475569)' }}>{displayContract.department || 'Chưa cập nhật'}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>VỊ TRÍ CÔNG TÁC</div>
                <div style={{ color: '#009688' }}>{displayContract.position || 'Chưa cập nhật'}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>MỨC LƯƠNG CƠ BẢN</div>
                <div style={{ color: '#059669', fontSize: 14 }}>
                  {(Number(displayContract.salary) || 0).toLocaleString('vi-VN')} ₫
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>CỔ PHẦN THƯỞNG</div>
                <div style={{ color: '#D97706' }}>
                  {displayContract.stockSharesPercent || 'Không có'}
                </div>
              </div>
            </div>

            <div style={{ background: '#F0FDF4', padding: 12, borderRadius: 6, border: '1px solid #BBF7D0' }}>
              <div style={{ color: '#15803D', fontSize: 14, marginBottom: 6 }}>
                Thông tin ghi nhận ký
              </div>
              <div style={{ fontSize: 12, color: '#166534', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>Đối tác: {selectedContract.employeeSignStatus === 'Đã ký' ? `Đã ký (${selectedContract.employeeCertName || 'Ghi nhận nội bộ'})` : 'Chưa ký'}</div>
                <div>Doanh nghiệp: {selectedContract.companySignStatus === 'Đã ký' ? `Đã ký (${selectedContract.companyCertName || 'Ghi nhận nội bộ'})` : 'Chưa ký'}</div>
              </div>
            </div>
          </div>
          );
        })()}
      </Drawer>

      {/* ========================================================================= */}
      {/* DIALOG 4: THÊM MỚI TÀI KHOẢN NGÂN HÀNG */}
      {/* ========================================================================= */}
      <Modal
        open={isAddBankModalOpen}
        onCancel={() => setIsAddBankModalOpen(false)}
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <BankOutlined style={{ color: '#009688' }} />
            <span>Thêm mới tài khoản ngân hàng</span>
          </div>
        }
        width={560}
        footer={[
          <Button key="cancel" onClick={() => setIsAddBankModalOpen(false)}>
            Hủy
          </Button>,
          <Button
            key="save"
            type="primary"
            onClick={handleSaveBank}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm tài khoản
          </Button>,
        ]}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
              Ngân hàng <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <Select
              showSearch
              value={bankForm.bankName}
              onChange={(val) => setBankForm((prev) => ({ ...prev, bankName: val }))}
              options={BANK_OPTIONS}
              style={{ width: '100%' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Số tài khoản <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Input
                placeholder="Nhập số tài khoản"
                value={bankForm.accountNumber}
                onChange={(e) => setBankForm((prev) => ({ ...prev, accountNumber: e.target.value }))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
                Tên chủ tài khoản <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <Input
                placeholder="VD: NGUYEN VAN A"
                value={bankForm.accountHolder}
                onChange={(e) => setBankForm((prev) => ({ ...prev, accountHolder: e.target.value.toUpperCase() }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>Chi nhánh ngân hàng</label>
              <Input
                placeholder="VD: Chi nhánh Tân Định - TP.HCM"
                value={bankForm.branch}
                onChange={(e) => setBankForm((prev) => ({ ...prev, branch: e.target.value }))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>Trạng thái</label>
              <Select
                value={bankForm.status || 'Đã duyệt'}
                onChange={(val) => setBankForm((prev) => ({ ...prev, status: val }))}
                options={[
                  { value: 'Đã duyệt', label: 'Đã duyệt' },
                  { value: 'Chờ duyệt', label: 'Chờ duyệt' },
                  { value: 'Từ chối', label: 'Từ chối' },
                ]}
                style={{ width: '100%' }}
              />
            </div>
          </div>

          <div>
            <Checkbox
              checked={bankForm.isPrimary}
              onChange={(e) =>
                setBankForm((prev) => ({
                  ...prev,
                  isPrimary: e.target.checked,
                }))
              }
            >
              <span style={{ color: 'var(--text-primary, #0F172A)' }}>Đặt làm tài khoản nhận lương chính</span>
            </Checkbox>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>Ghi chú</label>
            <Input
              placeholder="Ghi chú thêm nếu có"
              value={bankForm.note || ''}
              onChange={(e) => setBankForm((prev) => ({ ...prev, note: e.target.value }))}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ContractsModule;
