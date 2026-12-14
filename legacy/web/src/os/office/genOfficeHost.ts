import * as XLSX from 'xlsx';
import api from '../../api/axios';
import { aiAgentApi } from '../../api/endpoints';
import { saveBlobDirectlyToDevice } from '../../utils/fileExporter';

export type GenOfficeAppType = 'docs' | 'sheets' | 'pdf' | 'markdown' | 'html' | 'whiteboard';

export interface GenOfficeSaveContext {
  isSaveAs: boolean;
  suggestedName?: string;
  isAuto: boolean;
}

export interface GenOfficeHostCallbacks {
  getFileName: () => string;
  getAuthorName: () => string;
  getTheme: () => 'light' | 'dark';
  onDirtyChange: (dirty: boolean) => void;
  onBlobUpdated: (blob: Blob) => void;
  onBlobSaved: (blob: Blob, ctx: GenOfficeSaveContext) => Promise<{ ok: boolean; path?: string; error?: string }>;
}

interface CellRecord {
  row: number;
  column: number;
  value: string | number | boolean | null;
  formula?: string;
}

interface MergeArea {
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
}

interface ColumnWidthMeta {
  startColumn: number;
  endColumn: number;
  width?: number;
  hidden: boolean;
}

interface SheetModel {
  id: string;
  name: string;
  rowCount: number;
  columnCount: number;
  cells: Map<string, CellRecord>;
  merges: MergeArea[];
  columnWidths: ColumnWidthMeta[];
  hidden: boolean;
  tabColor: string | null;
}

let hostSessionSeq = 0;

function nextUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  hostSessionSeq += 1;
  const suffix = String(hostSessionSeq).padStart(12, '0');
  return `00000000-0000-4000-8000-${suffix}`;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const bytes = new Uint8Array(digest);
      let hex = '';
      for (let i = 0; i < bytes.length; i += 1) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      if (hex.length === 64) return hex;
    }
  } catch (_err) {
    // Non-secure context fallback
  }
  // Deterministic 64-hex fallback digest over buffer bytes
  const bytes = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 31) + bytes[i] + i) >>> 0;
  }
  const part = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  return part.repeat(4).slice(0, 64);
}

function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

function parseCellKey(key: string): { row: number; col: number } {
  const idx = key.indexOf(':');
  return {
    row: parseInt(key.slice(0, idx), 10),
    col: parseInt(key.slice(idx + 1), 10),
  };
}

function defaultBlankSheets(): SheetModel[] {
  const cells = new Map<string, CellRecord>();
  const rows: Array<Array<string | number>> = [
    ['STT', 'Hạng mục', 'Số lượng', 'Đơn giá', 'Thành tiền'],
    [1, 'Hạng mục 1', 1, 100000, '=C2*D2'],
    [2, 'Hạng mục 2', 2, 250000, '=C3*D3'],
    ['', 'Tổng cộng', '', '', '=SUM(E2:E3)'],
  ];
  rows.forEach((line, r) => {
    line.forEach((raw, c) => {
      if (raw === '') return;
      if (typeof raw === 'string' && raw.startsWith('=')) {
        cells.set(cellKey(r, c), { row: r, column: c, value: null, formula: raw });
      } else {
        cells.set(cellKey(r, c), { row: r, column: c, value: raw });
      }
    });
  });
  return [
    {
      id: 'sheet-1',
      name: 'Sheet1',
      rowCount: 200,
      columnCount: 26,
      cells,
      merges: [],
      columnWidths: [
        { startColumn: 0, endColumn: 0, width: 8, hidden: false },
        { startColumn: 1, endColumn: 1, width: 26, hidden: false },
        { startColumn: 2, endColumn: 4, width: 15, hidden: false },
      ],
      hidden: false,
      tabColor: null,
    },
  ];
}

async function parseBlobToSheetModels(blob: Blob | null, fileName: string): Promise<SheetModel[]> {
  if (!blob || blob.size === 0) {
    return defaultBlankSheets();
  }
  try {
    const buf = await blob.arrayBuffer();
    const lower = fileName.toLowerCase();
    const wb = lower.endsWith('.csv')
      ? XLSX.read(new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buf)), { type: 'string' })
      : XLSX.read(buf, { type: 'array' });

    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      return defaultBlankSheets();
    }

    return wb.SheetNames.map((sheetName, idx) => {
      const ws = wb.Sheets[sheetName];
      const cells = new Map<string, CellRecord>();
      let maxRow = 0;
      let maxCol = 0;

      if (ws && ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref']);
        maxRow = range.e.r;
        maxCol = range.e.c;
        for (let r = range.s.r; r <= range.e.r; r += 1) {
          for (let c = range.s.c; c <= range.e.c; c += 1) {
            const addr = XLSX.utils.encode_cell({ r, c });
            const cell = ws[addr];
            if (!cell) continue;
            const formula =
              typeof cell.f === 'string' && cell.f.length > 0
                ? cell.f.startsWith('=')
                  ? cell.f
                  : `=${cell.f}`
                : undefined;
            let value: string | number | boolean | null = null;
            if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
              value = cell.v;
            } else if (typeof cell.v === 'boolean') {
              value = cell.v;
            } else if (cell.v != null) {
              value = String(cell.v);
            } else if (cell.w != null) {
              value = String(cell.w);
            }
            if (value !== null || formula) {
              cells.set(cellKey(r, c), {
                row: r,
                column: c,
                value,
                ...(formula ? { formula } : {}),
              });
            }
          }
        }
      }

      const merges: MergeArea[] = Array.isArray(ws?.['!merges'])
        ? ws['!merges'].map((m) => ({
            startRow: m.s.r,
            startColumn: m.s.c,
            endRow: m.e.r,
            endColumn: m.e.c,
          }))
        : [];

      const columnWidths: ColumnWidthMeta[] = [];
      if (Array.isArray(ws?.['!cols'])) {
        ws['!cols'].forEach((colInfo, colIdx) => {
          if (!colInfo) return;
          const w = typeof colInfo.wch === 'number' && colInfo.wch > 0 ? colInfo.wch : undefined;
          const hidden = colInfo.hidden === true;
          if (w !== undefined || hidden) {
            columnWidths.push({
              startColumn: colIdx,
              endColumn: colIdx,
              ...(w !== undefined ? { width: w } : {}),
              hidden,
            });
          }
        });
      }

      return {
        id: `sheet-${idx + 1}`,
        name: sheetName || `Sheet${idx + 1}`,
        rowCount: Math.max(200, maxRow + 80),
        columnCount: Math.max(26, maxCol + 12),
        cells,
        merges,
        columnWidths,
        hidden: false,
        tabColor: null,
      };
    });
  } catch (err) {
    console.warn('[genoffice-host] Failed to parse spreadsheet blob:', err);
    return defaultBlankSheets();
  }
}

function serializeSheetModelsToBlob(sheets: SheetModel[], fileName: string, csvOverride?: string): Blob {
  if (typeof csvOverride === 'string') {
    return new Blob([`\uFEFF${csvOverride}`], { type: 'text/csv;charset=utf-8' });
  }
  const wb = XLSX.utils.book_new();
  const safeSheets = sheets.length > 0 ? sheets : defaultBlankSheets();

  for (const sheet of safeSheets) {
    const ws: XLSX.WorkSheet = {};
    let maxRow = 0;
    let maxCol = 0;
    let hasAny = false;

    sheet.cells.forEach((cell) => {
      if (cell.value === null && !cell.formula) return;
      hasAny = true;
      if (cell.row > maxRow) maxRow = cell.row;
      if (cell.column > maxCol) maxCol = cell.column;
      const addr = XLSX.utils.encode_cell({ r: cell.row, c: cell.column });
      const cellObj: XLSX.CellObject = { t: 's', v: '' };

      if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
        cellObj.t = 'n';
        cellObj.v = cell.value;
      } else if (typeof cell.value === 'boolean') {
        cellObj.t = 'b';
        cellObj.v = cell.value;
      } else if (typeof cell.value === 'string') {
        cellObj.t = 's';
        cellObj.v = cell.value;
      } else if (cell.formula) {
        cellObj.t = 'n';
        cellObj.v = 0;
      }
      if (cell.formula) {
        cellObj.f = cell.formula.startsWith('=') ? cell.formula.slice(1) : cell.formula;
      }
      ws[addr] = cellObj;
    });

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: hasAny ? maxRow : 0, c: hasAny ? maxCol : 0 } });
    if (sheet.merges.length > 0) {
      ws['!merges'] = sheet.merges.map((m) => ({
        s: { r: m.startRow, c: m.startColumn },
        e: { r: m.endRow, c: m.endColumn },
      }));
    }
    if (sheet.columnWidths.length > 0) {
      const cols: XLSX.ColInfo[] = [];
      for (const cw of sheet.columnWidths) {
        for (let c = cw.startColumn; c <= cw.endColumn; c += 1) {
          cols[c] = {
            ...(cw.width !== undefined ? { wch: cw.width } : {}),
            ...(cw.hidden ? { hidden: true } : {}),
          };
        }
      }
      ws['!cols'] = cols;
    }

    const safeName = (sheet.name || 'Sheet1').replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet1';
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  if (fileName.toLowerCase().endsWith('.csv')) {
    const first = wb.Sheets[wb.SheetNames[0]];
    const csv = first ? XLSX.utils.sheet_to_csv(first) : '';
    return new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function shiftCellsForStructuralOp(sheet: SheetModel, op: any): void {
  const kind = op?.kind;
  if (kind === 'merge-cells' && op.range) {
    sheet.merges.push({
      startRow: op.range.startRow,
      startColumn: op.range.startColumn,
      endRow: op.range.endRow,
      endColumn: op.range.endColumn,
    });
    return;
  }
  if (kind === 'unmerge-cells' && op.range) {
    sheet.merges = sheet.merges.filter(
      (m) =>
        m.endRow < op.range.startRow ||
        m.startRow > op.range.endRow ||
        m.endColumn < op.range.startColumn ||
        m.startColumn > op.range.endColumn,
    );
    return;
  }
  if (kind === 'set-col-size') {
    const start = Number(op.start) || 0;
    const end = Number(op.end) || start;
    sheet.columnWidths = sheet.columnWidths.filter((w) => w.endColumn < start || w.startColumn > end);
    if (typeof op.size === 'number' && op.size > 0) {
      sheet.columnWidths.push({ startColumn: start, endColumn: end, width: op.size, hidden: false });
    }
    return;
  }
  if (kind === 'insert-rows' || kind === 'remove-rows' || kind === 'insert-cols' || kind === 'remove-cols') {
    const idx = Number(op.index) || 0;
    const count = Number(op.count) || 0;
    if (count <= 0) return;
    const nextCells = new Map<string, CellRecord>();
    sheet.cells.forEach((cell) => {
      let r = cell.row;
      let c = cell.column;
      if (kind === 'insert-rows') {
        if (r >= idx) r += count;
      } else if (kind === 'remove-rows') {
        if (r >= idx && r < idx + count) return;
        if (r >= idx + count) r -= count;
      } else if (kind === 'insert-cols') {
        if (c >= idx) c += count;
      } else if (kind === 'remove-cols') {
        if (c >= idx && c < idx + count) return;
        if (c >= idx + count) c -= count;
      }
      nextCells.set(cellKey(r, c), { ...cell, row: r, column: c });
    });
    sheet.cells = nextCells;
    if (kind === 'insert-rows') sheet.rowCount += count;
    if (kind === 'insert-cols') sheet.columnCount += count;
  }
}

export interface GenOfficeHostController {
  tabId: string;
  appType: GenOfficeAppType;
  getTheme: () => 'light' | 'dark';
  getAuthorName: () => string;
  setDirty: (dirty: boolean) => void;
  downloadText: (fileName: string, text: string, mime: string) => void;
  getAiSettings: () => Promise<Record<string, unknown>>;
  aiStream: (request: any, emitChunk: (chunk: any) => void) => Promise<void>;
  aiStreamCancel: (requestId: string) => Promise<void>;
  docs?: {
    consumePendingOpenDocx: () => Promise<any>;
    saveDocx: (path: string, data: ArrayBuffer, auto: boolean) => Promise<any>;
    saveDocxNew: (defaultName: string, data: ArrayBuffer) => Promise<any>;
    saveDocxAs: (defaultName: string, data: ArrayBuffer, sourcePath?: string | null) => Promise<any>;
  };
  sheets?: {
    hasQueuedWorkbook: () => Promise<boolean>;
    selectWorkbook: () => Promise<any>;
    reopenWorkbook: (path: string) => Promise<any>;
    readWorkbookRange: (request: any) => Promise<any>;
    readWorkbookFormulas: (request: any) => Promise<any>;
    findWorkbookCells: (request: any) => Promise<any>;
    beginSaveEditsTransfer: (request: any) => Promise<void>;
    sendSaveEditsChunk: (request: any) => Promise<void>;
    abortSaveEditsTransfer: (request: any) => Promise<void>;
    saveWorkbookEdits: (request: any) => Promise<any>;
    getCurrentBlob: () => Blob;
  };
  pdf?: {
    consumePending: () => Promise<string | null>;
    readFile: (path: string) => Promise<Uint8Array>;
    readFileChunk: (path: string, start: number, end: number) => Promise<{ data: Uint8Array; fileSize: number }>;
    save: (request: any) => Promise<{ ok: boolean; error?: string }>;
  };
  text?: {
    consumePending: () => Promise<string | null>;
    readFile: (path: string) => Promise<string>;
    save: (request: any) => Promise<{ ok: boolean; path?: string; error?: string }>;
  };
  whiteboard?: {
    load: () => Promise<any>;
    update: (board: any, rev: number) => void;
    save: (asCopy: boolean) => Promise<boolean>;
    autoSave: () => Promise<boolean>;
  };
  dispose: () => void;
}

declare global {
  interface Window {
    __KIYOVN_GENOFFICE_HOSTS__?: Record<string, GenOfficeHostController>;
  }
}

export async function createGenOfficeHost(
  tabId: string,
  appType: GenOfficeAppType,
  initialBlob: Blob | null,
  hasFileId: boolean,
  callbacks: GenOfficeHostCallbacks,
): Promise<GenOfficeHostController> {
  const objectUrls: string[] = [];
  const activeAbortControllers = new Map<string, AbortController>();
  let aiSessionId: string | null = null;

  const baseHost: GenOfficeHostController = {
    tabId,
    appType,
    getTheme: () => callbacks.getTheme(),
    getAuthorName: () => callbacks.getAuthorName(),
    setDirty: (dirty) => callbacks.onDirtyChange(dirty),
    downloadText: (fileName, text, mime) => {
      const blob = new Blob([text], { type: mime });
      saveBlobDirectlyToDevice(fileName, blob);
    },
    getAiSettings: async () => ({
      provider: 'openai',
      model: 'kiyovn-agent',
      apiKey: 'kiyovn-erp-bridge',
      baseUrl: '/api/v1/ai',
      providers: {
        openai: {
          apiKey: 'kiyovn-erp-bridge',
          model: 'kiyovn-agent',
          baseUrl: '/api/v1/ai',
        },
      },
    }),
    aiStream: async (request, emitChunk) => {
      const requestId = String(request?.requestId || nextUuid());
      const controller = new AbortController();
      activeAbortControllers.set(requestId, controller);

      try {
        if (!aiSessionId) {
          const created = await aiAgentApi.createSession({ title: `GenOffice: ${callbacks.getFileName()}` });
          aiSessionId = created?.data?.session?.id || null;
        }
        if (!aiSessionId) {
          emitChunk({
            requestId,
            type: 'error',
            error: 'Chưa tạo được phiên AI. Vui lòng kết nối tài khoản AI trong ứng dụng AI của KIYOVN OS.',
          });
          return;
        }

        const msgs = Array.isArray(request?.messages) ? request.messages : [];
        const userParts: string[] = [];
        for (const m of msgs.slice(-6)) {
          const role = m?.role === 'assistant' ? 'Trợ lý' : m?.role === 'system' ? 'Hệ thống' : 'Người dùng';
          const content =
            typeof m?.content === 'string'
              ? m.content
              : Array.isArray(m?.content)
                ? m.content
                    .map((p: any) => (typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : ''))
                    .filter(Boolean)
                    .join('\n')
                : '';
          if (content.trim()) {
            userParts.push(`[${role}]: ${content.trim().slice(0, 4000)}`);
          }
        }
        const promptText =
          userParts.join('\n\n') || `Hỗ trợ xử lý tệp "${callbacks.getFileName()}" trong KIYOVN Office.`;

        const baseURL = String(api.defaults.baseURL || '/api/v1').replace(/\/+$/, '');
        const token = typeof window !== 'undefined' ? localStorage.getItem('minepanel_token') : null;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        };
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(`${baseURL}/ai/sessions/${encodeURIComponent(aiSessionId)}/chat`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({ message: promptText, autoFallback: true }),
        });

        if (!res.ok || !res.body) {
          const errText = await res.text().catch(() => '');
          emitChunk({ requestId, type: 'error', error: errText || `AI HTTP ${res.status}` });
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';
          for (const rawEvent of events) {
            let eventName = 'message';
            let dataStr = '';
            for (const line of rawEvent.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (!dataStr) continue;
            try {
              const payload = JSON.parse(dataStr);
              if (eventName === 'delta' && typeof payload?.text === 'string') {
                emitChunk({ requestId, type: 'delta', text: payload.text });
              } else if (eventName === 'message' && typeof payload?.content === 'string') {
                emitChunk({ requestId, type: 'delta', text: payload.content });
              } else if (eventName === 'error') {
                emitChunk({ requestId, type: 'error', error: payload?.message || 'Lỗi AI Agent.' });
                return;
              }
            } catch (_parseErr) {
              // ignore non-json keepalive
            }
          }
        }
        emitChunk({ requestId, type: 'done', stopReason: 'end_turn' });
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          emitChunk({ requestId, type: 'error', error: err?.message || 'Không thể kết nối AI Agent.' });
        }
      } finally {
        activeAbortControllers.delete(requestId);
      }
    },
    aiStreamCancel: async (requestId) => {
      const ctrl = activeAbortControllers.get(requestId);
      if (ctrl) {
        ctrl.abort();
        activeAbortControllers.delete(requestId);
      }
    },
    dispose: () => {
      activeAbortControllers.forEach((ctrl) => ctrl.abort());
      activeAbortControllers.clear();
      objectUrls.forEach((u) => URL.revokeObjectURL(u));
      objectUrls.length = 0;
    },
  };

  // -------------------------------------------------------------------------
  // 1. Docs Host (.docx)
  // -------------------------------------------------------------------------
  if (appType === 'docs') {
    let consumed = false;
    let pendingBlob = initialBlob;

    baseHost.docs = {
      consumePendingOpenDocx: async () => {
        if (consumed || !pendingBlob || pendingBlob.size === 0) return null;
        consumed = true;
        const buf = await pendingBlob.arrayBuffer();
        const hash = await computeSha256Hex(buf);
        const dataUrl = URL.createObjectURL(pendingBlob);
        objectUrls.push(dataUrl);
        const name = callbacks.getFileName();
        return {
          path: name,
          name,
          dataUrl,
          hash,
          unsaved: !hasFileId,
        };
      },
      saveDocx: async (_path, data, auto) => {
        const blob = new Blob([data], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        pendingBlob = blob;
        callbacks.onBlobUpdated(blob);
        const res = await callbacks.onBlobSaved(blob, { isSaveAs: false, isAuto: auto });
        return { ok: res.ok, error: res.error };
      },
      saveDocxNew: async (defaultName, data) => {
        const blob = new Blob([data], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        pendingBlob = blob;
        callbacks.onBlobUpdated(blob);
        const res = await callbacks.onBlobSaved(blob, {
          isSaveAs: false,
          suggestedName: defaultName,
          isAuto: false,
        });
        return { ok: res.ok, path: res.path || defaultName || callbacks.getFileName(), error: res.error };
      },
      saveDocxAs: async (defaultName, data) => {
        const blob = new Blob([data], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        pendingBlob = blob;
        callbacks.onBlobUpdated(blob);
        const res = await callbacks.onBlobSaved(blob, {
          isSaveAs: true,
          suggestedName: defaultName,
          isAuto: false,
        });
        return { ok: res.ok, path: res.path || defaultName || callbacks.getFileName(), error: res.error };
      },
    };
  }

  // -------------------------------------------------------------------------
  // 2. Sheets Host (.xlsx / .xls / .csv)
  // -------------------------------------------------------------------------
  if (appType === 'sheets') {
    const sessionId = nextUuid();
    let sheets = await parseBlobToSheetModels(initialBlob, callbacks.getFileName());
    let currentBlob = initialBlob && initialBlob.size > 0
      ? initialBlob
      : serializeSheetModelsToBlob(sheets, callbacks.getFileName());
    let currentSha = await computeSha256Hex(await currentBlob.arrayBuffer());
    let queued = true;
    const transferBuffers = new Map<string, string[]>();

    const buildWorkbookFile = () => {
      const name = callbacks.getFileName();
      return {
        sessionId,
        name,
        path: name,
        sha256: currentSha,
        fileBytes: currentBlob.size,
        entryCount: Math.max(4, sheets.length + 4),
        sheets: sheets.map((s) => {
          let maxR = 0;
          let maxC = 0;
          s.cells.forEach((cell) => {
            if (cell.row > maxR) maxR = cell.row;
            if (cell.column > maxC) maxC = cell.column;
          });
          return {
            id: s.id,
            name: s.name,
            rowCount: Math.max(s.rowCount, maxR + 60),
            columnCount: Math.max(s.columnCount, maxC + 10),
            storedCellCount: s.cells.size,
            valueCellCount: s.cells.size,
            valueRowCount: Math.max(1, maxR + 1),
            valueColumnCount: Math.max(1, maxC + 1),
            columnWidths: s.columnWidths,
            defaultRowHeight: null,
            defaultColumnWidth: null,
            freeze: null,
            hidden: s.hidden,
            tabColor: s.tabColor,
            showGridLines: true,
            tables: [],
            comments: [],
            pivotRanges: [],
            pivotTables: [],
            sparklines: [],
            cellImages: [],
          };
        }),
        activeTab: 0,
        styles: [],
        dxfStyles: [],
        visuals: [],
        definedNames: [],
        readOnly: false,
        unsavedNew: !hasFileId,
        ...(name.toLowerCase().endsWith('.csv') ? { csvPath: name } : {}),
      };
    };

    baseHost.sheets = {
      hasQueuedWorkbook: async () => queued,
      selectWorkbook: async () => {
        queued = false;
        return buildWorkbookFile();
      },
      reopenWorkbook: async () => buildWorkbookFile(),
      readWorkbookRange: async (req) => {
        const sheet = sheets.find((s) => s.id === req?.sheetId) || sheets[0];
        const r0 = req?.range?.startRow ?? 0;
        const r1 = req?.range?.endRow ?? 199;
        const c0 = req?.range?.startColumn ?? 0;
        const c1 = req?.range?.endColumn ?? 25;
        const rowFilter = Array.isArray(req?.rows) ? new Set<number>(req.rows) : null;

        const cells: CellRecord[] = [];
        sheet.cells.forEach((cell) => {
          if (cell.row < r0 || cell.row > r1 || cell.column < c0 || cell.column > c1) return;
          if (rowFilter && !rowFilter.has(cell.row)) return;
          cells.push(cell);
        });

        const merges = sheet.merges.filter(
          (m) => m.endRow >= r0 && m.startRow <= r1 && m.endColumn >= c0 && m.startColumn <= c1,
        );

        return {
          cells,
          rows: [],
          merges,
          hyperlinks: [],
          conditionalRules: [],
          autoFilter: null,
          autoFilterColumns: [],
          dataValidations: [],
          sheetProtection: null,
          rowBreaks: [],
          colBreaks: [],
          pageSetup: null,
          protectedRanges: [],
          indexedThroughRow: sheet.rowCount - 1,
          indexingComplete: true,
          metadataReady: true,
        };
      },
      readWorkbookFormulas: async (req) => {
        const sheet = sheets.find((s) => s.id === req?.sheetId) || sheets[0];
        const cells: CellRecord[] = [];
        sheet.cells.forEach((cell) => {
          if (cell.formula) cells.push(cell);
        });
        return {
          cells,
          sharedGroups: [],
          indexingComplete: true,
          truncated: false,
        };
      },
      findWorkbookCells: async (req) => {
        const query = String(req?.query || '');
        if (!query) return { matches: [], complete: true, indexingComplete: true };
        const matchCase = req?.matchCase === true;
        const entire = req?.matchEntireCell === true;
        const needle = matchCase ? query : query.toLowerCase();
        const limit = Math.min(Number(req?.limit) || 500, 5000);
        const targetSheets = req?.sheetId ? sheets.filter((s) => s.id === req.sheetId) : sheets;
        const matches: any[] = [];

        for (const s of targetSheets) {
          for (const cell of s.cells.values()) {
            const valText = cell.value == null ? '' : String(cell.value);
            const formulaText = cell.formula ? `=${cell.formula}` : undefined;
            const hay = matchCase ? valText : valText.toLowerCase();
            const fHay = formulaText ? (matchCase ? formulaText : formulaText.toLowerCase()) : '';
            const hit = entire
              ? hay === needle || fHay === needle
              : hay.includes(needle) || fHay.includes(needle);
            if (hit) {
              matches.push({
                sheetId: s.id,
                row: cell.row,
                column: cell.column,
                value: cell.value,
                valueText: valText,
                ...(formulaText ? { formulaText } : {}),
              });
              if (matches.length >= limit) break;
            }
          }
          if (matches.length >= limit) break;
        }
        return { matches, complete: true, indexingComplete: true };
      },
      beginSaveEditsTransfer: async (req) => {
        if (req?.transferId) transferBuffers.set(String(req.transferId), []);
      },
      sendSaveEditsChunk: async (req) => {
        const list = transferBuffers.get(String(req?.transferId || ''));
        if (list && typeof req?.editsJson === 'string') {
          list[Number(req.seq) || list.length] = req.editsJson;
        }
      },
      abortSaveEditsTransfer: async (req) => {
        if (req?.transferId) transferBuffers.delete(String(req.transferId));
      },
      saveWorkbookEdits: async (req) => {
        // 1. Apply sheet ops
        const sheetOps = Array.isArray(req?.sheetOps) ? req.sheetOps : [];
        for (const op of sheetOps) {
          if (op.kind === 'add-sheet') {
            sheets.push({
              id: op.sheetId,
              name: op.name,
              rowCount: 200,
              columnCount: 26,
              cells: new Map(),
              merges: [],
              columnWidths: [],
              hidden: false,
              tabColor: null,
            });
          } else if (op.kind === 'duplicate-sheet') {
            const src = sheets.find((s) => s.id === op.sourceSheetId);
            const clonedCells = new Map<string, CellRecord>();
            src?.cells.forEach((v, k) => clonedCells.set(k, { ...v }));
            sheets.push({
              id: op.sheetId,
              name: op.name,
              rowCount: src?.rowCount || 200,
              columnCount: src?.columnCount || 26,
              cells: clonedCells,
              merges: src ? src.merges.map((m) => ({ ...m })) : [],
              columnWidths: src ? src.columnWidths.map((w) => ({ ...w })) : [],
              hidden: false,
              tabColor: src?.tabColor || null,
            });
          } else if (op.kind === 'rename-sheet') {
            const target = sheets.find((s) => s.id === op.sheetId);
            if (target) target.name = op.newName;
          } else if (op.kind === 'remove-sheet') {
            sheets = sheets.filter((s) => s.id !== op.sheetId);
          } else if (op.kind === 'set-sheet-hidden') {
            const target = sheets.find((s) => s.id === op.sheetId);
            if (target) target.hidden = Boolean(op.hidden);
          } else if (op.kind === 'set-sheet-tab-color') {
            const target = sheets.find((s) => s.id === op.sheetId);
            if (target) target.tabColor = op.color || null;
          }
        }
        if (Array.isArray(req?.sheetOrder) && req.sheetOrder.length > 0) {
          const orderMap = new Map(sheets.map((s) => [s.id, s]));
          const ordered: SheetModel[] = [];
          for (const id of req.sheetOrder) {
            const found = orderMap.get(id);
            if (found) {
              ordered.push(found);
              orderMap.delete(id);
            }
          }
          orderMap.forEach((rest) => ordered.push(rest));
          if (ordered.length > 0) sheets = ordered;
        }

        // 2. Apply structural ops
        const structuralOps = Array.isArray(req?.structuralOps) ? req.structuralOps : [];
        for (const op of structuralOps) {
          const sheet = sheets.find((s) => s.id === op.sheetId);
          if (sheet) shiftCellsForStructuralOp(sheet, op);
        }

        // 3. Apply bulk constant fills
        const bulkFills = Array.isArray(req?.bulkConstantFills) ? req.bulkConstantFills : [];
        for (const fill of bulkFills) {
          const sheet = sheets.find((s) => s.id === fill.sheetId);
          if (!sheet) continue;
          const maxSpan = 5000;
          let applied = 0;
          for (let r = fill.startRow; r <= fill.endRow && applied < maxSpan; r += 1) {
            for (let c = fill.startColumn; c <= fill.endColumn && applied < maxSpan; c += 1) {
              applied += 1;
              if (fill.value === null || fill.value === '') {
                sheet.cells.delete(cellKey(r, c));
              } else {
                sheet.cells.set(cellKey(r, c), { row: r, column: c, value: fill.value });
              }
            }
          }
        }

        // 4. Collect direct + chunked cell edits
        const allEdits: any[] = Array.isArray(req?.edits) ? [...req.edits] : [];
        if (req?.editsTransferId && transferBuffers.has(String(req.editsTransferId))) {
          const chunks = transferBuffers.get(String(req.editsTransferId)) || [];
          transferBuffers.delete(String(req.editsTransferId));
          for (const chunkJson of chunks) {
            if (!chunkJson) continue;
            try {
              const parsed = JSON.parse(chunkJson);
              if (Array.isArray(parsed)) allEdits.push(...parsed);
            } catch (_e) {
              // ignore invalid chunk
            }
          }
        }

        for (const edit of allEdits) {
          const sheet = sheets.find((s) => s.id === edit.sheetId);
          if (!sheet || !edit.writeValue) continue;
          const key = cellKey(edit.row, edit.column);
          const hasFormula = typeof edit.formula === 'string' && edit.formula.trim().length > 0;
          if (!hasFormula && (edit.value === null || edit.value === '')) {
            sheet.cells.delete(key);
          } else {
            sheet.cells.set(key, {
              row: edit.row,
              column: edit.column,
              value: edit.value ?? null,
              ...(hasFormula
                ? { formula: edit.formula.startsWith('=') ? edit.formula : `=${edit.formula}` }
                : {}),
            });
          }
        }

        // 5. Apply evaluated formula values so exported Excel displays cached values cleanly
        const formulaValues = Array.isArray(req?.formulaValues) ? req.formulaValues : [];
        for (const fv of formulaValues) {
          const sheet = sheets.find((s) => s.id === fv.sheetId);
          if (!sheet) continue;
          const existing = sheet.cells.get(cellKey(fv.row, fv.column));
          if (existing && (typeof fv.value === 'number' || typeof fv.value === 'string' || typeof fv.value === 'boolean')) {
            existing.value = fv.value;
          }
        }

        // Keep cell coordinates consistent with map keys
        for (const s of sheets) {
          s.cells.forEach((cell, key) => {
            const parsed = parseCellKey(key);
            if (cell.row !== parsed.row || cell.column !== parsed.col) {
              cell.row = parsed.row;
              cell.column = parsed.col;
            }
          });
        }

        const nextBlob = serializeSheetModelsToBlob(sheets, callbacks.getFileName(), req?.csvContent);
        currentBlob = nextBlob;
        currentSha = await computeSha256Hex(await nextBlob.arrayBuffer());
        callbacks.onBlobUpdated(nextBlob);

        const res = await callbacks.onBlobSaved(nextBlob, {
          isSaveAs: req?.mode === 'save-as',
          suggestedName: req?.defaultName,
          isAuto: req?.quiet === true,
        });
        if (!res.ok) {
          return { canceled: true };
        }
        return {
          canceled: false,
          file: buildWorkbookFile(),
          touchedEntries: [],
        };
      },
      getCurrentBlob: () => currentBlob,
    };
  }

  // -------------------------------------------------------------------------
  // 3. PDF Host (.pdf)
  // -------------------------------------------------------------------------
  if (appType === 'pdf') {
    let consumed = false;
    const pdfBytes = initialBlob ? new Uint8Array(await initialBlob.arrayBuffer()) : new Uint8Array(0);
    baseHost.pdf = {
      consumePending: async () => {
        if (consumed || pdfBytes.length === 0) return null;
        consumed = true;
        return callbacks.getFileName();
      },
      readFile: async () => pdfBytes,
      readFileChunk: async (_path, start, end) => ({
        data: pdfBytes.subarray(start, Math.min(end, pdfBytes.length)),
        fileSize: pdfBytes.length,
      }),
      save: async () => {
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });
        const res = await callbacks.onBlobSaved(blob, { isSaveAs: false, isAuto: false });
        return { ok: res.ok, error: res.error };
      },
    };
  }

  // -------------------------------------------------------------------------
  // 4. Markdown / HTML Host (.md / .txt / .html)
  // -------------------------------------------------------------------------
  if (appType === 'markdown' || appType === 'html') {
    let consumed = false;
    let currentText = initialBlob
      ? new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(await initialBlob.arrayBuffer()))
      : appType === 'html'
        ? '<!doctype html>\n<html lang="vi">\n<head>\n  <meta charset="UTF-8" />\n  <title>Trang mới</title>\n</head>\n<body>\n  <h1>Trang HTML mới</h1>\n  <p>Soạn thảo nội dung tại đây.</p>\n</body>\n</html>\n'
        : '# Tài liệu Markdown mới\n\nBắt đầu soạn thảo nội dung tại đây.\n';

    const mime = appType === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8';

    baseHost.text = {
      consumePending: async () => {
        if (consumed) return null;
        consumed = true;
        return callbacks.getFileName();
      },
      readFile: async () => currentText,
      save: async (request) => {
        const text = typeof request?.text === 'string' ? request.text : currentText;
        currentText = text;
        const blob = new Blob([text], { type: mime });
        callbacks.onBlobUpdated(blob);
        const res = await callbacks.onBlobSaved(blob, {
          isSaveAs: request?.mode === 'saveAs',
          suggestedName: request?.defaultName || request?.suggestedName,
          isAuto: false,
        });
        return { ok: res.ok, path: res.path || callbacks.getFileName(), error: res.error };
      },
    };
  }

  // -------------------------------------------------------------------------
  // 5. Whiteboard Host (.gwb / .whiteboard / .board.json)
  // -------------------------------------------------------------------------
  if (appType === 'whiteboard') {
    let latestRev = 0;
    let currentBoard: any = {
      format: 'genoffice-whiteboard',
      version: 1,
      title: callbacks.getFileName().replace(/\.[^.]+$/, '') || 'Bảng trắng mới',
      shapes: [],
    };
    if (initialBlob && initialBlob.size > 0) {
      try {
        const parsed = JSON.parse(await initialBlob.text());
        if (parsed && parsed.format === 'genoffice-whiteboard' && Array.isArray(parsed.shapes)) {
          currentBoard = parsed;
        }
      } catch (_err) {
        // Fallback to blank board
      }
    }

    baseHost.whiteboard = {
      load: async () => ({
        board: currentBoard,
        dirty: false,
        path: callbacks.getFileName(),
        language: 'vi',
        theme: callbacks.getTheme(),
      }),
      update: (board, rev) => {
        currentBoard = board;
        latestRev = Number(rev) || latestRev + 1;
        const blob = new Blob([JSON.stringify(board, null, 2)], { type: 'application/json;charset=utf-8' });
        callbacks.onBlobUpdated(blob);
        callbacks.onDirtyChange(true);
      },
      save: async (asCopy) => {
        const blob = new Blob([JSON.stringify(currentBoard, null, 2)], { type: 'application/json;charset=utf-8' });
        callbacks.onBlobUpdated(blob);
        const res = await callbacks.onBlobSaved(blob, { isSaveAs: Boolean(asCopy), isAuto: false });
        return res.ok;
      },
      autoSave: async () => {
        const blob = new Blob([JSON.stringify(currentBoard, null, 2)], { type: 'application/json;charset=utf-8' });
        callbacks.onBlobUpdated(blob);
        const res = await callbacks.onBlobSaved(blob, { isSaveAs: false, isAuto: true });
        return res.ok;
      },
    };
  }

  return baseHost;
}
