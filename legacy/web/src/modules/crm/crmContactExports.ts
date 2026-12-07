import type { CrmContact } from '../../api/endpoints';

const contactTypeLabels = {
  customer: 'Khách hàng',
  supplier: 'Nhà cung cấp',
  partner: 'Đối tác',
} as const;

export function crmContactExportRows(contacts: CrmContact[]) {
  return [
    ['Mã đối tác', 'Vai trò', 'Tên tổ chức', 'Mã số thuế', 'Ngành nghề', 'Người liên hệ', 'Điện thoại', 'Email', 'Địa chỉ', 'Tài khoản ngân hàng', 'Hạn mức', 'Giá trị giao dịch', 'Công nợ', 'Hạng', 'Người phụ trách', 'Trạng thái'],
    ...contacts.map((contact) => {
      const roles = Array.isArray(contact.roles) && contact.roles.length
        ? contact.roles
        : [contact.type, ...(contact.details?.isSupplier && contact.type !== 'supplier' ? ['supplier' as const] : [])];
      const roleLabels = roles.map((role) => contactTypeLabels[role] || role).join(', ');
      return [
        contact.code, roleLabels, contact.name, contact.taxCode, contact.industry,
        contact.contactPerson, contact.phone, contact.email, contact.address, contact.bankAccount,
        contact.creditLimit, contact.totalValue, contact.debtBalance, contact.tier, contact.accountManager, contact.status,
      ];
    }),
  ];
}
