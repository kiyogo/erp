export type OfficeDocKind = 'word' | 'excel' | 'slides' | 'pdf' | 'markdown' | 'html' | 'whiteboard' | 'text';

export function inferOfficeDocKind(fileName: string): OfficeDocKind {
  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'docx' || ext === 'doc' || ext === 'rtf') return 'word';
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'ods') return 'excel';
  if (ext === 'pptx' || ext === 'ppt') return 'slides';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'gwb' || ext === 'whiteboard' || fileName.toLowerCase().endsWith('.board.json')) return 'whiteboard';
  return 'text';
}

export function colIndexToLabel(index: number): string {
  let result = '';
  let n = index + 1;
  while (n > 0) {
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function colLabelToIndex(label: string): number {
  let acc = 0;
  const upper = label.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    acc = acc * 26 + (upper.charCodeAt(i) - 64);
  }
  return acc - 1;
}

export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const col = colLabelToIndex(m[1]);
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { row, col };
}

export function parseNumericCell(value: string): number | null {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/\s+/g, '').replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function collectRangeValues(rangeText: string, rows: string[][], depth: number): number[] {
  const parts = rangeText.split(':').map((p) => p.trim());
  if (parts.length === 1) {
    const ref = parseCellRef(parts[0]);
    if (ref) {
      const raw = rows[ref.row]?.[ref.col] ?? '';
      const val = evaluateCellDisplayValue(raw, rows, depth + 1);
      const n = parseNumericCell(val);
      return n === null ? [] : [n];
    }
    const lit = parseNumericCell(parts[0]);
    return lit === null ? [] : [lit];
  }
  const start = parseCellRef(parts[0]);
  const end = parseCellRef(parts[1]);
  if (!start || !end) return [];
  const r0 = Math.min(start.row, end.row);
  const r1 = Math.max(start.row, end.row);
  const c0 = Math.min(start.col, end.col);
  const c1 = Math.max(start.col, end.col);
  const nums: number[] = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const raw = rows[r]?.[c] ?? '';
      const val = evaluateCellDisplayValue(raw, rows, depth + 1);
      const n = parseNumericCell(val);
      if (n !== null) nums.push(n);
    }
  }
  return nums;
}

function splitTopLevelArgs(argStr: string): string[] {
  const args: string[] = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth += 1;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth -= 1;
      current += ch;
    } else if (!inQuotes && depth === 0 && (ch === ',' || ch === ';')) {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() || args.length > 0) args.push(current.trim());
  return args;
}

function evaluateArithmeticExpression(expr: string): number | null {
  const tokens: Array<{ type: 'num' | 'op'; value: string }> = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i];
        i += 1;
      }
      tokens.push({ type: 'num', value: numStr });
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    return null;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'op' && tok.value === '+') {
      consume();
      return parseFactor();
    }
    if (tok.type === 'op' && tok.value === '-') {
      consume();
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseExpr();
      if (val === null || peek()?.value !== ')') return null;
      consume();
      return val;
    }
    if (tok.type === 'num') {
      consume();
      const n = Number(tok.value);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

function formatComputedNumber(n: number): string {
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return String(Number(n.toFixed(4)));
}

export function evaluateCellDisplayValue(raw: string, rows: string[][], depth = 0): string {
  const str = String(raw ?? '');
  if (!str.startsWith('=')) return str;
  if (depth > 12) return '#REF!';
  const body = str.slice(1).trim();
  if (!body) return '';

  const ifMatch = /^IF\s*\(([\s\S]*)\)$/i.exec(body);
  if (ifMatch) {
    const args = splitTopLevelArgs(ifMatch[1]);
    if (args.length >= 2) {
      const condMatch = /^(.+?)(>=|<=|<>|!=|=|>|<)(.+)$/.exec(args[0]);
      if (condMatch) {
        const lv = evaluateCellDisplayValue(`=${condMatch[1].trim()}`, rows, depth + 1);
        const rv = evaluateCellDisplayValue(`=${condMatch[3].trim()}`, rows, depth + 1);
        const ln = parseNumericCell(lv);
        const rn = parseNumericCell(rv);
        const op = condMatch[2];
        let passed = false;
        if (ln !== null && rn !== null) {
          if (op === '>') passed = ln > rn;
          else if (op === '<') passed = ln < rn;
          else if (op === '>=') passed = ln >= rn;
          else if (op === '<=') passed = ln <= rn;
          else if (op === '=') passed = Math.abs(ln - rn) < 1e-9;
          else passed = Math.abs(ln - rn) >= 1e-9;
        } else {
          passed = op === '=' ? lv === rv : lv !== rv;
        }
        const chosen = (passed ? args[1] : args[2] ?? '').trim();
        if (chosen.startsWith('"') && chosen.endsWith('"')) return chosen.slice(1, -1);
        return evaluateCellDisplayValue(`=${chosen}`, rows, depth + 1);
      }
    }
  }

  const fnMatch = /^([A-Za-z]+)\s*\(([\s\S]*)\)$/.exec(body);
  if (fnMatch) {
    const fn = fnMatch[1].toUpperCase();
    const argParts = splitTopLevelArgs(fnMatch[2]);
    if (fn === 'SUM' || fn === 'AVERAGE' || fn === 'AVG' || fn === 'MIN' || fn === 'MAX' || fn === 'COUNT') {
      const nums: number[] = [];
      for (const part of argParts) {
        if (!part) continue;
        if (part.includes(':') || parseCellRef(part)) {
          nums.push(...collectRangeValues(part, rows, depth));
        } else {
          const ev = evaluateCellDisplayValue(`=${part}`, rows, depth + 1);
          const n = parseNumericCell(ev);
          if (n !== null) nums.push(n);
        }
      }
      if (fn === 'COUNT') return String(nums.length);
      if (nums.length === 0) return '0';
      if (fn === 'SUM') return formatComputedNumber(nums.reduce((a, b) => a + b, 0));
      if (fn === 'AVERAGE' || fn === 'AVG') return formatComputedNumber(nums.reduce((a, b) => a + b, 0) / nums.length);
      if (fn === 'MIN') return formatComputedNumber(Math.min(...nums));
      if (fn === 'MAX') return formatComputedNumber(Math.max(...nums));
    }
    if (fn === 'ABS' && argParts.length === 1) {
      const n = parseNumericCell(evaluateCellDisplayValue(`=${argParts[0]}`, rows, depth + 1));
      return n === null ? '#VALUE!' : formatComputedNumber(Math.abs(n));
    }
    if (fn === 'ROUND' && argParts.length >= 1) {
      const n = parseNumericCell(evaluateCellDisplayValue(`=${argParts[0]}`, rows, depth + 1));
      const digits = parseNumericCell(argParts[1] ?? '0') ?? 0;
      if (n === null) return '#VALUE!';
      const factor = Math.pow(10, Math.max(0, Math.min(6, Math.round(digits))));
      return formatComputedNumber(Math.round(n * factor) / factor);
    }
  }

  const substituted = body.replace(/\$?[A-Za-z]{1,3}\$?\d+/g, (token) => {
    const ref = parseCellRef(token);
    if (!ref) return token;
    const cellRaw = rows[ref.row]?.[ref.col] ?? '';
    const evaluated = evaluateCellDisplayValue(cellRaw, rows, depth + 1);
    const num = parseNumericCell(evaluated);
    return num === null ? '0' : String(num);
  });

  const calc = evaluateArithmeticExpression(substituted);
  if (calc !== null) return formatComputedNumber(calc);
  return '#ERR';
}
