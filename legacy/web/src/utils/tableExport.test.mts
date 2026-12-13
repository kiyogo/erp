import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTableExportMatrix, sanitizeExportFilename } from './tableExportCore.ts';

test('extractTableExportMatrix extracts dataIndex, nested paths, JSX rendered cells, and skips action columns', () => {
  const columns = [
    { title: 'Mã phiếu', dataIndex: 'code', key: 'code' },
    { title: 'Số tiền', dataIndex: 'amount', key: 'amount' },
    {
      title: 'Trạng thái',
      key: 'status',
      render: (_: any, r: any) => ({ props: { children: r.active ? 'Đang hoạt động' : 'Ngừng' } }),
    },
    { title: 'Thao tác', key: 'actions', render: () => ({ props: { children: 'Xóa' } }) },
  ];
  const rows = [
    { code: 'PT-001', amount: 1500000, active: true },
    { code: 'PT-002', amount: 250000, active: false },
  ];
  const matrix = extractTableExportMatrix(columns, rows);
  assert.deepEqual(matrix.headers, ['Mã phiếu', 'Số tiền', 'Trạng thái']);
  assert.deepEqual(matrix.rows, [
    ['PT-001', 1500000, 'Đang hoạt động'],
    ['PT-002', 250000, 'Ngừng'],
  ]);
});

test('sanitizeExportFilename normalizes Vietnamese diacritics safely', () => {
  assert.equal(sanitizeExportFilename('Sổ Quỹ & Tiền Mặt 2026'), 'So_Quy_Tien_Mat_2026');
  assert.equal(sanitizeExportFilename('Đánh số chứng từ'), 'Danh_so_chung_tu');
});
