import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import terms from '../src/data/menuSearchTerms.json' with { type: 'json' };
import { searchMenu } from '../src/components/navigation/menuSearch.ts';

test('the two portal menus have search terms for every declared path', () => {
  const menu = readFileSync(new URL('../src/data/menuData.tsx', import.meta.url), 'utf8');
  const paths = Array.from(menu.matchAll(/path:\s*'([^']+)'/g), m => m[1]);
  assert.deepEqual(Object.keys(terms).sort(), paths.sort());
  assert.ok(Object.values(terms).every(value => value.trim()));
});

test('familiar terms, word order and accents work only within the supplied permissions', () => {
  const transfer = { title: 'Chuyển tiền nội bộ', path: '/admin/finance/cash/transfer' };
  const bank = { title: 'Tài khoản ngân hàng', path: '/admin/finance/cash/bank/accounts' };
  const leave = { title: 'Đơn nghỉ phép', path: '/employee/leaves' };
  for (const q of ['  RUT  tien  ', 'chuyen tien', 'tiền nội CHUYỂN', 'thesieure']) {
    assert.equal(searchMenu([bank, transfer], q)[0], transfer);
    assert.deepEqual(searchMenu([leave], q), []);
  }
  assert.equal(searchMenu([transfer, bank], 'sao ke')[0], bank);
  assert.equal(searchMenu([leave], 'XIN NGHI')[0], leave);
  assert.deepEqual(searchMenu([], 'lương'), []);
  assert.deepEqual(searchMenu([bank], '---'), []);
});
