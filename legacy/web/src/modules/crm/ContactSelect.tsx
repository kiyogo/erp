import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Select, message } from '../../custom-ui';
import {
  CrmContact,
  CrmContactDuplicateMatch,
  CrmContactType,
  crmContactsApi,
} from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { dataService, isTempClientKey, resolveCanonicalEntityId } from '../../services/dataService';

type Props = {
  type: CrmContactType;
  value?: string | string[];
  /** Chọn một đối tượng: truyền kèm hồ sơ. Chọn nhiều: truyền mảng khóa hồ sơ chuẩn. */
  onChange?: (value: any, contact?: CrmContact) => void;
  /** Gọi khi chọn hoặc tạo xong một đối tượng. Dùng trong Form.Item vì Form.Item chỉ chuyển tiếp giá trị. */
  onSelectContact?: (contact?: CrmContact) => void;
  /** Gọi sau khi tạo mới hoặc bổ sung vai trò thành công, để màn hình cha nạp lại danh sách của nó. */
  onCreated?: (contact: CrmContact) => void;
  multiple?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
};

const LABELS: Record<CrmContactType, { noun: string; title: string; roleLabel: string }> = {
  customer: { noun: 'khách hàng', title: 'Thêm khách hàng', roleLabel: 'Khách hàng' },
  supplier: { noun: 'nhà cung cấp', title: 'Thêm nhà cung cấp', roleLabel: 'Nhà cung cấp' },
  partner: { noun: 'đối tác', title: 'Thêm đối tác', roleLabel: 'Đối tác' },
};

const ROLE_OPTIONS: Array<{ value: CrmContactType; label: string }> = [
  { value: 'customer', label: 'Khách hàng' },
  { value: 'supplier', label: 'Nhà cung cấp' },
  { value: 'partner', label: 'Đối tác' },
];

const DUPLICATE_REASON_LABELS: Record<CrmContactDuplicateMatch['matchedBy'], string> = {
  taxCode: 'Trùng mã số thuế',
  identityNumber: 'Trùng số định danh cá nhân',
  phone: 'Trùng số điện thoại',
  email: 'Trùng email liên hệ',
};

const isActiveContact = (contact: CrmContact & { status?: string }) =>
  !/tạm|ngừng|dừng|không ho/i.test(String(contact.status || ''));

const normalizeToken = (value: unknown): string =>
  String(value || '').trim().replace(/\s+/g, '').toLocaleLowerCase();

const normalizePhone = (value: unknown): string =>
  String(value || '').replace(/\D+/g, '');

export function getContactRoles(contact: Pick<CrmContact, 'type' | 'roles' | 'details'> | null | undefined): CrmContactType[] {
  if (!contact) return [];
  const raw: CrmContactType[] = [];
  if (Array.isArray(contact.roles) && contact.roles.length > 0) {
    for (const r of contact.roles) {
      if (r === 'customer' || r === 'supplier' || r === 'partner') raw.push(r);
    }
  }
  if (raw.length === 0 && (contact.type === 'customer' || contact.type === 'supplier' || contact.type === 'partner')) {
    raw.push(contact.type);
  }
  if (contact.details?.isSupplier && !raw.includes('supplier')) {
    raw.push('supplier');
  }
  return Array.from(new Set(raw));
}

export function formatContactRoles(roles: readonly CrmContactType[]): string {
  return Array.from(new Set(roles))
    .map((role) => LABELS[role]?.roleLabel || role)
    .join(', ');
}

export function formatContactOptionLabel(contact: CrmContact): string {
  const roles = getContactRoles(contact);
  const taxPart = String(contact.taxCode || '').trim();
  const base = `${contact.code} · ${contact.name}${taxPart ? ` · MST ${taxPart}` : ''}`;
  const extras: string[] = [];
  if (roles.length > 1) extras.push(formatContactRoles(roles));
  if (!isActiveContact(contact)) extras.push('Ngừng hoạt động');
  return extras.length > 0 ? `${base} - ${extras.join(' - ')}` : base;
}

const stripContactSearchAccents = (text: unknown): string =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();

let inflightContactsFetch: Promise<CrmContact[]> | null = null;
let cachedContactsSnapshot: CrmContact[] | null = null;
let cachedContactsAt = 0;

async function fetchContactsDeduplicated(force = false): Promise<CrmContact[]> {
  const now = Date.now();
  if (!force && cachedContactsSnapshot && now - cachedContactsAt < 3000) {
    return cachedContactsSnapshot;
  }
  if (!force && inflightContactsFetch) {
    return inflightContactsFetch;
  }
  const req = crmContactsApi.getAll().then((response) => {
    const list = (response.data?.data || []).map((contact) => {
      const canonicalId = resolveCanonicalEntityId(contact);
      return {
        ...contact,
        id: canonicalId || contact.key,
        key: canonicalId || contact.key,
        roles: getContactRoles(contact),
      };
    });
    cachedContactsSnapshot = list;
    cachedContactsAt = Date.now();
    return list;
  }).finally(() => {
    if (inflightContactsFetch === req) inflightContactsFetch = null;
  });
  inflightContactsFetch = req;
  return req;
}

/**
 * Phát hiện nghi vấn trùng đối tượng theo mã số thuế, số định danh, điện thoại hoặc email.
 * Tuyệt đối không khớp tự động theo tên đơn lẻ để tránh gộp nhầm pháp nhân khác nhau.
 */
export function findDuplicateContactMatches(
  contacts: readonly CrmContact[],
  candidate: { taxCode?: string; citizenId?: string; phone?: string; email?: string }
): CrmContactDuplicateMatch[] {
  const normTax = normalizeToken(candidate.taxCode);
  const normCitizen = normalizeToken(candidate.citizenId);
  const normPhone = normalizePhone(candidate.phone);
  const normEmail = normalizeToken(candidate.email);
  const matches: CrmContactDuplicateMatch[] = [];
  const seen = new Set<string>();

  for (const contact of contacts) {
    const id = resolveCanonicalEntityId(contact);
    if (!id || seen.has(id)) continue;

    let matchedBy: CrmContactDuplicateMatch['matchedBy'] | null = null;
    if (normTax && normalizeToken(contact.taxCode) === normTax) {
      matchedBy = 'taxCode';
    } else if (normCitizen && normalizeToken(contact.details?.citizenId) === normCitizen) {
      matchedBy = 'identityNumber';
    } else if (normPhone.length >= 8 && normalizePhone(contact.phone) === normPhone) {
      matchedBy = 'phone';
    } else if (normEmail && normalizeToken(contact.email) === normEmail) {
      matchedBy = 'email';
    }

    if (matchedBy) {
      seen.add(id);
      matches.push({
        id,
        key: id,
        code: contact.code,
        name: contact.name,
        type: contact.type,
        roles: getContactRoles(contact),
        taxCode: contact.taxCode || '',
        matchedBy,
      });
    }
  }
  return matches;
}

/**
 * Ô chọn khách hàng, nhà cung cấp hoặc đối tác lấy từ danh bạ CRM thật, hỗ trợ đa vai trò,
 * kiểm tra trùng theo mã số thuế/định danh/điện thoại/email có xác nhận rõ ràng và trả về contactId chuẩn.
 */
export const ContactSelect: React.FC<Props> = ({
  type,
  value,
  onChange,
  onSelectContact,
  onCreated,
  multiple,
  allowClear,
  disabled,
  placeholder,
  style,
}) => {
  const { user } = useAuth();
  const [allContacts, setAllContacts] = useState<CrmContact[]>(() => cachedContactsSnapshot || []);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<CrmContactDuplicateMatch[]>([]);
  const [pendingValues, setPendingValues] = useState<Record<string, any> | null>(null);
  const [form] = Form.useForm();
  const canCreate = user?.role === 'ADMIN';
  const label = LABELS[type];

  const reload = useCallback(async (force = false) => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const list = await fetchContactsDeduplicated(force);
      setAllContacts(list);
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
    return dataService.subscribeEntity('contacts', (payload?: { action?: string; record?: CrmContact }) => {
      if (payload?.action === 'upsert' && payload.record) {
        const canonicalId = resolveCanonicalEntityId(payload.record);
        if (!canonicalId || isTempClientKey(canonicalId)) return;
        const normalized: CrmContact = {
          ...payload.record,
          id: canonicalId,
          key: canonicalId,
          roles: getContactRoles(payload.record),
        };
        cachedContactsSnapshot = cachedContactsSnapshot
          ? [normalized, ...cachedContactsSnapshot.filter((item) => resolveCanonicalEntityId(item) !== canonicalId)]
          : [normalized];
        cachedContactsAt = Date.now();
        setAllContacts((current) => [
          normalized,
          ...current.filter((item) => resolveCanonicalEntityId(item) !== canonicalId),
        ]);
      } else {
        void reload(true).catch(() => {});
      }
    });
  }, [reload]);

  const roleContacts = useMemo(
    () => allContacts.filter((contact) => isActiveContact(contact) && getContactRoles(contact).includes(type)),
    [allContacts, type]
  );

  const selected = useMemo(
    () => (multiple ? (Array.isArray(value) ? value.filter(Boolean) : []) : (typeof value === 'string' && value ? [value] : [])),
    [multiple, value]
  );

  const options = useMemo(() => {
    const base = roleContacts.map((contact) => ({
      value: resolveCanonicalEntityId(contact),
      label: formatContactOptionLabel(contact),
    }));
    for (const id of selected) {
      if (base.some((option) => option.value === id)) continue;
      const found = allContacts.find((item) => resolveCanonicalEntityId(item) === id);
      base.unshift({
        value: id,
        label: found ? formatContactOptionLabel(found) : id,
      });
    }
    return base;
  }, [roleContacts, allContacts, selected]);

  const close = () => {
    setCreateOpen(false);
    setDuplicateMatches([]);
    setPendingValues(null);
    form.resetFields();
  };

  const openCreateModal = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDuplicateMatches([]);
    setPendingValues(null);
    form.resetFields();
    form.setFieldsValue({ roles: [type] });
    setCreateOpen(true);
  };

  const selectCanonicalContact = (contact: CrmContact, isNewOrUpdated = false) => {
    const canonicalId = resolveCanonicalEntityId(contact);
    if (!canonicalId || isTempClientKey(canonicalId)) return;
    const normalized: CrmContact = {
      ...contact,
      id: canonicalId,
      key: canonicalId,
      roles: getContactRoles(contact),
    };
    cachedContactsSnapshot = cachedContactsSnapshot
      ? [normalized, ...cachedContactsSnapshot.filter((item) => resolveCanonicalEntityId(item) !== canonicalId)]
      : [normalized];
    cachedContactsAt = Date.now();
    setAllContacts((current) => [
      normalized,
      ...current.filter((item) => resolveCanonicalEntityId(item) !== canonicalId),
    ]);
    dataService.cacheContact(normalized);
    const nextValue = multiple ? Array.from(new Set([...selected, canonicalId])) : canonicalId;
    onChange?.(nextValue, normalized);
    onSelectContact?.(normalized);
    if (isNewOrUpdated) onCreated?.(normalized);
    close();
  };

  const handleUseExistingMatch = async (match: CrmContactDuplicateMatch) => {
    const existingRoles = Array.isArray(match.roles) && match.roles.length > 0 ? match.roles : [match.type];
    const alreadyHasRole = existingRoles.includes(type);
    const localContact = allContacts.find((item) => resolveCanonicalEntityId(item) === match.id);

    if (alreadyHasRole) {
      const target: CrmContact = localContact || {
        id: match.id,
        key: match.key || match.id,
        code: match.code,
        name: match.name,
        type: match.type,
        roles: existingRoles,
        taxCode: match.taxCode,
        industry: '',
        contactPerson: '',
        phone: '',
        email: '',
        address: '',
        bankAccount: '',
        creditLimit: 0,
        totalValue: 0,
        debtBalance: 0,
        tier: '',
        accountManager: '',
        status: 'Đang hoạt động',
        createdAt: '',
        updatedAt: '',
      };
      selectCanonicalContact(target, false);
      message.info(`Đã chọn ${label.noun} hiện có ${target.code}.`);
      return;
    }

    setSaving(true);
    try {
      const nextRoles = Array.from(new Set<CrmContactType>([...existingRoles, type]));
      const response = await crmContactsApi.update(match.id, { roles: nextRoles });
      const updated = response.data?.contact;
      const canonicalId = resolveCanonicalEntityId(updated);
      if (!updated || !canonicalId) {
        throw new Error('Máy chủ không trả về hồ sơ sau khi bổ sung vai trò.');
      }
      selectCanonicalContact(updated, true);
      message.success(`Đã bổ sung vai trò ${label.noun} cho ${updated.code} và chọn hồ sơ.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || `Không thể bổ sung vai trò ${label.noun}.`);
    } finally {
      setSaving(false);
    }
  };

  const executeCreate = async (values: Record<string, any>) => {
    const name = String(values.name || '').trim();
    const taxCode = String(values.taxCode || '').trim();
    const citizenId = String(values.citizenId || '').trim();
    const phone = String(values.phone || '').trim();
    const email = String(values.email || '').trim();
    const address = String(values.address || '').trim();
    const contactPerson = String(values.contactPerson || '').trim();
    const selectedRolesRaw: CrmContactType[] = Array.isArray(values.roles) && values.roles.length > 0
      ? values.roles.filter((r: unknown): r is CrmContactType => r === 'customer' || r === 'supplier' || r === 'partner')
      : [type];
    const roles = Array.from(new Set<CrmContactType>([type, ...selectedRolesRaw]));

    setSaving(true);
    try {
      const response = await crmContactsApi.create({
        type,
        roles,
        name,
        taxCode,
        contactPerson,
        phone,
        email,
        address,
        status: 'Đang hoạt động',
        ...(citizenId ? { details: { citizenId } } : {}),
      });
      const created = response.data?.contact;
      const canonicalId = resolveCanonicalEntityId(created);
      if (!created || !canonicalId || isTempClientKey(canonicalId)) {
        throw new Error(`Máy chủ không trả về mã định danh hợp lệ cho ${label.noun}.`);
      }
      selectCanonicalContact(created, true);
      message.success(`Đã tạo ${label.noun} ${created.code}.`);
      void reload().catch(() => {});
    } catch (error: any) {
      const serverData = error?.response?.data;
      if (error?.response?.status === 409 && serverData?.duplicateContact) {
        const dup = serverData.duplicateContact;
        const dupId = resolveCanonicalEntityId(dup);
        if (dupId) {
          setPendingValues(values);
          setDuplicateMatches([
            {
              id: dupId,
              key: dupId,
              code: dup.code || '',
              name: dup.name || '',
              type: dup.type || type,
              roles: getContactRoles(dup),
              taxCode: dup.taxCode || '',
              matchedBy: taxCode ? 'taxCode' : 'identityNumber',
            },
          ]);
          return;
        }
      }
      message.error(serverData?.message || error?.message || `Không tạo được ${label.noun}.`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (values: Record<string, any>) => {
    const taxCode = String(values.taxCode || '').trim();
    const citizenId = String(values.citizenId || '').trim();
    const phone = String(values.phone || '').trim();
    const email = String(values.email || '').trim();

    const localMatches = findDuplicateContactMatches(allContacts, { taxCode, citizenId, phone, email });
    const mergedMap = new Map<string, CrmContactDuplicateMatch>();
    for (const item of localMatches) mergedMap.set(item.id, item);

    if (taxCode || citizenId) {
      setSaving(true);
      try {
        const checkRes = await crmContactsApi.checkDuplicate({
          ...(taxCode ? { taxCode } : {}),
          ...(citizenId ? { citizenId } : {}),
        });
        for (const item of checkRes.data?.matches || []) {
          const id = resolveCanonicalEntityId(item);
          if (id) mergedMap.set(id, { ...item, id, key: id });
        }
      } catch {
        // Nếu endpoint kiểm tra tạm không khả dụng, vẫn dựa vào danh sách đã nạp và kiểm tra 409 ở máy chủ.
      } finally {
        setSaving(false);
      }
    }

    const detected = Array.from(mergedMap.values());
    if (detected.length > 0) {
      setPendingValues(values);
      setDuplicateMatches(detected);
      return;
    }

    await executeCreate(values);
  };

  const hasHardDuplicate = duplicateMatches.some(
    (item) => item.matchedBy === 'taxCode' || item.matchedBy === 'identityNumber'
  );

  return (
    <div style={{ display: 'flex', gap: 4, width: '100%', ...style }}>
      <Select
        showSearch
        loading={loading && allContacts.length === 0}
        optionFilterProp="label"
        filterOption={(input: string, option: { label?: string; value?: string }) =>
          stripContactSearchAccents(option?.label).includes(stripContactSearchAccents(input))
          || stripContactSearchAccents(option?.value).includes(stripContactSearchAccents(input))
        }
        mode={multiple ? 'multiple' : undefined}
        allowClear={allowClear}
        disabled={disabled}
        placeholder={loadFailed && allContacts.length === 0 ? `Không tải được ${label.noun}` : (placeholder || `Chọn ${label.noun}`)}
        value={multiple ? selected : (selected[0] || undefined)}
        options={options}
        style={{ flex: 1, minWidth: 0 }}
        onChange={(next: any) => {
          const contact = multiple
            ? undefined
            : allContacts.find((item) => resolveCanonicalEntityId(item) === next);
          onChange?.(next, contact);
          onSelectContact?.(contact);
        }}
      />
      {loadFailed && allContacts.length === 0 && !disabled && (
        <Button
          htmlType="button"
          title={`Thử tải lại danh sách ${label.noun}`}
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
          aria-label={label.title}
          title={label.title}
          icon={<PlusOutlined />}
          style={{ width: 32, height: 32, padding: 0, flexShrink: 0 }}
          onClick={openCreateModal}
        />
      )}
      {canCreate && (
        <Modal
          title={label.title}
          open={createOpen}
          onCancel={() => !saving && close()}
          confirmLoading={saving}
          maskClosable={!saving}
          footer={null}
          width="min(680px, 95vw)"
        >
          <div onSubmit={(e) => e.stopPropagation()}>
          <Form form={form} layout="vertical" onFinish={handleCreate}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <Form.Item name="name" label={`Tên ${label.noun}`} rules={[{ required: true, whitespace: true }]}><Input placeholder={`Nhập tên ${label.noun}...`} /></Form.Item>
              <Form.Item name="roles" label="Vai trò đối tượng">
                <Select mode="multiple" options={ROLE_OPTIONS} placeholder="Chọn vai trò..." />
              </Form.Item>
              <Form.Item name="taxCode" label="Mã số thuế"><Input placeholder="Nhập mã số thuế doanh nghiệp..." /></Form.Item>
              <Form.Item name="citizenId" label="Số định danh cá nhân"><Input placeholder="Nhập số CCCD hoặc giấy tờ định danh..." /></Form.Item>
              <Form.Item name="contactPerson" label="Người liên hệ"><Input placeholder="Nhập tên người liên hệ..." /></Form.Item>
              <Form.Item name="phone" label="Số điện thoại"><Input placeholder="Nhập số điện thoại..." /></Form.Item>
              <Form.Item name="email" label="Email liên hệ" rules={[{ type: 'email', message: 'Email không đúng định dạng.' }]}><Input type="email" placeholder="Nhập email liên hệ..." /></Form.Item>
              <Form.Item name="address" label="Địa chỉ"><Input placeholder="Nhập địa chỉ..." /></Form.Item>
            </div>

            {duplicateMatches.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
                <div style={{ fontSize: 14, color: hasHardDuplicate ? '#B91C1C' : '#B45309' }}>
                  {hasHardDuplicate
                    ? 'Phát hiện đối tượng đã tồn tại trùng mã số thuế hoặc số định danh. Vui lòng chọn sử dụng hồ sơ hiện có hoặc bổ sung vai trò để tránh trùng lặp pháp nhân.'
                    : 'Phát hiện đối tượng có cùng số điện thoại hoặc email liên hệ. Vui lòng kiểm tra trước khi tạo mới.'}
                </div>
                {duplicateMatches.map((match) => {
                  const matchRoles = Array.isArray(match.roles) && match.roles.length > 0 ? match.roles : [match.type];
                  const hasRole = matchRoles.includes(type);
                  return (
                    <div
                      key={match.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '6px 0',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                          {match.code} · {match.name}
                        </span>
                        <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                          {DUPLICATE_REASON_LABELS[match.matchedBy]}
                          {match.taxCode ? ` · MST ${match.taxCode}` : ''}
                          {` · Vai trò: ${formatContactRoles(matchRoles)}`}
                        </span>
                      </div>
                      <Button
                        htmlType="button"
                        type="primary"
                        disabled={saving}
                        onClick={() => void handleUseExistingMatch(match)}
                        style={{ backgroundColor: '#009688', borderColor: '#009688', flexShrink: 0 }}
                      >
                        {hasRole ? 'Chọn hồ sơ hiện có' : `Thêm vai trò ${label.noun} và chọn`}
                      </Button>
                    </div>
                  );
                })}
                {!hasHardDuplicate && pendingValues && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
                    <Button
                      htmlType="button"
                      disabled={saving}
                      onClick={() => {
                        setDuplicateMatches([]);
                        void executeCreate(pendingValues);
                      }}
                    >
                      Vẫn tạo hồ sơ mới
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, marginTop: 14 }}>
              <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); close(); }}>Hủy</Button>
              <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Lưu</Button>
            </div>
          </Form>
          </div>
        </Modal>
      )}
    </div>
  );
};
