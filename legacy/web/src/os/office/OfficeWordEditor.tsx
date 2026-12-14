import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterOutlined,
  AlignLeftOutlined,
  AlignRightOutlined,
  ItalicOutlined,
  OrderedListOutlined,
  RedoOutlined,
  TableOutlined,
  UnderlineOutlined,
  UndoOutlined,
  UnorderedListOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { Button, Select } from '../../custom-ui';

interface OfficeWordEditorProps {
  html: string;
  onChangeHtml: (nextHtml: string) => void;
  insertSignal?: { seq: number; text: string } | null;
}

const FONT_OPTIONS = [
  { value: 'Times New Roman', label: 'Times New Roman' },
  { value: 'Segoe UI', label: 'Segoe UI' },
  { value: 'Arial', label: 'Arial' },
  { value: 'Georgia', label: 'Georgia' },
  { value: 'Courier New', label: 'Courier New' },
];

const SIZE_OPTIONS = [
  { value: '2', label: '11 pt' },
  { value: '3', label: '12 pt' },
  { value: '4', label: '14 pt' },
  { value: '5', label: '18 pt' },
  { value: '6', label: '24 pt' },
];

export const OfficeWordEditor: React.FC<OfficeWordEditorProps> = ({
  html,
  onChangeHtml,
  insertSignal,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastHtmlRef = useRef<string>('');
  const [fontFamily, setFontFamily] = useState('Times New Roman');
  const [fontSize, setFontSize] = useState('4');
  const [zoom, setZoom] = useState(100);
  const [blockType, setBlockType] = useState('p');

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (html !== lastHtmlRef.current) {
      el.innerHTML = html || '<p></p>';
      lastHtmlRef.current = html;
    }
  }, [html]);

  useEffect(() => {
    if (!insertSignal?.text || !editorRef.current) return;
    const esc = insertSignal.text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const paragraphs = esc
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => `<p>${line}</p>`)
      .join('');
    editorRef.current.insertAdjacentHTML('beforeend', paragraphs);
    const updated = editorRef.current.innerHTML;
    lastHtmlRef.current = updated;
    onChangeHtml(updated);
  }, [insertSignal?.seq]);

  const exec = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    try {
      document.execCommand(cmd, false, value);
    } catch {
      // ignore unsupported command
    }
    if (editorRef.current) {
      const updated = editorRef.current.innerHTML;
      lastHtmlRef.current = updated;
      onChangeHtml(updated);
    }
  };

  const insertSampleTable = () => {
    const tableMarkup =
      '<table style="width:100%;border-collapse:collapse;margin:12px 0;"><tbody>' +
      '<tr>' +
      '<td style="border:1px solid #CBD5E1;padding:6px 10px;background:#F8FAFC;">STT</td>' +
      '<td style="border:1px solid #CBD5E1;padding:6px 10px;background:#F8FAFC;">Nội dung</td>' +
      '<td style="border:1px solid #CBD5E1;padding:6px 10px;background:#F8FAFC;">Ghi chú</td>' +
      '</tr>' +
      '<tr>' +
      '<td style="border:1px solid #CBD5E1;padding:6px 10px;">1</td>' +
      '<td style="border:1px solid #CBD5E1;padding:6px 10px;"></td>' +
      '<td style="border:1px solid #CBD5E1;padding:6px 10px;"></td>' +
      '</tr>' +
      '</tbody></table><p><br/></p>';
    exec('insertHTML', tableMarkup);
  };

  const stats = useMemo(() => {
    const text = (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const words = text ? text.split(' ').length : 0;
    return { words, chars: text.length };
  }, [html]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Fluent Word Formatting Ribbon */}
      <div className="kiyovn-office-ribbon">
        <div className="kiyovn-office-ribbon-group">
          <Button className="ant-btn-square-icon" title="Hoàn tác" icon={<UndoOutlined />} onClick={() => exec('undo')} />
          <Button className="ant-btn-square-icon" title="Làm lại" icon={<RedoOutlined />} onClick={() => exec('redo')} />
        </div>

        <div className="kiyovn-office-ribbon-group">
          <Select
            value={blockType}
            style={{ width: 132 }}
            options={[
              { value: 'p', label: 'Đoạn thường' },
              { value: 'h1', label: 'Tiêu đề 1' },
              { value: 'h2', label: 'Tiêu đề 2' },
              { value: 'h3', label: 'Tiêu đề 3' },
            ]}
            onChange={(val) => {
              setBlockType(val);
              exec('formatBlock', `<${val}>`);
            }}
          />
          <Select
            value={fontFamily}
            style={{ width: 148 }}
            options={FONT_OPTIONS}
            onChange={(val) => {
              setFontFamily(val);
              exec('fontName', val);
            }}
          />
          <Select
            value={fontSize}
            style={{ width: 88 }}
            options={SIZE_OPTIONS}
            onChange={(val) => {
              setFontSize(val);
              exec('fontSize', val);
            }}
          />
        </div>

        <div className="kiyovn-office-ribbon-group">
          <Button className="ant-btn-square-icon" title="Nghiêng (Ctrl+I)" icon={<ItalicOutlined />} onClick={() => exec('italic')} />
          <Button className="ant-btn-square-icon" title="Gạch chân (Ctrl+U)" icon={<UnderlineOutlined />} onClick={() => exec('underline')} />
        </div>

        <div className="kiyovn-office-ribbon-group">
          <Button className="ant-btn-square-icon" title="Căn trái" icon={<AlignLeftOutlined />} onClick={() => exec('justifyLeft')} />
          <Button className="ant-btn-square-icon" title="Căn giữa" icon={<AlignCenterOutlined />} onClick={() => exec('justifyCenter')} />
          <Button className="ant-btn-square-icon" title="Căn phải" icon={<AlignRightOutlined />} onClick={() => exec('justifyRight')} />
          <Button className="ant-btn-square-icon" title="Danh sách chấm" icon={<UnorderedListOutlined />} onClick={() => exec('insertUnorderedList')} />
          <Button className="ant-btn-square-icon" title="Danh sách số" icon={<OrderedListOutlined />} onClick={() => exec('insertOrderedList')} />
        </div>

        <div className="kiyovn-office-ribbon-group">
          <Button icon={<TableOutlined />} onClick={insertSampleTable}>Chèn bảng</Button>
        </div>

        <div className="kiyovn-office-ribbon-group" style={{ marginLeft: 'auto' }}>
          <Button className="ant-btn-square-icon" title="Thu nhỏ trang" icon={<ZoomOutOutlined />} onClick={() => setZoom((z) => Math.max(60, z - 10))} />
          <span style={{ fontSize: 12.5, minWidth: 42, textAlign: 'center', color: 'var(--text-secondary, #475569)' }}>{zoom}%</span>
          <Button className="ant-btn-square-icon" title="Phóng to trang" icon={<ZoomInOutlined />} onClick={() => setZoom((z) => Math.min(160, z + 10))} />
        </div>
      </div>

      {/* Centered A4 Paper Workspace */}
      <div className="kiyovn-office-word-canvas">
        <div
          className="kiyovn-office-a4-page"
          style={{
            transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined,
            transformOrigin: 'top center',
            fontFamily,
          }}
        >
          <div
            ref={editorRef}
            className="kiyovn-office-word-editable"
            contentEditable
            suppressContentEditableWarning
            spellCheck={false}
            onInput={(e) => {
              const next = (e.currentTarget as HTMLDivElement).innerHTML;
              lastHtmlRef.current = next;
              onChangeHtml(next);
            }}
          />
        </div>
      </div>

      {/* Word Status Bar */}
      <div className="kiyovn-office-statusbar">
        <span>Tài liệu Word (.docx)</span>
        <span>{stats.words} từ · {stats.chars} ký tự</span>
        <span style={{ marginLeft: 'auto' }}>Khổ giấy A4 · Tiếng Việt</span>
      </div>
    </div>
  );
};
