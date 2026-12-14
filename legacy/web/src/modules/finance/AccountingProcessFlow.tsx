import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PlusOutlined, RightOutlined } from '@ant-design/icons';
import { Button, Card, Modal, Tag } from '../../custom-ui';

export interface ProcessFlowStep {
  key: string;
  stepNo: number;
  title: string;
  description: string;
  count?: number;
  actionLabel?: string;
  onClick: () => void;
}

export interface ProcessShortcut {
  label: string;
  path: string;
}

/**
 * Sơ đồ quy trình nghiệp vụ kế toán trực quan dùng chung cho Bán hàng, Mua hàng, Tiền và Tổng hợp.
 * Giữ nguyên 100% ngôn ngữ thiết kế gốc của KIYOVN ERP (#009688, nền trắng, viền mảnh #E2E8F0, không emoji).
 */
export const AccountingProcessFlow: React.FC<{
  title: string;
  subtitle: string;
  steps: ProcessFlowStep[];
  masterLinks?: ProcessShortcut[];
  reportLinks?: ProcessShortcut[];
}> = ({ title, subtitle, steps, masterLinks = [], reportLinks = [] }) => {
  const navigate = useNavigate();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Card style={{ borderRadius: 8 }}>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>{title}</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{subtitle}</div>
        </div>

        <div style={{ display: 'flex', alignItems: 'stretch', flexWrap: 'wrap', gap: 10 }}>
          {steps.map((step, index) => (
            <React.Fragment key={step.key}>
              <div
                role="button"
                tabIndex={0}
                onClick={step.onClick}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); step.onClick(); } }}
                style={{
                  flex: '1 1 180px',
                  minWidth: 175,
                  border: '1px solid var(--border-color, #E2E8F0)',
                  borderRadius: 8,
                  padding: 14,
                  background: 'var(--bg-surface, #FFFFFF)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <Tag color="processing">Bước {step.stepNo}</Tag>
                    {typeof step.count === 'number' && (
                      <span style={{ fontSize: 12, color: '#009688' }}>{step.count} hồ sơ</span>
                    )}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>{step.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', lineHeight: 1.45 }}>{step.description}</div>
                </div>
                <div style={{ fontSize: 12, color: '#009688' }}>{step.actionLabel || 'Mở nghiệp vụ'}</div>
              </div>
              {index < steps.length - 1 && (
                <div style={{ display: 'flex', alignItems: 'center', color: '#94A3B8' }}>
                  <RightOutlined />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </Card>

      {(masterLinks.length > 0 || reportLinks.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {masterLinks.length > 0 && (
            <Card title="Danh mục liên kết" style={{ borderRadius: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {masterLinks.map((link) => (
                  <Button key={link.path} onClick={() => navigate(link.path)}>{link.label}</Button>
                ))}
              </div>
            </Card>
          )}
          {reportLinks.length > 0 && (
            <Card title="Báo cáo và đối chiếu nhanh" style={{ borderRadius: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {reportLinks.map((link) => (
                  <Button key={link.path} onClick={() => navigate(link.path)}>{link.label}</Button>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
};

const QUICK_GROUPS: Array<{ group: string; items: Array<{ label: string; path: string }> }> = [
  {
    group: 'Tiền mặt và Ngân hàng',
    items: [
      { label: 'Lập phiếu thu, chi tiền', path: '/admin/finance/cash/transactions' },
      { label: 'Chuyển tiền nội bộ', path: '/admin/finance/cash/bank/transfer' },
      { label: 'Kiểm kê quỹ', path: '/admin/finance/cash/audit' },
      { label: 'Đối chiếu sao kê ngân hàng', path: '/admin/finance/cash/bank/reconcile' },
    ],
  },
  {
    group: 'Bán hàng và Hóa đơn',
    items: [
      { label: 'Chứng từ bán hàng', path: '/admin/finance/sales/orders' },
      { label: 'Báo giá khách hàng', path: '/admin/finance/sales/quotes' },
      { label: 'Lập hóa đơn điện tử', path: '/admin/finance/e-invoice/create' },
      { label: 'Hóa đơn nháp chờ phát hành', path: '/admin/finance/e-invoice/list?status=draft' },
    ],
  },
  {
    group: 'Mua hàng và Kho',
    items: [
      { label: 'Chứng từ mua hàng', path: '/admin/finance/purchasing/orders' },
      { label: 'Đề nghị mua sắm', path: '/admin/finance/purchasing/requests' },
      { label: 'Hóa đơn đầu vào', path: '/admin/finance/purchasing/input-invoices' },
      { label: 'Nhập, xuất kho', path: '/admin/finance/inventory/import' },
    ],
  },
  {
    group: 'Tổng hợp, Thuế và Lương',
    items: [
      { label: 'Chứng từ nghiệp vụ khác (Sổ cái)', path: '/admin/finance/general/ledger' },
      { label: 'Nhập số dư ban đầu', path: '/admin/finance/general/ledger?tab=opening' },
      { label: 'Đối chiếu sổ cái và phân hệ', path: '/admin/finance/general/ledger?tab=reconcile' },
      { label: 'Khai thuế GTGT, TNDN, HTKK', path: '/admin/finance/tax/declaration' },
      { label: 'Tính lương từ bảng công đã khóa', path: '/admin/finance/payroll/calculate' },
      { label: 'Quyết toán tạm ứng', path: '/admin/finance/advances' },
    ],
  },
];

/** Nút "+ Thêm nhanh chứng từ" đặt tại đầu Tổng quan Tài chính hoặc Sổ cái. */
export const QuickAccountingButton: React.FC = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="primary"
        icon={<PlusOutlined />}
        style={{ backgroundColor: '#009688', borderColor: '#009688' }}
        onClick={() => setOpen(true)}
      >
        Thêm nhanh chứng từ
      </Button>
      <Modal title="Thêm nhanh nghiệp vụ kế toán" open={open} onCancel={() => setOpen(false)} footer={null} width={760}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginTop: 14 }}>
          {QUICK_GROUPS.map((section) => (
            <div key={section.group} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 10 }}>{section.group}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {section.items.map((item) => (
                  <Button
                    key={item.path}
                    style={{ textAlign: 'left', justifyContent: 'flex-start' }}
                    onClick={() => {
                      setOpen(false);
                      navigate(item.path);
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
};
