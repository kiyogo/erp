import React, { useMemo, useState } from 'react';
import {
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Button, Input } from '../../custom-ui';
import {
  colIndexToLabel,
  evaluateCellDisplayValue,
  padSheetGrid,
  type OfficeSheetData,
} from './officeFormats';

interface OfficeSheetEditorProps {
  sheets: OfficeSheetData[];
  onChangeSheets: (next: OfficeSheetData[]) => void;
}

export const OfficeSheetEditor: React.FC<OfficeSheetEditorProps> = ({
  sheets,
  onChangeSheets,
}) => {
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [searchTerm, setSearchTerm] = useState('');

  const safeIdx = Math.min(activeSheetIdx, Math.max(0, sheets.length - 1));
  const currentSheet = sheets[safeIdx] || { name: 'Sheet1', rows: padSheetGrid([]) };
  const rows = currentSheet.rows;
  const colCount = rows[0]?.length || 12;

  const activeCellRef = `${colIndexToLabel(selectedCell.col)}${selectedCell.row + 1}`;
  const activeRawValue = rows[selectedCell.row]?.[selectedCell.col] ?? '';
  const activeEvaluatedValue = activeRawValue.startsWith('=')
    ? evaluateCellDisplayValue(activeRawValue, rows)
    : activeRawValue;

  const updateCurrentSheetRows = (updater: (prev: string[][]) => string[][]) => {
    const nextSheets = sheets.map((s, idx) =>
      idx === safeIdx ? { ...s, rows: updater(s.rows) } : s,
    );
    onChangeSheets(nextSheets);
  };

  const setCellValue = (r: number, c: number, value: string) => {
    updateCurrentSheetRows((prev) => {
      const next = prev.map((row) => [...row]);
      while (next.length <= r) next.push(new Array(colCount).fill(''));
      while (next[r].length <= c) next[r].push('');
      next[r][c] = value;
      return next;
    });
  };

  const handleAddRow = () => {
    updateCurrentSheetRows((prev) => [...prev, new Array(colCount).fill('')]);
  };

  const handleAddCol = () => {
    updateCurrentSheetRows((prev) => prev.map((row) => [...row, '']));
  };

  const handleAddSheet = () => {
    const nextName = `Sheet${sheets.length + 1}`;
    onChangeSheets([...sheets, { name: nextName, rows: padSheetGrid([]) }]);
    setActiveSheetIdx(sheets.length);
    setSelectedCell({ row: 0, col: 0 });
  };

  const handleRemoveSheet = (idx: number) => {
    if (sheets.length <= 1) return;
    const next = sheets.filter((_, i) => i !== idx);
    onChangeSheets(next);
    setActiveSheetIdx(Math.max(0, Math.min(safeIdx, next.length - 1)));
  };

  const insertQuickSum = () => {
    const colLabel = colIndexToLabel(selectedCell.col);
    const endRow = Math.max(1, selectedCell.row);
    const formula = `=SUM(${colLabel}2:${colLabel}${endRow})`;
    setCellValue(selectedCell.row, selectedCell.col, formula);
  };

  const nonEmptyCount = useMemo(() => {
    let count = 0;
    for (const row of rows) {
      for (const cell of row) {
        if (String(cell || '').trim()) count += 1;
      }
    }
    return count;
  }, [rows]);

  const normalizedSearch = searchTerm.trim().toLowerCase();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Fluent Sheet Toolbar */}
      <div className="kiyovn-office-ribbon">
        <div className="kiyovn-office-ribbon-group">
          <Button icon={<PlusOutlined />} onClick={handleAddRow}>Thêm dòng</Button>
          <Button icon={<PlusOutlined />} onClick={handleAddCol}>Thêm cột</Button>
          <Button onClick={insertQuickSum}>Tổng nhanh (=SUM)</Button>
        </div>

        <div className="kiyovn-office-ribbon-group" style={{ marginLeft: 'auto' }}>
          <Input
            prefix={<SearchOutlined style={{ color: 'var(--text-muted, #64748B)' }} />}
            placeholder="Tìm trong bảng tính..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: 220 }}
          />
        </div>
      </div>

      {/* Formula Bar */}
      <div className="kiyovn-office-formula-bar">
        <div className="kiyovn-office-cell-ref" title="Địa chỉ ô đang chọn">
          {activeCellRef}
        </div>
        <div className="kiyovn-office-fx-badge">fx</div>
        <input
          type="text"
          className="kiyovn-office-formula-input"
          value={activeRawValue}
          placeholder="Nhập giá trị hoặc công thức (ví dụ: =SUM(E2:E10), =C2*D2, =AVERAGE(C2:C5))"
          onChange={(e) => setCellValue(selectedCell.row, selectedCell.col, e.target.value)}
        />
        {activeRawValue.startsWith('=') && (
          <span style={{ fontSize: 12.5, color: '#009688', whiteSpace: 'nowrap', paddingRight: 8 }}>
            Kết quả: {activeEvaluatedValue}
          </span>
        )}
      </div>

      {/* Interactive Spreadsheet Grid */}
      <div className="kiyovn-office-sheet-scroll">
        <table className="kiyovn-office-sheet-table">
          <thead>
            <tr>
              <th className="kiyovn-office-sheet-corner" />
              {Array.from({ length: colCount }).map((_, cIdx) => (
                <th
                  key={cIdx}
                  className={selectedCell.col === cIdx ? 'is-selected-hdr' : ''}
                >
                  {colIndexToLabel(cIdx)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr key={rIdx}>
                <td className={`kiyovn-office-sheet-rowhdr ${selectedCell.row === rIdx ? 'is-selected-hdr' : ''}`}>
                  {rIdx + 1}
                </td>
                {row.map((rawVal, cIdx) => {
                  const isSelected = selectedCell.row === rIdx && selectedCell.col === cIdx;
                  const displayVal = rawVal.startsWith('=')
                    ? evaluateCellDisplayValue(rawVal, rows)
                    : rawVal;
                  const isMatch = Boolean(
                    normalizedSearch && displayVal.toLowerCase().includes(normalizedSearch),
                  );
                  const isNumeric = Boolean(displayVal && /^-?\d+([.,]\d+)?$/.test(displayVal.replace(/\s+/g, '')));

                  return (
                    <td
                      key={cIdx}
                      className={[
                        'kiyovn-office-sheet-cell',
                        isSelected ? 'is-selected' : '',
                        rIdx === 0 ? 'is-header-row' : '',
                        isMatch ? 'is-match' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => setSelectedCell({ row: rIdx, col: cIdx })}
                    >
                      {isSelected ? (
                        <input
                          type="text"
                          className="kiyovn-office-sheet-input"
                          value={rawVal}
                          autoFocus
                          onChange={(e) => setCellValue(rIdx, cIdx, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setSelectedCell({ row: Math.min(rows.length - 1, rIdx + 1), col: cIdx });
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              setSelectedCell({ row: rIdx, col: Math.min(colCount - 1, cIdx + 1) });
                            }
                          }}
                        />
                      ) : (
                        <div
                          className="kiyovn-office-sheet-cell-text"
                          style={{ textAlign: isNumeric && rIdx > 0 ? 'right' : 'left' }}
                          title={rawVal.startsWith('=') ? `${rawVal} -> ${displayVal}` : displayVal}
                        >
                          {displayVal}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bottom Sheet Tabs + Status */}
      <div className="kiyovn-office-sheet-tabs">
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto' }}>
          {sheets.map((sheet, idx) => (
            <div
              key={`${sheet.name}-${idx}`}
              className={`kiyovn-office-sheet-tab ${idx === safeIdx ? 'is-active' : ''}`}
              onClick={() => {
                setActiveSheetIdx(idx);
                setSelectedCell({ row: 0, col: 0 });
              }}
            >
              <span>{sheet.name}</span>
              {sheets.length > 1 && (
                <button
                  type="button"
                  title="Xóa trang tính"
                  className="kiyovn-office-sheet-tab-del"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveSheet(idx);
                  }}
                >
                  <DeleteOutlined style={{ fontSize: 11 }} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="kiyovn-office-sheet-tab-add"
            title="Thêm trang tính mới"
            onClick={handleAddSheet}
          >
            <PlusOutlined style={{ fontSize: 12 }} />
          </button>
        </div>

        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted, #64748B)', whiteSpace: 'nowrap' }}>
          {rows.length} dòng · {colCount} cột · {nonEmptyCount} ô có dữ liệu
        </span>
      </div>
    </div>
  );
};
