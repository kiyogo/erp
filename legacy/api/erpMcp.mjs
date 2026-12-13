import crypto from 'node:crypto';
import db from './db.mjs';
import { decryptSecretStrict } from './crypto.mjs';

function nowIso() {
  return new Date().toISOString();
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function tryDecryptBankAccount(val) {
  const s = String(val || '');
  if (!s) return '';
  try {
    return decryptSecretStrict(s, 'finance');
  } catch {
    return s;
  }
}

function normalizeText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

async function callInternalErpApi(context, { method = 'GET', path, query, body }) {
  const cleanPath = String(path || '').trim();
  if (!cleanPath.startsWith('/')) {
    throw new Error('Đường dẫn API phải bắt đầu bằng dấu / (ví dụ: /finance/cash/transactions).');
  }
  const normalizedPath = cleanPath.startsWith('/api/v1/')
    ? cleanPath
    : cleanPath.startsWith('/api/')
      ? cleanPath
      : `/api/v1${cleanPath}`;

  const port = Number(process.env.PORT || 4004);
  const url = new URL(`http://127.0.0.1:${port}${normalizedPath}`);
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const headers = {
    Accept: 'application/json',
    'X-AI-Agent-Actor': String(context?.user?.id || ''),
  };
  if (context?.authHeader) headers.Authorization = context.authHeader;
  if (context?.cookieHeader) headers.Cookie = context.cookieHeader;
  if (body !== undefined && method.toUpperCase() !== 'GET') {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url.toString(), {
    method: method.toUpperCase(),
    headers,
    body: body !== undefined && method.toUpperCase() !== 'GET' ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const parsed = safeJsonParse(text, { raw: text.slice(0, 1500) });
  if (!res.ok) {
    throw new Error(`API ${method.toUpperCase()} ${normalizedPath} lỗi HTTP ${res.status}: ${parsed?.message || text.slice(0, 300)}`);
  }
  return parsed;
}

export const ERP_MCP_TOOLS = [
  {
    name: 'erp_get_overview',
    label: 'Xem tổng quan doanh nghiệp',
    category: 'system',
    description: 'Lấy báo cáo tổng quan toàn bộ doanh nghiệp: số lượng nhân sự, khách hàng, tài khoản ngân hàng, tổng thu chi, hóa đơn điện tử, công việc, ticket và tài sản.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [
        usersRow,
        empRow,
        crmRow,
        bankAccRow,
        bankTxRow,
        cashInRow,
        cashOutRow,
        einvoiceRow,
        tasksRow,
        proposalsRow,
        collectionsRows,
      ] = await Promise.all([
        db.prepare('SELECT COUNT(*) AS cnt FROM users').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM employees').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM crm_contacts').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM finance_bank_accounts').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions').get().catch(() => ({ cnt: 0 })),
        db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM finance_cash_transactions WHERE type = 'Thu' AND status <> 'Đã hủy'").get().catch(() => ({ cnt: 0, total: 0 })),
        db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM finance_cash_transactions WHERE type = 'Chi' AND status <> 'Đã hủy'").get().catch(() => ({ cnt: 0, total: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM tax_hub_einvoices').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM tasks').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT COUNT(*) AS cnt FROM employee_proposals').get().catch(() => ({ cnt: 0 })),
        db.prepare('SELECT scope, COUNT(*) AS cnt FROM collection_records GROUP BY scope ORDER BY cnt DESC LIMIT 30').all().catch(() => []),
      ]);
      return {
        users: Number(usersRow?.cnt || 0),
        employees: Number(empRow?.cnt || 0),
        crmContacts: Number(crmRow?.cnt || 0),
        bankAccounts: Number(bankAccRow?.cnt || 0),
        bankTransactions: Number(bankTxRow?.cnt || 0),
        cashInCount: Number(cashInRow?.cnt || 0),
        cashInTotalVnd: Number(cashInRow?.total || 0),
        cashOutCount: Number(cashOutRow?.cnt || 0),
        cashOutTotalVnd: Number(cashOutRow?.total || 0),
        einvoices: Number(einvoiceRow?.cnt || 0),
        tasks: Number(tasksRow?.cnt || 0),
        proposals: Number(proposalsRow?.cnt || 0),
        topCollections: collectionsRows.map((r) => ({ scope: r.scope, count: Number(r.cnt || 0) })),
      };
    },
  },
  {
    name: 'erp_list_collections',
    label: 'Liệt kê phân hệ và kho dữ liệu',
    category: 'system',
    description: 'Liệt kê toàn bộ tên collection (scope) đang có dữ liệu trong ERP và các endpoint API chính để AI có thể đọc, thêm, sửa, xóa trên bất kỳ phân hệ nào.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const scopes = await db.prepare('SELECT scope, COUNT(*) AS cnt FROM collection_records GROUP BY scope ORDER BY scope ASC').all();
      return {
        collections: scopes.map((r) => ({ scope: r.scope, count: Number(r.cnt || 0) })),
        coreApiEndpoints: [
          'GET/POST /finance/cash/transactions',
          'GET/POST /finance/bank-accounts',
          'GET /tax-hub/bank-transactions/unposted-preview',
          'POST /tax-hub/bank-transactions/post-to-cash',
          'GET /tax-hub/einvoices',
          'GET/POST /crm/contacts',
          'GET/POST /hr/employees',
          'GET/POST /tasks',
          'GET/POST /collections/:scope',
        ],
      };
    },
  },
  {
    name: 'erp_query_collection',
    label: 'Tra cứu dữ liệu phân hệ bất kỳ',
    category: 'system',
    description: 'Đọc và lọc danh sách bản ghi từ bất kỳ collection nào trong ERP (ví dụ: finance_general_ledger, hr_job_openings, hr_contracts, asset_items, tickets, meeting_rooms, plans...).',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Tên scope/collection cần tra cứu' },
        search: { type: 'string', description: 'Từ khóa lọc không phân biệt dấu' },
        limit: { type: 'number', description: 'Số bản ghi tối đa (mặc định 30, tối đa 200)' },
      },
      required: ['scope'],
    },
    handler: async (args) => {
      const scope = String(args.scope || '').trim();
      if (!scope) throw new Error('Thiếu tên scope.');
      const limit = Math.min(200, Math.max(1, Number(args.limit || 30)));
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare(
        'SELECT record_key, payload_json, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC LIMIT 1000',
      ).all(scope);
      const parsed = rows.map((r) => ({ key: r.record_key, ...safeJsonParse(r.payload_json, {}), updatedAt: r.updated_at }));
      const filtered = needle
        ? parsed.filter((item) => normalizeText(JSON.stringify(item)).includes(needle))
        : parsed;
      return { scope, totalMatched: filtered.length, items: filtered.slice(0, limit) };
    },
  },
  {
    name: 'erp_create_collection_record',
    label: 'Tạo mới bản ghi phân hệ',
    category: 'system',
    description: 'Tạo mới một bản ghi trong bất kỳ collection nào của ERP (tài sản, kế hoạch, ticket, hợp đồng, phòng họp, tài liệu...).',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Tên scope/collection' },
        recordKey: { type: 'string', description: 'Mã khóa duy nhất (bỏ trống sẽ tự sinh UUID)' },
        data: { type: 'object', description: 'Nội dung dữ liệu JSON của bản ghi' },
      },
      required: ['scope', 'data'],
    },
    handler: async (args, context) => {
      const scope = String(args.scope || '').trim();
      if (!scope) throw new Error('Thiếu scope.');
      const key = String(args.recordKey || `${scope}-${crypto.randomUUID().slice(0, 8)}`).trim();
      const payload = args.data && typeof args.data === 'object' ? { ...args.data, key, id: args.data.id || key } : { key };
      const ts = nowIso();
      const ownerId = context?.user?.id || 'system';
      await db.prepare(`
        INSERT INTO collection_records (scope, record_key, owner_id, payload_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(scope, key, ownerId, JSON.stringify(payload), ts, ts);
      return { ok: true, scope, recordKey: key, record: payload };
    },
  },
  {
    name: 'erp_update_collection_record',
    label: 'Cập nhật bản ghi phân hệ',
    category: 'system',
    description: 'Cập nhật trường dữ liệu của một bản ghi có sẵn trong collection bất kỳ.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Tên scope/collection' },
        recordKey: { type: 'string', description: 'record_key của bản ghi cần sửa' },
        patch: { type: 'object', description: 'Các trường cần cập nhật' },
      },
      required: ['scope', 'recordKey', 'patch'],
    },
    handler: async (args) => {
      const scope = String(args.scope || '').trim();
      const key = String(args.recordKey || '').trim();
      const row = await db.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ?').get(scope, key);
      if (!row) throw new Error(`Không tìm thấy bản ghi ${key} trong ${scope}.`);
      const merged = { ...safeJsonParse(row.payload_json, {}), ...(args.patch || {}) };
      await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
        .run(JSON.stringify(merged), nowIso(), scope, key);
      return { ok: true, scope, recordKey: key, record: merged };
    },
  },
  {
    name: 'erp_delete_collection_record',
    label: 'Xóa bản ghi phân hệ',
    category: 'system',
    description: 'Xóa một bản ghi theo scope và recordKey khỏi collection.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Tên scope/collection' },
        recordKey: { type: 'string', description: 'record_key của bản ghi cần xóa' },
      },
      required: ['scope', 'recordKey'],
    },
    handler: async (args) => {
      const scope = String(args.scope || '').trim();
      const key = String(args.recordKey || '').trim();
      const res = await db.prepare('DELETE FROM collection_records WHERE scope = ? AND record_key = ?').run(scope, key);
      return { ok: (res.changes || 0) > 0, deleted: Number(res.changes || 0), scope, recordKey: key };
    },
  },
  {
    name: 'finance_list_bank_accounts',
    label: 'Xem danh sách tài khoản ngân hàng',
    category: 'finance',
    description: 'Liệt kê toàn bộ tài khoản ngân hàng của doanh nghiệp kèm số tài khoản, nhà cung cấp (SePay/Pay2S), số dư đầu kỳ và trạng thái.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const rows = await db.prepare('SELECT * FROM finance_bank_accounts ORDER BY updated_at DESC').all();
      return {
        total: rows.length,
        accounts: rows.map((r) => ({
          id: r.id,
          bankName: r.bank_name,
          accountNumber: tryDecryptBankAccount(r.account_number),
          accountHolder: r.account_holder,
          provider: r.provider || 'manual',
          ledgerAccountCode: r.ledger_account_code,
          openingBalance: Number(r.opening_balance || 0),
          status: r.status,
          owningUnit: r.owning_unit || '',
        })),
      };
    },
  },
  {
    name: 'finance_list_bank_transactions',
    label: 'Tra cứu sao kê ngân hàng',
    category: 'finance',
    description: 'Tìm kiếm và lọc các giao dịch sao kê ngân hàng theo nội dung chuyển tiền, loại Thu/Chi, khoảng ngày và số tiền.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Từ khóa trong nội dung chuyển tiền hoặc mã giao dịch' },
        transferType: { type: 'string', enum: ['all', 'in', 'out'], description: 'in = Tiền vào, out = Tiền ra' },
        dateFrom: { type: 'string', description: 'Từ ngày YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Đến ngày YYYY-MM-DD' },
        limit: { type: 'number', description: 'Số dòng tối đa (mặc định 30, tối đa 200)' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 30)));
      const needle = normalizeText(args.search || '');
      const tType = args.transferType || 'all';
      const rows = await db.prepare('SELECT * FROM tax_hub_bank_transactions ORDER BY transaction_date DESC, created_at DESC LIMIT 2000').all();
      const filtered = rows.filter((r) => {
        const d = String(r.transaction_date || '').slice(0, 10);
        if (args.dateFrom && d < args.dateFrom) return false;
        if (args.dateTo && d > args.dateTo) return false;
        if (tType === 'in' && r.transfer_type !== 'in') return false;
        if (tType === 'out' && r.transfer_type !== 'out') return false;
        if (needle) {
          const hay = normalizeText(`${r.content || ''} ${r.payment_code || ''} ${r.reference_code || ''} ${r.counter_account_name || ''}`);
          if (!hay.includes(needle)) return false;
        }
        return true;
      });
      const totalIn = filtered.filter((r) => r.transfer_type === 'in').reduce((s, r) => s + Number(r.transfer_amount || 0), 0);
      const totalOut = filtered.filter((r) => r.transfer_type === 'out').reduce((s, r) => s + Number(r.transfer_amount || 0), 0);
      return {
        totalMatched: filtered.length,
        totalInVnd: totalIn,
        totalOutVnd: totalOut,
        items: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          date: r.transaction_date,
          type: r.transfer_type === 'in' ? 'Thu' : 'Chi',
          amount: Number(r.transfer_amount || 0),
          balance: r.accumulated_balance !== null ? Number(r.accumulated_balance) : null,
          content: r.content,
          paymentCode: r.payment_code,
          reference: r.reference_code,
          counterparty: r.counter_account_name,
        })),
      };
    },
  },
  {
    name: 'finance_list_cash_transactions',
    label: 'Tra cứu Sổ Thu chi',
    category: 'finance',
    description: 'Tra cứu các phiếu Thu và phiếu Chi đã ghi trong Sổ Thu chi theo ngày, loại phiếu, trạng thái và từ khóa.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['all', 'Thu', 'Chi'] },
        search: { type: 'string' },
        dateFrom: { type: 'string' },
        dateTo: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 30)));
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare('SELECT * FROM finance_cash_transactions ORDER BY transaction_date DESC, created_at DESC LIMIT 2000').all();
      const filtered = rows.filter((r) => {
        const d = String(r.transaction_date || '').slice(0, 10);
        if (args.type && args.type !== 'all' && r.type !== args.type) return false;
        if (args.dateFrom && d < args.dateFrom) return false;
        if (args.dateTo && d > args.dateTo) return false;
        if (needle) {
          const hay = normalizeText(`${r.code || ''} ${r.category || ''} ${r.recipient_or_payer || ''} ${r.description || ''} ${r.reference || ''}`);
          if (!hay.includes(needle)) return false;
        }
        return true;
      });
      return {
        totalMatched: filtered.length,
        totalAmountVnd: filtered.reduce((s, r) => s + Number(r.amount || 0), 0),
        items: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          code: r.code,
          type: r.type,
          date: r.transaction_date,
          category: r.category,
          recipientOrPayer: r.recipient_or_payer,
          description: r.description,
          amount: Number(r.amount || 0),
          debitAccount: r.debit_account,
          creditAccount: r.credit_account,
          status: r.status,
          reference: r.reference,
        })),
      };
    },
  },
  {
    name: 'finance_create_cash_voucher',
    label: 'Lập phiếu Thu / Chi mới',
    category: 'finance',
    description: 'Tạo một phiếu Thu hoặc phiếu Chi mới trong Sổ Thu chi (tự động kiểm tra chuẩn kế toán và hạch toán Sổ Cái).',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['Thu', 'Chi'] },
        date: { type: 'string', description: 'Ngày hạch toán YYYY-MM-DD' },
        category: { type: 'string', description: 'Loại phiếu thu chi' },
        recipientOrPayer: { type: 'string', description: 'Đối tượng nộp hoặc nhận tiền' },
        description: { type: 'string', description: 'Diễn giải hạch toán' },
        amount: { type: 'number', description: 'Số tiền VND (> 0)' },
        debitAccount: { type: 'string', description: 'TK Nợ (VD: 1111, 1121, 642)' },
        creditAccount: { type: 'string', description: 'TK Có (VD: 131, 5111, 1121)' },
        accountName: { type: 'string', description: 'Tên quỹ hoặc tài khoản ngân hàng' },
        status: { type: 'string', enum: ['Đã hoàn thành', 'Chờ duyệt'] },
      },
      required: ['type', 'date', 'category', 'recipientOrPayer', 'description', 'amount'],
    },
    handler: async (args, context) => {
      return callInternalErpApi(context, {
        method: 'POST',
        path: '/finance/cash/transactions',
        body: {
          type: args.type,
          date: args.date,
          voucherDate: args.date,
          category: args.category,
          recipientOrPayer: args.recipientOrPayer,
          description: args.description,
          amount: Number(args.amount),
          debitAccount: args.debitAccount || (args.type === 'Thu' ? '1111' : '642'),
          creditAccount: args.creditAccount || (args.type === 'Thu' ? '131' : '1111'),
          accountName: args.accountName || 'Quỹ tiền mặt',
          status: args.status || 'Đã hoàn thành',
        },
      });
    },
  },
  {
    name: 'finance_get_unposted_bank_preview',
    label: 'Kiểm tra giao dịch ngân hàng chưa ghi thu chi',
    category: 'finance',
    description: 'Lấy danh sách các giao dịch ngân hàng chưa ghi sang Sổ Thu chi, kèm kiểm tra luật kế toán và hóa đơn liên kết.',
    inputSchema: {
      type: 'object',
      properties: {
        bankAccountId: { type: 'string' },
        q: { type: 'string', description: 'Từ khóa lọc nội dung chuyển tiền' },
        transferType: { type: 'string', enum: ['all', 'in', 'out'] },
        limit: { type: 'number' },
      },
    },
    handler: async (args, context) => {
      const res = await callInternalErpApi(context, {
        method: 'GET',
        path: '/tax-hub/bank-transactions/unposted-preview',
        query: {
          bankAccountId: args.bankAccountId,
          q: args.q,
          transferType: args.transferType || 'all',
          limit: Math.min(100, Number(args.limit || 30)),
        },
      });
      return {
        bankAccount: res.bankAccount,
        totalUnposted: res.totalUnposted,
        previewCount: Array.isArray(res.items) ? res.items.length : 0,
        items: (res.items || []).slice(0, 30),
      };
    },
  },
  {
    name: 'finance_list_einvoices',
    label: 'Tra cứu Hóa đơn điện tử',
    category: 'finance',
    description: 'Liệt kê và tìm kiếm Hóa đơn điện tử (đã phát hành, chờ phát hành, thiếu phiếu thu chi).',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        status: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 30)));
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare('SELECT * FROM tax_hub_einvoices ORDER BY issued_at DESC, created_at DESC LIMIT 1500').all();
      const filtered = rows.filter((r) => {
        if (args.status && String(r.status || '') !== args.status) return false;
        if (needle) {
          const hay = normalizeText(`${r.invoice_number || ''} ${r.reference_code || ''} ${r.buyer_name || ''} ${r.buyer_tax_code || ''}`);
          if (!hay.includes(needle)) return false;
        }
        return true;
      });
      return {
        totalMatched: filtered.length,
        totalAmountVnd: filtered.reduce((s, r) => s + Number(r.total_amount || 0), 0),
        items: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          invoiceNumber: r.invoice_number,
          referenceCode: r.reference_code,
          buyerName: r.buyer_name,
          buyerTaxCode: r.buyer_tax_code,
          totalAmount: Number(r.total_amount || 0),
          status: r.status,
          cqtCode: r.cqt_code,
          issuedAt: r.issued_at,
          hasCashVoucher: Boolean(r.cash_transaction_id),
        })),
      };
    },
  },
  {
    name: 'hr_list_employees',
    label: 'Tra cứu danh sách nhân viên',
    category: 'hr',
    description: 'Tìm kiếm hồ sơ nhân viên theo tên, mã nhân viên, phòng ban, chức vụ hoặc trạng thái làm việc.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        department: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const needle = normalizeText(args.search || '');
      const deptNeedle = normalizeText(args.department || '');
      const rows = await db.prepare('SELECT * FROM employees ORDER BY updated_at DESC LIMIT 1000').all();
      const filtered = rows.filter((r) => {
        if (deptNeedle && !normalizeText(r.department || '').includes(deptNeedle)) return false;
        if (needle) {
          const hay = normalizeText(`${r.employee_code || ''} ${r.full_name || ''} ${r.email || ''} ${r.phone || ''} ${r.position || ''} ${r.department || ''}`);
          if (!hay.includes(needle)) return false;
        }
        return true;
      });
      return {
        totalMatched: filtered.length,
        employees: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          employeeCode: r.employee_code,
          fullName: r.full_name,
          email: r.email,
          phone: r.phone,
          department: r.department,
          position: r.position,
          status: r.status,
        })),
      };
    },
  },
  {
    name: 'crm_list_contacts',
    label: 'Tra cứu Khách hàng và Đối tác',
    category: 'crm',
    description: 'Tìm kiếm danh sách khách hàng, nhà cung cấp và đối tác trong CRM.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        contactType: { type: 'string', enum: ['all', 'customer', 'supplier', 'partner'] },
        limit: { type: 'number' },
      },
    },
    handler: async (args) => {
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare('SELECT * FROM crm_contacts ORDER BY updated_at DESC LIMIT 1000').all();
      const filtered = rows.filter((r) => {
        if (args.contactType && args.contactType !== 'all' && r.contact_type !== args.contactType) return false;
        if (needle) {
          const hay = normalizeText(`${r.code || ''} ${r.name || ''} ${r.tax_code || ''} ${r.phone || ''} ${r.email || ''}`);
          if (!hay.includes(needle)) return false;
        }
        return true;
      });
      return {
        totalMatched: filtered.length,
        contacts: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          contactType: r.contact_type,
          taxCode: r.tax_code,
          phone: r.phone,
          email: r.email,
          industry: r.industry,
        })),
      };
    },
  },
  {
    name: 'crm_create_contact',
    label: 'Thêm Khách hàng / Đối tác mới',
    category: 'crm',
    description: 'Tạo mới hồ sơ khách hàng, nhà cung cấp hoặc đối tác trong hệ thống CRM.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        contactType: { type: 'string', enum: ['customer', 'supplier', 'partner'] },
        taxCode: { type: 'string' },
        phone: { type: 'string' },
        email: { type: 'string' },
        contactPerson: { type: 'string' },
      },
      required: ['name'],
    },
    handler: async (args, context) => {
      return callInternalErpApi(context, {
        method: 'POST',
        path: '/crm/contacts',
        body: {
          name: args.name,
          contactType: args.contactType || 'customer',
          taxCode: args.taxCode || '',
          phone: args.phone || '',
          email: args.email || '',
          contactPerson: args.contactPerson || '',
        },
      });
    },
  },
  {
    name: 'tasks_list_and_create',
    label: 'Xem hoặc tạo Công việc / Kế hoạch',
    category: 'tasks',
    description: 'Liệt kê công việc hiện có (action="list") hoặc tạo công việc mới (action="create").',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'create'] },
        search: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string' },
        dueDate: { type: 'string' },
      },
      required: ['action'],
    },
    handler: async (args, context) => {
      if (args.action === 'create') {
        return callInternalErpApi(context, {
          method: 'POST',
          path: '/tasks',
          body: {
            title: args.title || 'Công việc mới từ AI Agent',
            description: args.description || '',
            priority: args.priority || 'Trung bình',
            dueDate: args.dueDate || undefined,
          },
        });
      }
      const needle = normalizeText(args.search || '');
      const rows = await db.prepare('SELECT * FROM tasks ORDER BY updated_at DESC LIMIT 200').all().catch(() => []);
      const filtered = needle
        ? rows.filter((r) => normalizeText(`${r.title || ''} ${r.description || ''} ${r.status || ''}`).includes(needle))
        : rows;
      return { totalMatched: filtered.length, tasks: filtered.slice(0, 40) };
    },
  },
  {
    name: 'erp_call_api',
    label: 'Gọi API ERP bất kỳ (Toàn quyền)',
    category: 'universal',
    description: 'Công cụ vạn năng gọi trực tiếp bất kỳ API nào của hệ thống ERP (GET, POST, PUT, PATCH, DELETE tới /api/v1/...) bằng quyền của người dùng hiện tại để thực hiện mọi tác vụ trên toàn bộ web.',
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
        path: { type: 'string', description: 'Đường dẫn API, ví dụ: /finance/bank-accounts hoặc /tax-hub/einvoices' },
        query: { type: 'object', description: 'Tham số query string' },
        body: { type: 'object', description: 'Dữ liệu JSON gửi lên (với POST/PUT/PATCH)' },
      },
      required: ['method', 'path'],
    },
    handler: async (args, context) => {
      return callInternalErpApi(context, args);
    },
  },
];

export function getPublicToolDescriptors() {
  return ERP_MCP_TOOLS.map((t) => ({
    name: t.name,
    label: t.label,
    category: t.category,
    description: t.description,
    inputSchema: t.inputSchema,
  }));
}

export async function executeMcpTool(name, args, context) {
  const tool = ERP_MCP_TOOLS.find((t) => t.name === name);
  if (!tool) {
    throw new Error(`Không tìm thấy MCP tool: ${name}`);
  }
  const startedAt = Date.now();
  try {
    const result = await tool.handler(args && typeof args === 'object' ? args : {}, context);
    return {
      ok: true,
      name: tool.name,
      label: tool.label,
      result,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      name: tool.name,
      label: tool.label,
      error: String(err?.message || err || 'Tool execution error'),
      durationMs: Date.now() - startedAt,
    };
  }
}

// === MCP API Key management for external clients (Claude Desktop, Cursor, Antigravity, Codex) ===

export async function listMcpApiKeys(ownerId) {
  const rows = await db.prepare(
    'SELECT id, name, key_prefix, scopes_json, is_active, last_used_at, created_at FROM ai_mcp_api_keys WHERE owner_id = ? ORDER BY created_at DESC',
  ).all(ownerId);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.key_prefix,
    scopes: safeJsonParse(r.scopes_json, ['*']),
    isActive: Boolean(r.is_active),
    lastUsedAt: r.last_used_at || '',
    createdAt: r.created_at,
  }));
}

export async function createMcpApiKey(ownerId, name) {
  const cleanName = String(name || 'MCP Client Key').trim().slice(0, 100);
  const rawKey = `kiyo_mcp_${crypto.randomBytes(24).toString('base64url')}`;
  const keyPrefix = `${rawKey.slice(0, 16)}...`;
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const id = crypto.randomUUID();
  const ts = nowIso();
  await db.prepare(`
    INSERT INTO ai_mcp_api_keys (id, owner_id, name, key_prefix, key_hash, scopes_json, is_active, last_used_at, created_at)
    VALUES (?, ?, ?, ?, ?, '["*"]', 1, '', ?)
  `).run(id, ownerId, cleanName, keyPrefix, keyHash, ts);
  return {
    id,
    name: cleanName,
    keyPrefix,
    apiKey: rawKey,
    createdAt: ts,
  };
}

export async function revokeMcpApiKey(ownerId, id) {
  const res = await db.prepare('DELETE FROM ai_mcp_api_keys WHERE id = ? AND owner_id = ?').run(id, ownerId);
  return (res.changes || 0) > 0;
}

export async function authenticateMcpBearerKey(authHeader) {
  const m = /^Bearer\s+(kiyo_mcp_\S+)$/i.exec(String(authHeader || '').trim());
  if (!m) return null;
  const keyHash = crypto.createHash('sha256').update(m[1]).digest('hex');
  const row = await db.prepare('SELECT * FROM ai_mcp_api_keys WHERE key_hash = ? AND is_active = 1').get(keyHash);
  if (!row) return null;
  await db.prepare('UPDATE ai_mcp_api_keys SET last_used_at = ? WHERE id = ?').run(nowIso(), row.id);
  const user = await db.prepare('SELECT id, email, full_name, role FROM users WHERE id = ?').get(row.owner_id);
  return user || null;
}

// === Standard MCP JSON-RPC 2.0 Handler (POST /api/v1/mcp) ===

export async function handleMcpJsonRpc(rpcBody, context) {
  const id = rpcBody?.id ?? null;
  const method = String(rpcBody?.method || '').trim();
  const params = rpcBody?.params || {};

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: 'kiyovn-erp-mcp', version: '1.0.0' },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: ERP_MCP_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          { uri: 'erp://overview', name: 'Tổng quan doanh nghiệp KIYOVN ERP', mimeType: 'application/json' },
          { uri: 'erp://collections', name: 'Danh mục phân hệ & kho dữ liệu ERP', mimeType: 'application/json' },
        ],
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '').trim();
    const toolArgs = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const exec = await executeMcpTool(toolName, toolArgs, context);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(exec.ok ? exec.result : { error: exec.error }, null, 2) }],
        isError: !exec.ok,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}
