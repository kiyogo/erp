// Fixed-point BigInt accounting math and Vietnamese shorthand input parser.
// Supports shorthand like "15tr", "250k", "1.5ty", "1.200.000", and safe arithmetic "100*1.1", "15tr+250k".

const UNIT_MULTIPLIERS: Record<string, number> = {
  k: 1_000,
  ng: 1_000,
  nghin: 1_000,
  ngan: 1_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  m: 1_000_000,
  ty: 1_000_000_000,
  ti: 1_000_000_000,
  b: 1_000_000_000,
};

function normalizeDiacritics(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function parseSingleToken(token: string): number | null {
  const cleaned = normalizeDiacritics(token).replace(/\s+/g, '').replace(/(vnd|d)$/i, '');
  if (!cleaned) return null;
  const unitMatch = /^(\d+(?:[.,]\d+)?)(ty|ti|trieu|tr|nghin|ngan|ng|k|m|b)$/.exec(cleaned);
  if (unitMatch) {
    const numStr = unitMatch[1].replace(',', '.');
    const mult = UNIT_MULTIPLIERS[unitMatch[2]] || 1;
    const val = Number(numStr) * mult;
    return Number.isFinite(val) ? val : null;
  }
  // Thousands-grouped Vietnamese integer e.g. 1.250.000 or 1,250,000
  if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/\./g, ''));
    return Number.isFinite(val) ? val : null;
  }
  if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  }
  // Standard decimal number (dot or comma decimal)
  if (/^\d+(?:[.,]\d+)?$/.test(cleaned)) {
    const val = Number(cleaned.replace(',', '.'));
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

/**
 * Safe recursive-descent parser for Vietnamese accounting money shorthand & simple +-/* expressions.
 * Returns null if input cannot be parsed cleanly.
 */
export function parseAccountingShorthand(raw: string | number | null | undefined, decimals = 0): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const factor = 10 ** Math.max(0, decimals);
    return Math.round(raw * factor) / factor;
  }
  const src = normalizeDiacritics(String(raw ?? '')).trim();
  if (!src) return null;

  // Tokenize numbers (with optional unit suffix) and operators + - * / ( )
  const rawTokens: string[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      rawTokens.push(ch);
      i += 1;
      continue;
    }
    let j = i;
    while (j < src.length && !/[\s+\-*/()]/.test(src[j])) {
      j += 1;
    }
    rawTokens.push(src.slice(i, j));
    i = j;
  }
  // Merge spaced unit suffixes like "2,5 trieu" or "15 tr" -> "2,5trieu", "15tr"
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (tokens.length > 0 && /^(ty|ti|trieu|tr|nghin|ngan|ng|k|m|b|vnd|d)$/.test(tok) && /^\d/.test(tokens[tokens.length - 1])) {
      tokens[tokens.length - 1] += tok;
    } else {
      tokens.push(tok);
    }
  }
  if (tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseUnary();
      if (right === null) return null;
      if (op === '/' && right === 0) return null;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  };

  const parseUnary = (): number | null => {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      const v = parseUnary();
      return v === null ? null : -v;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number | null => {
    if (peek() === '(') {
      consume();
      const val = parseExpr();
      if (val === null || peek() !== ')') return null;
      consume();
      return val;
    }
    const tok = consume();
    if (!tok) return null;
    return parseSingleToken(tok);
  };

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  const factor = 10 ** Math.max(0, decimals);
  return Math.round(result * factor) / factor;
}

/** Exact BigInt integer VND summation without float drift. */
export function sumMoneyBigInt(values: Array<number | string | bigint | null | undefined>): bigint {
  let total = 0n;
  for (const v of values) {
    if (typeof v === 'bigint') {
      total += v;
    } else {
      const n = Number(v ?? 0);
      if (Number.isFinite(n)) {
        total += BigInt(Math.round(n));
      }
    }
  }
  return total;
}

/** Exact BigInt line net calculation: quantity scaled to 1/1000, unitPrice scaled to 1/100 VND, minus discount. */
export function computeLineAmountBigInt(line: {
  quantity: number | string;
  unitPrice: number | string;
  discount?: number | string;
}): bigint {
  const qtyNum = Number(line.quantity || 0);
  const priceNum = Number(line.unitPrice || 0);
  const discNum = Number(line.discount || 0);
  if (!Number.isFinite(qtyNum) || !Number.isFinite(priceNum) || !Number.isFinite(discNum)) return 0n;
  const qtyMilli = BigInt(Math.round(qtyNum * 1000));
  const unitPriceBig = BigInt(Math.round(priceNum * 100));
  const discBig = BigInt(Math.round(discNum));
  const prod = qtyMilli * unitPriceBig;
  // Round the product once, after multiplying both scaled inputs.
  const gross = prod >= 0n ? (prod + 50000n) / 100000n : (prod - 50000n) / 100000n;
  return gross - discBig;
}

/**
 * Exact BigInt proportional allocation using Largest Remainder method.
 * Guarantees sum(result) === total with zero rounding drift.
 */
export function allocateAmountBigInt(total: bigint, weights: bigint[]): bigint[] {
  if (weights.length === 0) return [];
  const positiveWeights = weights.map((w) => (w > 0n ? w : 0n));
  const weightSum = positiveWeights.reduce((acc, w) => acc + w, 0n);
  if (weightSum === 0n) {
    return weights.map(() => 0n);
  }
  const sign = total < 0n ? -1n : 1n;
  const absTotal = total < 0n ? -total : total;

  const baseShares: bigint[] = [];
  const remainders: Array<{ index: number; rem: bigint }> = [];
  let allocated = 0n;

  for (let i = 0; i < positiveWeights.length; i += 1) {
    const num = absTotal * positiveWeights[i];
    const q = num / weightSum;
    const rem = num % weightSum;
    baseShares.push(q);
    remainders.push({ index: i, rem });
    allocated += q;
  }

  let leftover = absTotal - allocated;
  remainders.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.index - b.index));
  for (let i = 0; i < remainders.length && leftover > 0n; i += 1) {
    if (positiveWeights[remainders[i].index] > 0n) {
      baseShares[remainders[i].index] += 1n;
      leftover -= 1n;
    }
  }

  return baseShares.map((v) => v * sign);
}

/** Exact BigInt VAT split from tax-inclusive gross total: net + vat === grossTotal. */
export function splitVatFromGrossBigInt(grossTotal: bigint, vatRatePercent: number): { net: bigint; vat: bigint } {
  const rateScaled = BigInt(Math.round(Math.max(0, Number(vatRatePercent || 0)) * 100));
  const denom = 10_000n + rateScaled;
  const num = grossTotal * 10_000n;
  const net = num >= 0n ? (num + denom / 2n) / denom : (num - denom / 2n) / denom;
  const vat = grossTotal - net;
  return { net, vat };
}
