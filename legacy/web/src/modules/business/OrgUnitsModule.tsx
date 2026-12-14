import React, { useEffect, useMemo, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  EditOutlined,
  DeleteOutlined,
  ApartmentOutlined,
  TeamOutlined,
  DollarOutlined,
  EnvironmentOutlined,
  EyeOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Progress, Drawer } from '../../custom-ui';
import { exportRecordToPdf, exportRowsToXlsx } from '../../utils/fileExporter';
import { collectionsApi, employeesApi, type EnterpriseEmployee } from '../../api/endpoints';
import { dataService } from '../../services/dataService';


export interface EnterpriseOrgUnit {
  key: string;
  id?: string;
  departmentId?: string;
  code: string;
  name: string;
  parentUnitId?: string;
  parentUnit: string;
  managerId?: string;
  managerIds?: string[];
  manager: string;
  managerTitle: string;
  managerEmail: string;
  managerPhone: string;
  headcountLimit: number;
  actualHeadcount: number;
  location: string;
  establishedDate: string;
  annualBudget: number;
  budgetSpent: number;
  status: 'Đang hoạt động' | 'Tái cấu trúc' | 'Tạm ngưng';
}

type OrgUnitRecord = Partial<EnterpriseOrgUnit> & { key?: string; id?: string };

const normalizeText = (value?: string) => String(value || '').trim().toLowerCase();

const generateUnitCode = () => `DV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

const codeFromName = (name: string) => {
  const compact = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((part) => part.slice(0, 3))
    .join('');
  return compact.slice(0, 12) || generateUnitCode();
};

const inferLocation = (name: string) => {
  const normalized = normalizeText(name);
  if (normalized.includes('hồ chí minh') || normalized.includes('ho chi minh') || normalized.includes('hcm')) return 'TP. Hồ Chí Minh';
  if (normalized.includes('hà nội') || normalized.includes('ha noi') || normalized.includes('hn')) return 'Hà Nội';
  return 'Chưa cập nhật';
};

const getEmployeePositions = (employee: EnterpriseEmployee): string[] => {
  if (Array.isArray(employee?.position)) return employee.position.filter(Boolean);
  if (typeof employee?.position === 'string') return employee.position.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

const getEmployeeDepartments = (employee: EnterpriseEmployee): string[] => {
  if (Array.isArray(employee?.department)) return employee.department.filter(Boolean);
  if (typeof employee?.department === 'string') return employee.department.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

const getEmployeeDepartmentIds = (employee: any): string[] => {
  const raw = employee?.departmentIds ?? employee?.details?.departmentIds;
  if (Array.isArray(raw)) return raw.map((item) => String(item || '').trim()).filter(Boolean);
  if (typeof employee?.departmentId === 'string' && employee.departmentId.trim()) return [employee.departmentId.trim()];
  if (typeof employee?.details?.departmentId === 'string' && employee.details.departmentId.trim()) return [employee.details.departmentId.trim()];
  return [];
};

const resolveLegacyManagerEmployee = (rawManager: string, employees: EnterpriseEmployee[]): EnterpriseEmployee | undefined => {
  const trimmed = String(rawManager || '').trim();
  if (!trimmed || trimmed === 'Chưa phân công') return undefined;
  const byId = employees.find((e) => e.id === trimmed || e.userId === trimmed);
  if (byId) return byId;
  const codeMatch = trimmed.match(/\(([^)]+)\)/);
  const extractedCode = codeMatch ? codeMatch[1].trim().toLowerCase() : '';
  if (extractedCode) {
    const byExtracted = employees.find((e) => String(e.employeeCode || e.code || '').trim().toLowerCase() === extractedCode);
    if (byExtracted) return byExtracted;
  }
  const lowered = trimmed.toLowerCase();
  const byCode = employees.find((e) => String(e.employeeCode || e.code || '').trim().toLowerCase() === lowered);
  if (byCode) return byCode;
  const cleanName = trimmed.replace(/\s*\([^)]*\)/, '').trim().toLowerCase();
  return employees.find((e) => String(e.name || e.fullName || '').trim().toLowerCase() === cleanName);
};

const resolveUnitManagerIds = (stored: OrgUnitRecord, employees: EnterpriseEmployee[]): string[] => {
  const canonicalIds = Array.isArray(stored.managerIds)
    ? stored.managerIds.map((id) => String(id || '').trim()).filter(Boolean)
    : [];
  if (canonicalIds.length > 0) return Array.from(new Set(canonicalIds));
  if (stored.managerId && String(stored.managerId).trim()) return [String(stored.managerId).trim()];
  const legacyText = String(stored.manager || '').trim();
  if (!legacyText || legacyText === 'Chưa phân công') return [];
  const parts = legacyText.split(',').map((p) => p.trim()).filter(Boolean);
  const matched = parts
    .map((part) => resolveLegacyManagerEmployee(part, employees)?.id)
    .filter((id): id is string => Boolean(id));
  return Array.from(new Set(matched));
};

const employeeBelongsToUnit = (emp: EnterpriseEmployee, unit: Pick<EnterpriseOrgUnit, 'key' | 'departmentId' | 'name'>): boolean => {
  const deptIds = getEmployeeDepartmentIds(emp);
  const targetId = String(unit.departmentId || unit.key || '').trim();
  if (targetId && deptIds.length > 0) {
    if (deptIds.includes(targetId)) return true;
  }
  const depts = getEmployeeDepartments(emp);
  return depts.some((d) => normalizeText(d) === normalizeText(unit.name));
};

const safePercent = (value: number, total: number) => (total > 0 ? Math.round((value / total) * 100) : 0);

const isSuperAdmin = (item: any) =>
  item?.role === 'ADMIN' ||
  item?.role === 'Super Admin' ||
  item?.code === 'ADMIN-001' ||
  item?.employeeCode === 'ADMIN-001';

export const OrgUnitsModule: React.FC = () => {
  const [data, setData] = useState<EnterpriseOrgUnit[]>([]);
  const [employeesList, setEmployeesList] = useState<EnterpriseEmployee[]>([]);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<EnterpriseOrgUnit | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedUnit, setSelectedUnit] = useState<EnterpriseOrgUnit | null>(null);
  const [form] = Form.useForm();

  const loadData = async () => {
    setLoading(true);
    try {
      let employeeRows: EnterpriseEmployee[] = [];
      try {
        const employeeRes = await employeesApi.getAll();
        employeeRows = employeeRes.data?.data || [];
      } catch {
        employeeRows = (dataService.getEmployees() as any) || [];
      }

      const validEmployees = employeeRows.filter((item: any) => !isSuperAdmin(item));
      setEmployeesList(validEmployees);

      let storedUnits: any[] = [];
      try {
        const unitRes = await collectionsApi.get<OrgUnitRecord>('business_org_units', { limit: 500 });
        storedUnits = Array.isArray(unitRes.data?.data) ? unitRes.data.data : [];
      } catch {
        const cached = dataService.getGenericData('business_org_units');
        storedUnits = Array.isArray(cached) ? cached : [];
      }

      // Deduplicate stored units strictly by canonical key or normalized name (never fabricate default units when DB is empty)
      const seenNames = new Set<string>();
      const deduplicatedUnits: any[] = [];
      for (const u of storedUnits) {
        const n = normalizeText(u?.name);
        if (!n || seenNames.has(n)) continue;
        seenNames.add(n);
        deduplicatedUnits.push(u);
      }

      const unitByKey = new Map<string, any>();
      const unitByName = new Map<string, any>();
      deduplicatedUnits.forEach((u) => {
        const k = String(u?.key || u?.id || '').trim();
        if (k) unitByKey.set(k, u);
        const n = normalizeText(u?.name);
        if (n) unitByName.set(n, u);
      });

      const merged = deduplicatedUnits.map((stored) => {
        const name = String(stored.name || '').trim();
        const unitKey = String(stored?.key || stored?.id || stored?.departmentId || stored?.code || name);
        const departmentId = String(stored?.departmentId || unitKey);

        const members = validEmployees.filter((emp) => employeeBelongsToUnit(emp, { key: unitKey, departmentId, name }));

        const managerIds = resolveUnitManagerIds(stored, validEmployees);
        const resolvedManagers = managerIds
          .map((mgrId) => validEmployees.find((e) => e.id === mgrId || e.userId === mgrId))
          .filter((e): e is EnterpriseEmployee => Boolean(e));

        const primaryManager = resolvedManagers[0];
        const legacyManagerText = String(stored.manager || '').replace(/\s*\([^)]*\)/g, '').trim();
        const managerDisplay = resolvedManagers.length > 0
          ? resolvedManagers.map((e) => e.name || e.fullName).join(', ')
          : (legacyManagerText && legacyManagerText !== 'Chưa phân công' ? legacyManagerText : 'Chưa phân công');

        const managerTitle = (stored.managerTitle && stored.managerTitle !== 'Chưa cập nhật')
          ? stored.managerTitle
          : (primaryManager ? (getEmployeePositions(primaryManager).join(', ') || 'Trưởng đơn vị') : 'Chưa cập nhật');
        const managerEmail = (stored.managerEmail && stored.managerEmail !== 'Chưa cập nhật')
          ? stored.managerEmail
          : (primaryManager?.email || 'Chưa cập nhật');
        const managerPhone = (stored.managerPhone && stored.managerPhone !== 'Chưa cập nhật')
          ? stored.managerPhone
          : (primaryManager?.phone || 'Chưa cập nhật');

        const storedParentId = String(stored?.parentUnitId || '').trim();
        const parentObj = (storedParentId && unitByKey.get(storedParentId)) ||
          (stored?.parentUnit ? unitByName.get(normalizeText(stored.parentUnit)) : undefined);
        const parentUnitId = parentObj ? String(parentObj.key || parentObj.id || '') : storedParentId;
        const parentUnitName = parentObj ? String(parentObj.name || '') : String(stored?.parentUnit || '');

        const headcountLimit = Math.max(Number(stored?.headcountLimit || 0), members.length);
        return {
          key: unitKey,
          id: unitKey,
          departmentId,
          code: String(stored?.code || codeFromName(name)),
          name,
          parentUnitId: parentUnitId || undefined,
          parentUnit: parentUnitName,
          managerId: managerIds[0] || undefined,
          managerIds,
          manager: managerDisplay,
          managerTitle,
          managerEmail,
          managerPhone,
          headcountLimit,
          actualHeadcount: members.length,
          location: String(stored?.location || inferLocation(name)),
          establishedDate: String(stored?.establishedDate || members.map((item) => item.joinDate).filter(Boolean).sort()[0] || ''),
          annualBudget: Number(stored?.annualBudget || 0),
          budgetSpent: Number(stored?.budgetSpent || 0),
          status: (stored?.status as EnterpriseOrgUnit['status']) || 'Đang hoạt động',
        } satisfies EnterpriseOrgUnit;
      });

      setData(merged.sort((left, right) => left.name.localeCompare(right.name, 'vi')));
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải danh sách đơn vị tổ chức.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const unsub = dataService.subscribe(() => {
      void loadData();
    });
    return unsub;
  }, []);

  // 1. Dynamic Dropdown Options for Parent Org Unit (lưu canonical parentUnitId)
  const parentUnitOptions = useMemo(() => {
    return data
      .filter((d) => d.key && d.key !== editingUnit?.key && normalizeText(d.name) !== normalizeText(editingUnit?.name))
      .sort((left, right) => left.name.localeCompare(right.name, 'vi'))
      .map((unit) => ({ label: `${unit.name} (${unit.code})`, value: unit.key }));
  }, [data, editingUnit?.key, editingUnit?.name]);

  // 2. Dynamic Dropdown Options for Unit Head (lưu canonical employeeId)
  const employeeOptions = useMemo(() => {
    return employeesList
      .filter((emp) => Boolean(emp.id))
      .map((emp) => ({
        label: `${emp.name || emp.fullName} (${emp.employeeCode || emp.code})`,
        value: emp.id,
      }));
  }, [employeesList]);

  const filteredData = useMemo(() => {
    const keyword = normalizeText(searchText);
    return data.filter((item) => {
      const matchKeyword =
        !keyword ||
        normalizeText(item.name).includes(keyword) ||
        normalizeText(item.code).includes(keyword) ||
        normalizeText(item.manager).includes(keyword) ||
        normalizeText(item.parentUnit).includes(keyword);
      const matchStatus = statusFilter === 'all' || item.status === statusFilter;
      return matchKeyword && matchStatus;
    });
  }, [data, searchText, statusFilter]);

  const totalUnits = data.length;
  const totalActualHeadcount = data.reduce((acc, curr) => acc + curr.actualHeadcount, 0);
  const totalHeadcountLimit = data.reduce((acc, curr) => acc + curr.headcountLimit, 0);
  const totalBudget = data.reduce((acc, curr) => acc + curr.annualBudget, 0);
  const activeLocations = Array.from(new Set(data.map((item) => item.location).filter((loc) => loc && loc !== 'Chưa cập nhật'))).length;

  const handleCreateOrUpdate = async (values: any) => {
    try {
      const unitName = String(values.name || '').trim();
      if (!unitName) {
        message.error('Vui lòng nhập tên đơn vị.');
        return;
      }
      const unitKey = editingUnit?.key || `ou-${crypto.randomUUID()}`;
      const duplicate = data.find(
        (item) => item.key !== unitKey && normalizeText(item.name) === normalizeText(unitName)
      );
      if (duplicate) {
        message.error(`Đơn vị "${unitName}" đã tồn tại trong danh mục.`);
        return;
      }

      const selectedManagerIds: string[] = Array.isArray(values.managerIds)
        ? Array.from(new Set(values.managerIds.map((v: unknown) => String(v || '').trim()).filter(Boolean)))
        : (values.managerIds ? [String(values.managerIds).trim()] : []);

      const selectedManagers = selectedManagerIds
        .map((mgrId) => employeesList.find((e) => e.id === mgrId || e.userId === mgrId))
        .filter((e): e is EnterpriseEmployee => Boolean(e));

      const primaryManager = selectedManagers[0];
      const managerPos = primaryManager
        ? getEmployeePositions(primaryManager).join(', ')
        : (editingUnit?.managerTitle && editingUnit.managerTitle !== 'Chưa cập nhật' ? editingUnit.managerTitle : '');
      const managerEmail = values.managerEmail
        ? String(values.managerEmail).trim()
        : (primaryManager?.email || 'Chưa cập nhật');
      const managerPhone = values.managerPhone
        ? String(values.managerPhone).trim()
        : (primaryManager?.phone || 'Chưa cập nhật');
      const managerName = selectedManagers.length > 0
        ? selectedManagers.map((e) => e.name || e.fullName).join(', ')
        : 'Chưa phân công';

      const selectedParentId = String(values.parentUnitId || '').trim();
      const parentObj = selectedParentId ? data.find((item) => item.key === selectedParentId) : undefined;
      const parentUnitName = parentObj ? parentObj.name : '';

      const actualCount = employeesList.filter((e) =>
        employeeBelongsToUnit(e, { key: unitKey, departmentId: unitKey, name: unitName })
      ).length;

      const normalized: EnterpriseOrgUnit = {
        key: unitKey,
        id: unitKey,
        departmentId: unitKey,
        code: String(values.code || codeFromName(unitName)).trim(),
        name: unitName,
        parentUnitId: selectedParentId || undefined,
        parentUnit: parentUnitName,
        managerId: selectedManagerIds[0] || undefined,
        managerIds: selectedManagerIds,
        manager: managerName,
        managerTitle: managerPos || 'Chưa cập nhật',
        managerEmail,
        managerPhone,
        headcountLimit: Math.max(Number(values.headcountLimit) || 0, actualCount),
        actualHeadcount: actualCount,
        location: String(values.location || inferLocation(unitName)),
        establishedDate: String(values.establishedDate || editingUnit?.establishedDate || ''),
        annualBudget: Number(values.annualBudget) || 0,
        budgetSpent: Number(values.budgetSpent) || editingUnit?.budgetSpent || 0,
        status: (values.status || 'Đang hoạt động') as EnterpriseOrgUnit['status'],
      };

      const recordPayload = {
        key: normalized.key,
        departmentId: normalized.departmentId,
        code: normalized.code,
        name: normalized.name,
        parentUnitId: normalized.parentUnitId || '',
        parentUnit: normalized.parentUnit,
        managerId: normalized.managerId || '',
        managerIds: normalized.managerIds || [],
        manager: normalized.manager,
        managerTitle: normalized.managerTitle,
        managerEmail: normalized.managerEmail,
        managerPhone: normalized.managerPhone,
        headcountLimit: normalized.headcountLimit,
        location: normalized.location,
        establishedDate: normalized.establishedDate,
        annualBudget: normalized.annualBudget,
        budgetSpent: normalized.budgetSpent,
        status: normalized.status,
      };

      if (editingUnit) {
        await collectionsApi.update('business_org_units', unitKey, recordPayload);
      } else {
        await collectionsApi.create('business_org_units', recordPayload, unitKey);
      }

      // Gán canonical departmentIds (kèm tên phòng ban tương thích ngược) cho trưởng đơn vị được phân công
      for (const emp of selectedManagers) {
        const empDeptIds = getEmployeeDepartmentIds(emp);
        const empDepts = getEmployeeDepartments(emp);
        const hasId = empDeptIds.includes(unitKey);
        const hasName = empDepts.some((d) => normalizeText(d) === normalizeText(unitName));
        if (!hasId || !hasName) {
          const nextDeptIds = hasId ? empDeptIds : [...empDeptIds, unitKey];
          const nextDepts = hasName ? empDepts : [...empDepts, unitName];
          const nextDeptStr = nextDepts.join(', ');
          const empId = emp.id;
          if (empId) {
            try {
              const existingDetails = (emp as any).details && typeof (emp as any).details === 'object' ? (emp as any).details : {};
              await employeesApi.update(empId, {
                department: nextDeptStr,
                details: { ...existingDetails, departmentIds: nextDeptIds, workUnit: nextDeptStr },
              } as any);
            } catch {}
          }
        }
      }

      await dataService.refreshGenericData('business_org_units').catch(() => []);
      await loadData();
      message.success(editingUnit ? `Đã cập nhật đơn vị: ${normalized.name}` : `Đã thêm đơn vị: ${normalized.name}`);
      setModalOpen(false);
      setEditingUnit(null);
      form.resetFields();
    } catch (error: any) {
      console.error('Save org unit error:', error);
      message.error(error?.response?.data?.message || 'Không thể lưu đơn vị tổ chức.');
    }
  };

  const handleDelete = (unit: EnterpriseOrgUnit) => {
    Modal.confirm({
      title: 'Xác nhận xóa đơn vị tổ chức?',
      content: `Bạn có chắc chắn muốn xóa đơn vị "${unit.name}" không? Toàn bộ nhân sự thuộc đơn vị này sẽ được giải phóng về trạng thái chưa phân bổ phòng ban.`,
      okText: 'Xóa đơn vị',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await collectionsApi.remove('business_org_units', unit.key);
          const affectedEmployees = employeesList.filter((e) => employeeBelongsToUnit(e, unit));
          if (affectedEmployees.length > 0) {
            await Promise.allSettled(
              affectedEmployees.map((emp) => {
                const updatedDeptIds = getEmployeeDepartmentIds(emp).filter((id) => id !== unit.key && id !== unit.departmentId);
                const updatedDepts = getEmployeeDepartments(emp).filter((d) => normalizeText(d) !== normalizeText(unit.name));
                const existingDetails = (emp as any).details && typeof (emp as any).details === 'object' ? (emp as any).details : {};
                return employeesApi.update(emp.id, {
                  department: updatedDepts.join(', '),
                  details: { ...existingDetails, departmentIds: updatedDeptIds, workUnit: updatedDepts.join(', ') },
                } as any);
              })
            );
          }
          await dataService.refreshGenericData('business_org_units').catch(() => []);
          await loadData();
          message.success(`Đã xóa đơn vị ${unit.name}`);
        } catch (error: any) {
          console.error('handleDelete error:', error);
          message.error(error?.response?.data?.message || 'Không thể xóa đơn vị.');
        }
      },
    });
  };

  const columns = [
    {
      title: 'Mã và tên đơn vị',
      key: 'name',
      width: 220,
      render: (_: any, record: EnterpriseOrgUnit) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
            <ApartmentOutlined style={{ color: '#009688', fontSize: 16 }} />
            {record.name}
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
            Mã: <code>{record.code}</code> · Trực thuộc: <code>{record.parentUnit || 'Cấp cao nhất'}</code>
          </div>
        </div>
      ),
    },
    {
      title: 'Trưởng đơn vị',
      key: 'manager',
      width: 200,
      render: (_: any, record: EnterpriseOrgUnit) => {
        const managerIds = resolveUnitManagerIds(record, employeesList);
        const resolved = managerIds
          .map((mgrId) => employeesList.find((e) => e.id === mgrId || e.userId === mgrId))
          .filter((e): e is EnterpriseEmployee => Boolean(e));
        const primaryEmp = resolved[0];
        const managerName = resolved.length > 0
          ? resolved.map((e) => e.name || e.fullName).join(', ')
          : (record.manager || 'Chưa phân công');
        const managerPos = primaryEmp ? getEmployeePositions(primaryEmp).join(', ') : record.managerTitle;
        const managerPhone = record.managerPhone;

        return (
          <div>
            <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
              <UserOutlined style={{ color: managerName !== 'Chưa phân công' ? '#009688' : '#94A3B8' }} />
              {managerName}
            </div>
            {managerPos && managerPos !== 'Chưa cập nhật' && (
              <div style={{ fontSize: 12, color: '#009688', marginTop: 1 }}>{managerPos}</div>
            )}
            {managerPhone && managerPhone !== 'Chưa cập nhật' && (
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>{managerPhone}</div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Định biên nhân sự',
      key: 'headcount',
      width: 170,
      render: (_: any, record: EnterpriseOrgUnit) => {
        const fillRate = safePercent(record.actualHeadcount, record.headcountLimit);
        return (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 2 }}>
              <span>
                {record.actualHeadcount} / {record.headcountLimit} người
              </span>
              <span style={{ color: '#009688' }}>{fillRate}%</span>
            </div>
            <Progress percent={fillRate} strokeColor={fillRate > 80 ? '#16A34A' : '#009688'} showInfo={false} />
          </div>
        );
      },
    },
    {
      title: 'Ngân sách năm',
      dataIndex: 'annualBudget',
      key: 'annualBudget',
      width: 160,
      render: (budget: number) => (
        <span style={{ color: '#16A34A', fontSize: 14 }}>
          {budget > 0 ? `${(budget / 1_000_000_000).toFixed(2)} tỷ ₫` : 'Chưa cập nhật'}
        </span>
      ),
    },
    {
      title: 'Địa điểm làm việc',
      dataIndex: 'location',
      key: 'location',
      width: 220,
      render: (location: string) => (
        <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>
          <EnvironmentOutlined style={{ color: '#E11D48', marginRight: 4 }} />
          {location || 'Chưa cập nhật'}
        </span>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status: string) => <Tag color={status === 'Đang hoạt động' ? 'success' : 'warning'}>{status}</Tag>,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 170,
      render: (_: any, record: EnterpriseOrgUnit) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button icon={<EyeOutlined />} onClick={() => { setSelectedUnit(record); setDrawerOpen(true); }}>
            Xem
          </Button>
          <Button
            icon={<EditOutlined />}
            onClick={() => {
              setEditingUnit(record);
              const managerIds = resolveUnitManagerIds(record, employeesList);
              form.setFieldsValue({
                ...record,
                parentUnitId: record.parentUnitId || undefined,
                managerIds,
                managerPhone: record.managerPhone === 'Chưa cập nhật' ? '' : record.managerPhone,
                managerEmail: record.managerEmail === 'Chưa cập nhật' ? '' : record.managerEmail,
              });
              setModalOpen(true);
            }}
          />
          <Button danger icon={<DeleteOutlined />} onClick={() => handleDelete(record)} />
        </div>
      ),
    },
  ];

  const selectedUnitMembers = useMemo(() => {
    if (!selectedUnit) return [];
    return employeesList.filter((e) => employeeBelongsToUnit(e, selectedUnit));
  }, [selectedUnit, employeesList]);

  return (
    <div className="k-page-container">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng số phòng ban và đơn vị</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>{totalUnits} đơn vị</div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>Tổng hợp theo danh mục đơn vị tổ chức đã lưu</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Định biên và nhân sự hiện hữu</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>
            {totalActualHeadcount} / {totalHeadcountLimit} nhân sự
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
            Tỷ lệ lấp đầy định biên: {safePercent(totalActualHeadcount, totalHeadcountLimit)}%
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng ngân sách vận hành</div>
          <div style={{ fontSize: 24, color: '#16A34A', marginTop: 4 }}>
            {totalBudget > 0 ? `${(totalBudget / 1_000_000_000).toFixed(1)} Tỷ VNĐ` : 'Chưa cập nhật'}
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', marginTop: 2 }}>Đồng bộ từ cấu hình đơn vị đã lưu</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Địa điểm hoạt động</div>
          <div style={{ fontSize: 24, color: '#7C3AED', marginTop: 4 }}>{activeLocations}</div>
          <div style={{ fontSize: 12, color: '#7C3AED', marginTop: 2 }}>Đếm từ các đơn vị đã khai báo địa điểm rõ ràng</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả đơn vị' },
            { key: 'Đang hoạt động', label: 'Đang hoạt động' },
            { key: 'Tái cấu trúc', label: 'Tái cấu trúc' },
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                backgroundColor: statusFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: statusFilter === tab.key ? '#009688' : '#CBD5E1',
                color: statusFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo tên phòng ban, mã đơn vị, trưởng đơn vị..."
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            style={{ width: 280, maxWidth: '100%' }}
            allowClear
          />

          <Button icon={<DownloadOutlined />} onClick={() => { if (!filteredData.length) { message.warning('Không có đơn vị để xuất.'); return; } const count = exportRowsToXlsx('Danh_sach_don_vi', [{ title: 'Mã đơn vị', dataIndex: 'code' }, { title: 'Tên đơn vị', dataIndex: 'name' }, { title: 'Đơn vị cấp trên', dataIndex: 'parentUnit' }, { title: 'Trưởng đơn vị', dataIndex: 'manager' }, { title: 'Chức danh', dataIndex: 'managerTitle' }, { title: 'Email', dataIndex: 'managerEmail' }, { title: 'Điện thoại', dataIndex: 'managerPhone' }, { title: 'Định biên', dataIndex: 'headcountLimit' }, { title: 'Nhân sự thực tế', dataIndex: 'actualHeadcount' }, { title: 'Địa điểm', dataIndex: 'location' }, { title: 'Ngày thành lập', dataIndex: 'establishedDate' }, { title: 'Ngân sách năm', dataIndex: 'annualBudget' }, { title: 'Đã chi', dataIndex: 'budgetSpent' }, { title: 'Trạng thái', dataIndex: 'status' }], filteredData); message.success(`Đã xuất ${count} đơn vị ra tệp Excel.`); }} disabled={!data.length}>
            Xuất Excel
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingUnit(null);
              form.resetFields();
              form.setFieldsValue({
                code: generateUnitCode(),
                managerIds: [],
                status: 'Đang hoạt động',
              });
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm đơn vị mới
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} rowKey="key" loading={loading} pagination={{ pageSize: 8 }} />
      </div>

      <Modal title={editingUnit ? 'Chỉnh sửa thông tin đơn vị tổ chức' : 'Thêm mới đơn vị phòng ban'} open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={680}>
        <Form form={form} layout="vertical" onFinish={handleCreateOrUpdate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="code" label="Mã đơn vị" rules={[{ required: true, message: 'Nhập mã đơn vị' }]}><Input placeholder="VD: DV-TECH" /></Form.Item>
            <Form.Item name="parentUnitId" label="Đơn vị cấp trên">
              <Select
                showSearch
                allowClear
                placeholder="Chọn đơn vị cấp trên"
                options={parentUnitOptions}
                filterOption={(input, option) =>
                  (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>
          </div>

          <Form.Item name="name" label="Tên đơn vị hoặc phòng ban" rules={[{ required: true, message: 'Nhập tên phòng ban' }]}><Input placeholder="VD: Phòng Phát triển Phần mềm" /></Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="managerIds" label="Trưởng đơn vị">
              <Select
                mode="multiple"
                showSearch
                allowClear
                placeholder="Chọn nhân sự trưởng đơn vị"
                options={employeeOptions}
                filterOption={(input, option) =>
                  (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>
            <Form.Item name="managerPhone" label="Số điện thoại"><Input placeholder="090x xxx xxx" /></Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item name="managerEmail" label="Email"><Input placeholder="email@company.com" /></Form.Item>
            <Form.Item name="location" label="Địa điểm làm việc"><Input placeholder="Hà Nội, TP. Hồ Chí Minh..." /></Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
            <Form.Item name="headcountLimit" label="Định biên nhân sự"><Input type="number" min={0} /></Form.Item>
            <Form.Item name="annualBudget" label="Ngân sách năm"><Input type="number" min={0} step={1000000} placeholder="VNĐ" /></Form.Item>
            <Form.Item name="status" label="Trạng thái">
              <Select options={[{ label: 'Đang hoạt động', value: 'Đang hoạt động' }, { label: 'Tái cấu trúc', value: 'Tái cấu trúc' }, { label: 'Tạm ngưng', value: 'Tạm ngưng' }]} />
            </Form.Item>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              {editingUnit ? 'Lưu thay đổi' : 'Thêm mới đơn vị'}
            </Button>
          </div>
        </Form>
      </Modal>

      <Drawer title="Hồ sơ đơn vị phòng ban và chỉ số vận hành" open={drawerOpen} onClose={() => setDrawerOpen(false)} width={620}>
        {selectedUnit && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 13, color: '#009688' }}>Mã đơn vị: {selectedUnit.code}</div>
                  <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{selectedUnit.name}</div>
                </div>
                <Tag color={selectedUnit.status === 'Đang hoạt động' ? 'success' : 'warning'}>{selectedUnit.status}</Tag>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 6 }}>
                Trực thuộc: {selectedUnit.parentUnit || 'Cấp cao nhất'} · Ngày thành lập: {selectedUnit.establishedDate || 'Chưa cập nhật'}
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <UserOutlined style={{ color: '#009688' }} /> Trưởng đơn vị
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, fontSize: 13 }}>
                <div>
                  <span style={{ color: 'var(--text-muted, #64748B)' }}>Họ và tên:</span>
                  <div style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedUnit.manager || 'Chưa phân công'}</div>
                  {selectedUnit.managerTitle && selectedUnit.managerTitle !== 'Chưa cập nhật' && (
                    <div style={{ fontSize: 12, color: '#009688' }}>{selectedUnit.managerTitle}</div>
                  )}
                </div>
                <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Số điện thoại:</span><div style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedUnit.managerPhone || '-'}</div></div>
                <div><span style={{ color: 'var(--text-muted, #64748B)' }}>Email:</span><div style={{ color: 'var(--text-primary, #0F172A)' }}>{selectedUnit.managerEmail || '-'}</div></div>
              </div>
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <div style={{ color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <TeamOutlined style={{ color: '#009688' }} /> Định biên và nhân sự hiện có
                </div>
                <span>{selectedUnit.actualHeadcount} / {selectedUnit.headcountLimit} nhân sự</span>
              </div>
              <Progress percent={safePercent(selectedUnit.actualHeadcount, selectedUnit.headcountLimit)} strokeColor="#009688" />
            </div>

            {/* Danh sách nhân sự thuộc đơn vị */}
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <TeamOutlined style={{ color: '#009688' }} /> Danh sách nhân sự thuộc đơn vị
                </div>
                <Tag color="cyan">{selectedUnitMembers.length} nhân sự</Tag>
              </div>
              {selectedUnitMembers.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#94A3B8', fontSize: 13, padding: '12px 0' }}>
                  Chưa có nhân sự nào được phân bổ vào đơn vị này.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
                  {selectedUnitMembers.map((emp) => (
                    <div
                      key={emp.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: 'var(--bg-surface, #FFFFFF)',
                        padding: '8px 12px',
                        borderRadius: 6,
                        border: '1px solid var(--border-color, #E2E8F0)',
                      }}
                    >
                      <div>
                        <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>{emp.name}</div>
                        <div style={{ fontSize: 12, color: '#009688' }}>
                          <code>{emp.employeeCode || emp.code}</code> · {getEmployeePositions(emp).join(', ') || 'Nhân viên'}
                        </div>
                      </div>
                      <Tag color={emp.status === 'Chính thức' ? 'success' : emp.status === 'Thử việc' ? 'warning' : 'default'}>
                        {emp.status}
                      </Tag>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <div style={{ color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <DollarOutlined style={{ color: '#16A34A' }} /> Ngân sách vận hành
                </div>
                <span style={{ color: '#16A34A' }}>
                  {selectedUnit.annualBudget > 0 ? `${(selectedUnit.budgetSpent / 1_000_000_000).toFixed(2)} / ${(selectedUnit.annualBudget / 1_000_000_000).toFixed(2)} tỷ ₫` : 'Chưa cập nhật'}
                </span>
              </div>
              <Progress percent={safePercent(selectedUnit.budgetSpent, selectedUnit.annualBudget)} strokeColor="#16A34A" />
            </div>

            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>Địa điểm làm việc</div>
              <div style={{ fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                <EnvironmentOutlined style={{ color: '#E11D48', marginRight: 6 }} />
                {selectedUnit.location || 'Chưa cập nhật'}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
