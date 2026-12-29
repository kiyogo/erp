import React, { useEffect, useMemo, useState } from 'react';
import { CheckOutlined, QrcodeOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Select, message } from '../custom-ui';
import type { AlertPrefillAffectedItem } from '../api/endpoints';

export interface VietQrBankOption {
  bin: string;
  code: string;
  shortName: string;
  name: string;
  logo?: string;
}

export interface WrongTransferRefundMeta {
  bankShortName: string;
  bankBin: string;
  accountNumber: string;
  accountName: string;
  transferContent: string;
  markedTransferred: boolean;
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
            logo: b.logo ? String(b.logo) : undefined,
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

function guessSenderNameFromContent(rawContent: string): string {
  const text = String(rawContent || '').trim();
  if (!text) return '';
  const cleaned = text
    .replace(/^BankAPINotify\s+/i, '')
    .replace(/\s+(chuyen\s+tien|chuyen\s+khoan|ck|ct|ft\d+.*|ma\s+gd.*).*$/i, '')
    .trim();
  if (cleaned.length >= 3 && cleaned.length <= 60 && /^[A-Za-zÀ-ỹ\s]+$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  return '';
}

function removeDiacriticsUpper(input: string): string {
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
  const [banksError, setBanksError] = useState('');
  const [bankBin, setBankBin] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [transferContent, setTransferContent] = useState('');
  const [qrImgFailed, setQrImgFailed] = useState(false);

  const amount = Math.max(0, Math.round(Number(item?.amount || 0)));
  const refCode = String(item?.values?.referenceCode || item?.code || '').trim();

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBanksError('');
    fetchVietQrBanks()
      .then((list) => {
        if (alive) setBanks(list);
      })
      .catch(() => {
        if (alive) setBanksError('Không tải được danh sách ngân hàng VietQR. Kiểm tra kết nối mạng.');
      });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !item) return;
    const v = item.values || {};
    const presetAcc = String(v.counterpartyAccount || '').replace(/\s+/g, '').trim();
    const presetName = String(v.counterpartyName || '').trim()
      || guessSenderNameFromContent(String(item.summary || ''));
    const memo = `Hoan tra chuyen nham ${removeDiacriticsUpper(refCode)}`.slice(0, 50).trim();
    setAccountNumber(presetAcc);
    setAccountName(removeDiacriticsUpper(presetName).toUpperCase());
    setTransferContent(memo);
    setQrImgFailed(false);

    const presetBank = String(v.counterpartyBank || '').trim().toLowerCase();
    if (presetBank && banks.length > 0) {
      const matched = banks.find((b) =>
        b.bin === presetBank
        || b.code.toLowerCase() === presetBank
        || b.shortName.toLowerCase() === presetBank
        || b.name.toLowerCase().includes(presetBank),
      );
      setBankBin(matched?.bin || '');
    } else {
      setBankBin('');
    }
  }, [open, item?.id, banks.length]);

  const selectedBank = useMemo(
    () => banks.find((b) => b.bin === bankBin) || null,
    [banks, bankBin],
  );

  const cleanAccountNo = accountNumber.replace(/[\s.-]+/g, '').trim();
  const canRenderQr = Boolean(bankBin && /^[A-Za-z0-9]{4,34}$/.test(cleanAccountNo) && amount > 0);
  const qrUrl = useMemo(() => {
    if (!canRenderQr) return '';
    const params = new URLSearchParams({
      amount: String(amount),
      addInfo: transferContent.trim() || `Hoan tra chuyen nham ${refCode}`,
    });
    if (accountName.trim()) {
      params.set('accountName', accountName.trim());
    }
    return `https://img.vietqr.io/image/${encodeURIComponent(bankBin)}-${encodeURIComponent(cleanAccountNo)}-compact2.png?${params.toString()}`;
  }, [canRenderQr, bankBin, cleanAccountNo, amount, transferContent, accountName, refCode]);

  useEffect(() => {
    setQrImgFailed(false);
  }, [qrUrl]);

  const buildMeta = (markedTransferred: boolean): WrongTransferRefundMeta => {
    const bankLabel = selectedBank?.shortName || bankBin || '';
    const noteText = markedTransferred
      ? `[Đã quét QR hoàn trả: ${bankLabel} ${cleanAccountNo}${accountName.trim() ? ` - ${accountName.trim()}` : ''} | ND: ${transferContent.trim()}]`
      : `[Chuyển nhầm chờ hoàn trả${cleanAccountNo ? `: ${bankLabel} ${cleanAccountNo}` : ''}]`;
    return {
      bankShortName: bankLabel,
      bankBin,
      accountNumber: cleanAccountNo,
      accountName: accountName.trim(),
      transferContent: transferContent.trim(),
      markedTransferred,
      refundNote: noteText,
    };
  };

  const handleConfirmTransferred = () => {
    if (!bankBin) {
      message.warning('Vui lòng chọn ngân hàng của người chuyển nhầm để tạo mã QR.');
      return;
    }
    if (!/^[A-Za-z0-9]{4,34}$/.test(cleanAccountNo)) {
      message.warning('Vui lòng nhập số tài khoản người nhận hợp lệ.');
      return;
    }
    onConfirmSave(buildMeta(true));
  };

  const modalTitle = queueTotal > 1
    ? `QR chuyển trả tiền nhầm (${queueIndex + 1}/${queueTotal})`
    : 'QR chuyển trả tiền nhầm';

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
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button disabled={saving} onClick={() => onConfirmSave(buildMeta(false))}>
              Lưu chờ hoàn
            </Button>
            <Button
              type="primary"
              icon={<CheckOutlined />}
              loading={saving}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={handleConfirmTransferred}
            >
              Đã chuyển trả và lưu
            </Button>
          </div>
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
            {item.summary && (
              <div style={{ fontSize: 12.5, color: '#64748B' }}>
                {`Nội dung gốc: ${item.summary}`}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Ngân hàng nhận lại *</span>
              <Select
                showSearch
                allowClear
                value={bankBin || undefined}
                placeholder="Chọn ngân hàng người chuyển nhầm"
                onChange={(val: string) => setBankBin(String(val || ''))}
                filterOption={(input, option) =>
                  String((option as any)?.searchText || (option as any)?.label || '')
                    .toLowerCase()
                    .includes(String(input || '').trim().toLowerCase())
                }
                options={banks.map((b) => ({
                  value: b.bin,
                  label: `${b.shortName} - ${b.code}`,
                  searchText: `${b.shortName} ${b.code} ${b.name} ${b.bin}`,
                }))}
              />
              {banksError && <div style={{ fontSize: 12, color: '#DC2626' }}>{banksError}</div>}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Số tài khoản nhận lại *</span>
              <Input
                value={accountNumber}
                placeholder="Nhập số tài khoản người chuyển nhầm"
                onChange={(e) => setAccountNumber(String(e.target.value || ''))}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Tên chủ tài khoản</span>
              <Input
                value={accountName}
                placeholder="Tên người nhận (không dấu)"
                onChange={(e) => setAccountName(String(e.target.value || ''))}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Nội dung chuyển trả</span>
              <Input
                value={transferContent}
                maxLength={50}
                placeholder="Nội dung chuyển khoản hoàn trả"
                onChange={(e) => setTransferContent(String(e.target.value || ''))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 280, paddingTop: 4 }}>
            {canRenderQr && !qrImgFailed ? (
              <>
                <img
                  src={qrUrl}
                  alt={`QR VietQR hoàn trả ${amount.toLocaleString('vi-VN')} đ`}
                  onError={() => setQrImgFailed(true)}
                  style={{ width: 250, maxWidth: '100%', height: 'auto', borderRadius: 6, border: '1px solid #E2E8F0', background: '#FFFFFF' }}
                />
                <div style={{ fontSize: 12.5, color: '#00796B', textAlign: 'center' }}>
                  Mở ứng dụng ngân hàng quét mã để chuyển trả ngay
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '24px 14px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                <QrcodeOutlined style={{ fontSize: 36, color: '#94A3B8' }} />
                <div>
                  {qrImgFailed
                    ? 'Không tải được ảnh VietQR. Kiểm tra lại ngân hàng và số tài khoản.'
                    : 'Chọn ngân hàng và nhập số tài khoản người chuyển để hiện mã QR chuyển trả.'}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
