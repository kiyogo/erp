// Cong ket noi giao dich ngan hang (SePay, Pay2S), Hoa don dien tu SePay eInvoice API v1 va Webhook ky so HMAC-SHA256.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

function safeCompare(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (!left.length || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return Array.isArray(v) ? String(v[0] || '') : String(v || '');
  }
  return '';
}

export function verifySePayWebhook({ headers, rawBody, secret, authMode = 'auto', maxSkewSeconds = 300 }) {
  const mode = String(authMode || 'auto').toLowerCase();
  if (mode === 'none') return { ok: true, mode: 'none' };
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) return { ok: false, reason: 'Chưa cấu hình khóa xác thực webhook SePay.' };
  const sigHeader = getHeader(headers, 'x-sepay-signature').trim();
  const tsHeader = getHeader(headers, 'x-sepay-timestamp').trim();
  const authHeader = getHeader(headers, 'authorization').trim();

  const tryHmac = () => {
    if (!sigHeader || !tsHeader) return { ok: false, reason: 'Thiếu header X-SePay-Signature hoặc X-SePay-Timestamp.' };
    const ts = Number(tsHeader);
    if (!Number.isFinite(ts)) return { ok: false, reason: 'Timestamp webhook SePay không hợp lệ.' };
    if (maxSkewSeconds > 0 && Math.abs(Math.floor(Date.now() / 1000) - ts) > maxSkewSeconds) {
      return { ok: false, reason: 'Timestamp webhook SePay quá hạn.' };
    }
    const provided = sigHeader.startsWith('sha256=') ? sigHeader.slice(7) : sigHeader;
    const expected = createHmac('sha256', cleanSecret).update(`${tsHeader}.${rawBody || ''}`).digest('hex');
    return safeCompare(provided.toLowerCase(), expected.toLowerCase())
      ? { ok: true, mode: 'hmac' }
      : { ok: false, reason: 'Chữ ký HMAC-SHA256 SePay không khớp.' };
  };

  const tryApiKey = () => {
    const match = /^(?:Apikey|Bearer)\s+(.+)$/i.exec(authHeader);
    if (!match) return { ok: false, reason: 'Thiếu header Authorization Apikey của SePay.' };
    return safeCompare(match[1].trim(), cleanSecret)
      ? { ok: true, mode: 'apikey' }
      : { ok: false, reason: 'Khóa Apikey SePay không khớp.' };
  };

  if (mode === 'hmac') return tryHmac();
  if (mode === 'apikey') return tryApiKey();
  if (sigHeader) return tryHmac();
  if (authHeader) return tryApiKey();
  return { ok: false, reason: 'Không tìm thấy thông tin xác thực webhook SePay.' };
}

export function verifyPay2SWebhook({ headers, rawBody, secret, authMode = 'auto', maxSkewSeconds = 300 }) {
  const mode = String(authMode || 'auto').toLowerCase();
  if (mode === 'none') return { ok: true, mode: 'none' };
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) return { ok: false, reason: 'Chưa cấu hình token hoặc secret webhook Pay2S.' };
  const sigHeader = getHeader(headers, 'x-pay2s-signature').trim();
  const tsHeader = getHeader(headers, 'x-pay2s-timestamp').trim();
  const authHeader = getHeader(headers, 'authorization').trim();

  const tryHmac = () => {
    if (!sigHeader || !tsHeader) return { ok: false, reason: 'Thiếu header X-Pay2S-Signature hoặc X-Pay2S-Timestamp.' };
    const ts = Number(tsHeader);
    if (!Number.isFinite(ts)) return { ok: false, reason: 'Timestamp webhook Pay2S không hợp lệ.' };
    if (maxSkewSeconds > 0 && Math.abs(Math.floor(Date.now() / 1000) - ts) > maxSkewSeconds) {
      return { ok: false, reason: 'Timestamp webhook Pay2S quá hạn.' };
    }
    const provided = sigHeader.startsWith('sha256=') ? sigHeader.slice(7) : sigHeader;
    const expected = createHmac('sha256', cleanSecret).update(`${tsHeader}.${rawBody || ''}`).digest('hex');
    return safeCompare(provided.toLowerCase(), expected.toLowerCase())
      ? { ok: true, mode: 'hmac' }
      : { ok: false, reason: 'Chữ ký HMAC-SHA256 Pay2S không khớp.' };
  };

  const tryBearer = () => {
    const match = /^(?:Bearer|Apikey)\s+(.+)$/i.exec(authHeader);
    if (!match) return { ok: false, reason: 'Thiếu header Authorization Bearer của Pay2S.' };
    return safeCompare(match[1].trim(), cleanSecret)
      ? { ok: true, mode: 'bearer' }
      : { ok: false, reason: 'Token Bearer Pay2S không khớp.' };
  };

  if (mode === 'hmac') return tryHmac();
  if (mode === 'bearer') return tryBearer();
  if (sigHeader) return tryHmac();
  if (authHeader) return tryBearer();
  return { ok: false, reason: 'Không tìm thấy thông tin xác thực webhook Pay2S.' };
}

function normalizeDateTime(raw) {
  const text = String(raw || '').trim();
  if (!text) return new Date().toISOString().replace('T', ' ').slice(0, 19);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.replace('T', ' ').slice(0, 19);
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?$/.exec(text);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]} ${dmy[4] || '00:00:00'}`;
  return text.slice(0, 19);
}

function formatDdMmYyyy(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
  if (!m) return String(isoDate || '');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function normalizeSePayTransactions(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.transactions)
      ? payload.transactions
      : Array.isArray(payload?.data)
        ? payload.data
        : payload && typeof payload === 'object' && (payload.id !== undefined || payload.transferAmount !== undefined || payload.amount_in !== undefined)
          ? [payload]
          : [];

  return list.map((item) => {
    const amountIn = Number(item.amount_in || 0);
    const amountOut = Number(item.amount_out || 0);
    let transferType = String(item.transferType || item.transfer_type || '').toLowerCase();
    let amount = Number(item.transferAmount ?? item.amount ?? 0);
    if (!transferType) {
      if (amountOut > 0 && amountIn <= 0) {
        transferType = 'out';
        amount = amountOut;
      } else {
        transferType = 'in';
        amount = amountIn || amount;
      }
    } else if (amount === 0) {
      amount = transferType === 'out' ? (amountOut || amountIn) : (amountIn || amountOut);
    }
    const normalizedType = transferType === 'out' ? 'out' : 'in';
    const providerTxId = String(item.id ?? item.transaction_id ?? item.referenceCode ?? item.reference_number ?? randomUUID());
    return {
      provider: 'sepay',
      providerTxId,
      bankBrand: String(item.gateway || item.bank_brand_name || item.bank || '').trim(),
      accountNumber: String(item.accountNumber || item.account_number || '').trim(),
      transactionDate: normalizeDateTime(item.transactionDate || item.transaction_date),
      transferType: normalizedType,
      amount: Math.abs(Math.round(Number(amount) || 0)),
      referenceCode: String(item.referenceCode || item.reference_number || '').trim(),
      paymentCode: String(item.code || '').trim().toUpperCase(),
      content: String(item.content || item.transaction_content || item.description || '').trim(),
      raw: item,
    };
  });
}

export function normalizePay2STransactions(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.transactions)
      ? payload.transactions
      : Array.isArray(payload?.data)
        ? payload.data
        : payload && typeof payload === 'object' && (payload.id !== undefined || payload.transferAmount !== undefined || payload.amount !== undefined)
          ? [payload]
          : [];

  return list.map((item) => {
    const rawType = String(item.transferType || item.type || 'IN').toLowerCase();
    const transferType = rawType === 'out' ? 'out' : 'in';
    const providerTxId = String(item.id ?? item.transaction_id ?? item.transactionNumber ?? item.checksum ?? randomUUID());
    return {
      provider: 'pay2s',
      providerTxId,
      bankBrand: String(item.gateway || item.bank || '').trim(),
      accountNumber: String(item.accountNumber || item.account_number || '').trim(),
      transactionDate: normalizeDateTime(item.transactionDate || item.transaction_date),
      transferType,
      amount: Math.abs(Math.round(Number(item.transferAmount ?? item.amount ?? 0))),
      referenceCode: String(item.referenceCode || item.transactionNumber || item.transaction_id || '').trim(),
      paymentCode: '',
      content: String(item.content || item.description || '').trim(),
      raw: item,
    };
  });
}

export async function fetchSePayBankTransactions({
  apiToken,
  baseUrl = 'https://userapi.sepay.vn/v2',
  bankAccountId = '',
  accountNumber = '',
  fromDate = '',
  toDate = '',
  transferType = '',
  perPage = 100,
  maxPages = 200,
  knownProviderTxIds = null,
  knownReferenceCodes = null,
  stopWhenPageKnown = false,
  fetchImpl = globalThis.fetch,
}) {
  const token = String(apiToken || '').trim();
  if (!token) throw new Error('Chưa cấu hình API Key SePay. Vui lòng vào Sửa tài khoản, chọn SePay và nhập API Key.');
  const cleanBase = String(baseUrl || 'https://userapi.sepay.vn/v2').replace(/\/+$/, '');

  const fetchUserApiV1 = async (v1Base) => {
    const params = new URLSearchParams();
    params.set('limit', String(Math.min(5000, Math.max(100, Number(perPage) || 5000))));
    if (accountNumber) params.set('account_number', String(accountNumber).trim());
    if (fromDate) params.set('transaction_date_min', String(fromDate));
    if (toDate) params.set('transaction_date_max', String(toDate));
    const endpoint = `${v1Base}/transactions/list?${params.toString()}`;
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
    if (!res.ok) {
      throw new Error(`SePay Bank API lỗi HTTP ${res.status}: ${json.message || json.error || text.slice(0, 160)}`);
    }
    return normalizeSePayTransactions(json);
  };

  if (/my\.sepay\.vn\/userapi/i.test(cleanBase)) {
    return fetchUserApiV1(cleanBase);
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const collected = [];
  let page = 1;
  while (page <= maxPages) {
    if (page > 1) await sleep(550);
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('per_page', String(Math.min(100, Math.max(1, Number(perPage) || 100))));
    if (bankAccountId) params.set('bank_account_id', String(bankAccountId));
    if (fromDate) params.set('transaction_date_from', String(fromDate));
    if (toDate) params.set('transaction_date_to', String(toDate));
    if (transferType === 'in' || transferType === 'out') params.set('transfer_type', transferType);

    const endpoint = `${cleanBase}/transactions?${params.toString()}`;
    let res;
    let text = '';
    let json = {};
    for (let attempt = 0; attempt < 3; attempt += 1) {
      res = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(15000),
      });
      text = await res.text();
      try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
      if (res.status !== 429) break;
      const retryAfterSec = Number(res.headers?.get?.('retry-after') || 0);
      await sleep(retryAfterSec > 0 ? retryAfterSec * 1000 : (attempt + 1) * 1800);
    }
    if (!res.ok) {
      if (res.status === 429 && collected.length > 0) {
        break;
      }
      if (page === 1 && (res.status === 401 || res.status === 403 || res.status === 404) && /userapi\.sepay\.vn/i.test(cleanBase)) {
        return fetchUserApiV1('https://my.sepay.vn/userapi');
      }
      throw new Error(`SePay Bank API lỗi HTTP ${res.status}: ${json.message || json.error || text.slice(0, 160)}`);
    }
    const items = normalizeSePayTransactions(json);
    collected.push(...items);
    if (
      stopWhenPageKnown
      && items.length > 0
      && ((knownProviderTxIds && knownProviderTxIds.size > 0) || (knownReferenceCodes && knownReferenceCodes.size > 0))
    ) {
      let newOnPage = 0;
      for (const item of items) {
        const txId = String(item.providerTxId || '').trim();
        const refCode = String(item.referenceCode || '').trim().toUpperCase();
        const isKnown = (txId && knownProviderTxIds?.has(txId))
          || (refCode && knownReferenceCodes?.has(refCode));
        if (!isKnown) {
          newOnPage += 1;
          break;
        }
      }
      if (newOnPage === 0) break;
    }
    if (items.length < Math.min(100, Number(perPage) || 100)) break;
    page += 1;
  }
  return collected;
}

export async function fetchPay2SBankTransactions({
  secretKey,
  tokenIsBase64 = false,
  baseUrl = 'https://api.pay2s.vn',
  bankAccounts = '',
  fromDate = '',
  toDate = '',
  fetchImpl = globalThis.fetch,
}) {
  const key = String(secretKey || '').trim();
  if (!key) throw new Error('Chưa cấu hình Secret Key Pay2S.');
  const tokenHeader = tokenIsBase64 ? key : Buffer.from(key, 'utf8').toString('base64');
  const cleanBase = String(baseUrl || 'https://api.pay2s.vn').replace(/\/+$/, '');
  const todayIso = new Date().toISOString().slice(0, 10);
  const body = {
    bankAccounts: String(bankAccounts || '').trim(),
    begin: formatDdMmYyyy(fromDate || todayIso),
    end: formatDdMmYyyy(toDate || todayIso),
  };

  const res = await fetchImpl(`${cleanBase}/userapi/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'pay2s-token': tokenHeader,
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  if (!res.ok || json.status === false) {
    throw new Error(`Pay2S API lỗi HTTP ${res.status}: ${json.messages || json.message || text.slice(0, 160)}`);
  }
  return normalizePay2STransactions(json);
}

// Bo dem token SePay eInvoice theo (baseUrl + clientId)
const eInvoiceTokenCache = new Map();

export function createSePayEInvoiceClient({
  environment = 'production',
  clientId = '',
  clientSecret = '',
  baseUrl = '',
  fetchImpl = globalThis.fetch,
} = {}) {
  void environment;
  const resolvedBase = String(baseUrl || 'https://einvoice-api.sepay.vn').replace(/\/+$/, '');

  async function getAccessToken(forceRefresh = false) {
    const cid = String(clientId || '').trim();
    const secret = String(clientSecret || '').trim();
    if (!cid || !secret) throw new Error('Chưa cấu hình Client ID hoặc Client Secret cho SePay eInvoice.');
    const cacheKey = `${resolvedBase}:${cid}`;
    const cached = eInvoiceTokenCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now() + 60_000) {
      return cached.token;
    }
    const basic = Buffer.from(`${cid}:${secret}`, 'utf8').toString('base64');
    const res = await fetchImpl(`${resolvedBase}/v1/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
    const token = json?.data?.access_token || json?.access_token;
    if (!res.ok || !token) {
      throw new Error(`Không lấy được token SePay eInvoice (HTTP ${res.status}): ${json.message || text.slice(0, 160)}`);
    }
    const expiresIn = Math.max(300, Number(json?.data?.expires_in || json?.expires_in || 86400));
    eInvoiceTokenCache.set(cacheKey, { token, expiresAt: Date.now() + (expiresIn - 120) * 1000 });
    return token;
  }

  async function request(method, pathname, body = null) {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const run = async (bearer) => {
      const res = await fetchImpl(`${resolvedBase}${pathname}`, {
        method,
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000),
      });
      const text = await res.text();
      let json = {};
      try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
      return { res, json, text };
    };

    let token = await getAccessToken(false);
    let result = await run(token);
    if (result.res.status === 401) {
      token = await getAccessToken(true);
      result = await run(token);
    }
    for (let retry = 0; retry < 2 && result.res.status === 429; retry += 1) {
      const retryAfterSec = Number(result.res.headers?.get?.('retry-after') || 0);
      await sleep(retryAfterSec > 0 ? retryAfterSec * 1000 : (retry + 1) * 1500);
      result = await run(token);
    }
    if (!result.res.ok || result.json?.success === false) {
      const errObj = result.json?.error;
      const errDetail = typeof errObj === 'string'
        ? errObj
        : (errObj && typeof errObj === 'object'
          ? [errObj.message, errObj.details ? JSON.stringify(errObj.details) : ''].filter(Boolean).join(' - ')
          : '');
      const msg = result.json?.message || errDetail || result.text.slice(0, 300);
      throw new Error(`SePay eInvoice ${pathname} lỗi HTTP ${result.res.status}: ${msg}`);
    }
    return result.json;
  }

  return {
    baseUrl: resolvedBase,
    getAccessToken,
    listProviderAccounts: () => request('GET', '/v1/provider-accounts'),
    getProviderAccountDetail: (accountId) => request('GET', `/v1/provider-accounts/${encodeURIComponent(accountId)}`),
    getUsage: () => request('GET', '/v1/usage'),
    listInvoices: ({ page = 1, perPage = 50, source = '', documentType = '', sellerStoreXid = '' } = {}) => {
      const params = new URLSearchParams();
      params.set('page', String(Math.max(1, Number(page) || 1)));
      params.set('per_page', String(Math.min(100, Math.max(1, Number(perPage) || 50))));
      if (source) params.set('source', String(source));
      if (documentType) params.set('document_type', String(documentType));
      if (sellerStoreXid) params.set('seller_store_xid', String(sellerStoreXid));
      return request('GET', `/v1/invoices?${params.toString()}`);
    },
    createInvoice: (payload) => request('POST', '/v1/invoices/create', payload),
    checkCreateStatus: (trackingCode) => request('GET', `/v1/invoices/create/check/${encodeURIComponent(trackingCode)}`),
    issueInvoice: (payload) => request('POST', '/v1/invoices/issue', payload),
    checkIssueStatus: (trackingCode) => request('GET', `/v1/invoices/issue/check/${encodeURIComponent(trackingCode)}`),
    adjustInvoice: (payload) => request('POST', '/v1/invoices/adjust', payload),
    replaceInvoice: (payload) => request('POST', '/v1/invoices/replace', payload),
    getInvoiceDetail: (referenceCode) => request('GET', `/v1/invoices/${encodeURIComponent(referenceCode)}`),
  };
}

export function signOutboundWebhook(secret, rawBody, timestamp = Math.floor(Date.now() / 1000)) {
  const ts = String(timestamp);
  const sig = createHmac('sha256', String(secret || '')).update(`${ts}.${rawBody}`).digest('hex');
  return { timestamp: ts, signature: `sha256=${sig}` };
}

export async function dispatchOutboundWebhook({
  url,
  secret,
  eventName,
  payload,
  fetchImpl = globalThis.fetch,
}) {
  const target = String(url || '').trim();
  if (!target || !/^https?:\/\//i.test(target)) return { skipped: true };
  const body = JSON.stringify({
    event: eventName,
    deliveryId: randomUUID(),
    sentAt: new Date().toISOString(),
    data: payload,
  });
  const signed = signOutboundWebhook(secret || '', body);
  try {
    const res = await fetchImpl(target, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Kiyo-Event': eventName,
        'X-Kiyo-Timestamp': signed.timestamp,
        'X-Kiyo-Signature': signed.signature,
      },
      body,
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok, status: res.status };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  }
}
