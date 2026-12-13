export interface TableExportMatrix {
  headers: string[];
  rows: (string | number)[][];
}

const IGNORED_COL_KEYS = new Set(['actions', 'action', 'thao_tac', 'thaotac', 'save', 'delete', 'edit', 'select', 'checkbox']);
const IGNORED_TITLE_PATTERNS = /^(thao\s*tác|hành\s*động|chọn|xóa|sửa|lưu|\s*)$/i;

export function extractReactNodeText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) {
    return node.map(extractReactNodeText).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  if (typeof node === 'object' && node !== null && 'props' in (node as any)) {
    const props: any = (node as any).props || {};
    if (props.children !== undefined) {
      return extractReactNodeText(props.children);
    }
    if (typeof props.value === 'string' || typeof props.value === 'number') {
      return String(props.value);
    }
    if (typeof props.title === 'string') {
      return props.title;
    }
  }
  return '';
}

function resolvePathValue(record: any, dataIndex: string | string[] | undefined): unknown {
  if (!record || dataIndex === undefined) return undefined;
  if (Array.isArray(dataIndex)) {
    let cur = record;
    for (const part of dataIndex) {
      if (cur == null) return undefined;
      cur = cur[part];
    }
    return cur;
  }
  return record[dataIndex];
}

function normalizeCellValue(raw: unknown): string | number {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : '';
  if (typeof raw === 'boolean') return raw ? 'Có' : 'Không';
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (item === null || item === undefined) return '';
        if (typeof item === 'object') {
          return String((item as any).name || (item as any).label || (item as any).code || (item as any).title || '');
        }
        return String(item);
      })
      .filter(Boolean)
      .join(', ');
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, any>;
    if (obj.name || obj.title || obj.label || obj.code) {
      return String(obj.name || obj.title || obj.label || obj.code);
    }
    try {
      return JSON.stringify(obj);
    } catch {
      return '';
    }
  }
  return String(raw);
}

/**
 * Extracts clean headers and rows from any AntD / KTable column definitions and data rows.
 * Skips action columns and safely unwraps rendered React elements when dataIndex is absent.
 */
export function extractTableExportMatrix(columns: any[], dataSource: any[]): TableExportMatrix {
  const safeCols = (Array.isArray(columns) ? columns : []).filter((col) => {
    if (!col) return false;
    const key = String(col.key || (Array.isArray(col.dataIndex) ? col.dataIndex.join('.') : col.dataIndex) || '').toLowerCase();
    if (IGNORED_COL_KEYS.has(key)) return false;
    const titleText = typeof col.title === 'string' ? col.title.trim() : extractReactNodeText(col.title);
    if (!titleText || IGNORED_TITLE_PATTERNS.test(titleText)) return false;
    if (col.exportable === false) return false;
    return Boolean(col.dataIndex !== undefined || typeof col.render === 'function');
  });

  const headers = safeCols.map((col) => (typeof col.title === 'string' ? col.title.trim() : extractReactNodeText(col.title)));
  const rows: (string | number)[][] = (Array.isArray(dataSource) ? dataSource : []).map((record, rowIdx) =>
    safeCols.map((col) => {
      const raw = resolvePathValue(record, col.dataIndex);
      if (raw !== undefined && raw !== null && typeof raw !== 'object') {
        return normalizeCellValue(raw);
      }
      if (typeof col.render === 'function') {
        try {
          const rendered = col.render(raw, record, rowIdx);
          const text = extractReactNodeText(rendered);
          if (text) return text;
        } catch {
          // Fall back to raw value if render relies on hooks or DOM
        }
      }
      return normalizeCellValue(raw);
    }),
  );

  return { headers, rows };
}

export function sanitizeExportFilename(baseName: string): string {
  const cleaned = String(baseName || 'du_lieu_erp')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || 'du_lieu_erp';
}
