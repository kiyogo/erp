import { loadPrepaids } from './prepaidRules.mjs';

function parseJsonObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value || {};
}

// Dùng chung nguồn dữ liệu cho KT-11N, API kiểm tra sổ và Vico.
export async function loadBooksAuditData(db, from, to) {
  const [glRows, cashRows, bankRows, docRows, invRows, invTxRows, assetRows, prepRows, defRows, outInvRows, inInvRows, costRows, links, equityRows, profile] = await Promise.all([
    db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
    db.prepare('SELECT id, code, transaction_type AS type, source, amount, status, transaction_date FROM finance_cash_transactions').all(),
    db.prepare('SELECT id, bank_name FROM finance_bank_accounts').all(),
    db.prepare('SELECT id, code, document_type, subtype, partner_name, tax_code, document_date, due_date, amount, vat_amount, paid_amount, status FROM finance_documents').all(),
    db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory'").all(),
    db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory_transactions'").all(),
    db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_items'").all(),
    loadPrepaids(db),
    db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_deferred_revenue'").all(),
    db.prepare("SELECT id, invoice_series, invoice_number, issued_date, vat_amount, total_amount, status, adjustment_type, parent_einvoice_id FROM tax_hub_einvoices WHERE status NOT IN ('cancelled', 'voided_draft')").all(),
    db.prepare('SELECT id, invoice_series, invoice_number, invoice_date, seller_name, seller_tax_code, subtotal_amount, vat_amount, total_amount, payment_method, status FROM finance_input_einvoices WHERE status <> \'cancelled\'').all(),
    db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_costing'").all(),
    db.prepare(`SELECT source_type, source_id, target_type, target_id FROM document_links
      WHERE status = 'active' AND ((source_type = 'finance_document' AND target_type = 'tax_hub_einvoice')
        OR (target_type = 'finance_document' AND source_type = 'tax_hub_einvoice'))`).all(),
    db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_equity'").all(),
    db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile'").get(),
  ]);
  const { legalForm, accountingRegime } = parseJsonObject(profile?.setting_value);
  return {
    links, legalForm, accountingRegime,
    shareholders: equityRows.map(r => parseJsonObject(r.payload_json)),
    from,
    to,
    glEntries: glRows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key })),
    cashVouchers: cashRows,
    bankAccounts: bankRows,
    documents: docRows.map((d) => ({
      key: d.id,
      code: d.code,
      documentType: d.document_type,
      subtype: d.subtype,
      partnerName: d.partner_name,
      taxCode: d.tax_code,
      documentDate: d.document_date,
      dueDate: d.due_date,
      amount: Number(d.amount || 0),
      vatAmount: Number(d.vat_amount || 0),
      paidAmount: Number(d.paid_amount || 0),
      status: d.status,
    })),
    inventoryItems: invRows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key })),
    inventoryVouchers: invTxRows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key })),
    assets: assetRows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key })),
    prepaids: prepRows,
    deferredRevenues: defRows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key })),
    outputEInvoices: outInvRows,
    inputEInvoices: inInvRows.map((inv) => ({
      key: inv.id,
      invoiceSeries: inv.invoice_series,
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.invoice_date,
      sellerName: inv.seller_name,
      sellerTaxCode: inv.seller_tax_code,
      subtotalAmount: Number(inv.subtotal_amount || 0),
      vatAmount: Number(inv.vat_amount || 0),
      totalAmount: Number(inv.total_amount || 0),
      paymentMethod: inv.payment_method,
      status: inv.status,
    })),
    costingRecords: costRows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key })),
  };
}
