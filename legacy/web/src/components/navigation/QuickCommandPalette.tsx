import { searchMenu } from './menuSearch';
export { normalizeVietnameseSearch } from './menuSearch';
import React, { useEffect, useMemo, useState } from 'react';
import { PlusOutlined, QuestionCircleOutlined, SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Modal, Tag } from '../../custom-ui';
import { getNavigationV2AliasesForPath } from '../../data/navigationMapV2';
import { quickSearchApi, type QuickSearchHit } from '../../api/endpoints';
import { useCompanyName } from '../../hooks/useCompanyName';
import { todayVietnamIso } from '../../utils/vnDate';
import type { MenuItem } from '../../types/menu';

interface QuickCommandPaletteProps {
  items: MenuItem[];
  isDark?: boolean;
  hideTriggers?: boolean;
  onNavigate?: () => void;
}

interface FlatMenuEntry {
  id: string;
  title: string;
  group: string;
  path: string;
  aliases?: string[];
}

interface QuickVoucherAction {
  id: string;
  title: string;
  subtitle: string;
  group: string;
  path: string;
}

const QUICK_VOUCHER_ACTIONS: QuickVoucherAction[] = [
  { id: 'qv-cash', title: 'Lập phiếu thu, chi tiền', subtitle: 'Thu, chi tiền mặt và đồng bộ sao kê ngân hàng', group: 'Tiền và Ngân hàng', path: '/admin/finance/cash/transactions' },
  { id: 'qv-einvoice', title: 'Xuất hóa đơn điện tử từ ngân hàng', subtitle: 'Danh sách hóa đơn, nháp chờ phát hành và phát hành SePay', group: 'Hóa đơn', path: '/admin/finance/e-invoice/list' },
  { id: 'qv-input-inv', title: 'Nhập hóa đơn điện tử đầu vào', subtitle: 'Nhập tệp XML TT78/NĐ123, Excel mua vào và kiểm tra khấu trừ', group: 'Mua hàng', path: '/admin/finance/purchasing/input-invoices' },
  { id: 'qv-sales', title: 'Lập chứng từ bán hàng', subtitle: 'Hạch toán doanh thu, thuế GTGT đầu ra và công nợ 131', group: 'Bán hàng', path: '/admin/finance/sales/orders' },
  { id: 'qv-purchasing', title: 'Lập chứng từ mua hàng', subtitle: 'Hạch toán chi phí, nhập kho và công nợ phải trả 331', group: 'Mua hàng', path: '/admin/finance/purchasing/orders' },
  { id: 'qv-gl-other', title: 'Lập chứng từ nghiệp vụ khác', subtitle: 'Hạch toán bút toán Nợ/Có trực tiếp vào Sổ Cái', group: 'Kế toán tổng hợp', path: '/admin/finance/general/other' },
  { id: 'qv-close-lock', title: 'Kiểm tra sổ sách và Khóa sổ kỳ', subtitle: 'Chạy 25 quy tắc kiểm tra, kết chuyển lãi lỗ và khóa sổ tháng', group: 'Kế toán tổng hợp', path: '/admin/finance/general/profit-loss' },
  { id: 'qv-tax', title: 'Khai thuế GTGT, TNDN và xuất XML HTKK', subtitle: 'Tờ khai 01/GTGT, 03/TNDN, 05/KK-TNCN, thuế nhà thầu', group: 'Thuế', path: '/admin/finance/tax/declaration' },
  { id: 'qv-fs', title: 'Xem Báo cáo tài chính B01, B02, B03, B09', subtitle: 'Cân đối kế toán, kết quả kinh doanh, lưu chuyển tiền tệ, thuyết minh', group: 'Báo cáo', path: '/admin/finance/general/statements' },
  { id: 'qv-inventory', title: 'Lập phiếu nhập, xuất, chuyển kho', subtitle: 'Quản lý tồn kho, thẻ kho và tính giá xuất kho', group: 'Kho hàng', path: '/admin/finance/inventory/import' },
  { id: 'qv-transfer', title: 'Chuyển tiền nội bộ', subtitle: 'Chuyển tiền giữa quỹ tiền mặt và tài khoản ngân hàng', group: 'Tiền và Ngân hàng', path: '/admin/finance/cash/transfer' },
  { id: 'qv-coa', title: 'Hệ thống tài khoản và Số dư đầu kỳ', subtitle: 'Cấu hình tài khoản, đối chiếu phân hệ và chuyển số dư năm mới', group: 'Thiết lập', path: '/admin/finance/general/ledger?tab=opening' },
];

export function flattenMenuEntries(items: MenuItem[], parents: string[] = []): FlatMenuEntry[] {
  const out: FlatMenuEntry[] = [];
  for (const item of items || []) {
    const trail = [...parents, item.title].filter(Boolean);
    if (Array.isArray(item.children) && item.children.length > 0) {
      out.push(...flattenMenuEntries(item.children, trail));
    } else if (item.path) {
      const group = parents.join(' / ') || 'Chung';
      out.push({
        id: item.id || item.path,
        title: item.title,
        group,
        path: item.path,
        aliases: getNavigationV2AliasesForPath(item.path),
      });
    }
  }
  return out;
}

const ACCOUNTING_SHORTCUTS: Array<{ keys: string; label: string; scope: string }> = [
  { keys: 'Ctrl + K', label: 'Mở bảng tìm nhanh chức năng toàn hệ thống', scope: 'Toàn hệ thống' },
  { keys: 'Alt + N', label: 'Mở menu Lập nhanh 12 loại chứng từ kế toán', scope: 'Toàn hệ thống' },
  { keys: 'Ctrl + /', label: 'Mở hoặc đóng bảng hướng dẫn phím tắt này', scope: 'Toàn hệ thống' },
  { keys: 'Esc', label: 'Đóng hộp thoại hoặc bảng tìm nhanh đang mở', scope: 'Hộp thoại' },
  { keys: '↑ / ↓ / Enter', label: 'Di chuyển và mở mục đang chọn trong bảng lệnh', scope: 'Bảng lệnh' },
  { keys: 'Ctrl + D', label: 'Nhân bản nhanh dòng hàng hoặc điền xuống (Fill Down)', scope: 'Lưới chứng từ' },
  { keys: 'Ctrl + Z', label: 'Hoàn tác thao tác vừa nhập trên lưới dòng hàng', scope: 'Lưới chứng từ' },
  { keys: '15tr / 250k / 1.5ty', label: 'Gõ tắt số tiền VND trên ô Đơn giá, Chiết khấu', scope: 'Ô nhập số tiền' },
  { keys: '100*1.1 / 15tr+250k', label: 'Tính toán cộng, trừ, nhân, chia ngay trong ô tiền', scope: 'Ô nhập số tiền' },
  { keys: 'Enter', label: 'Áp dụng công thức gõ tắt hoặc xác nhận dòng đang nhập', scope: 'Biểu mẫu' },
  { keys: 'Tab / Shift + Tab', label: 'Chuyển nhanh tới ô tiếp theo hoặc quay lại ô trước', scope: 'Biểu mẫu' },
  { keys: 'Cấu hình cột', label: 'Bật tắt, sắp xếp và chỉnh độ rộng px từng cột bảng', scope: 'Bảng dữ liệu' },
  { keys: 'Xem trước bản in', label: 'Chọn khổ A4/A5, in 1 đến 3 liên và sửa tên người ký', scope: 'Chứng từ và Sổ' },
];

export const QuickCommandPalette: React.FC<QuickCommandPaletteProps> = ({
  items,
  isDark = false,
  hideTriggers = false,
  onNavigate,
}) => {
  const navigate = useNavigate();
  const companyName = useCompanyName();
  const currentPeriodLabel = `Tháng ${todayVietnamIso().slice(5, 7)}-${todayVietnamIso().slice(0, 4)}`;
  const [mode, setMode] = useState<'closed' | 'search' | 'quick-create' | 'shortcuts'>('closed');
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recordHits, setRecordHits] = useState<QuickSearchHit[]>([]);
  const [recordLoading, setRecordLoading] = useState(false);

  const flatEntries = useMemo(() => flattenMenuEntries(items), [items]);
  const availablePaths = useMemo(() => new Set(flatEntries.map((e) => e.path.split('?')[0])), [flatEntries]);

  const visibleQuickActions = useMemo(() => {
    const filtered = QUICK_VOUCHER_ACTIONS.filter(a => availablePaths.has(a.path.split('?')[0]));
    return searchMenu(filtered, query);
  }, [availablePaths, query]);

  const visibleSearchEntries = useMemo(() => {
    const q = query.trim();
    if (!q) return flatEntries;
    const baseHits = searchMenu(flatEntries, q);
    const seen = new Set(baseHits.map((e) => e.id));
    const qNorm = q.toLowerCase();
    const aliasHits = flatEntries.filter((e) => !seen.has(e.id) && (e.aliases || []).some((a) => a.toLowerCase().includes(qNorm)));
    return [...baseHits, ...aliasHits];
  }, [flatEntries, query]);

  useEffect(() => {
    if (mode !== 'search') {
      setRecordHits([]);
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setRecordHits([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setRecordLoading(true);
      void quickSearchApi.search(q)
        .then((res) => {
          if (!alive) return;
          setRecordHits(Array.isArray(res.data?.items) ? res.data.items : []);
        })
        .catch(() => {
          if (alive) setRecordHits([]);
        })
        .finally(() => {
          if (alive) setRecordLoading(false);
        });
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [mode, query]);
  const resultsRef = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    resultsRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, query, mode]);

  const activeListLength = mode === 'quick-create' ? visibleQuickActions.length : visibleSearchEntries.length;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, mode]);

  useEffect(() => {
    const onOpenPalette = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      const nextMode = detail.mode === 'quick-create' ? 'quick-create' : detail.mode === 'shortcuts' ? 'shortcuts' : 'search';
      setQuery('');
      setMode(nextMode);
    };
    window.addEventListener('kiyovn-open-command-palette', onOpenPalette as EventListener);
    return () => window.removeEventListener('kiyovn-open-command-palette', onOpenPalette as EventListener);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const keyLower = String(event.key || '').toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && keyLower === 'k') {
        event.preventDefault();
        setQuery('');
        setMode((prev) => (prev === 'search' ? 'closed' : 'search'));
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && keyLower === 'n') {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;
        event.preventDefault();
        setQuery('');
        setMode((prev) => (prev === 'quick-create' ? 'closed' : 'quick-create'));
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (keyLower === '/' || event.code === 'Slash')) {
        event.preventDefault();
        setMode((prev) => (prev === 'shortcuts' ? 'closed' : 'shortcuts'));
        return;
      }
      if (mode === 'closed') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setMode('closed');
      } else if (mode === 'shortcuts') {
        return;
      } else if (event.key === 'ArrowDown' && activeListLength > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % activeListLength);
      } else if (event.key === 'ArrowUp' && activeListLength > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + activeListLength) % activeListLength);
      } else if (event.key === 'Enter' && activeListLength > 0) {
        event.preventDefault();
        const chosen = mode === 'quick-create'
          ? visibleQuickActions[activeIndex]
          : visibleSearchEntries[activeIndex];
        if (chosen?.path) {
          setMode('closed');
          navigate(chosen.path);
          onNavigate?.();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, activeIndex, activeListLength, visibleQuickActions, visibleSearchEntries, navigate, onNavigate]);

  const jumpTo = (path: string) => {
    setMode('closed');
    navigate(path);
    onNavigate?.();
  };

  const rowActiveBg = isDark ? 'rgba(0, 150, 136, 0.22)' : '#E6F4F2';
  const primaryText = isDark ? '#E6EDF3' : '#0F172A';
  const subText = isDark ? '#9BA7B4' : '#64748B';

  return (
    <>
      {!hideTriggers && (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button
          icon={<SearchOutlined />}
          onClick={() => { setQuery(''); setMode('search'); }}
          title="Tìm nhanh chức năng (Ctrl+K)"
        >
          Tìm chức năng
        </Button>
        {visibleQuickActions.length > 0 && (
          <Button
            icon={<PlusOutlined />}
            onClick={() => { setQuery(''); setMode('quick-create'); }}
            title="Lập nhanh chứng từ kế toán (Alt+N)"
          >
            Tạo nhanh chứng từ
          </Button>
        )}
        <Button
          className="ant-btn-square-icon"
          icon={<QuestionCircleOutlined />}
          onClick={() => setMode('shortcuts')}
          title="Phím tắt kế toán (Ctrl+/)"
          aria-label="Phím tắt kế toán"
        />
      </div>
      )}

      <Modal
        title={mode === 'shortcuts'
          ? 'Bảng phím tắt kế toán và cú pháp gõ tắt tiền'
          : mode === 'quick-create'
            ? `Lập nhanh chứng từ (${companyName || 'KiyoVN'})`
            : `Tìm việc, số tiền, mã phiếu (${companyName || 'KiyoVN'} / ${currentPeriodLabel})`}
        open={mode !== 'closed'}
        onCancel={() => setMode('closed')}
        footer={null}
        width={mode === 'shortcuts' ? 680 : 660}
      >
        {mode === 'shortcuts' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
            <div style={{ fontSize: 13, color: subText }}>
              Dùng bàn phím để thao tác nhanh trên toàn hệ thống kế toán, lưới chứng từ và ô nhập số tiền.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
              {ACCOUNTING_SHORTCUTS.map((sc) => (
                <div
                  key={sc.keys}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '170px 1fr 120px',
                    gap: 10,
                    alignItems: 'center',
                    padding: '6px 4px',
                  }}
                >
                  <Tag color="processing">{sc.keys}</Tag>
                  <span style={{ fontSize: 13, color: primaryText }}>{sc.label}</span>
                  <span style={{ fontSize: 12, color: subText, textAlign: 'right' }}>{sc.scope}</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={() => setMode('closed')}>Đóng</Button>
            </div>
          </div>
        ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <Input
            autoFocus
            prefix={<SearchOutlined />}
            value={query}
            onChange={(e: any) => setQuery(e.target.value)}
            placeholder={mode === 'quick-create' ? 'Tìm chứng từ' : 'Tìm tên chức năng cũ, mã M077, số hóa đơn, mã phiếu hoặc số tiền...'}
            allowClear
          />

          {mode === 'search' && (recordLoading || recordHits.length > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 12, color: subText }}>
                {recordLoading ? 'Đang tìm chứng từ và hóa đơn...' : `Chứng từ khớp (${recordHits.length})`}
              </div>
              {recordHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => jumpTo(hit.route)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    width: '100%',
                    textAlign: 'left',
                    padding: '7px 10px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #E2E8F0)',
                    background: 'var(--bg-surface, #FFFFFF)',
                    cursor: 'pointer',
                    color: primaryText,
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 13.5, color: primaryText }}>{hit.title}</span>
                    <span style={{ fontSize: 12, color: subText }}>{hit.subtitle} - {hit.companyName} ({hit.period})</span>
                  </div>
                  <Tag color="processing">{hit.kind}</Tag>
                </button>
              ))}
            </div>
          )}

          <div ref={resultsRef} className="kiyovn-os-start-results" style={{ maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {mode === 'quick-create' ? (
              visibleQuickActions.length > 0 ? (
                visibleQuickActions.map((action, idx) => (
                  <button
                    key={action.id}
                    type="button"
                    onMouseMove={() => setActiveIndex(idx)}
                    onClick={() => jumpTo(action.path)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      width: '100%',
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: 'none',
                      cursor: 'pointer',
                      background: idx === activeIndex ? rowActiveBg : 'transparent',
                      color: primaryText,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: 14, color: primaryText }}>{action.title}</span>
                      <span style={{ fontSize: 12, color: subText }}>{action.subtitle}</span>
                    </div>
                    <Tag color="cyan">{action.group}</Tag>
                  </button>
                ))
              ) : (
                <div style={{ padding: '20px 8px', textAlign: 'center', fontSize: 13, color: subText }}>
                  Không tìm thấy chứng từ phù hợp.
                </div>
              )
            ) : visibleSearchEntries.length > 0 ? (
              visibleSearchEntries.map((entry, idx) => (
                <button
                  key={entry.id}
                  type="button"
                  onMouseMove={() => setActiveIndex(idx)}
                  onClick={() => jumpTo(entry.path)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: 'none',
                    cursor: 'pointer',
                    background: idx === activeIndex ? rowActiveBg : 'transparent',
                    color: primaryText,
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 14, color: primaryText }}>{entry.title}</span>
                    <span style={{ fontSize: 12, color: subText }}>{entry.group}</span>
                  </div>
                  <span style={{ fontSize: 12, color: subText, flexShrink: 0 }}>{entry.path}</span>
                </button>
              ))
            ) : (
              <div style={{ padding: '20px 8px', textAlign: 'center', fontSize: 13, color: subText }}>
                Không tìm thấy chức năng khớp từ khóa.
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: subText }}>
            <span>Dùng phím mũi tên để chọn, Enter để mở, Esc để đóng.</span>
            <span>{mode === 'quick-create' ? `${visibleQuickActions.length} lối tắt` : `${visibleSearchEntries.length} / ${flatEntries.length} chức năng`}</span>
          </div>
        </div>
        )}
      </Modal>
    </>
  );
};
