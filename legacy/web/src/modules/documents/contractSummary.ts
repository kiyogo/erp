import type { ContractPayload } from '../../api/endpoints';
import { todayVietnamIso } from '../../utils/vnDate.ts';

export function contractSummary(contracts: ContractPayload[], at: Date) {
  const day = todayVietnamIso(at);
  const pending = contracts.filter(item => item.status === 'Chờ ký' || item.status === 'Chờ duyệt').length;
  const signed = contracts.filter(item => item.employeeSignStatus === 'Đã ký' || item.companySignStatus === 'Đã ký').length;
  const active = contracts.filter(item => item.status === 'Còn hiệu lực'
    && (!item.startDate || item.startDate.slice(0, 10) <= day)
    && (!item.endDate || item.endDate.slice(0, 10) >= day)).length;
  return { pending, signed, active, signedPercent: contracts.length ? Math.round(100 * signed / contracts.length) : null };
}
