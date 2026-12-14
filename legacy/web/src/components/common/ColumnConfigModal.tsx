import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownOutlined, ArrowUpOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import { Button, Checkbox, Input, Modal } from '../../custom-ui';

export interface ColumnPreference {
  key: string;
  visible: boolean;
  width?: number;
}

export interface ConfigurableColumn {
  key?: string;
  dataIndex?: string | string[];
  title?: React.ReactNode;
  width?: number | string;
  fixed?: any;
  [k: string]: any;
}

function resolveColKey(col: ConfigurableColumn, idx: number): string {
  if (col.key) return String(col.key);
  if (typeof col.dataIndex === 'string') return col.dataIndex;
  if (Array.isArray(col.dataIndex)) return col.dataIndex.join('.');
  return `col_${idx}`;
}

function resolveColLabel(col: ConfigurableColumn, fallback: string): string {
  if (typeof col.title === 'string' && col.title.trim()) return col.title.trim();
  return fallback;
}

export function useTableColumnConfig<T extends ConfigurableColumn>(tableKey: string, baseColumns: T[]) {
  const storageKey = `kiyo_table_col_cfg:${tableKey}`;
  const defaultPrefs = useMemo<ColumnPreference[]>(
    () =>
      baseColumns.map((col, idx) => ({
        key: resolveColKey(col, idx),
        visible: true,
        width: typeof col.width === 'number' ? col.width : undefined,
      })),
    [baseColumns],
  );

  const [prefs, setPrefs] = useState<ColumnPreference[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return defaultPrefs;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return defaultPrefs;
      return parsed;
    } catch {
      return defaultPrefs;
    }
  });

  // Keep prefs synced if baseColumns change
  const normalizedPrefs = useMemo<ColumnPreference[]>(() => {
    const validKeys = new Set(baseColumns.map((c, i) => resolveColKey(c, i)));
    const seen = new Set<string>();
    const kept: ColumnPreference[] = [];
    for (const p of prefs) {
      if (validKeys.has(p.key) && !seen.has(p.key)) {
        seen.add(p.key);
        kept.push(p);
      }
    }
    baseColumns.forEach((col, idx) => {
      const k = resolveColKey(col, idx);
      if (!seen.has(k)) {
        seen.add(k);
        kept.push({ key: k, visible: true, width: typeof col.width === 'number' ? col.width : undefined });
      }
    });
    return kept;
  }, [prefs, baseColumns]);

  const savePrefs = (next: ColumnPreference[]) => {
    setPrefs(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const resetPrefs = () => {
    setPrefs(defaultPrefs);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
  };

  const configuredColumns = useMemo<T[]>(() => {
    const colMap = new Map<string, T>();
    baseColumns.forEach((col, idx) => colMap.set(resolveColKey(col, idx), col));
    const result: T[] = [];
    for (const pref of normalizedPrefs) {
      if (!pref.visible) continue;
      const col = colMap.get(pref.key);
      if (!col) continue;
      result.push(pref.width ? { ...col, width: pref.width } : col);
    }
    return result.length > 0 ? result : baseColumns;
  }, [baseColumns, normalizedPrefs]);

  return {
    prefs: normalizedPrefs,
    savePrefs,
    resetPrefs,
    configuredColumns,
  };
}

interface ColumnConfigModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  baseColumns: ConfigurableColumn[];
  prefs: ColumnPreference[];
  onSave: (next: ColumnPreference[]) => void;
  onReset: () => void;
}

export const ColumnConfigModal: React.FC<ColumnConfigModalProps> = ({
  open,
  onClose,
  title = 'Tùy chỉnh cột hiển thị và độ rộng',
  baseColumns,
  prefs,
  onSave,
  onReset,
}) => {
  const [draft, setDraft] = useState<ColumnPreference[]>(prefs);

  useEffect(() => {
    if (open) setDraft(prefs);
  }, [open, prefs]);

  const labelByKey = useMemo(() => {
    const map = new Map<string, string>();
    baseColumns.forEach((col, idx) => {
      const k = resolveColKey(col, idx);
      map.set(k, resolveColLabel(col, k));
    });
    return map;
  }, [baseColumns]);

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.length) return;
    const copy = [...draft];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setDraft(copy);
  };

  return (
    <Modal title={title} open={open} onCancel={onClose} footer={null} width={640}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
        <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
          Bật tắt cột cần xem, thay đổi thứ tự hiển thị và tùy chỉnh độ rộng cột theo điểm ảnh (px). Cấu hình được lưu riêng cho bảng này.
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 380, overflowY: 'auto' }}>
          {draft.map((item, idx) => (
            <div
              key={item.key}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 110px 72px',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <Checkbox
                checked={item.visible}
                onChange={(e: any) => {
                  const checked = Boolean(e?.target ? e.target.checked : e);
                  setDraft((prev) => prev.map((p, i) => (i === idx ? { ...p, visible: checked } : p)));
                }}
              >
                {labelByKey.get(item.key) || item.key}
              </Checkbox>
              <Input
                type="number"
                min={60}
                max={600}
                value={item.width ?? ''}
                placeholder="Tự động"
                aria-label={`Độ rộng cột ${labelByKey.get(item.key) || item.key}`}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  const num = raw ? Math.min(600, Math.max(60, Math.round(Number(raw)))) : undefined;
                  setDraft((prev) => prev.map((p, i) => (i === idx ? { ...p, width: Number.isFinite(num) ? num : undefined } : p)));
                }}
              />
              <div style={{ display: 'flex', gap: 4 }}>
                <Button className="ant-btn-square-icon" icon={<ArrowUpOutlined />} disabled={idx === 0} onClick={() => move(idx, -1)} aria-label="Đưa cột lên" />
                <Button className="ant-btn-square-icon" icon={<ArrowDownOutlined />} disabled={idx === draft.length - 1} onClick={() => move(idx, 1)} aria-label="Đưa cột xuống" />
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              onReset();
              onClose();
            }}
          >
            Khôi phục mặc định
          </Button>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose}>Hủy</Button>
            <Button
              type="primary"
              icon={<SettingOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              Áp dụng cấu hình cột
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
