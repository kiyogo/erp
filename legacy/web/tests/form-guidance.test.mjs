import assert from 'node:assert/strict';
import test from 'node:test';
import { onlyChoice, canFillList } from '../src/custom-ui/formGuidance.ts';

test('only a single usable option can fill an empty field, including numeric zero', () => {
  const options = [{ value: '' }, { value: 0 }, { value: 'old', disabled: true }];
  for (const value of ['', null, undefined]) assert.equal(onlyChoice(options, value), 0);
  for (const value of [false, 0, 'chosen', []]) assert.equal(onlyChoice(options, value), undefined);
  for (const list of [[], [{ value: '  ' }], [{ value: NaN }], [{ value: 'x' }, { value: 'y' }], [{ value: 'x' }, { value: 'x' }]]) {
    assert.equal(onlyChoice(list, ''), undefined);
  }
});

test('financial decisions and permissions are excluded from automatic selection', () => {
  for (const key of ['vatRate', 'status', 'sourceAccountId', 'shopId', 'role', 'approver', 'paymentMethod']) {
    assert.equal(canFillList(key), false);
  }
  for (const key of ['department', 'position', 'unit', 'currency', 'category', 'project']) assert.equal(canFillList(key), true);
});
