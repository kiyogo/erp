import test from 'node:test';
import assert from 'node:assert/strict';
import { contractSummary } from '../src/modules/documents/contractSummary.ts';

test('Hợp đồng có hai chữ ký chỉ tính một lần, hợp đồng chờ vẫn phân loại riêng', () => {
  const rows = [
    { status: 'Chờ ký', companySignStatus: 'Đã ký' },
    { status: 'Chờ duyệt' },
    { status: 'Còn hiệu lực', companySignStatus: 'Đã ký', employeeSignStatus: 'Đã ký' },
    { status: 'Dự thảo' },
  ];
  assert.deepEqual(contractSummary(rows, new Date()), { pending: 2, signed: 2, active: 1, signedPercent: 50 });
  assert.equal(contractSummary([], new Date()).signedPercent, null);
});

test('Hiệu lực bao gồm ngày cuối và đổi đúng nửa đêm tại Việt Nam', () => {
  const rows = [
    { status: 'Còn hiệu lực', endDate: '2026-12-30' },
    { status: 'Còn hiệu lực', startDate: '2026-12-31' },
    { status: 'Còn hiệu lực', startDate: '2026-12-31', endDate: '2026-12-31' },
    { status: 'Đã hết hạn' },
  ];
  assert.equal(contractSummary(rows, new Date('2026-12-30T16:59:59Z')).active, 1);
  assert.equal(contractSummary(rows, new Date('2026-12-30T17:00:00Z')).active, 2);
});
