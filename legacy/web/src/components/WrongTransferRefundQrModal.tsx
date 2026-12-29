import React, { useEffect, useMemo, useState } from 'react';
import { CheckOutlined, CopyOutlined, QrcodeOutlined } from '@ant-design/icons';
import { Button, Modal, message } from '../custom-ui';
import type { AlertPrefillAffectedItem } from '../api/endpoints';

export interface VietQrBankOption {
  bin: string;
  code: string;
  shortName: string;
  name: string;
}

export interface WrongTransferRefundMeta {
  bankShortName: string;
  bankBin: string;
  accountNumber: string;
  accountName: string;
  transferContent: string;
  markedTransferred: false;
  refundNote: string;
}

export interface WrongTransferRefundQrModalProps {
  open: boolean;
  item: AlertPrefillAffectedItem | null;
  queueIndex?: number;
  queueTotal?: number;
  saving?: boolean;
  onCancel: () => void;
  onConfirmSave: (meta: WrongTransferRefundMeta) => void;
}

let cachedVietQrBanks: VietQrBankOption[] | null = null;
let vietQrBanksPromise: Promise<VietQrBankOption[]> | null = null;

async function fetchVietQrBanks(): Promise<VietQrBankOption[]> {
  if (cachedVietQrBanks && cachedVietQrBanks.length > 0) return cachedVietQrBanks;
  if (!vietQrBanksPromise) {
    vietQrBanksPromise = fetch('https://api.vietqr.io/v2/banks')
      .then(async (res) => {
        if (!res.ok) throw new Error('Không tải được danh sách ngân hàng VietQR.');
        const json = await res.json();
        const list = Array.isArray(json?.data) ? json.data : [];
        const normalized: VietQrBankOption[] = list
          .filter((b: any) => b?.bin && (b?.shortName || b?.short_name || b?.name))
          .map((b: any) => ({
            bin: String(b.bin).trim(),
            code: String(b.code || '').trim(),
            shortName: String(b.shortName || b.short_name || b.code || '').trim(),
            name: String(b.name || '').trim(),
          }));
        cachedVietQrBanks = normalized;
        return normalized;
      })
      .finally(() => {
        vietQrBanksPromise = null;
      });
  }
  return vietQrBanksPromise;
}

function removeDiacriticsClean(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const WrongTransferRefundQrModal: React.FC<WrongTransferRefundQrModalProps> = ({
  open,
  item,
  queueIndex = 0,
  queueTotal = 1,
  saving = false,
  onCancel,
  onConfirmSave,
}) => {
  const [banks, setBanks] = useState<VietQrBankOption[]>(cachedVietQrBanks || []);
  const [qrImgFailed, setQrImgFailed] = useState(false);

  const v = item?.values || {};
  const amount = Math.max(0, Math.round(Number(item?.amount || 0)));
  const refCode = String(v.referenceCode || item?.code || '').trim().toUpperCase();
  const statementAccountNumber = String(v.counterpartyAccount || '').replace(/[\s.-]+/g, '').trim();
  const statementAccountName = String(v.counterpartyName || '').trim();
  const statementBankRaw = String(v.counterpartyBank || '').trim();
  const transferContent = `Hoan tra chuyen nham ${removeDiacriticsClean(refCode).replace(/\s+/g, '')}`.slice(0, 50).trim();

  useEffect(() => {
    if (!open || !statementBankRaw) return;
    let alive = true;
    fetchVietQrBanks()
      .then((list) => {
        if (alive) setBanks(list);
      })
      .catch(() => {
        // Leave banks empty; UI explains statement data is incomplete.
      });
    return () => {
      alive = false;
    };
  }, [open, statementBankRaw]);

  const matchedBank = useMemo(() => {
    if (!statementBankRaw || banks.length === 0) return null;
    const needle = statementBankRaw.toLowerCase();
    return banks.find((b) =>
      b.bin === statementBankRaw
      || b.code.toLowerCase() === needle
      || b.shortName.toLowerCase() === needle
      || b.name.toLowerCase().includes(needle),
    ) || null;
  }, [banks, statementBankRaw]);

  const canRenderQr = Boolean(
    matchedBank?.bin
    && /^[A-Za-z0-9]{4,34}$/.test(statementAccountNumber)
    && amount > 0,
  );

  const qrUrl = useMemo(() => {
    if (!canRenderQr || !matchedBank) return '';
    const params = new URLSearchParams({
      amount: String(amount),
      addInfo: transferContent,
    });
    if (statementAccountName) {
      params.set('accountName', removeDiacriticsClean(statementAccountName).toUpperCase());
    }
    return `https://img.vietqr.io/image/${encodeURIComponent(matchedBank.bin)}-${encodeURIComponent(statementAccountNumber)}-compact2.png?${params.toString()}`;
  }, [canRenderQr, matchedBank, statementAccountNumber, amount, transferContent, statementAccountName]);

  useEffect(() => {
    setQrImgFailed(false);
  }, [qrUrl]);

  const copyText = (text: string, label: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => message.success(`Đã sao chép ${label}.`),
      () => message.warning(`Không sao chép tự động được, vui lòng chép tay: ${text}`),
    );
  };

  const handleConfirmPending = () => {
    const bankLabel = matchedBank?.shortName || statementBankRaw;
    const noteText = `[Chuyển nhầm - Chờ webhook/sao kê tiền ra xác nhận | ND bắt buộc: ${transferContent}${statementAccountNumber ? ` | TK đích từ sao kê: ${bankLabel} ${statementAccountNumber}` : ''}]`;
    onConfirmSave({
      bankShortName: bankLabel,
      bankBin: matchedBank?.bin || '',
      accountNumber: statementAccountNumber,
      accountName: statementAccountName,
      transferContent,
      markedTransferred: false,
      refundNote: noteText,
    });
  };

  const modalTitle = queueTotal > 1
    ? `Hoàn trả tiền nhầm theo sao kê (${queueIndex + 1}/${queueTotal})`
    : 'Hoàn trả tiền nhầm theo sao kê';

  return (
    <Modal
      open={open && Boolean(item)}
      title={modalTitle}
      width={780}
      onCancel={() => { if (!saving) onCancel(); }}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
          <Button disabled={saving} onClick={onCancel}>
            Quay lại
          </Button>
          <Button
            type="primary"
            icon={<CheckOutlined />}
            loading={saving}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            onClick={handleConfirmPending}
          >
            Ghi nhận chờ sao kê xác nhận
          </Button>
        </div>
      }
    >
      {item && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.15fr) minmax(250px, 0.85fr)', gap: 14, alignItems: 'start', marginTop: 6 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13.5, color: '#0F172A' }}>
              <span>{`${refCode || item.code} (${item.date || ''})`}</span>
              <span style={{ color: '#009688', marginLeft: 8 }}>{`${amount.toLocaleString('vi-VN')} đ`}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12.5, color: '#64748B' }}>Ngân hàng nhận lại (từ sao kê)</span>
              <div style={{ fontSize: 14, color: matchedBank || statementBankRaw ? '#0F172A' : '#B45309' }}>
                {matchedBank ? `${matchedBank.shortName} - ${matchedBank.code}` : (statementBankRaw || 'Sao kê chưa trả kèm tên ngân hàng người chuyển')}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12.5, color: '#64748B' }}>Số tài khoản nhận lại (từ sao kê)</span>
              <div style={{ fontSize: 14, color: statementAccountNumber ? '#0F172A' : '#B45309', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>{statementAccountNumber || 'Sao kê chưa trả kèm số tài khoản người chuyển'}</span>
                {statementAccountNumber && (
                  <Button icon={<CopyOutlined />} onClick={() => copyText(statementAccountNumber, 'số tài khoản')}>
                    Sao chép
                  </Button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12.5, color: '#64748B' }}>Người chuyển (từ sao kê)</span>
              <div style={{ fontSize: 14, color: '#0F172A' }}>
                {statementAccountName || item.summary || 'Chưa có thông tin'}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12.5, color: '#64748B' }}>Nội dung bắt buộc khi chuyển trả (để webhook tự duyệt)</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, color: '#00796B' }}>{transferContent}</span>
                <Button icon={<CopyOutlined />} onClick={() => copyText(transferContent, 'nội dung chuyển trả')}>
                  Sao chép
                </Button>
              </div>
            </div>

            <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
              Hệ thống không nhập tay số tài khoản và không tin nút xác nhận thủ công. Sau khi chuyển trả đúng số tiền và nội dung, hệ thống chỉ tự duyệt và ghi sổ khi webhook hoặc sao kê tiền ra từ ngân hàng khớp chính xác.
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 260, paddingTop: 4 }}>
            {canRenderQr && !qrImgFailed ? (
              <>
                <img
                  src={qrUrl}
                  alt={`QR VietQR hoàn trả ${amount.toLocaleString('vi-VN')} đ`}
                  onError={() => setQrImgFailed(true)}
                  style={{ width: 250, maxWidth: '100%', height: 'auto', borderRadius: 6, border: '1px solid #E2E8F0', background: '#FFFFFF' }}
                />
                <div style={{ fontSize: 12.5, color: '#00796B', textAlign: 'center' }}>
                  Quét bằng ứng dụng ngân hàng (tự động khớp qua webhook tiền ra)
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '20px 14px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                <QrcodeOutlined style={{ fontSize: 36, color: '#94A3B8' }} />
                <div>
                  {qrImgFailed
                    ? 'Không tải được ảnh VietQR từ ngân hàng/STK trên sao kê.'
                    : 'Cổng ngân hàng (ví dụ SePay) chưa trả kèm ngân hàng và STK người chuyển. Nhập tệp sao kê có cột TK đối ứng để hiện mã QR, hoặc chuyển đúng nội dung bên trái để hệ thống tự khớp webhook.'}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
