import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Button, Select } from '../../custom-ui';
import { EnterpriseEmployee, employeesApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { dataService, isTempClientKey, resolveCanonicalEntityId } from '../../services/dataService';
import { EmployeeQuickCreateDialog } from './EmployeeQuickCreateDialog';

type Option = { label: string; value: string };
export type EmployeeSelectValueKey = 'code' | 'name' | 'id';

type Props = {
  value?: string | string[];
  /** Chọn một người: truyền kèm hồ sơ nhân viên. Chọn nhiều người: truyền mảng giá trị. */
  onChange?: (value: any, employee?: EnterpriseEmployee) => void;
  multiple?: boolean;
  /** Gọi khi chọn hoặc tạo xong một nhân viên. Dùng prop này (không dùng đối số thứ hai của onChange) khi ô nằm trong Form.Item, vì Form.Item chỉ chuyển tiếp giá trị. */
  onSelectEmployee?: (employee?: EnterpriseEmployee) => void;
  /** Gọi khi chọn nhiều nhân viên để truyền kèm danh sách hồ sơ chuẩn đã khớp. */
  onSelectEmployees?: (employees: EnterpriseEmployee[]) => void;
  /** Giới hạn danh sách theo quyền, ví dụ nhân viên chỉ được chọn chính mình. */
  filter?: (employee: EnterpriseEmployee) => boolean;
  /** Gọi sau khi tạo nhân viên mới thành công, để màn hình cha nạp lại danh sách của nó. */
  onCreated?: (employee: EnterpriseEmployee) => void;
  /** Trường lưu vào bản ghi: mã nhân viên, họ tên hoặc id chuẩn. */
  valueKey?: EmployeeSelectValueKey;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  style?: React.CSSProperties;
};

export function pickEmployeeValue(employee: EnterpriseEmployee, key: EmployeeSelectValueKey): string {
  if (key === 'id') return resolveCanonicalEntityId(employee);
  if (key === 'name') return String(employee.name || employee.fullName || '').trim();
  return String(employee.employeeCode || employee.code || '').trim();
}

const isEmployeeResigned = (employee: EnterpriseEmployee): boolean => {
  const hrStatus = String(employee.status || '').trim().toLowerCase();
  if (/nghỉ việc|thôi việc|đã nghỉ|chấm dứt|terminated|resigned/.test(hrStatus)) return true;
  if (hrStatus) return false;
  return employee.isActive === false;
};

export function formatEmployeeLabel(employee: EnterpriseEmployee): string {
  const name = String(employee.name || employee.fullName || '').trim();
  const code = String(employee.employeeCode || employee.code || '').trim();
  const dept = String(employee.department || '').trim();
  const parts = [code, name, dept].filter(Boolean);
  const base = parts.length > 0 ? parts.join(' - ') : resolveCanonicalEntityId(employee);
  return isEmployeeResigned(employee) ? `${base} - Đã nghỉ việc` : base;
}

const stripSearchAccents = (text: unknown): string =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();

let inflightEmployeesFetch: Promise<EnterpriseEmployee[]> | null = null;
let cachedEmployeesSnapshot: EnterpriseEmployee[] | null = null;
let cachedEmployeesAt = 0;

async function fetchEmployeesDeduplicated(force = false): Promise<EnterpriseEmployee[]> {
  const now = Date.now();
  if (!force && cachedEmployeesSnapshot && now - cachedEmployeesAt < 3000) {
    return cachedEmployeesSnapshot;
  }
  if (!force && inflightEmployeesFetch) {
    return inflightEmployeesFetch;
  }
  const req = employeesApi.getAll().then((response) => {
    const list = (response.data?.data || [])
      .filter((employee) => employee && employee.role !== 'ADMIN' && employee.role !== ('Super Admin' as any))
      .map((employee) => {
        const canonicalId = resolveCanonicalEntityId(employee);
        return canonicalId ? { ...employee, id: canonicalId, key: canonicalId } : employee;
      });
    cachedEmployeesSnapshot = list;
    cachedEmployeesAt = Date.now();
    return list;
  }).finally(() => {
    if (inflightEmployeesFetch === req) inflightEmployeesFetch = null;
  });
  inflightEmployeesFetch = req;
  return req;
}

/**
 * Khớp nhân viên an toàn theo khóa chuẩn và tương thích dữ liệu cũ.
 * Thứ tự: đúng valueKey -> id/key/userId chuẩn -> mã nhân viên duy nhất -> họ tên duy nhất (không bao giờ đoán khi trùng tên).
 */
export function resolveEmployeeByValue(
  employees: readonly EnterpriseEmployee[],
  rawValue: string,
  valueKey: EmployeeSelectValueKey = 'id'
): EnterpriseEmployee | undefined {
  const target = String(rawValue || '').trim();
  if (!target) return undefined;

  const exactByKey = employees.find((emp) => pickEmployeeValue(emp, valueKey) === target);
  if (exactByKey) return exactByKey;

  const byCanonicalId = employees.find((emp) => {
    const id = resolveCanonicalEntityId(emp);
    return id === target || String(emp.userId || '').trim() === target;
  });
  if (byCanonicalId) return byCanonicalId;

  const normalized = target.toLocaleLowerCase();
  const byCodeMatches = employees.filter((emp) => {
    const code = String(emp.employeeCode || emp.code || '').trim().toLocaleLowerCase();
    return code !== '' && code === normalized;
  });
  if (byCodeMatches.length === 1) return byCodeMatches[0];

  const byNameMatches = employees.filter((emp) => {
    const name = String(emp.name || emp.fullName || '').trim().toLocaleLowerCase();
    return name !== '' && name === normalized;
  });
  if (byNameMatches.length === 1) return byNameMatches[0];

  return undefined;
}

/**
 * Ô chọn nhân viên dùng dữ liệu thật của hệ thống, kèm nút "+" (chỉ quản trị viên) để thêm nhân viên mới
 * ngay tại chỗ. Nhân viên mới xuất hiện trong danh sách và được chọn luôn.
 */
export const EmployeeSelect: React.FC<Props> = ({
  value,
  onChange,
  valueKey = 'code',
  placeholder = 'Chọn nhân viên',
  allowClear,
  disabled,
  ariaLabel,
  style,
  onCreated,
  onSelectEmployee,
  onSelectEmployees,
  multiple,
  filter,
}) => {
  const { user } = useAuth();
  const [allEmployees, setAllEmployees] = useState<EnterpriseEmployee[]>(() => cachedEmployeesSnapshot || []);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [resolvedHistorical, setResolvedHistorical] = useState<Record<string, EnterpriseEmployee>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [orgUnitOptions, setOrgUnitOptions] = useState<Option[]>([]);
  const [positionOptions, setPositionOptions] = useState<Option[]>([]);
  const [workStatusOptions, setWorkStatusOptions] = useState<Option[]>([]);
  const canCreate = user?.role === 'ADMIN';

  const reload = useCallback(async (force = false) => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const list = await fetchEmployeesDeduplicated(force);
      setAllEmployees(list);
      return list;
    } catch (err) {
      setLoadFailed(true);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload(false).catch(() => {});
  }, [reload]);

  useEffect(() => {
    return dataService.subscribeEntity('employees', (payload?: { action?: string; record?: EnterpriseEmployee }) => {
      if (payload?.action === 'upsert' && payload.record) {
        const canonicalId = resolveCanonicalEntityId(payload.record);
        if (!canonicalId || isTempClientKey(canonicalId)) return;
        const normalized: EnterpriseEmployee = { ...payload.record, id: canonicalId, key: canonicalId };
        cachedEmployeesSnapshot = cachedEmployeesSnapshot
          ? [normalized, ...cachedEmployeesSnapshot.filter((item) => resolveCanonicalEntityId(item) !== canonicalId)]
          : [normalized];
        cachedEmployeesAt = Date.now();
        setAllEmployees((current) => [
          normalized,
          ...current.filter((item) => resolveCanonicalEntityId(item) !== canonicalId),
        ]);
      } else {
        void reload(true).catch(() => {});
      }
    });
  }, [reload]);

  useEffect(() => {
    if (!canCreate) return;
    void Promise.all([
      dataService.fetchOrgUnitsList(),
      dataService.fetchDropdownOptions('positions'),
      dataService.fetchDropdownOptions('work_statuses'),
    ]).then(([units, positions, statuses]) => {
      setOrgUnitOptions(units.map(unit => ({ label: unit, value: unit })));
      setPositionOptions(positions.filter(item => item.isActive !== false).map(item => ({ label: item.name, value: item.name })));
      setWorkStatusOptions(statuses.filter(item => item.isActive !== false).map(item => ({ label: item.name, value: item.name })));
    }).catch(() => {});
  }, [canCreate]);

  const activeEmployees = useMemo(
    () => allEmployees.filter((employee) => !isEmployeeResigned(employee) && (!filter || filter(employee))),
    [allEmployees, filter]
  );

  const selected = useMemo(
    () => (multiple ? (Array.isArray(value) ? value.filter(Boolean) : []) : (typeof value === 'string' && value ? [value] : [])),
    [multiple, value]
  );

  // Tự động tra cứu nhân viên đã nghỉ việc/lưu trữ theo ID chuẩn nếu chưa có trong danh sách hiện tại để không bao giờ hiển thị UUID thô.
  useEffect(() => {
    let cancelled = false;
    const missingIds = selected.filter((item) => {
      if (!item || isTempClientKey(item)) return false;
      if (resolvedHistorical[item]) return false;
      return !resolveEmployeeByValue(allEmployees, item, valueKey);
    });
    if (missingIds.length === 0) return;
    void Promise.all(
      missingIds.map(async (id) => {
        try {
          const res = await employeesApi.getOne(id);
          const emp = res.data?.employee || (res.data as any)?.data;
          if (!emp) return null;
          const canonicalId = resolveCanonicalEntityId(emp) || id;
          return [id, { ...emp, id: canonicalId, key: canonicalId }] as const;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const valid = entries.filter((entry): entry is readonly [string, EnterpriseEmployee] => Boolean(entry));
      if (valid.length === 0) return;
      setResolvedHistorical((prev) => {
        const next = { ...prev };
        for (const [k, emp] of valid) next[k] = emp;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [selected, allEmployees, valueKey, resolvedHistorical]);

  const combinedEmployees = useMemo(() => {
    const extras = Object.values(resolvedHistorical);
    if (extras.length === 0) return allEmployees;
    const seen = new Set(allEmployees.map((emp) => resolveCanonicalEntityId(emp)));
    return [...allEmployees, ...extras.filter((emp) => !seen.has(resolveCanonicalEntityId(emp)))];
  }, [allEmployees, resolvedHistorical]);

  const options = useMemo(() => {
    const base: Option[] = activeEmployees
      .map((employee) => ({
        value: pickEmployeeValue(employee, valueKey),
        label: formatEmployeeLabel(employee),
      }))
      .filter((opt) => opt.value !== '');

    // Giá trị đã lưu (nhân viên đã nghỉ việc hoặc dữ liệu cũ theo mã/tên) vẫn hiển thị rõ ràng thay vì mã UUID thô.
    for (const item of selected) {
      if (base.some((option) => option.value === item)) continue;
      const matched = resolveEmployeeByValue(combinedEmployees, item, valueKey) || resolvedHistorical[item];
      base.unshift({
        value: item,
        label: matched ? formatEmployeeLabel(matched) : item,
      });
    }
    return base;
  }, [activeEmployees, combinedEmployees, resolvedHistorical, selected, valueKey]);

  return (
    <div style={{ display: 'flex', gap: 4, width: '100%', ...style }}>
      <Select
        aria-label={ariaLabel}
        showSearch
        loading={loading && allEmployees.length === 0}
        optionFilterProp="label"
        filterOption={(input: string, option: Option) =>
          stripSearchAccents(option?.label).includes(stripSearchAccents(input))
          || stripSearchAccents(option?.value).includes(stripSearchAccents(input))
        }
        allowClear={allowClear}
        disabled={disabled}
        placeholder={loadFailed && allEmployees.length === 0 ? 'Không tải được nhân viên' : placeholder}
        mode={multiple ? 'multiple' : undefined}
        value={multiple ? selected : (selected[0] || undefined)}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        onChange={(next: any) => {
          if (multiple) {
            const nextValues = Array.isArray(next) ? next : [];
            const matchedList = nextValues
              .map((val: string) => resolveEmployeeByValue(combinedEmployees, val, valueKey))
              .filter((emp): emp is EnterpriseEmployee => Boolean(emp));
            onChange?.(nextValues, undefined);
            onSelectEmployee?.(undefined);
            onSelectEmployees?.(matchedList);
          } else {
            const employee = typeof next === 'string' && next
              ? resolveEmployeeByValue(combinedEmployees, next, valueKey)
              : undefined;
            onChange?.(next, employee);
            onSelectEmployee?.(employee);
          }
        }}
      />
      {loadFailed && allEmployees.length === 0 && !disabled && (
        <Button
          htmlType="button"
          title="Thử tải lại danh sách nhân viên"
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            void reload(true).catch(() => {});
          }}
        >
          Thử lại
        </Button>
      )}
      {canCreate && !disabled && (
        <Button
          htmlType="button"
          className="ant-btn-square-icon"
          aria-label="Thêm nhân viên"
          title="Thêm nhân viên"
          icon={<PlusOutlined />}
          style={{ width: 32, height: 32, padding: 0, flexShrink: 0 }}
          onClick={(e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setCreateOpen(true);
          }}
        />
      )}
      {canCreate && (
        <EmployeeQuickCreateDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          existingEmployees={allEmployees}
          orgUnitOptions={orgUnitOptions}
          positionOptions={positionOptions}
          workStatusOptions={workStatusOptions}
          onOrgUnitCreated={(unitName) => {
            setOrgUnitOptions((prev) =>
              prev.some((o) => o.value === unitName) ? prev : [{ label: unitName, value: unitName }, ...prev]
            );
          }}
          onPositionCreated={(positionName) => {
            setPositionOptions((prev) =>
              prev.some((o) => o.value === positionName) ? prev : [{ label: positionName, value: positionName }, ...prev]
            );
          }}
          onCreated={(created) => {
            const canonicalId = resolveCanonicalEntityId(created);
            if (!canonicalId || isTempClientKey(canonicalId)) return;
            const normalized: EnterpriseEmployee = { ...created, id: canonicalId, key: canonicalId };
            cachedEmployeesSnapshot = cachedEmployeesSnapshot
              ? [normalized, ...cachedEmployeesSnapshot.filter((item) => resolveCanonicalEntityId(item) !== canonicalId)]
              : [normalized];
            cachedEmployeesAt = Date.now();
            setAllEmployees((current) => [
              normalized,
              ...current.filter((item) => resolveCanonicalEntityId(item) !== canonicalId),
            ]);
            dataService.cacheEmployee(normalized);
            if (isEmployeeResigned(normalized) || (filter && !filter(normalized))) {
              onCreated?.(normalized);
              void reload(true).catch(() => {});
              return;
            }
            const pickedValue = pickEmployeeValue(normalized, valueKey);
            const nextSelected = multiple
              ? Array.from(new Set([...selected, pickedValue]))
              : pickedValue;
            onChange?.(nextSelected, normalized);
            onSelectEmployee?.(normalized);
            if (multiple && onSelectEmployees) {
              const matchedList = (nextSelected as string[])
                .map((val) => (val === pickedValue ? normalized : resolveEmployeeByValue(combinedEmployees, val, valueKey)))
                .filter((emp): emp is EnterpriseEmployee => Boolean(emp));
              onSelectEmployees(matchedList);
            }
            onCreated?.(normalized);
            void reload(true).catch(() => {});
          }}
        />
      )}
    </div>
  );
};
