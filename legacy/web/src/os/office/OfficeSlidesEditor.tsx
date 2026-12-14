import React, { useEffect, useState } from 'react';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  LeftOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { Button, Select } from '../../custom-ui';
import { nextSlideId, type OfficeSlideItem } from './officeFormats';

interface OfficeSlidesEditorProps {
  slides: OfficeSlideItem[];
  onChangeSlides: (next: OfficeSlideItem[]) => void;
}

const SLIDE_COLORS = ['#009688', '#0F766E', '#2563EB', '#4F46E5', '#D97706', '#DC2626', '#334155'];

export const OfficeSlidesEditor: React.FC<OfficeSlidesEditorProps> = ({
  slides,
  onChangeSlides,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [presenting, setPresenting] = useState(false);

  const safeIdx = Math.min(activeIndex, Math.max(0, slides.length - 1));
  const current = slides[safeIdx] || {
    id: 'slide_default',
    title: 'Trang chiếu 1',
    subtitle: '',
    body: '',
    accent: '#009688',
    layout: 'cover' as const,
  };

  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPresenting(false);
      else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, slides.length]);

  const updateCurrent = (patch: Partial<OfficeSlideItem>) => {
    onChangeSlides(slides.map((s, idx) => (idx === safeIdx ? { ...s, ...patch } : s)));
  };

  const addSlide = () => {
    const created: OfficeSlideItem = {
      id: nextSlideId(),
      title: `Nội dung trang ${slides.length + 1}`,
      subtitle: '',
      body: '- Ý chính thứ nhất\n- Ý chính thứ hai\n- Ý chính thứ ba',
      accent: current.accent || '#009688',
      layout: 'content',
    };
    const next = [...slides.slice(0, safeIdx + 1), created, ...slides.slice(safeIdx + 1)];
    onChangeSlides(next);
    setActiveIndex(safeIdx + 1);
  };

  const duplicateSlide = () => {
    const copy: OfficeSlideItem = { ...current, id: nextSlideId() };
    const next = [...slides.slice(0, safeIdx + 1), copy, ...slides.slice(safeIdx + 1)];
    onChangeSlides(next);
    setActiveIndex(safeIdx + 1);
  };

  const deleteSlide = () => {
    if (slides.length <= 1) return;
    const next = slides.filter((_, idx) => idx !== safeIdx);
    onChangeSlides(next);
    setActiveIndex(Math.max(0, safeIdx - 1));
  };

  const moveSlide = (delta: -1 | 1) => {
    const target = safeIdx + delta;
    if (target < 0 || target >= slides.length) return;
    const next = [...slides];
    const [moved] = next.splice(safeIdx, 1);
    next.splice(target, 0, moved);
    onChangeSlides(next);
    setActiveIndex(target);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Slides Toolbar */}
      <div className="kiyovn-office-ribbon">
        <div className="kiyovn-office-ribbon-group">
          <Button icon={<PlusOutlined />} onClick={addSlide}>Thêm trang chiếu</Button>
          <Button icon={<CopyOutlined />} onClick={duplicateSlide}>Nhân bản</Button>
          <Button className="ant-btn-square-icon" title="Đẩy lên" icon={<ArrowUpOutlined />} disabled={safeIdx === 0} onClick={() => moveSlide(-1)} />
          <Button className="ant-btn-square-icon" title="Đẩy xuống" icon={<ArrowDownOutlined />} disabled={safeIdx >= slides.length - 1} onClick={() => moveSlide(1)} />
          <Button className="ant-btn-square-icon" title="Xóa trang chiếu" icon={<DeleteOutlined />} disabled={slides.length <= 1} onClick={deleteSlide} />
        </div>

        <div className="kiyovn-office-ribbon-group">
          <Select
            value={current.layout}
            style={{ width: 136 }}
            options={[
              { value: 'cover', label: 'Trang bìa' },
              { value: 'content', label: 'Tiêu đề và Nội dung' },
              { value: 'two-col', label: 'Hai cột nội dung' },
            ]}
            onChange={(val) => updateCurrent({ layout: val as OfficeSlideItem['layout'] })}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, paddingLeft: 4 }}>
            {SLIDE_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                title={`Màu nhấn ${hex}`}
                onClick={() => updateCurrent({ accent: hex })}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  border: current.accent === hex ? '2px solid #0F172A' : '1px solid rgba(15,23,42,0.18)',
                  background: hex,
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            ))}
          </div>
        </div>

        <div className="kiyovn-office-ribbon-group" style={{ marginLeft: 'auto' }}>
          <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => setPresenting(true)}>
            Trình chiếu
          </Button>
        </div>
      </div>

      {/* Filmstrip + Slide Editor Canvas */}
      <div className="kiyovn-office-slides-workspace">
        <aside className="kiyovn-office-slides-strip">
          {slides.map((slide, idx) => (
            <button
              key={slide.id}
              type="button"
              className={`kiyovn-office-slide-thumb ${idx === safeIdx ? 'is-active' : ''}`}
              onClick={() => setActiveIndex(idx)}
            >
              <span className="kiyovn-office-slide-thumb-num">{idx + 1}</span>
              <div className="kiyovn-office-slide-thumb-card" style={{ borderTop: `3px solid ${slide.accent || '#009688'}` }}>
                <div style={{ fontSize: 10.5, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {slide.title || `Trang ${idx + 1}`}
                </div>
                <div style={{ fontSize: 9, color: '#64748B', marginTop: 3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                  {slide.subtitle || slide.body || 'Trống'}
                </div>
              </div>
            </button>
          ))}
        </aside>

        <div className="kiyovn-office-slides-stage">
          <div className="kiyovn-office-slide-canvas" style={{ borderTop: `6px solid ${current.accent || '#009688'}` }}>
            {current.layout === 'cover' ? (
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', height: '100%', gap: 16, padding: '24px 40px' }}>
                <input
                  type="text"
                  value={current.title}
                  placeholder="Tiêu đề bài trình bày..."
                  onChange={(e) => updateCurrent({ title: e.target.value })}
                  style={{
                    border: 'none',
                    outline: 'none',
                    fontSize: 34,
                    color: '#0F172A',
                    background: 'transparent',
                    width: '100%',
                  }}
                />
                <div style={{ width: 72, height: 3, background: current.accent || '#009688', borderRadius: 2 }} />
                <input
                  type="text"
                  value={current.subtitle}
                  placeholder="Phụ đề hoặc tên đơn vị trình bày..."
                  onChange={(e) => updateCurrent({ subtitle: e.target.value })}
                  style={{
                    border: 'none',
                    outline: 'none',
                    fontSize: 18,
                    color: '#475569',
                    background: 'transparent',
                    width: '100%',
                  }}
                />
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 14, padding: '22px 32px' }}>
                <input
                  type="text"
                  value={current.title}
                  placeholder="Tiêu đề trang chiếu..."
                  onChange={(e) => updateCurrent({ title: e.target.value })}
                  style={{
                    border: 'none',
                    outline: 'none',
                    fontSize: 26,
                    color: '#0F172A',
                    background: 'transparent',
                    width: '100%',
                  }}
                />
                <textarea
                  value={current.body}
                  placeholder="Nhập nội dung trình bày (mỗi dòng một ý)..."
                  onChange={(e) => updateCurrent({ body: e.target.value })}
                  style={{
                    flex: 1,
                    border: 'none',
                    outline: 'none',
                    resize: 'none',
                    fontSize: 16,
                    lineHeight: 1.7,
                    color: '#334155',
                    background: 'transparent',
                    width: '100%',
                    columnCount: current.layout === 'two-col' ? 2 : 1,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Status Bar */}
      <div className="kiyovn-office-statusbar">
        <span>Trang chiếu {safeIdx + 1} / {slides.length}</span>
        <span style={{ marginLeft: 'auto' }}>Tỷ lệ 16:9 · PowerPoint (.pptx)</span>
      </div>

      {/* Fullscreen Presentation Overlay */}
      {presenting && (
        <div className="kiyovn-office-present-overlay" onClick={() => setActiveIndex((i) => Math.min(slides.length - 1, i + 1))}>
          <div
            className="kiyovn-office-present-slide"
            style={{ borderTop: `8px solid ${current.accent || '#009688'}` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ fontSize: current.layout === 'cover' ? 42 : 34, color: '#0F172A', marginBottom: 16 }}>
              {current.title}
            </div>
            {current.subtitle && (
              <div style={{ fontSize: 22, color: '#475569', marginBottom: 20 }}>{current.subtitle}</div>
            )}
            {current.body && (
              <div style={{ fontSize: 20, lineHeight: 1.8, color: '#334155', whiteSpace: 'pre-wrap' }}>
                {current.body}
              </div>
            )}
          </div>
          <div className="kiyovn-office-present-controls" onClick={(e) => e.stopPropagation()}>
            <Button className="ant-btn-square-icon" icon={<LeftOutlined />} disabled={safeIdx === 0} onClick={() => setActiveIndex((i) => Math.max(0, i - 1))} />
            <span style={{ color: '#FFFFFF', fontSize: 13 }}>{safeIdx + 1} / {slides.length}</span>
            <Button className="ant-btn-square-icon" icon={<RightOutlined />} disabled={safeIdx >= slides.length - 1} onClick={() => setActiveIndex((i) => Math.min(slides.length - 1, i + 1))} />
            <Button className="ant-btn-square-icon" icon={<CloseOutlined />} onClick={() => setPresenting(false)} />
          </div>
        </div>
      )}
    </div>
  );
};
