import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/custom-ui/index.tsx', import.meta.url), 'utf8');
const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const node = file.statements.find(statement => ts.isClassDeclaration(statement) && statement.name?.text === 'FormStore');
assert.ok(node, 'Existing custom FormStore must remain present');
const { outputText } = ts.transpileModule(`export ${node.getText(file)}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } });
const { FormStore } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('required, email, URL and length rules block invalid values', async () => {
  const form = new FormStore();
  form.registerField('name', [{ required: true }], 'Tên');
  form.registerField('email', [{ type: 'email' }], 'Email');
  form.registerField('portal', [{ required: true, type: 'url' }], 'Cổng');
  form.registerField('password', [{ required: true, min: 12 }], 'Mật khẩu');
  form.setFieldsValue({ name: '   ', email: 'invalid', portal: 'javascript:alert(1)', password: 'short' });
  await assert.rejects(form.validateFields(), error => error.errorFields.length === 4);
  assert.ok(form.getFieldError('name').length);
  form.setFieldsValue({ name: 'Valid name', email: 'valid@example.test', portal: 'https://example.test', password: 'Long-enough-26!' });
  const values = await form.validateFields();
  assert.equal(values.email, 'valid@example.test');
  assert.deepEqual(form.getFieldError('name'), []);
});

test('defaults, zero values, reset and unmounted fields behave correctly', async () => {
  const form = new FormStore();
  form.setInitialValues({ department: 'Accounting' });
  form.registerField('amount', [{ required: true, type: 'number', min: 0 }], 'Số tiền', 0);
  const unregister = form.registerField('conditional', [{ required: true }]);
  await assert.rejects(form.validateFields(), error => error.errorFields[0].name[0] === 'conditional');
  unregister();
  assert.equal((await form.validateFields()).amount, 0);
  form.setFieldsValue({ amount: 100, department: 'Changed' });
  form.resetFields();
  assert.equal(form.getFieldValue('amount'), 0);
  assert.equal(form.getFieldValue('department'), 'Accounting');
});

test('optional blank values, patterns and async validators are respected', async () => {
  const form = new FormStore();
  form.registerField('email', [{ type: 'email' }]);
  form.registerField('code', [{ pattern: /^[A-Z]{2}$/ }]);
  form.registerField('verified', [{ validator: async (_, value) => { if (value !== 'yes') throw new Error('Chưa xác minh'); } }]);
  form.setFieldsValue({ code: 'a', verified: 'no' });
  await assert.rejects(form.validateFields(), error => error.errorFields.length === 2);
  form.setFieldsValue({ code: 'AB', verified: 'yes' });
  assert.equal((await form.validateFields()).code, 'AB');
});

test('modal footer submit calls the mounted form and unregisters on close', async () => {
  const form = new FormStore();
  let called = 0;
  const detach = form.setSubmitHandler(async () => { called++; });
  await form.submit();
  assert.equal(called, 1);
  detach();
  await assert.rejects(form.submit(), /chưa được mở/);
});

test('CRM detail fields hydrate, edit, validate and reset without flattening names or changing the source', async () => {
  const details = { entityKind: 'person', marketingOptIn: true, bankAccounts: [{ bankName: 'Ngân hàng' }] };
  const form = new FormStore({ name: 'Khách hàng', details });
  form.registerField(['details', 'entityKind'], [], 'Loại', 'organization');
  assert.equal(form.getFieldValue(['details', 'entityKind']), 'person');
  const email = ['details', 'invoiceRecipientEmails'];
  const unregister = form.registerField(email, [{ required: true }], 'Email nhận hóa đơn');
  await assert.rejects(form.validateFields([email.slice()]), error => {
    assert.deepEqual(error.errorFields[0].name, email);
    return true;
  });
  form.setFieldValue(['details', 'marketingOptIn'], false);
  assert.equal(form.getFieldError(email.slice()).length, 1);
  form.setFieldValue(email.slice(), 'billing@example.test');
  assert.deepEqual(form.getFieldError(email), []);
  form.setFieldValue(['details', 'creditDays'], 0);
  assert.deepEqual(await form.validateFields(), {
    name: 'Khách hàng', details: { ...details, marketingOptIn: false, invoiceRecipientEmails: 'billing@example.test', creditDays: 0 },
  });
  assert.equal(details.marketingOptIn, true);
  assert.equal(details.invoiceRecipientEmails, undefined);
  form.resetFields();
  assert.deepEqual(form.getFieldsValue(), { name: 'Khách hàng', details });
  await assert.rejects(form.validateFields());
  form.setFieldsValue({ details: { invoiceRecipientEmails: 'new@example.test' } });
  assert.deepEqual(form.getFieldError(email), []);
  assert.equal(form.getFieldValue(['details', 'marketingOptIn']), undefined);
  unregister();
});

test('re-registering nested controls does not duplicate rules or collide with a flat name', async () => {
  const form = new FormStore();
  const detach = form.registerField(['details', 'note'], [{ required: true }]);
  form.registerField(['details', 'note'], [{ required: true }]);
  detach();
  form.setFieldValue('details,note', 'flat');
  await assert.rejects(form.validateFields(), error => error.errorFields.length === 1);
  form.setFieldValue(['details', 'note'], 'nested');
  assert.deepEqual(await form.validateFields(), { 'details,note': 'flat', details: { note: 'nested' } });
  form.registerField(['details', 'entityKind'], [], 'Loại', 'organization');
  form.resetFields();
  assert.deepEqual(form.getFieldsValue(), { details: { entityKind: 'organization' } });
});

test('late automatic choices never replace hydrated or manually entered data', () => {
  const form = new FormStore();
  form.setInitialValues({ currency: 'USD' });
  form.setFieldValue('category', 0);
  form.fillEmptyField('currency', 'VND');
  form.fillEmptyField('category', 1);
  form.fillEmptyField('unit', 'kg');
  assert.deepEqual(form.getFieldsValue(), { currency: 'USD', category: 0, unit: 'kg' });
});
