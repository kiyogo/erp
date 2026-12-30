// Shared helper to keep open GTGT tax obligations synchronized with posted output and deductible input e-invoices.
import db from './db.mjs';

function safeJson(raw, fallback = {}) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export async function syncOpenVatTaxObligations(dbConn = db, affectedDates = []) {
  const cleanDates = (Array.isArray(affectedDates) ? affectedDates : [affectedDates])
    .map((d) => String(d || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

  const openTaxRows = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_tax'").all().catch(() => []);
  if (!openTaxRows || openTaxRows.length === 0) return { updatedCount: 0, obligations: [] };

  const gtgtRows = openTaxRows.filter((tr) => {
    const tp = safeJson(tr.payload_json, {});
    if (!tp || !String(tp.taxType || '').includes('GTGT')) return false;
    if (/đã nộp|hoàn thành|đã hủy/i.test(String(tp.status || ''))) return false;
    const pStart = String(tp.periodStart || '').slice(0, 10);
    const pEnd = String(tp.periodEnd || '').slice(0, 10);
    if (!pStart || !pEnd) return false;
    if (cleanDates.length === 0) return true;
    return cleanDates.some((dt) => dt >= pStart && dt <= pEnd);
  });
  if (gtgtRows.length === 0) return { updatedCount: 0, obligations: [] };

  const [outEinvs, inEinvs] = await Promise.all([
    dbConn.prepare("SELECT vat_amount, issued_date FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted')").all().catch(() => []),
    dbConn.prepare("SELECT vat_amount, invoice_date FROM finance_input_einvoices WHERE status = 'posted' AND deductible_vat = 1").all().catch(() => []),
  ]);

  const now = new Date().toISOString();
  const updated = [];
  for (const tr of gtgtRows) {
    const tp = safeJson(tr.payload_json, {});
    const pStart = String(tp.periodStart || '').slice(0, 10);
    const pEnd = String(tp.periodEnd || '').slice(0, 10);
    const outVat = outEinvs
      .filter((e) => { const d = String(e.issued_date || '').slice(0, 10); return d >= pStart && d <= pEnd; })
      .reduce((s, e) => s + Math.round(Number(e.vat_amount || 0)), 0);
    const inVat = inEinvs
      .filter((e) => { const d = String(e.invoice_date || '').slice(0, 10); return d >= pStart && d <= pEnd; })
      .reduce((s, e) => s + Math.round(Number(e.vat_amount || 0)), 0);
    const netVat = Math.max(0, outVat - inVat);
    if (
      Math.round(Number(tp.outputVat || 0)) !== outVat
      || Math.round(Number(tp.inputVat || 0)) !== inVat
      || Math.round(Number(tp.amountPayable || 0)) !== netVat
    ) {
      tp.outputVat = outVat;
      tp.inputVat = inVat;
      tp.amountPayable = netVat;
      tp.amount = netVat;
      await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(tp), now, tr.id);
      updated.push({ code: tp.code, period: tp.period, outVat, inVat, netVat });
    }
  }
  return { updatedCount: updated.length, obligations: updated };
}
