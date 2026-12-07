import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  verifySePayWebhook,
  verifyPay2SWebhook,
  normalizeSePayTransactions,
  normalizePay2STransactions,
  fetchSePayBankTransactions,
  fetchPay2SBankTransactions,
  createSePayEInvoiceClient,
  signOutboundWebhook,
} from '../paymentGatewaysConnector.mjs';

test('verifySePayWebhook validates both HMAC-SHA256 and Apikey authentication', () => {
  const secret = 'sepay_secret_123';
  const rawBody = JSON.stringify({ id: 101, transferAmount: 50000 });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = `sha256=${createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex')}`;

  assert.equal(verifySePayWebhook({ headers: { 'X-SePay-Signature': sig, 'X-SePay-Timestamp': ts }, rawBody, secret }).ok, true);
  assert.equal(verifySePayWebhook({ headers: { 'X-SePay-Signature': 'sha256=bad', 'X-SePay-Timestamp': ts }, rawBody, secret }).ok, false);
  assert.equal(verifySePayWebhook({ headers: { Authorization: `Apikey ${secret}` }, rawBody, secret }).ok, true);
  assert.equal(verifySePayWebhook({ headers: { Authorization: 'Apikey wrong' }, rawBody, secret }).ok, false);
});

test('verifyPay2SWebhook validates both Bearer token and Developer HMAC-SHA256', () => {
  const secret = 'pay2s_secret_xyz';
  const rawBody = JSON.stringify({ transactions: [{ id: '1', transferAmount: 90000 }] });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');

  assert.equal(verifyPay2SWebhook({ headers: { Authorization: `Bearer ${secret}` }, rawBody, secret }).ok, true);
  assert.equal(verifyPay2SWebhook({ headers: { Authorization: 'Bearer nope' }, rawBody, secret }).ok, false);
  assert.equal(verifyPay2SWebhook({ headers: { 'X-Pay2S-Signature': sig, 'X-Pay2S-Timestamp': ts }, rawBody, secret }).ok, true);
  assert.equal(verifyPay2SWebhook({ headers: { 'X-Pay2S-Signature': 'deadbeef', 'X-Pay2S-Timestamp': ts }, rawBody, secret }).ok, false);
});

test('normalizeSePayTransactions and normalizePay2STransactions produce canonical records', () => {
  const sp = normalizeSePayTransactions({
    id: 9001,
    gateway: 'MBBank',
    transactionDate: '2026-12-08 01:10:00',
    accountNumber: '09992018',
    code: 'KMCNAP123456',
    content: 'KMCNAP123456 nap vi',
    transferType: 'in',
    transferAmount: 100000,
    referenceCode: 'FT261208001',
  });
  assert.equal(sp.length, 1);
  assert.equal(sp[0].provider, 'sepay');
  assert.equal(sp[0].paymentCode, 'KMCNAP123456');
  assert.equal(sp[0].amount, 100000);

  const p2s = normalizePay2STransactions({
    transactions: [{
      id: '24936',
      gateway: 'MBBank',
      transactionDate: '2026-12-08 01:20:00',
      transactionNumber: 'FT261208002',
      accountNumber: '09992018',
      content: 'KSHOP9988 thanh toan',
      transferType: 'IN',
      transferAmount: 250000,
    }],
  });
  assert.equal(p2s.length, 1);
  assert.equal(p2s[0].provider, 'pay2s');
  assert.equal(p2s[0].transferType, 'in');
  assert.equal(p2s[0].amount, 250000);
});

test('fetchSePayBankTransactions and fetchPay2SBankTransactions work against mock HTTP', async () => {
  const spRows = await fetchSePayBankTransactions({
    apiToken: 'tok_sp',
    fromDate: '2026-12-01',
    toDate: '2026-12-08',
    fetchImpl: async (url, init) => {
      assert.match(url, /transaction_date_from=2026-12-01/);
      assert.equal(init.headers.Authorization, 'Bearer tok_sp');
      return new Response(JSON.stringify({ transactions: [{ id: 1, transferAmount: 50000, transferType: 'in', content: 'KMCNAPAAAAAA' }] }), { status: 200 });
    },
  });
  assert.equal(spRows.length, 1);
  assert.equal(spRows[0].providerTxId, '1');

  const p2sRows = await fetchPay2SBankTransactions({
    secretKey: 'my_raw_secret',
    bankAccounts: '09992018',
    fromDate: '2026-12-01',
    toDate: '2026-12-08',
    fetchImpl: async (url, init) => {
      assert.match(url, /\/userapi\/transactions$/);
      assert.equal(init.headers['pay2s-token'], Buffer.from('my_raw_secret').toString('base64'));
      const body = JSON.parse(init.body);
      assert.equal(body.begin, '01/12/2026');
      assert.equal(body.end, '08/12/2026');
      return new Response(JSON.stringify({
        status: true,
        transactions: [{ id: 77, transaction_date: '2026-12-08 02:00:00', account_number: '09992018', bank: 'MBBank', amount: 120000, description: 'KSHOP001', type: 'IN' }],
      }), { status: 200 });
    },
  });
  assert.equal(p2sRows.length, 1);
  assert.equal(p2sRows[0].provider, 'pay2s');
  assert.equal(p2sRows[0].amount, 120000);
});

test('SePay eInvoice client fetches Basic Auth token and executes invoice lifecycle calls', async () => {
  const calls = [];
  const client = createSePayEInvoiceClient({
    environment: 'sandbox',
    clientId: 'cid_test_unique',
    clientSecret: 'csec_test',
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, auth: init.headers.Authorization });
      if (url.endsWith('/v1/token')) {
        return new Response(JSON.stringify({ success: true, data: { access_token: 'bearer_123', expires_in: 86400 } }), { status: 200 });
      }
      if (url.endsWith('/v1/provider-accounts')) {
        return new Response(JSON.stringify({ success: true, data: [{ id: 'pa_1', name: 'MISA Sandbox' }] }), { status: 200 });
      }
      if (url.endsWith('/v1/invoices/create')) {
        return new Response(JSON.stringify({ success: true, data: { tracking_code: 'trk_1' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    },
  });

  const providers = await client.listProviderAccounts();
  assert.equal(providers.data[0].id, 'pa_1');
  const created = await client.createInvoice({ reference_code: 'REF-1' });
  assert.equal(created.data.tracking_code, 'trk_1');
  // Token must be cached across calls
  assert.equal(calls.filter((c) => c.url.endsWith('/v1/token')).length, 1);
});

test('signOutboundWebhook generates verifiable HMAC-SHA256 signature', () => {
  const signed = signOutboundWebhook('wh_sec', '{"a":1}', 1700000000);
  const expected = createHmac('sha256', 'wh_sec').update('1700000000.{"a":1}').digest('hex');
  assert.equal(signed.signature, `sha256=${expected}`);
});
