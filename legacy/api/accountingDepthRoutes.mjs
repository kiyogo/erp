import { randomUUID } from 'node:crypto';
import {
  buildDepositEscrowEntry,
  classifyEquityInvestmentAccount,
  computeBadDebtProvision2293,
  computeCip241Capitalization,
  computeEquityCorporateAction,
  computeGoodsInTransitReceipt,
  computeTermDepositAction,
  computeUnevenRmaExchange,
  splitPurchaseDiscountBigInt,
} from './tradeAndAssetDepthEngine.mjs';
import {
  ARCHIVE_RETENTION_CLASSES,
  buildPriorPeriodErrorVas29,
  buildSpecialVoucherEntry,
  classifyArchiveRetention,
  COMPLIANCE_REQUIRED_CHECKLIST,
  computeConsolidationWithNciGoodwill,
  computeDeferredTaxVas17,
  computeInvestmentProvision2292,
  computeRelatedPartyEbitdaCap,
  computeWarrantyProvision3521,
  evaluateComplianceDossierTransition,
  reconcileIntercompanyPairs,
} from './provisionsTaxComplianceEngine.mjs';
import {
  buildHtkkXml,
  calculateCitProjection,
  getActiveTaxPolicy,
  defaultTaxPolicy,
  evaluateInputVatEligibility,
  validateHtkkXml,
} from './taxPolicyEngine.mjs';
import {
  computeThreeWayVatReconciliation,
  computeVatClosingNetting,
  vatPeriodRange,
} from './vatClosingAndReconcile.mjs';
import { allocateBigInt } from './tradeAndLoanDepthEngine.mjs';

const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;

const parseJsonObject = (raw) => {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const sumLines = (lines) => {
  let debit = 0;
  let credit = 0;
  for (const l of lines) {
    debit += Math.round(Number(l.debit || 0));
    credit += Math.round(Number(l.credit || 0));
  }
  return { debit, credit };
};

export async function handleAccountingDepthRoutes(request, response, resource, url, deps) {
  const {
    db,
    now,
    todayInVietnam,
    readJson,
    sendJson,
    HttpError,
    requireUser,
    requireAdmin,
    requireAccountingProfile,
    requireOpenLedgerPeriod,
    writeAudit,
  } = deps;

  const listScope = async (scope, limit = 300) => {
    const sql = 'SELECT record_key, payload_json, created_at, updated_at FROM collection_records WHERE scope = ? ORDER BY created_at DESC';
    const rows = limit === null ? await db.prepare(sql).all(scope) : await db.prepare(sql + ' LIMIT ?').all(scope, limit);
    return rows.map((r) => ({ ...parseJsonObject(r.payload_json), key: r.record_key, createdAt: r.created_at, updatedAt: r.updated_at }));
  };

  const getScopeOne = async (scope, key) => {
    const row = await db
      .prepare('SELECT record_key, payload_json, created_at, updated_at FROM collection_records WHERE scope = ? AND record_key = ?')
      .get(scope, key);
    if (!row) return null;
    return { ...parseJsonObject(row.payload_json), key: row.record_key, createdAt: row.created_at, updatedAt: row.updated_at };
  };

  const insertScope = async (scope, key, actorId, record, ts) => {
    await db
      .prepare('INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), scope, key, actorId, JSON.stringify(record), ts, ts);
  };

  const updateScope = async (scope, key, record, ts) => {
    await db
      .prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
      .run(JSON.stringify(record), ts, scope, key);
  };

  const postGlEntry = async ({ actor, entryDate, voucherCode, description, glLines, sourceModule, sourceReference, extra = {} }) => {
    if (!Array.isArray(glLines) || glLines.length === 0) return null;
    const { debit, credit } = sumLines(glLines);
    if (debit <= 0 || debit !== credit) {
      throw new HttpError(422, `Bút toán Sổ Cái không cân đối (Nợ ${debit} khác Có ${credit}).`);
    }
    const profile = await requireAccountingProfile();
    await requireOpenLedgerPeriod(entryDate, profile);
    if (sourceModule && sourceReference) {
      const existingGlRows = await listScope('finance_general_ledger', 1000);
      const duplicate = existingGlRows.find((row) =>
        String(row.sourceModule || '') === String(sourceModule)
        && String(row.sourceReference || '') === String(sourceReference)
        && !/hủy|đảo|nháp/i.test(String(row.status || '')),
      );
      if (duplicate) {
        throw new HttpError(409, `Chứng từ nguồn ${sourceModule}:${sourceReference} đã được ghi Sổ Cái (${duplicate.voucherCode || duplicate.key}), chặn hạch toán trùng.`);
      }
    }
    const glKey = randomUUID();
    const ts = now();
    const firstDebit = glLines.find((l) => Number(l.debit || 0) > 0)?.account || '';
    const firstCredit = glLines.find((l) => Number(l.credit || 0) > 0)?.account || '';
    const glRecord = {
      key: glKey,
      voucherCode,
      entryDate,
      description,
      debitAccount: firstDebit,
      creditAccount: firstCredit,
      amount: debit,
      lines: glLines,
      author: actor.name,
      status: 'Đã ghi sổ cái',
      sourceModule,
      sourceReference,
      ...extra,
    };
    await insertScope('finance_general_ledger', glKey, actor.id, glRecord, ts);
    return glRecord;
  };

  // =========================================================================
  // #10 Goods in Transit (TK 151) & #12 Purchase Discount Split
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/purchases/goods-in-transit') {
    await requireUser(request);
    const items = await listScope('finance_goods_in_transit');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/purchases/goods-in-transit') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 32 * 1024);
    const entryDate = String(body.invoiceDate || todayInVietnam()).slice(0, 10);
    const supplierName = String(body.supplierName || '').trim();
    const itemName = String(body.itemName || '').trim();
    const quantity = Number(body.quantity || 0);
    const amountVnd = Math.round(Number(body.amountVnd || 0));
    const vatVnd = Math.max(0, Math.round(Number(body.vatVnd || 0)));
    if (!supplierName || !itemName || quantity <= 0 || amountVnd <= 0) {
      throw new HttpError(422, 'Cần nhập đầy đủ nhà cung cấp, tên hàng hóa, số lượng và giá trị trước thuế > 0.');
    }
    const key = randomUUID();
    const code = String(body.code || `HD151-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`).trim();
    const ts = now();
    const glLines = [
      { account: '151', debit: amountVnd, credit: 0, note: `Hàng mua đang đi đường ${code}: ${itemName}` },
      ...(vatVnd > 0 ? [{ account: '1331', debit: vatVnd, credit: 0, note: `Thuế GTGT đầu vào hàng đi đường ${code}` }] : []),
      { account: String(body.payableAccount || '331').trim() || '331', debit: 0, credit: amountVnd + vatVnd, note: `Phải trả ${supplierName}` },
    ];
    const glRecord = body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: `Ghi nhận hàng đang đi đường TK 151 - ${itemName} (${supplierName})`,
          glLines,
          sourceModule: 'goods_in_transit_151',
          sourceReference: key,
        })
      : null;

    const record = {
      key,
      code,
      invoiceNo: String(body.invoiceNo || '').trim(),
      invoiceDate: entryDate,
      titleTransferDate: String(body.titleTransferDate || entryDate).slice(0, 10),
      supplierId: String(body.supplierId || '').trim(),
      supplierName,
      itemKey: String(body.itemKey || '').trim(),
      itemName,
      unit: String(body.unit || 'Cái').trim(),
      quantity,
      receivedQty: 0,
      remainingQty: quantity,
      amountVnd,
      vatVnd,
      receivedAmountVnd: 0,
      remainingAmountVnd: amountVnd,
      transitAccount: '151',
      inventoryAccount: String(body.inventoryAccount || '1561').trim() || '1561',
      status: 'Đang đi đường',
      receipts: [],
      glVoucherCode: glRecord?.voucherCode || '',
      createdBy: actor.name,
    };
    await insertScope('finance_goods_in_transit', key, actor.id, record, ts);
    await writeAudit(actor, 'finance.goods_in_transit.create', code, `${itemName} - ${amountVnd}đ`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  const gitReceiveMatch = /^\/finance\/purchases\/goods-in-transit\/([^/]+)\/receive$/.exec(resource);
  if (request.method === 'POST' && gitReceiveMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(gitReceiveMatch[1]);
    const existing = await getScopeOne('finance_goods_in_transit', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy hồ sơ hàng đi đường TK 151.');
    const body = await readJson(request, 16 * 1024);
    const receiveDate = String(body.receiveDate || todayInVietnam()).slice(0, 10);
    const calc = computeGoodsInTransitReceipt({
      record: existing,
      receiveQty: body.receiveQty,
      receiveDate,
      warehouse: body.warehouse || 'Kho chính',
    });
    if (!calc.ok) throw new HttpError(422, calc.error);

    const voucherCode = `NK151-${receiveDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const glRecord = await postGlEntry({
      actor,
      entryDate: receiveDate,
      voucherCode,
      description: `Nhập kho hàng đi đường ${existing.code} (${calc.receipt.quantity} ${existing.unit})`,
      glLines: calc.glLines,
      sourceModule: 'goods_in_transit_receive',
      sourceReference: `${key}:${voucherCode}`,
    });
    const updated = {
      ...existing,
      receivedQty: calc.nextReceivedQty,
      receivedAmountVnd: calc.nextReceivedAmountVnd,
      remainingQty: calc.nextRemainingQty,
      remainingAmountVnd: calc.nextRemainingAmountVnd,
      status: calc.nextStatus,
      receipts: [
        ...(Array.isArray(existing.receipts) ? existing.receipts : []),
        { ...calc.receipt, glVoucherCode: glRecord?.voucherCode || '' },
      ],
    };
    await updateScope('finance_goods_in_transit', key, updated, now());
    await writeAudit(actor, 'finance.goods_in_transit.receive', existing.code, `Nhập ${calc.receipt.quantity}, còn ${calc.nextRemainingQty}`);
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/purchases/discount-split-preview') {
    await requireUser(request);
    const body = await readJson(request, 32 * 1024);
    const result = splitPurchaseDiscountBigInt({
      netDiscountVnd: body.netDiscountVnd,
      vatDiscountVnd: body.vatDiscountVnd || 0,
      lines: body.lines || [],
    });
    if (!result.ok) throw new HttpError(422, result.error);
    sendJson(response, 200, result);
    return true;
  }

  // =========================================================================
  // #43 Bad Debt Dossier & Allowance (TK 2293)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/debt/bad-debt-dossiers') {
    await requireUser(request);
    const items = await listScope('finance_bad_debt_dossiers');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/debt/bad-debt-dossiers') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 32 * 1024);
    const partnerName = String(body.partnerName || '').trim();
    const grossReceivableVnd = Math.round(Number(body.grossReceivableVnd || 0));
    if (!partnerName || grossReceivableVnd <= 0) {
      throw new HttpError(422, 'Cần nhập khách hàng và số dư nợ gốc > 0.');
    }
    const calc = computeBadDebtProvision2293({
      grossReceivableVnd,
      collateralValueVnd: body.collateralValueVnd || 0,
      overdueDays: body.overdueDays || 0,
      existingAllowanceVnd: 0,
      isBankruptOrDissolved: Boolean(body.isBankruptOrDissolved),
      evidence: body.evidence || {},
      customAccountingRatePct: body.customAccountingRatePct,
    });
    const key = randomUUID();
    const code = `NKD-${todayInVietnam().replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const ts = now();
    const record = {
      key,
      code,
      partnerId: String(body.partnerId || '').trim(),
      partnerName,
      invoiceReference: String(body.invoiceReference || '').trim(),
      dueDate: String(body.dueDate || '').slice(0, 10),
      evidence: {
        hasContract: Boolean(body.evidence?.hasContract),
        hasDebtConfirmation: Boolean(body.evidence?.hasDebtConfirmation),
        hasDemandNotice: Boolean(body.evidence?.hasDemandNotice),
      },
      isBankruptOrDissolved: Boolean(body.isBankruptOrDissolved),
      ...calc,
      currentAllowanceVnd: 0,
      recoveredTotalVnd: 0,
      status: 'Đang theo dõi',
      history: [],
      createdBy: actor.name,
    };
    await insertScope('finance_bad_debt_dossiers', key, actor.id, record, ts);
    await writeAudit(actor, 'finance.bad_debt.create', code, `${partnerName} - ${grossReceivableVnd}đ`);
    sendJson(response, 201, { item: record });
    return true;
  }

  const badDebtActionMatch = /^\/finance\/debt\/bad-debt-dossiers\/([^/]+)\/action$/.exec(resource);
  if (request.method === 'POST' && badDebtActionMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(badDebtActionMatch[1]);
    const existing = await getScopeOne('finance_bad_debt_dossiers', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy hồ sơ nợ khó đòi.');
    const body = await readJson(request, 16 * 1024);
    const actionType = String(body.action || 'provision'); // provision | write_off | recover
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const voucherCode = `DP2293-${entryDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;

    let glLines = [];
    let nextStatus = existing.status;
    let nextAllowance = Number(existing.currentAllowanceVnd || 0);
    let nextRecovered = Number(existing.recoveredTotalVnd || 0);
    let actionNote = '';

    if (actionType === 'provision') {
      const recalc = computeBadDebtProvision2293({
        grossReceivableVnd: existing.grossReceivableVnd,
        collateralValueVnd: existing.collateralValueVnd,
        overdueDays: body.overdueDays ?? existing.overdueDays,
        existingAllowanceVnd: nextAllowance,
        isBankruptOrDissolved: existing.isBankruptOrDissolved,
        evidence: existing.evidence || {},
      });
      if (recalc.glLines.length === 0) throw new HttpError(422, 'Số dư dự phòng TK 2293 đã khớp mức cần trích lập, không phát sinh chênh lệch.');
      glLines = recalc.glLines;
      nextAllowance = recalc.requiredAccountingVnd;
      actionNote = recalc.deltaVnd > 0 ? `Trích lập thêm ${recalc.deltaVnd}đ` : `Hoàn nhập ${Math.abs(recalc.deltaVnd)}đ`;
    } else if (actionType === 'write_off') {
      const gross = Number(existing.grossReceivableVnd || 0);
      const use2293 = Math.min(gross, nextAllowance);
      const exp642 = Math.max(0, gross - use2293);
      if (use2293 > 0) glLines.push({ account: '2293', debit: use2293, credit: 0, note: `Xóa sổ nợ khó đòi ${existing.code} từ nguồn dự phòng` });
      if (exp642 > 0) glLines.push({ account: '642', debit: exp642, credit: 0, note: `Phần xóa sổ nợ khó đòi vượt dự phòng (${existing.code})` });
      glLines.push({ account: '131', debit: 0, credit: gross, note: `Xóa sổ công nợ phải thu khó đòi ${existing.partnerName}` });
      nextAllowance = Math.max(0, nextAllowance - use2293);
      nextStatus = 'Đã xóa sổ (theo dõi ngoài bảng)';
      actionNote = `Xóa sổ nợ gốc ${gross}đ (2293: ${use2293}đ, 642: ${exp642}đ)`;
    } else if (actionType === 'recover') {
      const amount = Math.round(Number(body.amountVnd || 0));
      if (amount <= 0) throw new HttpError(422, 'Số tiền thu hồi nợ đã xóa sổ phải lớn hơn 0.');
      glLines = [
        { account: String(body.bankAccountGl || '1121'), debit: amount, credit: 0, note: `Thu hồi nợ khó đòi đã xóa sổ (${existing.partnerName})` },
        { account: '711', debit: 0, credit: amount, note: 'Ghi nhận thu nhập khác từ thu hồi nợ đã xóa sổ' },
      ];
      nextRecovered += amount;
      actionNote = `Thu hồi sau xóa sổ ${amount}đ`;
    } else {
      throw new HttpError(422, 'Hành động xử lý nợ khó đòi không hợp lệ.');
    }

    const glRecord = await postGlEntry({
      actor,
      entryDate,
      voucherCode,
      description: `Xử lý nợ khó đòi ${existing.code} (${existing.partnerName}): ${actionNote}`,
      glLines,
      sourceModule: 'bad_debt_2293',
      sourceReference: `${key}:${voucherCode}`,
    });
    const updated = {
      ...existing,
      currentAllowanceVnd: nextAllowance,
      recoveredTotalVnd: nextRecovered,
      status: nextStatus,
      history: [
        ...(Array.isArray(existing.history) ? existing.history : []),
        { date: entryDate, action: actionType, note: actionNote, glVoucherCode: glRecord?.voucherCode || '' },
      ],
    };
    await updateScope('finance_bad_debt_dossiers', key, updated, now());
    await writeAudit(actor, 'finance.bad_debt.action', existing.code, actionNote);
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  // =========================================================================
  // #69 Term Deposits (TK 1281)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/treasury/term-deposits') {
    await requireUser(request);
    const items = await listScope('finance_term_deposits', null);
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/treasury/term-deposits') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const bankName = String(body.bankName || '').trim();
    const principalVnd = Math.round(Number(body.principalVnd || 0));
    const startDate = String(body.startDate || todayInVietnam()).slice(0, 10);
    const maturityDate = String(body.maturityDate || '').slice(0, 10);
    const annualRatePct = Number(body.annualRatePct || 0);
    if (!bankName || !Number.isSafeInteger(principalVnd) || principalVnd <= 0 || !validDate(startDate) || !validDate(maturityDate) || maturityDate <= startDate) {
      throw new HttpError(422, 'Cần nhập ngân hàng, số tiền gốc > 0 và ngày đáo hạn.');
    }
    const key = randomUUID();
    const code = String(body.contractNo || `TG1281-${startDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`).trim();
    const bankGl = String(body.bankAccountGl || '1121').trim() || '1121';
    const glRecord = body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate: startDate,
          voucherCode: code,
          description: `Mở sổ tiền gửi có kỳ hạn TK 1281 tại ${bankName}`,
          glLines: [
            { account: '1281', debit: principalVnd, credit: 0, note: `Gửi tiền có kỳ hạn ${code} (${annualRatePct}%/năm)` },
            { account: bankGl, debit: 0, credit: principalVnd, note: `Chuyển tiền mở sổ tiền gửi kỳ hạn tại ${bankName}` },
          ],
          sourceModule: 'term_deposit_1281',
          sourceReference: key,
        })
      : null;

    const record = {
      key,
      code,
      bankName,
      bankAccountKey: String(body.bankAccountKey || '').trim(),
      principalVnd,
      initialPrincipalVnd: principalVnd,
      annualRatePct,
      earlyRatePct: Number(body.earlyRatePct ?? 0.2),
      dayBase: Number(body.dayBase) === 360 ? 360 : 365,
      startDate,
      maturityDate,
      accruedInterestVnd: 0,
      status: 'Đang gửi',
      events: [],
      glVoucherCode: glRecord?.voucherCode || '',
      createdBy: actor.name,
    };
    await insertScope('finance_term_deposits', key, actor.id, record, now());
    await writeAudit(actor, 'finance.term_deposit.create', code, `${bankName} - ${principalVnd}đ`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  const termDepositActionMatch = /^\/finance\/treasury\/term-deposits\/([^/]+)\/action$/.exec(resource);
  if (request.method === 'POST' && termDepositActionMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(termDepositActionMatch[1]);
    const existing = await getScopeOne('finance_term_deposits', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy hợp đồng tiền gửi kỳ hạn.');
    const body = await readJson(request, 16 * 1024);
    const actionDate = String(body.actionDate || todayInVietnam()).slice(0, 10);
    if (body.action === 'rollover' && (!validDate(body.nextMaturityDate) || body.nextMaturityDate <= actionDate)) {
      throw new HttpError(422, 'Ngày đáo hạn mới phải sau ngày tái tục.');
    }
    const calc = computeTermDepositAction({
      principalVnd: existing.principalVnd,
      annualRatePct: existing.annualRatePct,
      earlyRatePct: existing.earlyRatePct,
      startDate: existing.startDate,
      actionDate,
      dayBase: existing.dayBase,
      accruedInterestVnd: existing.accruedInterestVnd,
      action: body.action,
      bankAccountGl: body.bankAccountGl || '1121',
    });
    if (!calc.ok) throw new HttpError(422, calc.error);
    const voucherCode = `TG-${actionDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const glRecord = calc.glLines.length > 0
      ? await postGlEntry({
          actor,
          entryDate: actionDate,
          voucherCode,
          description: `Xử lý tiền gửi kỳ hạn ${existing.code} (${body.action})`,
          glLines: calc.glLines,
          sourceModule: 'term_deposit_1281',
          sourceReference: `${key}:${voucherCode}`,
        })
      : null;

    const updated = {
      ...existing,
      principalVnd: calc.nextPrincipalVnd,
      accruedInterestVnd: calc.nextAccruedVnd,
      startDate: body.action === 'rollover' ? actionDate : existing.startDate,
      maturityDate: body.action === 'rollover' && body.nextMaturityDate ? String(body.nextMaturityDate).slice(0, 10) : existing.maturityDate,
      status: calc.nextStatus,
      events: [
        ...(Array.isArray(existing.events) ? existing.events : []),
        { date: actionDate, action: body.action, previousMaturityDate: existing.maturityDate, interestVnd: calc.totalInterestVnd, glVoucherCode: glRecord?.voucherCode || '' },
      ],
    };
    await updateScope('finance_term_deposits', key, updated, now());
    await writeAudit(actor, 'finance.term_deposit.action', existing.code, `${body.action} - lãi ${calc.totalInterestVnd}đ`);
    sendJson(response, 200, { item: updated, glRecord, calc });
    return true;
  }

  // =========================================================================
  // #124 Equity Investments (221/222/2281) & #125-#126 Share Transfer / Capital Actions
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/investments/equity') {
    await requireUser(request);
    const items = await listScope('finance_equity_investments');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/investments/equity') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const investeeName = String(body.investeeName || '').trim();
    const costBasisVnd = Math.round(Number(body.costBasisVnd || 0));
    const votingPct = Number(body.votingPct || 0);
    const entryDate = String(body.investmentDate || todayInVietnam()).slice(0, 10);
    if (!investeeName || costBasisVnd <= 0) throw new HttpError(422, 'Cần nhập tên đơn vị nhận đầu tư và giá gốc đầu tư > 0.');

    const classification = classifyEquityInvestmentAccount(votingPct);
    const key = randomUUID();
    const code = `DT${classification.account}-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: `Góp vốn đầu tư vào ${investeeName} (${votingPct}% - TK ${classification.account})`,
          glLines: [
            { account: classification.account, debit: costBasisVnd, credit: 0, note: `${classification.category}: ${investeeName}` },
            { account: String(body.bankAccountGl || '1121'), debit: 0, credit: costBasisVnd, note: `Chi tiền góp vốn vào ${investeeName}` },
          ],
          sourceModule: 'equity_investment',
          sourceReference: key,
        })
      : null;

    const record = {
      key,
      code,
      investeeId: String(body.investeeId || '').trim(),
      investeeName,
      taxCode: String(body.taxCode || '').trim(),
      votingPct,
      account: classification.account,
      category: classification.category,
      costBasisVnd,
      dividendsReceivedVnd: 0,
      investmentDate: entryDate,
      status: 'Đang nắm giữ',
      glVoucherCode: glRecord?.voucherCode || '',
      events: [],
      createdBy: actor.name,
    };
    await insertScope('finance_equity_investments', key, actor.id, record, now());
    await writeAudit(actor, 'finance.equity_investment.create', code, `${investeeName} - ${costBasisVnd}đ`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  const invActionMatch = /^\/finance\/investments\/equity\/([^/]+)\/action$/.exec(resource);
  if (request.method === 'POST' && invActionMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(invActionMatch[1]);
    const existing = await getScopeOne('finance_equity_investments', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy khoản đầu tư góp vốn.');
    const body = await readJson(request, 16 * 1024);
    const actionDate = String(body.actionDate || todayInVietnam()).slice(0, 10);
    const amountVnd = Math.round(Number(body.amountVnd || 0));
    if (amountVnd <= 0) throw new HttpError(422, 'Giá trị giao dịch đầu tư phải lớn hơn 0.');
    const voucherCode = `DT-${actionDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    let glLines = [];
    let nextStatus = existing.status;
    let nextDividends = Number(existing.dividendsReceivedVnd || 0);

    if (body.action === 'dividend') {
      glLines = [
        { account: String(body.bankAccountGl || '1121'), debit: amountVnd, credit: 0, note: `Nhận cổ tức, lợi nhuận được chia từ ${existing.investeeName}` },
        { account: '515', debit: 0, credit: amountVnd, note: 'Doanh thu hoạt động tài chính từ cổ tức, lợi nhuận được chia' },
      ];
      nextDividends += amountVnd;
    } else if (body.action === 'dispose') {
      const cost = Number(existing.costBasisVnd || 0);
      glLines.push({ account: String(body.bankAccountGl || '1121'), debit: amountVnd, credit: 0, note: `Thu tiền thanh lý/chuyển nhượng khoản đầu tư ${existing.investeeName}` });
      glLines.push({ account: existing.account || '2281', debit: 0, credit: cost, note: `Ghi giảm giá gốc khoản đầu tư ${existing.code}` });
      if (amountVnd > cost) {
        glLines.push({ account: '515', debit: 0, credit: amountVnd - cost, note: 'Lãi chuyển nhượng khoản đầu tư tài chính' });
      } else if (cost > amountVnd) {
        glLines.push({ account: '635', debit: cost - amountVnd, credit: 0, note: 'Lỗ chuyển nhượng khoản đầu tư tài chính' });
      }
      nextStatus = 'Đã thoái vốn';
    } else {
      throw new HttpError(422, 'Hành động đầu tư không hợp lệ (dividend hoặc dispose).');
    }

    const glRecord = await postGlEntry({
      actor,
      entryDate: actionDate,
      voucherCode,
      description: `${body.action === 'dividend' ? 'Nhận cổ tức' : 'Thoái vốn'} ${existing.investeeName}`,
      glLines,
      sourceModule: 'equity_investment',
      sourceReference: `${key}:${voucherCode}`,
    });
    const updated = {
      ...existing,
      dividendsReceivedVnd: nextDividends,
      status: nextStatus,
      events: [...(Array.isArray(existing.events) ? existing.events : []), { date: actionDate, action: body.action, amountVnd, glVoucherCode: glRecord?.voucherCode || '' }],
    };
    await updateScope('finance_equity_investments', key, updated, now());
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  if (request.method === 'GET' && resource === '/finance/equity/corporate-actions') {
    await requireUser(request);
    const items = await listScope('finance_equity_events');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/equity/corporate-actions') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const eventDate = String(body.eventDate || todayInVietnam()).slice(0, 10);
    const calc = computeEquityCorporateAction({
      eventType: body.eventType,
      companyType: body.companyType || 'JSC',
      amountVnd: body.amountVnd,
      parValueVnd: body.parValueVnd,
      costBasisVnd: body.costBasisVnd,
      isIndividualRecipient: body.isIndividualRecipient !== false,
      bankAccountGl: body.bankAccountGl || '1121',
    });
    if (!calc.ok) throw new HttpError(422, calc.error);

    const key = randomUUID();
    const code = `VCSH-${eventDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = calc.glLines.length > 0 && body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate: eventDate,
          voucherCode: code,
          description: String(body.description || `Nghiệp vụ vốn chủ sở hữu (${body.eventType})`),
          glLines: calc.glLines,
          sourceModule: 'equity_corporate_action',
          sourceReference: key,
        })
      : null;

    const record = {
      key,
      code,
      eventDate,
      eventType: body.eventType,
      companyType: body.companyType || 'JSC',
      fromHolder: String(body.fromHolder || '').trim(),
      toHolder: String(body.toHolder || '').trim(),
      amountVnd: Math.round(Number(body.amountVnd || 0)),
      description: String(body.description || '').trim(),
      ...calc,
      glVoucherCode: glRecord?.voucherCode || '',
      createdBy: actor.name,
    };
    await insertScope('finance_equity_events', key, actor.id, record, now());
    await writeAudit(actor, 'finance.equity_event.create', code, `${body.eventType} - ${record.amountVnd}đ`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  // =========================================================================
  // #98-#104 Third-Party Stock (Consignment / Agency / Custody / Samples) & RMA Uneven Exchange
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/inventory/third-party') {
    await requireUser(request);
    const items = await listScope('finance_third_party_stock');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/inventory/third-party') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const bucketType = String(body.bucketType || '').trim(); // consignment_out | consignment_in | agency_in | custody_in | custody_warranty | sample_promo
    const validBuckets = new Set(['consignment_out', 'consignment_in', 'agency_in', 'custody_in', 'custody_warranty', 'sample_promo']);
    if (!validBuckets.has(bucketType)) throw new HttpError(422, 'Phân loại hàng bên thứ ba không hợp lệ.');
    const partnerName = String(body.partnerName || '').trim();
    const itemName = String(body.itemName || '').trim();
    const quantity = Number(body.quantity || 0);
    if (!partnerName || !itemName || quantity <= 0) throw new HttpError(422, 'Cần nhập đối tác/chủ hàng, tên hàng và số lượng > 0.');

    const key = randomUUID();
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const code = `KHB3-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const valueVnd = Math.max(0, Math.round(Number(body.valueVnd || 0)));
    let glRecord = null;
    if (bucketType === 'consignment_out' && valueVnd > 0 && body.postToLedger !== false) {
      glRecord = await postGlEntry({
        actor,
        entryDate,
        voucherCode: code,
        description: `Xuất hàng gửi bán / ký gửi đại lý ${partnerName}: ${itemName}`,
        glLines: [
          { account: '157', debit: valueVnd, credit: 0, note: `Hàng gửi đi bán tại ${partnerName}` },
          { account: '1561', debit: 0, credit: valueVnd, note: 'Giảm hàng tồn kho tại kho công ty' },
        ],
        sourceModule: 'third_party_stock',
        sourceReference: key,
      });
    }

    const record = {
      key,
      code,
      bucketType,
      partnerId: String(body.partnerId || '').trim(),
      partnerName,
      itemId: String(body.itemId || '').trim(),
      itemName,
      sku: String(body.sku || '').trim(),
      serialOrLot: String(body.serialOrLot || '').trim(),
      unit: String(body.unit || 'Cái').trim(),
      quantity,
      remainingQty: quantity,
      valueVnd,
      commissionRatePct: Math.max(0, Number(body.commissionRatePct || 0)),
      entryDate,
      excludedFromOwnedValuation: bucketType !== 'consignment_out',
      status: 'Đang theo dõi riêng',
      glVoucherCode: glRecord?.voucherCode || '',
      history: [],
      createdBy: actor.name,
    };
    await insertScope('finance_third_party_stock', key, actor.id, record, now());
    await writeAudit(actor, 'finance.third_party_stock.create', code, `${bucketType}: ${itemName} (${quantity})`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  const tpActionMatch = /^\/finance\/inventory\/third-party\/([^/]+)\/action$/.exec(resource);
  if (request.method === 'POST' && tpActionMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(tpActionMatch[1]);
    const existing = await getScopeOne('finance_third_party_stock', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy hồ sơ hàng bên thứ ba.');
    const body = await readJson(request, 16 * 1024);
    const qty = Number(body.quantity || 0);
    if (qty <= 0 || qty > Number(existing.remainingQty || 0)) {
      throw new HttpError(422, `Số lượng xử lý (${qty}) không hợp lệ so với tồn theo dõi (${existing.remainingQty}).`);
    }
    const actionDate = String(body.actionDate || todayInVietnam()).slice(0, 10);
    const amountVnd = Math.max(0, Math.round(Number(body.amountVnd || 0)));
    const voucherCode = `B3-${actionDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    let glRecord = null;
    if (body.action === 'settle_commission' && amountVnd > 0) {
      glRecord = await postGlEntry({
        actor,
        entryDate: actionDate,
        voucherCode,
        description: `Hoa hồng bán hàng đại lý ${existing.partnerName} (${existing.code})`,
        glLines: [
          { account: '331', debit: amountVnd, credit: 0, note: 'Khấu trừ hoa hồng đại lý trên công nợ chủ hàng' },
          { account: '5113', debit: 0, credit: amountVnd, note: 'Doanh thu hoa hồng đại lý được hưởng' },
        ],
        sourceModule: 'third_party_stock',
        sourceReference: `${key}:${voucherCode}`,
      });
    } else if (body.action === 'sample_issue' && amountVnd > 0) {
      glRecord = await postGlEntry({
        actor,
        entryDate: actionDate,
        voucherCode,
        description: `Xuất hàng mẫu / khuyến mại ${existing.itemName}`,
        glLines: [
          { account: '641', debit: amountVnd, credit: 0, note: 'Chi phí bán hàng (hàng mẫu, khuyến mại)' },
          { account: '1561', debit: 0, credit: amountVnd, note: 'Xuất kho hàng mẫu, khuyến mại' },
        ],
        sourceModule: 'third_party_stock',
        sourceReference: `${key}:${voucherCode}`,
      });
    }
    const nextRemaining = Math.max(0, Number((Number(existing.remainingQty || 0) - qty).toFixed(4)));
    const updated = {
      ...existing,
      remainingQty: nextRemaining,
      status: nextRemaining <= 0 ? 'Đã tất toán' : 'Đang theo dõi riêng',
      history: [...(Array.isArray(existing.history) ? existing.history : []), { date: actionDate, action: body.action, quantity: qty, amountVnd, glVoucherCode: glRecord?.voucherCode || '' }],
    };
    await updateScope('finance_third_party_stock', key, updated, now());
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/rma/uneven-exchange') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const calc = computeUnevenRmaExchange({
      originalPriceVnd: body.originalPriceVnd,
      replacementPriceVnd: body.replacementPriceVnd,
      vatRatePct: body.vatRatePct ?? 10,
      replacementCostVnd: body.replacementCostVnd || 0,
      returnedResidualCostVnd: body.returnedResidualCostVnd || 0,
    });
    const key = randomUUID();
    const code = `DHCL-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = calc.glLines.length > 0 && body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: `Đổi hàng chênh giá RMA (${body.originalSerial || ''} -> ${body.replacementSerial || ''})`,
          glLines: calc.glLines,
          sourceModule: 'rma_uneven_exchange',
          sourceReference: key,
        })
      : null;
    const record = {
      key,
      code,
      entryDate,
      rmaKey: String(body.rmaKey || '').trim(),
      customerName: String(body.customerName || '').trim(),
      originalProduct: String(body.originalProduct || '').trim(),
      originalSerial: String(body.originalSerial || '').trim(),
      replacementProduct: String(body.replacementProduct || '').trim(),
      replacementSerial: String(body.replacementSerial || '').trim(),
      ...calc,
      glVoucherCode: glRecord?.voucherCode || '',
      createdBy: actor.name,
    };
    await insertScope('finance_rma_exchanges', key, actor.id, record, now());
    await writeAudit(actor, 'finance.rma.uneven_exchange', code, `Chênh lệch ${calc.grossDeltaVnd}đ`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  // =========================================================================
  // #105-#106 Security Deposits & Escrow (TK 244 / 344)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/deposits-escrow') {
    await requireUser(request);
    const items = await listScope('finance_deposits_escrow', null);
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/deposits-escrow') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const partnerName = String(body.partnerName || '').trim();
    const direction = body.direction === 'received_344' ? 'received_344' : 'paid_244';
    const entryDate = String(body.depositDate || todayInVietnam()).slice(0, 10);
    if (!partnerName) throw new HttpError(422, 'Cần nhập tên đối tác đặt cọc hoặc ký quỹ.');

    if (body.dueDate && (!validDate(body.dueDate) || body.dueDate < entryDate)) {
      throw new HttpError(422, 'Ngày đến hạn ký quỹ không được trước ngày đặt cọc.');
    }
    const calc = buildDepositEscrowEntry({
      direction,
      action: 'create',
      amountVnd: body.amountVnd,
      remainingBalanceVnd: 0,
      bankAccountGl: body.bankAccountGl || '1121',
    });
    if (!calc.ok) throw new HttpError(422, calc.error);

    const key = randomUUID();
    const code = `${direction === 'paid_244' ? 'KQ244' : 'KQ344'}-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: `${direction === 'paid_244' ? 'Đi đặt cọc / ký quỹ TK 244' : 'Nhận đặt cọc / ký quỹ TK 344'} - ${partnerName}`,
          glLines: calc.glLines,
          sourceModule: 'deposits_escrow',
          sourceReference: key,
        })
      : null;

    const record = {
      key,
      code,
      direction,
      escrowAccount: calc.escrowAccount,
      partnerId: String(body.partnerId || '').trim(),
      partnerName,
      contractNo: String(body.contractNo || '').trim(),
      depositDate: entryDate,
      dueDate: String(body.dueDate || '').slice(0, 10),
      originalAmountVnd: Math.round(Number(body.amountVnd || 0)),
      remainingBalanceVnd: calc.nextRemainingBalanceVnd,
      status: calc.nextStatus,
      glVoucherCode: glRecord?.voucherCode || '',
      events: [],
      createdBy: actor.name,
    };
    await insertScope('finance_deposits_escrow', key, actor.id, record, now());
    await writeAudit(actor, 'finance.deposits_escrow.create', code, `${partnerName} - ${record.originalAmountVnd}đ`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  const escrowActionMatch = /^\/finance\/deposits-escrow\/([^/]+)\/action$/.exec(resource);
  if (request.method === 'POST' && escrowActionMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(escrowActionMatch[1]);
    const existing = await getScopeOne('finance_deposits_escrow', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy khoản đặt cọc / ký quỹ.');
    const body = await readJson(request, 16 * 1024);
    const actionDate = String(body.actionDate || todayInVietnam()).slice(0, 10);
    const calc = buildDepositEscrowEntry({
      direction: existing.direction,
      action: body.action,
      amountVnd: body.amountVnd,
      remainingBalanceVnd: existing.remainingBalanceVnd,
      decisionReference: body.decisionReference,
      bankAccountGl: body.bankAccountGl || '1121',
    });
    if (!calc.ok) throw new HttpError(422, calc.error);
    const voucherCode = `KQ-${actionDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const glRecord = await postGlEntry({
      actor,
      entryDate: actionDate,
      voucherCode,
      description: `Xử lý ký quỹ ${existing.code} (${body.action}) - ${existing.partnerName}`,
      glLines: calc.glLines,
      sourceModule: 'deposits_escrow',
      sourceReference: `${key}:${voucherCode}`,
    });
    const updated = {
      ...existing,
      remainingBalanceVnd: calc.nextRemainingBalanceVnd,
      status: calc.nextStatus,
      events: [...(Array.isArray(existing.events) ? existing.events : []), { date: actionDate, action: body.action, amountVnd: Math.round(Number(body.amountVnd || 0)), decisionReference: body.decisionReference || '', glVoucherCode: glRecord?.voucherCode || '' }],
    };
    await updateScope('finance_deposits_escrow', key, updated, now());
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  // =========================================================================
  // #111 Construction in Progress (TK 2412) -> Acceptance -> Capitalization (TK 211/242)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/assets/cip-241') {
    await requireUser(request);
    const items = await listScope('finance_cip_projects');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/assets/cip-241') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const projectName = String(body.projectName || '').trim();
    if (!projectName) throw new HttpError(422, 'Cần nhập tên dự án đầu tư XDCB TK 241.');
    const key = randomUUID();
    const startDate = String(body.startDate || todayInVietnam()).slice(0, 10);
    const code = String(body.projectCode || `XDCB241-${startDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`).trim();
    const record = {
      key,
      projectKey: String(body.projectKey || '').trim(),
      projectCode: code,
      projectName,
      departmentKey: String(body.departmentKey || '').trim(),
      department: String(body.department || '').trim(),
      contractorId: String(body.contractorId || '').trim(),
      contractorName: String(body.contractorName || '').trim(),
      budgetVnd: Math.max(0, Math.round(Number(body.budgetVnd || 0))),
      accumulatedCostVnd: 0,
      capitalizedInterestVnd: 0,
      startDate,
      status: 'Đang tập hợp chi phí (2412)',
      costEntries: [],
      createdBy: actor.name,
    };
    await insertScope('finance_cip_projects', key, actor.id, record, now());
    await writeAudit(actor, 'finance.cip241.create', code, projectName);
    sendJson(response, 201, { item: record });
    return true;
  }

  const cipCostMatch = /^\/finance\/assets\/cip-241\/([^/]+)\/cost$/.exec(resource);
  if (request.method === 'POST' && cipCostMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(cipCostMatch[1]);
    const existing = await getScopeOne('finance_cip_projects', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy dự án XDCB TK 241.');
    if (existing.status === 'Đã nghiệm thu kết chuyển') throw new HttpError(422, 'Dự án XDCB đã nghiệm thu kết chuyển, không thể ghi thêm chi phí.');
    const body = await readJson(request, 16 * 1024);
    const amountVnd = Math.round(Number(body.amountVnd || 0));
    if (amountVnd <= 0) throw new HttpError(422, 'Số tiền chi phí tập hợp vào TK 2412 phải lớn hơn 0.');
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const isInterestCapitalization = Boolean(body.isInterestCapitalization);
    const creditAccount = String(body.creditAccount || (isInterestCapitalization ? '335' : '331')).trim();
    const voucherCode = `CP241-${entryDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const glRecord = await postGlEntry({
      actor,
      entryDate,
      voucherCode,
      description: `${isInterestCapitalization ? 'Vốn hóa chi phí đi vay VAS 16' : 'Tập hợp chi phí XDCB'} dự án ${existing.projectCode}: ${body.description || ''}`,
      glLines: [
        { account: '2412', debit: amountVnd, credit: 0, note: `Tập hợp chi phí XDCB ${existing.projectCode}` },
        { account: creditAccount, debit: 0, credit: amountVnd, note: String(body.description || 'Chi phí đầu tư XDCB') },
      ],
      sourceModule: 'cip_241',
      sourceReference: `${key}:${voucherCode}`,
    });
    const updated = {
      ...existing,
      accumulatedCostVnd: Number(existing.accumulatedCostVnd || 0) + amountVnd,
      capitalizedInterestVnd: Number(existing.capitalizedInterestVnd || 0) + (isInterestCapitalization ? amountVnd : 0),
      costEntries: [
        ...(Array.isArray(existing.costEntries) ? existing.costEntries : []),
        { date: entryDate, amountVnd, isInterestCapitalization, creditAccount, description: body.description || '', glVoucherCode: glRecord?.voucherCode || '' },
      ],
    };
    await updateScope('finance_cip_projects', key, updated, now());
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  const cipCapMatch = /^\/finance\/assets\/cip-241\/([^/]+)\/capitalize$/.exec(resource);
  if (request.method === 'POST' && cipCapMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(cipCapMatch[1]);
    const existing = await getScopeOne('finance_cip_projects', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy dự án XDCB TK 241.');
    if (existing.status === 'Đã nghiệm thu kết chuyển') throw new HttpError(422, 'Dự án XDCB đã nghiệm thu kết chuyển trước đó.');
    const body = await readJson(request, 16 * 1024);
    const acceptanceDate = String(body.acceptanceDate || todayInVietnam()).slice(0, 10);
    const calc = computeCip241Capitalization({
      projectCode: existing.projectCode,
      projectName: existing.projectName,
      accumulatedCostVnd: existing.accumulatedCostVnd,
      acceptanceMinutesNo: body.acceptanceMinutesNo,
      acceptanceDate,
      depreciationMonths: body.depreciationMonths || 60,
      department: existing.department,
    });
    if (!calc.ok) throw new HttpError(422, calc.error);

    const voucherCode = `NT241-${acceptanceDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const glRecord = await postGlEntry({
      actor,
      entryDate: acceptanceDate,
      voucherCode,
      description: `Nghiệm thu kết chuyển XDCB ${existing.projectCode} sang TK ${calc.targetAccount}`,
      glLines: calc.glLines,
      sourceModule: 'cip_241_capitalize',
      sourceReference: `${key}:${voucherCode}`,
    });

    let createdAsset = null;
    if (calc.assetCard) {
      const assetKey = randomUUID();
      createdAsset = { ...calc.assetCard, key: assetKey };
      await insertScope('asset_items', assetKey, actor.id, createdAsset, now());
    }
    const updated = {
      ...existing,
      status: 'Đã nghiệm thu kết chuyển',
      acceptanceMinutesNo: String(body.acceptanceMinutesNo || '').trim(),
      acceptanceDate,
      targetAccount: calc.targetAccount,
      capitalizedAssetKey: createdAsset?.key || '',
      capitalizedGlVoucher: glRecord?.voucherCode || '',
    };
    await updateScope('finance_cip_projects', key, updated, now());
    await writeAudit(actor, 'finance.cip241.capitalize', existing.projectCode, `Kết chuyển ${existing.accumulatedCostVnd}đ sang TK ${calc.targetAccount}`);
    sendJson(response, 200, { item: updated, glRecord, createdAsset });
    return true;
  }

  // =========================================================================
  // #115-#116 Warranty Provision (TK 3521) & Investment Provision (TK 2292)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/provisions') {
    await requireUser(request);
    const items = await listScope('finance_provisions_ledger');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/provisions') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const provisionType = String(body.provisionType || '').trim(); // warranty_3521 | investment_2292
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const calc = provisionType === 'warranty_3521'
      ? computeWarrantyProvision3521({
          estimatedWarrantyLiabilityVnd: body.estimatedWarrantyLiabilityVnd,
          openingBalance3521Vnd: body.openingBalance3521Vnd,
          actualWarrantyUsedVnd: body.actualWarrantyUsedVnd,
          expenseAccount: body.expenseAccount || '641',
        })
      : provisionType === 'investment_2292'
        ? computeInvestmentProvision2292({
            investmentCostVnd: body.investmentCostVnd,
            ownershipPct: body.ownershipPct,
            investeeActualEquityVnd: body.investeeActualEquityVnd,
            marketValueVnd: body.marketValueVnd,
            existingProvision2292Vnd: body.existingProvision2292Vnd,
            hasAuditedFinancialStatements: body.hasAuditedFinancialStatements !== false,
          })
        : null;
    if (!calc) throw new HttpError(422, 'Loại dự phòng phải là warranty_3521 hoặc investment_2292.');

    const key = randomUUID();
    const code = `${provisionType === 'warranty_3521' ? 'DP3521' : 'DP2292'}-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = calc.glLines.length > 0 && body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: String(body.description || `Trích lập / hoàn nhập ${provisionType === 'warranty_3521' ? 'dự phòng bảo hành TK 3521' : 'dự phòng đầu tư TK 2292'}`),
          glLines: calc.glLines,
          sourceModule: 'provisions_ledger',
          sourceReference: key,
        })
      : null;

    const record = {
      key,
      code,
      provisionType,
      entryDate,
      targetName: String(body.targetName || '').trim(),
      ...calc,
      glVoucherCode: glRecord?.voucherCode || '',
      createdBy: actor.name,
    };
    await insertScope('finance_provisions_ledger', key, actor.id, record, now());
    await writeAudit(actor, 'finance.provisions.create', code, `${provisionType} delta=${calc.deltaVnd}`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  // =========================================================================
  // #117-#120 Compensation, Contract Penalty vs Admin Penalty (B4 Flag), Sponsorship & Gifts
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/general-ledger/special-vouchers') {
    await requireUser(request);
    const items = await listScope('finance_special_vouchers');
    const totalNonDeductibleB4Vnd = items.filter((i) => i.citNonDeductible).reduce((s, i) => s + Number(i.amountVnd || 0), 0);
    sendJson(response, 200, { data: items, totalNonDeductibleB4Vnd });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/general-ledger/special-vouchers') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const calc = buildSpecialVoucherEntry({
      voucherType: body.voucherType,
      direction: body.direction || 'expense',
      amountVnd: body.amountVnd,
      vatVnd: body.vatVnd || 0,
      decisionReference: body.decisionReference,
      qualifiedSponsorship: Boolean(body.qualifiedSponsorship),
      settlementAccount: body.settlementAccount || '1121',
      description: body.description,
    });
    if (!calc.ok) throw new HttpError(422, calc.error);

    const key = randomUUID();
    const code = `CTDB-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: String(body.description || `${body.voucherType} (${body.decisionReference})`),
          glLines: calc.glLines,
          sourceModule: 'special_voucher',
          sourceReference: key,
          extra: { citNonDeductible: calc.citNonDeductible, taxAdjustmentTag: calc.taxAdjustmentTag },
        })
      : null;

    const record = {
      key,
      code,
      entryDate,
      partnerName: String(body.partnerName || '').trim(),
      decisionReference: String(body.decisionReference || '').trim(),
      description: String(body.description || '').trim(),
      ...calc,
      glVoucherCode: glRecord?.voucherCode || '',
      createdBy: actor.name,
    };
    await insertScope('finance_special_vouchers', key, actor.id, record, now());
    await writeAudit(actor, 'finance.special_voucher.create', code, `${body.voucherType} ${calc.amountVnd}đ (${calc.taxAdjustmentTag})`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  // =========================================================================
  // #121 Related-Party Transactions (ND 132/2020 & ND 20/2025) + #122-#123 Two-Sided IC & Consolidation
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/tax/related-parties') {
    await requireUser(request);
    const [parties, ebitdaRuns] = await Promise.all([
      listScope('finance_related_parties'),
      listScope('finance_related_party_ebitda'),
    ]);
    sendJson(response, 200, { parties, ebitdaRuns });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/tax/related-parties') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const name = String(body.name || '').trim();
    if (!name) throw new HttpError(422, 'Cần nhập tên bên liên kết.');
    const key = randomUUID();
    const record = {
      key,
      name,
      taxCode: String(body.taxCode || '').trim(),
      relationshipType: String(body.relationshipType || 'Điểm a Khoản 2 Điều 5 NĐ 132 (nắm giữ >= 25% vốn)').trim(),
      ownershipPct: Number(body.ownershipPct || 0),
      transactionValueVnd: Math.max(0, Math.round(Number(body.transactionValueVnd || 0))),
      fiscalYear: Number(body.fiscalYear || todayInVietnam().slice(0, 4)),
      createdBy: actor.name,
    };
    await insertScope('finance_related_parties', key, actor.id, record, now());
    sendJson(response, 201, { item: record });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/tax/related-parties/ebitda-cap') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const calc = computeRelatedPartyEbitdaCap(body);
    const key = randomUUID();
    const record = {
      key,
      fiscalYear: Number(body.fiscalYear || todayInVietnam().slice(0, 4)),
      ...calc,
      createdBy: actor.name,
    };
    await insertScope('finance_related_party_ebitda', key, actor.id, record, now());
    await writeAudit(actor, 'finance.related_party.ebitda_cap', String(record.fiscalYear), `30% EBITDA cap=${calc.deductibleCap30PctVnd}đ`);
    sendJson(response, 201, { item: record });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/consolidation/two-sided-reconcile') {
    await requireUser(request);
    const body = await readJson(request, 32 * 1024);
    const result = reconcileIntercompanyPairs(body.pairs || []);
    sendJson(response, 200, result);
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/consolidation/nci-goodwill') {
    await requireUser(request);
    const body = await readJson(request, 16 * 1024);
    const result = computeConsolidationWithNciGoodwill(body);
    sendJson(response, 200, result);
    return true;
  }

  // =========================================================================
  // #127 Deferred Tax (VAS 17), #128 Prior-Period Errors (VAS 29), #129-#132 Dossiers, #133 Archive Retention
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/tax/deferred-tax') {
    await requireUser(request);
    const items = await listScope('finance_deferred_tax');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/tax/deferred-tax') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const itemName = String(body.itemName || '').trim();
    if (!itemName) throw new HttpError(422, 'Cần nhập tên khoản mục chênh lệch tạm thời VAS 17.');
    const calc = computeDeferredTaxVas17({
      itemName,
      category: body.category || 'asset',
      carryingAmountVnd: body.carryingAmountVnd,
      taxBaseVnd: body.taxBaseVnd,
      citRatePct: body.citRatePct ?? 20,
      openingDta243Vnd: body.openingDta243Vnd || 0,
      openingDtl347Vnd: body.openingDtl347Vnd || 0,
    });
    const key = randomUUID();
    const code = `THL-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = calc.glLines.length > 0 && body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: `Thuế TNDN hoãn lại VAS 17: ${itemName}`,
          glLines: calc.glLines,
          sourceModule: 'deferred_tax_vas17',
          sourceReference: key,
        })
      : null;

    const record = { key, code, entryDate, itemName, category: body.category || 'asset', ...calc, glVoucherCode: glRecord?.voucherCode || '', createdBy: actor.name };
    await insertScope('finance_deferred_tax', key, actor.id, record, now());
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  if (request.method === 'GET' && resource === '/finance/general-ledger/prior-errors') {
    await requireUser(request);
    const items = await listScope('finance_prior_period_errors');
    sendJson(response, 200, { data: items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/general-ledger/prior-errors') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 16 * 1024);
    const entryDate = String(body.entryDate || todayInVietnam()).slice(0, 10);
    const calc = buildPriorPeriodErrorVas29({
      errorYear: body.errorYear,
      isMaterial: body.isMaterial !== false,
      impactAmountVnd: body.impactAmountVnd,
      impactDirection: body.impactDirection || 'decrease_profit',
      counterAccount: body.counterAccount || '3334',
      description: body.description,
    });
    if (!calc.ok) throw new HttpError(422, calc.error);
    const key = randomUUID();
    const code = `VAS29-${entryDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const glRecord = body.postToLedger !== false
      ? await postGlEntry({
          actor,
          entryDate,
          voucherCode: code,
          description: `Điều chỉnh sai sót năm ${calc.errorYear} (${calc.method}): ${body.description || ''}`,
          glLines: calc.glLines,
          sourceModule: 'prior_period_error_vas29',
          sourceReference: key,
        })
      : null;
    const record = { key, code, entryDate, description: String(body.description || '').trim(), ...calc, glVoucherCode: glRecord?.voucherCode || '', createdBy: actor.name };
    await insertScope('finance_prior_period_errors', key, actor.id, record, now());
    await writeAudit(actor, 'finance.prior_error.create', code, `Năm ${calc.errorYear} (${calc.method})`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  if (request.method === 'GET' && resource === '/finance/compliance/dossiers') {
    await requireUser(request);
    const items = await listScope('finance_compliance_dossiers');
    sendJson(response, 200, { data: items, templates: COMPLIANCE_REQUIRED_CHECKLIST });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/compliance/dossiers') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 32 * 1024);
    const dossierType = String(body.dossierType || '').trim();
    if (!COMPLIANCE_REQUIRED_CHECKLIST[dossierType]) {
      throw new HttpError(422, 'Loại hồ sơ phải là audit, tax_inspection, suspension hoặc dissolution.');
    }
    const key = randomUUID();
    const openedDate = String(body.openedDate || todayInVietnam()).slice(0, 10);
    const code = `HSPL-${dossierType.toUpperCase().slice(0, 4)}-${openedDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`;
    const defaultChecklist = COMPLIANCE_REQUIRED_CHECKLIST[dossierType].map((title, idx) => ({
      id: `chk-${idx + 1}`,
      title,
      done: false,
      evidenceNote: '',
    }));
    const record = {
      key,
      code,
      dossierType,
      title: String(body.title || `Hồ sơ ${dossierType} ${openedDate}`).trim(),
      decisionNo: String(body.decisionNo || '').trim(),
      openedDate,
      additionalTaxVnd: Math.max(0, Math.round(Number(body.additionalTaxVnd || 0))),
      penaltyAndInterestVnd: Math.max(0, Math.round(Number(body.penaltyAndInterestVnd || 0))),
      checklist: Array.isArray(body.checklist) && body.checklist.length > 0 ? body.checklist : defaultChecklist,
      status: 'Đang thực hiện',
      createdBy: actor.name,
    };
    await insertScope('finance_compliance_dossiers', key, actor.id, record, now());
    await writeAudit(actor, 'finance.compliance_dossier.create', code, record.title);
    sendJson(response, 201, { item: record });
    return true;
  }

  const dossierTransMatch = /^\/finance\/compliance\/dossiers\/([^/]+)\/transition$/.exec(resource);
  if (request.method === 'POST' && dossierTransMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(dossierTransMatch[1]);
    const existing = await getScopeOne('finance_compliance_dossiers', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy hồ sơ tuân thủ.');
    const body = await readJson(request, 32 * 1024);
    const nextChecklist = Array.isArray(body.checklist) ? body.checklist : (existing.checklist || []);
    const targetStatus = String(body.targetStatus || existing.status);
    const evalRes = evaluateComplianceDossierTransition({
      dossierType: existing.dossierType,
      checklist: nextChecklist,
      targetStatus,
    });
    if (!evalRes.ok) throw new HttpError(422, evalRes.error);

    let glRecord = null;
    if (existing.dossierType === 'tax_inspection' && body.postTaxAssessment === true) {
      const addTax = Math.max(0, Math.round(Number(body.additionalTaxVnd ?? existing.additionalTaxVnd ?? 0)));
      const fine = Math.max(0, Math.round(Number(body.penaltyAndInterestVnd ?? existing.penaltyAndInterestVnd ?? 0)));
      const glLines = [];
      if (addTax > 0) {
        glLines.push(
          { account: '4211', debit: addTax, credit: 0, note: `Truy thu thuế sau thanh tra (${existing.code})` },
          { account: '3334', debit: 0, credit: addTax, note: 'Thuế truy thu phải nộp theo quyết định thanh tra' },
        );
      }
      if (fine > 0) {
        glLines.push(
          { account: '811', debit: fine, credit: 0, note: `Tiền phạt và chậm nộp sau thanh tra (${existing.code}) [Loại trừ B4]` },
          { account: '3339', debit: 0, credit: fine, note: 'Phạt và tiền chậm nộp thuế phải nộp' },
        );
      }
      if (glLines.length > 0) {
        glRecord = await postGlEntry({
          actor,
          entryDate: String(body.entryDate || todayInVietnam()).slice(0, 10),
          voucherCode: `TTTH-${randomUUID().slice(0, 6).toUpperCase()}`,
          description: `Hạch toán quyết định thanh tra thuế ${existing.code}`,
          glLines,
          sourceModule: 'tax_inspection_assessment',
          sourceReference: key,
          extra: { citNonDeductible: fine > 0, taxAdjustmentTag: fine > 0 ? 'B4_NON_DEDUCTIBLE' : '' },
        });
      }
    }

    const updated = {
      ...existing,
      checklist: nextChecklist,
      status: targetStatus,
      completionPct: evalRes.completionPct,
      glVoucherCode: glRecord?.voucherCode || existing.glVoucherCode || '',
    };
    await updateScope('finance_compliance_dossiers', key, updated, now());
    await writeAudit(actor, 'finance.compliance_dossier.transition', existing.code, `${targetStatus} (${evalRes.completionPct}%)`);
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  if (request.method === 'GET' && resource === '/finance/compliance/archive-retention') {
    await requireUser(request);
    const today = todayInVietnam();
    const scopeCounts = await db
      .prepare('SELECT scope, COUNT(*) AS cnt, MIN(created_at) AS oldest_at, MAX(created_at) AS newest_at FROM collection_records GROUP BY scope ORDER BY scope')
      .all();
    const backups = await listScope('admin_backups', 20);
    const schedule = scopeCounts.map((row) => {
      const scope = String(row.scope || '');
      const retentionClass = /equity|charter|org_units|compliance_dossiers/.test(scope)
        ? 'permanent'
        : /^finance_|payroll|employee_payslips/.test(scope)
          ? '10_years'
          : '5_years';
      const fiscalYearEnd = row.oldest_at ? `${String(row.oldest_at).slice(0, 4)}-12-31` : `${today.slice(0, 4)}-12-31`;
      return {
        scope,
        recordCount: Number(row.cnt || 0),
        oldestAt: row.oldest_at,
        newestAt: row.newest_at,
        ...classifyArchiveRetention({ retentionClass, fiscalYearEndDate: fiscalYearEnd, referenceDate: today }),
      };
    });
    sendJson(response, 200, {
      classes: ARCHIVE_RETENTION_CLASSES,
      schedule,
      backupCount: backups.length,
      latestBackup: backups[0] || null,
    });
    return true;
  }

  // =========================================================================
  // 14. Hàng về trước hóa đơn về sau (GRNI Accrual & Invoice Match - #009)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/purchases/grni-accruals') {
    await requireUser(request);
    const items = await listScope('finance_grni_accruals', 500);
    sendJson(response, 200, { items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/purchases/grni-accruals') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 64 * 1024);
    const receiptDate = String(body.receiptDate || todayInVietnam()).slice(0, 10);
    const supplierId = String(body.supplierId || '').trim();
    const supplierName = String(body.supplierName || '').trim();
    const itemId = String(body.itemId || '').trim();
    const itemName = String(body.itemName || '').trim();
    const quantity = Number(body.quantity || 0);
    const provisionalAmountVnd = Math.round(Number(body.provisionalAmountVnd || 0));
    const inventoryAccount = String(body.inventoryAccount || '1561').trim() || '1561';
    if (!supplierName || !itemName || quantity <= 0 || provisionalAmountVnd <= 0) {
      throw new HttpError(422, 'Cần chọn nhà cung cấp, mặt hàng, số lượng > 0 và giá tạm tính > 0.');
    }
    const key = randomUUID();
    const code = String(body.code || `GRNI-${receiptDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`);
    const glRecord = await postGlEntry({
      actor,
      entryDate: receiptDate,
      voucherCode: code,
      description: `Nhập kho hàng về trước hóa đơn về sau (${itemName} - NCC ${supplierName})`,
      glLines: [
        { account: inventoryAccount, debit: provisionalAmountVnd, credit: 0, note: `Tạm nhập kho theo giá tạm tính (${quantity})` },
        { account: '3311', debit: 0, credit: provisionalAmountVnd, note: `Phải trả tạm tính NCC ${supplierName}` },
      ],
      sourceModule: 'purchase_grni_accrual',
      sourceReference: key,
    });
    const record = {
      key,
      code,
      receiptDate,
      supplierId,
      supplierName,
      itemId,
      itemName,
      quantity,
      provisionalAmountVnd,
      inventoryAccount,
      invoicedAmountVnd: null,
      invoiceVatVnd: null,
      invoiceNumber: '',
      invoiceDate: '',
      varianceVnd: 0,
      status: 'Chờ hóa đơn',
      accrualGlVoucherCode: glRecord?.voucherCode || '',
      adjustmentGlVoucherCode: '',
    };
    const ts = now();
    await insertScope('finance_grni_accruals', key, actor.id, record, ts);
    await writeAudit(actor, 'finance.grni.create', code, `${supplierName} ${provisionalAmountVnd} VND`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  const grniMatchRoute = /^\/finance\/purchases\/grni-accruals\/([^/]+)\/match-invoice$/.exec(resource);
  if (request.method === 'POST' && grniMatchRoute) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(grniMatchRoute[1]);
    const existing = await getScopeOne('finance_grni_accruals', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy phiếu hàng về trước hóa đơn về sau.');
    if (existing.status === 'Đã khớp hóa đơn') {
      throw new HttpError(422, 'Phiếu GRNI này đã được khớp hóa đơn và điều chỉnh sổ cái trước đó.');
    }
    const body = await readJson(request, 64 * 1024);
    const invoiceDate = String(body.invoiceDate || todayInVietnam()).slice(0, 10);
    const invoiceNumber = String(body.invoiceNumber || '').trim();
    const invoicedAmountVnd = Math.round(Number(body.invoicedAmountVnd || 0));
    const invoiceVatVnd = Math.max(0, Math.round(Number(body.invoiceVatVnd || 0)));
    const totalQty = Math.max(0.0001, Number(existing.quantity || 1));
    const soldQuantityRaw = Math.max(0, Number(body.soldQuantity || 0));
    if (soldQuantityRaw > totalQty + 1e-6) {
      throw new HttpError(422, `Số lượng đã bán (${soldQuantityRaw}) không thể lớn hơn số lượng tạm nhập (${totalQty}).`);
    }
    if (!invoiceNumber || invoicedAmountVnd <= 0) {
      throw new HttpError(422, 'Cần nhập số hóa đơn và giá trị hóa đơn > 0 để khớp GRNI.');
    }
    const existingGrniList = await listScope('finance_grni_accruals', 1000);
    const dupInv = existingGrniList.find(
      (g) => g.key !== key && String(g.invoiceNumber || '').trim().toLowerCase() === invoiceNumber.toLowerCase(),
    );
    if (dupInv) {
      throw new HttpError(409, `Số hóa đơn ${invoiceNumber} đã được khớp cho phiếu GRNI ${dupInv.code}.`);
    }
    const varianceVnd = invoicedAmountVnd - Number(existing.provisionalAmountVnd || 0);
    const invAcc = String(existing.inventoryAccount || '1561');
    const remainMilli = BigInt(Math.max(0, Math.round((totalQty - soldQuantityRaw) * 1000)));
    const soldMilli = BigInt(Math.max(0, Math.round(soldQuantityRaw * 1000)));
    let varianceTo156 = varianceVnd;
    let varianceTo632 = 0;
    if (varianceVnd !== 0 && soldMilli > 0n) {
      const [part156, part632] = allocateBigInt(BigInt(varianceVnd), [remainMilli, soldMilli]);
      varianceTo156 = Number(part156);
      varianceTo632 = Number(part632);
    }
    const glLines = [];
    if (varianceVnd > 0) {
      if (varianceTo156 > 0) glLines.push({ account: invAcc, debit: varianceTo156, credit: 0, note: `Điều chỉnh tăng giá trị tồn kho theo HĐ ${invoiceNumber}` });
      if (varianceTo632 > 0) glLines.push({ account: '632', debit: varianceTo632, credit: 0, note: `Điều chỉnh tăng giá vốn phần hàng đã bán theo HĐ ${invoiceNumber}` });
      glLines.push({ account: '3311', debit: 0, credit: varianceVnd, note: `Điều chỉnh tăng phải trả NCC theo HĐ ${invoiceNumber}` });
    } else if (varianceVnd < 0) {
      const absDiff = Math.abs(varianceVnd);
      glLines.push({ account: '3311', debit: absDiff, credit: 0, note: `Điều chỉnh giảm phải trả NCC theo HĐ ${invoiceNumber}` });
      if (varianceTo156 < 0) glLines.push({ account: invAcc, debit: 0, credit: Math.abs(varianceTo156), note: `Điều chỉnh giảm giá trị tồn kho theo HĐ ${invoiceNumber}` });
      if (varianceTo632 < 0) glLines.push({ account: '632', debit: 0, credit: Math.abs(varianceTo632), note: `Điều chỉnh giảm giá vốn phần hàng đã bán theo HĐ ${invoiceNumber}` });
    }
    if (invoiceVatVnd > 0) {
      glLines.push(
        { account: '1331', debit: invoiceVatVnd, credit: 0, note: `Thuế GTGT đầu vào theo HĐ ${invoiceNumber}` },
        { account: '3311', debit: 0, credit: invoiceVatVnd, note: `Phải trả thuế GTGT NCC theo HĐ ${invoiceNumber}` },
      );
    }
    const glRecord = glLines.length > 0
      ? await postGlEntry({
        actor,
        entryDate: invoiceDate,
        voucherCode: `GRNI-ADJ-${key.slice(0, 6).toUpperCase()}`,
        description: `Khớp hóa đơn ${invoiceNumber} cho phiếu GRNI ${existing.code} (chênh lệch ${varianceVnd}đ: kho ${varianceTo156}đ, giá vốn ${varianceTo632}đ)`,
        glLines,
        sourceModule: 'purchase_grni_match',
        sourceReference: `${key}:${invoiceNumber}`,
      })
      : null;
    const updated = {
      ...existing,
      invoiceNumber,
      invoiceDate,
      invoicedAmountVnd,
      invoiceVatVnd,
      soldQuantity: soldQuantityRaw,
      remainingQuantity: totalQty - soldQuantityRaw,
      varianceVnd,
      varianceToInventory156Vnd: varianceTo156,
      varianceToCogs632Vnd: varianceTo632,
      status: 'Đã khớp hóa đơn',
      adjustmentGlVoucherCode: glRecord?.voucherCode || '',
    };
    await updateScope('finance_grni_accruals', key, updated, now());
    await writeAudit(actor, 'finance.grni.match_invoice', existing.code, `HD=${invoiceNumber} diff=${varianceVnd}`);
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  // =========================================================================
  // 15. Thuế GTGT: Kiểm tra khấu trừ (#074), Tính GTGT (#073), Khai XML 01/GTGT (#075)
  // =========================================================================
  if (request.method === 'POST' && resource === '/finance/tax/vat-deduction-check') {
    await requireUser(request);
    const body = await readJson(request, 32 * 1024);
    const policy = defaultTaxPolicy();
    const result = evaluateInputVatEligibility(
      {
        code: body.code || 'HD-CHECK',
        taxCode: body.taxCode || '0012345672',
        amount: Number(body.amount ?? body.totalAmount ?? 0),
        totalAmount: Number(body.totalAmount ?? body.amount ?? 0),
        vatAmount: Number(body.vatAmount || 0),
        paidAmount: Number(body.paidAmount || 0),
        paymentMethod: String(body.paymentMethod || 'Chuyển khoản'),
        documentDate: String(body.documentDate || todayInVietnam()).slice(0, 10),
        dueDate: body.dueDate ? String(body.dueDate).slice(0, 10) : '',
        hasNonCashProof: body.hasNonCashProof ?? body.hasNonCashEvidence,
        hasOffsetAgreement: Boolean(body.hasOffsetAgreement),
        nonCashProofRef: String(body.nonCashProofRef || ''),
        sameDaySameSupplierTotal: Number(body.sameDaySameSupplierTotal || 0),
      },
      {
        ...(body.extra || {}),
        asOfDate: body.asOfDate ? String(body.asOfDate).slice(0, 10) : undefined,
        sameDaySameSupplierTotal: Number(body.sameDaySameSupplierTotal || 0),
      },
      policy,
    );
    const warnings = [];
    if (body.supplierRiskWarning) {
      warnings.push('Nhà cung cấp có cảnh báo rủi ro thuế: cần bổ sung hồ sơ chứng minh giao dịch thực tế, không tự động loại bỏ khấu trừ khi chưa có kết luận cơ quan thuế.');
    }
    sendJson(response, 200, { result: { ...result, warnings } });
    return true;
  }

  if (request.method === 'GET' && resource === '/finance/tax/vat-declarations') {
    await requireUser(request);
    const items = await listScope('finance_vat_declarations', 300);
    sendJson(response, 200, { items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/tax/vat-declarations') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 128 * 1024);
    const period = String(body.period || todayInVietnam().slice(0, 7)).trim();
    const range = vatPeriodRange(period);
    if (!range || (body.from && body.from !== range.from) || (body.to && body.to !== range.to)) {
      throw new HttpError(422, 'Ngày bắt đầu và kết thúc phải đúng tháng hoặc quý kê khai GTGT.');
    }
    const { from, to } = range;
    const entryDate = String(body.entryDate || to);
    if (!validDate(entryDate) || entryDate < from || entryDate > to) throw new HttpError(422, 'Ngày hạch toán phải thuộc kỳ kê khai.');
    const profile = await requireAccountingProfile();
    const taxCode = String(profile.taxCode || '').trim();
    const companyName = String(profile.companyName || profile.fullName || '').trim();
    if (!taxCode || !companyName || (body.taxCode && String(body.taxCode).trim() !== taxCode)) {
      throw new HttpError(422, 'Kiểm tra tên và mã số thuế trong hồ sơ doanh nghiệp.');
    }
    const outputVat = Number(body.outputVat);
    const deductibleInputVat = Number(body.deductibleInputVat);
    const priorCarriedVat = Number(body.priorCarriedVat ?? 0);
    if ([body.outputVat, body.deductibleInputVat, body.priorCarriedVat ?? 0].some(v => !['string', 'number'].includes(typeof v) || !/^\d+$/.test(String(v).trim()))
      || ![outputVat, deductibleInputVat, priorCarriedVat, deductibleInputVat + priorCarriedVat].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new HttpError(422, 'Thuế GTGT phải là số nguyên không âm theo đồng Việt Nam.');
    }
    const policy = getActiveTaxPolicy();
    const netting = computeVatClosingNetting({ period, from, to, outputVat, deductibleInputVat, priorCarriedVat });
    const reconciliation = computeThreeWayVatReconciliation({
      from, to,
      outputInvoices: await db.prepare('SELECT * FROM tax_hub_einvoices').all(),
      inputInvoices: await db.prepare('SELECT * FROM finance_input_einvoices').all(),
      glEntries: await listScope('finance_general_ledger', null),
      summaryTotals: { outputVat, deductibleInputVat },
    });
    const totalInputVat = body.totalInputVat ?? reconciliation.input.portal.totalVatAmount;
    const totalPurchaseBase = body.totalPurchaseBase ?? reconciliation.input.portal.baseAmount;
    const totalSalesBase = body.totalSalesBase ?? reconciliation.output.portal.baseAmount;
    if (![totalInputVat, totalPurchaseBase, totalSalesBase].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new HttpError(422, 'Tổng thuế đầu vào, giá trị mua vào và doanh thu phải là số nguyên không âm.');
    }
    if (deductibleInputVat > totalInputVat) throw new HttpError(422, 'Thuế đề nghị khấu trừ vượt tổng thuế đầu vào. Kiểm tra chỉ tiêu 24 và 25.');
    if ((outputVat > 0 && !totalSalesBase) || (totalInputVat > 0 && !totalPurchaseBase)) {
      throw new HttpError(422, 'Cần có giá trị mua vào và bán ra tương ứng với thuế GTGT kê khai.');
    }
    const xml = buildHtkkXml(
      '01_GTGT',
      {
        period,
        taxCode,
        companyName,
        from, to, priorPeriodCarriedVat: priorCarriedVat, deductibleInputVat,
        totalOutputVat: outputVat, totalSalesBase, totalPurchaseBase, totalInputVat,
      },
      policy,
    );
    const xmlValidation = validateHtkkXml('01_GTGT', xml);
    if (!xmlValidation.valid) {
      throw new HttpError(422, `XML HTKK 01/GTGT không hợp lệ: ${(xmlValidation.errors || []).join('; ')}`);
    }
    const { record, glRecord } = await db.transaction(async () => {
      const offsetVat = netting.indicators.nettingAmount;
      let glRecord = null;
      if (body.postToLedger !== false && offsetVat > 0) {
        if (db.pool) await db.query("SELECT pg_advisory_xact_lock(hashtext('finance_general_ledger'))");
        const posted = await listScope('finance_general_ledger', null);
        if (computeVatClosingNetting({ period, from, to, glEntries: posted }).alreadyPosted) {
          throw new HttpError(409, 'Kỳ kê khai đã có bút toán kết chuyển GTGT. Kiểm tra chứng từ đã ghi sổ.');
        }
        glRecord = await postGlEntry({
          actor,
          entryDate,
          voucherCode: `KTGTGT-${period.replace(/[^A-Za-z0-9]/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`,
          description: `Khấu trừ thuế GTGT đầu vào kỳ ${period} (01/GTGT)`,
          glLines: [
            { account: '33311', debit: offsetVat, credit: 0, note: `Khấu trừ thuế GTGT đầu ra kỳ ${period}` },
            { account: '1331', debit: 0, credit: offsetVat, note: `Kết chuyển thuế GTGT đầu vào được khấu trừ kỳ ${period}` },
          ],
          sourceModule: 'vat_declaration_01_gtgt',
          sourceReference: period,
        });
      }
      const key = randomUUID();
      const record = {
        key,
        code: `01GTGT-${period}`,
        period,
        from,
        to,
        taxCode,
        companyName,
        outputVat,
        deductibleInputVat,
        priorCarriedVat,
        totalSalesBase, totalPurchaseBase, totalInputVat,
        indicators: netting.indicators,
        reconciliation,
        xmlValidation,
        xml,
        glVoucherCode: glRecord?.voucherCode || '',
        status: reconciliation.overallStatus === 'matched' ? 'Đã lập tờ khai' : 'Cần đối chiếu',
      };
      await insertScope('finance_vat_declarations', key, actor.id, record, now());
      await writeAudit(actor, 'finance.vat_declaration.create', record.code, `CT40=${netting.indicators.ct40_vatPayable}`);
      return { record, glRecord };
    });
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  // =========================================================================
  // 16. Dự tính & Ghi nhận thuế TNDN tạm nộp (NĐ 141/2026 - #077)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/tax/cit-provisionals') {
    await requireUser(request);
    const items = await listScope('finance_cit_provisionals', 200);
    sendJson(response, 200, { items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/tax/cit-provisionals') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 64 * 1024);
    const taxYear = Number(body.taxYear || todayInVietnam().slice(0, 4));
    const quarter = String(body.quarter || 'Q1').trim();
    const policy = getActiveTaxPolicy();
    const profile = body.companyTaxProfile || policy.companyTaxProfile;
    const previousYearRevenue = body.previousYearRevenue ?? profile.previousYearRevenue;
    const profitBeforeTax = Number(body.profitBeforeTax);
    if (!Number.isSafeInteger(previousYearRevenue) || previousYearRevenue < 0 || !Number.isSafeInteger(profitBeforeTax)
      || !Number.isInteger(taxYear) || !/^Q[1-4]$/.test(quarter)) {
      throw new HttpError(422, 'Cần có kỳ tính thuế, doanh thu năm trước và lợi nhuận hợp lệ.');
    }
    const projection = calculateCitProjection({
      taxYear, previousYearRevenue, profitBeforeTax, registrationDate: body.registrationDate,
      currentYearRevenue: body.currentYearRevenue, provisional: true,
    }, { ...policy, companyTaxProfile: profile });
    let glRecord = null;
    const payableCit = Math.max(0, Math.round(Number(projection.payableCit || 0)));
    if (body.postToLedger !== false && payableCit > 0) {
      glRecord = await postGlEntry({
        actor,
        entryDate: String(body.entryDate || todayInVietnam()).slice(0, 10),
        voucherCode: `TNDN-${taxYear}-${quarter}-${randomUUID().slice(0, 4).toUpperCase()}`,
        description: `Ghi nhận thuế TNDN tạm tính ${quarter}/${taxYear}`,
        glLines: [
          { account: '8211', debit: payableCit, credit: 0, note: `Chi phí thuế TNDN hiện hành ${quarter}/${taxYear}` },
          { account: '3334', debit: 0, credit: payableCit, note: `Thuế TNDN phải nộp ${quarter}/${taxYear}` },
        ],
        sourceModule: 'cit_provisional',
        sourceReference: `${taxYear}-${quarter}`,
      });
    }
    const key = randomUUID();
    const record = {
      key,
      code: `CIT-${taxYear}-${quarter}-${key.slice(0, 4).toUpperCase()}`,
      taxYear,
      quarter,
      previousYearRevenue,
      profitBeforeTax,
      projection,
      payableCit,
      glVoucherCode: glRecord?.voucherCode || '',
      status: glRecord ? 'Đã hạch toán 8211/3334' : payableCit > 0 ? 'Chưa hạch toán' : 'Miễn hoặc không phát sinh',
    };
    await insertScope('finance_cit_provisionals', key, actor.id, record, now());
    await writeAudit(actor, 'finance.cit_provisional.create', record.code, `payable=${payableCit}`);
    sendJson(response, 201, { item: record, glRecord });
    return true;
  }

  // =========================================================================
  // 17. Thuê tài chính (TK 212 / 3412 - #113)
  // =========================================================================
  if (request.method === 'GET' && resource === '/finance/assets/finance-leases') {
    await requireUser(request);
    const items = await listScope('finance_asset_leases', 300);
    sendJson(response, 200, { items });
    return true;
  }

  if (request.method === 'POST' && resource === '/finance/assets/finance-leases') {
    const actor = await requireAdmin(request);
    const body = await readJson(request, 64 * 1024);
    const assetName = String(body.assetName || '').trim();
    const lessorName = String(body.lessorName || '').trim();
    const leaseStartDate = String(body.leaseStartDate || todayInVietnam()).slice(0, 10);
    const principalVnd = Math.round(Number(body.principalVnd || 0));
    const inputVatVnd = Math.max(0, Math.round(Number(body.inputVatVnd || 0)));
    const leaseMonths = Math.max(1, Math.round(Number(body.leaseMonths || 36)));
    const assetUsefulLifeMonths = Math.max(1, Math.round(Number(body.assetUsefulLifeMonths || leaseMonths)));
    const transfersOwnership = body.transfersOwnership !== false;
    const bargainPurchaseOption = Boolean(body.bargainPurchaseOption);
    const leaseTermRatio = leaseMonths / assetUsefulLifeMonths;
    const qualifiesFinanceLease = transfersOwnership || bargainPurchaseOption || leaseTermRatio >= 0.75;
    if (!qualifiesFinanceLease && body.forceFinanceLease !== true) {
      throw new HttpError(
        422,
        'Hợp đồng chưa đáp ứng tiêu chí thuê tài chính theo VAS 06 (không chuyển giao quyền sở hữu, không có quyền mua giá ưu đãi và thời hạn thuê < 75% đời hữu ích); cần phân loại sang Thuê hoạt động (TK 242/642).',
      );
    }
    if (!assetName || !lessorName || principalVnd <= 0) {
      throw new HttpError(422, 'Cần nhập tên tài sản thuê tài chính, bên cho thuê và nguyên giá > 0.');
    }
    const schedule = Array.isArray(body.schedule) ? body.schedule : [];
    const key = randomUUID();
    const code = String(body.code || `TTC212-${leaseStartDate.replace(/-/g, '')}-${key.slice(0, 4).toUpperCase()}`);
    const glLines = [
      { account: '212', debit: principalVnd, credit: 0, note: `Ghi nhận TSCĐ thuê tài chính ${assetName}` },
      { account: '3412', debit: 0, credit: principalVnd, note: `Nợ gốc thuê tài chính dài hạn - ${lessorName}` },
    ];
    if (inputVatVnd > 0) {
      glLines.push(
        { account: '1332', debit: inputVatVnd, credit: 0, note: `Thuế GTGT đầu vào TSCĐ thuê tài chính ${code}` },
        { account: '3412', debit: 0, credit: inputVatVnd, note: `Thuế GTGT phải trả theo hợp đồng thuê tài chính ${code}` },
      );
    }
    const glRecord = await postGlEntry({
      actor,
      entryDate: leaseStartDate,
      voucherCode: code,
      description: `Ghi nhận hợp đồng thuê tài chính ${code} (${assetName} - ${lessorName})`,
      glLines,
      sourceModule: 'asset_finance_lease_212',
      sourceReference: key,
    });
    const ts = now();
    const assetKey = randomUUID();
    const assetRecord = {
      key: assetKey,
      code,
      name: assetName,
      category: 'Tài sản thuê tài chính',
      assetClass: 'Tài sản cố định thuê tài chính',
      ownershipType: 'Tài sản thuê tài chính (TK 212)',
      originalCost: principalVnd,
      purchasePrice: principalVnd,
      accumulatedDepreciation: 0,
      depreciationMonths: leaseMonths,
      purchaseDate: leaseStartDate,
      status: 'Đang sử dụng',
      lessorName,
      financeLeaseKey: key,
    };
    await insertScope('asset_items', assetKey, actor.id, assetRecord, ts);
    const leaseRecord = {
      key,
      code,
      assetKey,
      assetName,
      lessorId: String(body.lessorId || '').trim(),
      lessorName,
      leaseStartDate,
      leaseMonths,
      assetUsefulLifeMonths,
      transfersOwnership,
      bargainPurchaseOption,
      principalVnd,
      remainingPrincipalVnd: principalVnd,
      inputVatVnd,
      schedule,
      payments: [],
      glVoucherCode: glRecord?.voucherCode || '',
      status: 'Đang thuê tài chính',
    };
    await insertScope('finance_asset_leases', key, actor.id, leaseRecord, ts);
    await writeAudit(actor, 'finance.asset_finance_lease.create', code, `${assetName} ${principalVnd} VND`);
    sendJson(response, 201, { item: leaseRecord, asset: assetRecord, glRecord });
    return true;
  }

  const leasePayMatch = /^\/finance\/assets\/finance-leases\/([^/]+)\/pay$/.exec(resource);
  if (request.method === 'POST' && leasePayMatch) {
    const actor = await requireAdmin(request);
    const key = decodeURIComponent(leasePayMatch[1]);
    const existing = await getScopeOne('finance_asset_leases', key);
    if (!existing) throw new HttpError(404, 'Không tìm thấy hợp đồng thuê tài chính.');
    if (existing.status === 'Đã tất toán') throw new HttpError(422, 'Hợp đồng thuê tài chính này đã tất toán.');
    const body = await readJson(request, 32 * 1024);
    const paymentDate = String(body.paymentDate || todayInVietnam()).slice(0, 10);
    const principalPaidVnd = Math.max(0, Math.round(Number(body.principalPaidVnd || 0)));
    const interestPaidVnd = Math.max(0, Math.round(Number(body.interestPaidVnd || 0)));
    const earlyFeeVnd = Math.max(0, Math.round(Number(body.earlyFeeVnd || 0)));
    const cashAccount = String(body.cashAccount || '1121').trim() || '1121';
    const remainingBefore = Math.max(0, Math.round(Number(existing.remainingPrincipalVnd ?? existing.principalVnd ?? 0)));
    if (principalPaidVnd > remainingBefore) {
      throw new HttpError(422, `Số gốc trả (${principalPaidVnd.toLocaleString('vi-VN')}đ) vượt dư nợ gốc còn lại (${remainingBefore.toLocaleString('vi-VN')}đ).`);
    }
    const totalOut = principalPaidVnd + interestPaidVnd + earlyFeeVnd;
    if (totalOut <= 0) throw new HttpError(422, 'Số tiền thanh toán thuê tài chính phải > 0.');
    const glLines = [];
    if (principalPaidVnd > 0) glLines.push({ account: '3412', debit: principalPaidVnd, credit: 0, note: `Trả gốc thuê tài chính ${existing.code}` });
    if (interestPaidVnd + earlyFeeVnd > 0) glLines.push({ account: '635', debit: interestPaidVnd + earlyFeeVnd, credit: 0, note: `Lãi và phí thuê tài chính ${existing.code}` });
    glLines.push({ account: cashAccount, debit: 0, credit: totalOut, note: `Chi tiền thanh toán thuê tài chính ${existing.code}` });
    const glRecord = await postGlEntry({
      actor,
      entryDate: paymentDate,
      voucherCode: `TT212-${paymentDate.replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`,
      description: `${body.isEarlySettlement ? 'Tất toán sớm' : 'Thanh toán kỳ'} thuê tài chính ${existing.code}`,
      glLines,
      sourceModule: 'asset_finance_lease_payment',
      sourceReference: `${key}:${paymentDate}`,
    });
    const nextRemaining = remainingBefore - principalPaidVnd;
    const updated = {
      ...existing,
      remainingPrincipalVnd: nextRemaining,
      status: nextRemaining === 0 ? 'Đã tất toán' : 'Đang thuê tài chính',
      payments: [
        ...(Array.isArray(existing.payments) ? existing.payments : []),
        { paymentDate, principalPaidVnd, interestPaidVnd, earlyFeeVnd, isEarlySettlement: Boolean(body.isEarlySettlement), glVoucherCode: glRecord?.voucherCode || '' },
      ],
    };
    await updateScope('finance_asset_leases', key, updated, now());
    await writeAudit(actor, 'finance.asset_finance_lease.pay', existing.code, `principal=${principalPaidVnd} interest=${interestPaidVnd}`);
    sendJson(response, 200, { item: updated, glRecord });
    return true;
  }

  return false;
}
