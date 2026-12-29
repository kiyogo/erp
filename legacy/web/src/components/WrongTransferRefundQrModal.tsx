import React, { useEffect, useMemo, useState } from 'react';
import { CheckOutlined, CopyOutlined, QrcodeOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Select, message } from '../custom-ui';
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

function guessSenderNameFromContent(rawContent: string): string {
  const text = String(rawContent || '').trim();
  if (!text) return '';
  const cleaned = text
    .replace(/^BankAPINotify\s+/i, '')
    .replace(/\s+(chuyen\s+tien|chuyen\s+khoan|ck|ct|ft\d+.*|ma\s+gd.*).*$/i, '')
    .trim();
  if (cleaned.length >= 3 && cleaned.length <= 60 && /^[A-Za-zÀ-ỹ\s]+$/.test(cleaned)) {
    return removeDiacriticsClean(cleaned).toUpperCase();
  }
  return '';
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
  const [qrImgFailed, setQrImgFailed] = useState(false);

  const v = item?.values || {};
  const amount = Math.max(0, Math.round(Number(item?.amount || 0)));
  const refCode = String(v.referenceCode || item?.code || '').trim().toUpperCase();
  const statementAccountNumber = String(v.counterpartyAccount || '').replace(/[\s.-]+/g, '').trim();
  const statementAccountName = String(v.counterpartyName || '').trim();
  const statementBankRaw = String(v.counterpartyBank || '').trim();
  const transferContent = `Hoan tra chuyen nham ${removeDiacriticsClean(refCode).replace(/\s+/g, '')}`.slice(0, 50).trim();

  const hasStatementAccount = Boolean(statementAccountNumber);
  const hasStatementName = Boolean(statementAccountName);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBanksError('');
    fetchVietQrBanks()
      .then((list) => {
        if (alive) setBanks(list);
      })
      .catch(() => {
        if (alive) setBanksError('Không tải được danh sách ngân hàng VietQR.');
      });
    return () => {
      alive = false;
    };
  }, [open]);

  const matchedStatementBank = useMemo(() => {
    if (!statementBankRaw || banks.length === 0) return null;
    const needle = statementBankRaw.toLowerCase();
    return banks.find((b) =>
      b.bin === statementBankRaw
      || b.code.toLowerCase() === needle
      || b.shortName.toLowerCase() === needle
      || b.name.toLowerCase().includes(needle),
    ) || null;
  }, [banks, statementBankRaw]);

  const hasStatementBank = Boolean(matchedStatementBank?.bin);

  useEffect(() => {
    if (!open || !item) return;
    setAccountNumber(statementAccountNumber);
    setAccountName(
      statementAccountName
        ? removeDiacriticsClean(statementAccountName).toUpperCase()
        : guessSenderNameFromContent(String(item.summary || '')),
    );
    setQrImgFailed(false);
  }, [open, item?.id, statementAccountNumber, statementAccountName]);

  useEffect(() => {
    if (!open) return;
    if (matchedStatementBank?.bin) {
      setBankBin(matchedStatementBank.bin);
    } else if (!statementBankRaw) {
      setBankBin('');
    }
  }, [open, item?.id, matchedStatementBank?.bin, statementBankRaw]);

  const effectiveBank = useMemo(
    () => matchedStatementBank || banks.find((b) => b.bin === bankBin) || null,
    [matchedStatementBank, banks, bankBin],
  );
  const effectiveAccountNo = (hasStatementAccount ? statementAccountNumber : accountNumber).replace(/[\s.-]+/g, '').trim();
  const effectiveAccountName = (hasStatementName ? statementAccountName : accountName).trim();

  const canRenderQr = Boolean(
    effectiveBank?.bin
    && /^[A-Za-z0-9]{4,34}$/.test(effectiveAccountNo)
    && amount > 0,
  );

  const qrUrl = useMemo(() => {
    if (!canRenderQr || !effectiveBank) return '';
    const params = new URLSearchParams({
      amount: String(amount),
      addInfo: transferContent,
    });
    if (effectiveAccountName) {
      params.set('accountName', removeDiacriticsClean(effectiveAccountName).toUpperCase());
    }
    return `https://img.vietqr.io/image/${encodeURIComponent(effectiveBank.bin)}-${encodeURIComponent(effectiveAccountNo)}-compact2.png?${params.toString()}`;
  }, [canRenderQr, effectiveBank, effectiveAccountNo, amount, transferContent, effectiveAccountName]);

  useEffect(() => {
    setQrImgFailed(false);
  }, [qrUrl]);

  const copyText = (text: string, label: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => message.success(`Đã sao chép ${label}.`),
      () => message.warning(`Không sao chép tự động được: ${text}`),
    );
  };

  const handleConfirmPending = () => {
    const bankLabel = effectiveBank?.shortName || statementBankRaw;
    const noteText = `[Chuyển nhầm - Chờ webhook sao kê tiền ra xác nhận | ND: ${transferContent}${effectiveAccountNo ? ` | TK nhận lại: ${bankLabel} ${effectiveAccountNo}` : ''}]`;
    onConfirmSave({
      bankShortName: bankLabel,
      bankBin: effectiveBank?.bin || '',
      accountNumber: effectiveAccountNo,
      accountName: effectiveAccountName,
      transferContent,
      markedTransferred: false,
      refundNote: noteText,
    });
  };

  const modalTitle = queueTotal > 1
    ? `Hoàn trả tiền nhầm ${queueIndex + 1}/${queueTotal}`
    : 'Hoàn trả tiền nhầm';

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
              <span>{`${refCode || item.code} - ${item.date || ''}`}</span>
              <span style={{ color: '#009688', marginLeft: 8 }}>{`${amount.toLocaleString('vi-VN')} đ`}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Ngân hàng nhận lại</span>
              {hasStatementBank && matchedStatementBank ? (
                <div style={{ fontSize: 14, color: '#0F172A' }}>
                  {`${matchedStatementBank.shortName} - ${matchedStatementBank.code}`}
                </div>
              ) : (
                <>
                  <Select
                    showSearch
                    allowClear
                    value={bankBin || undefined}
                    placeholder="Chọn ngân hàng nhận lại"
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
                </>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Số tài khoản nhận lại</span>
              {hasStatementAccount ? (
                <div style={{ fontSize: 14, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span>{statementAccountNumber}</span>
                  <Button icon={<CopyOutlined />} onClick={() => copyText(statementAccountNumber, 'số tài khoản')}>
                    Sao chép
                  </Button>
                </div>
              ) : (
                <Input
                  value={accountNumber}
                  placeholder="Nhập số tài khoản nhận lại"
                  onChange={(e) => setAccountNumber(String(e.target.value || ''))}
                />
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Người chuyển</span>
              {hasStatementName ? (
                <div style={{ fontSize: 14, color: '#0F172A' }}>{statementAccountName}</div>
              ) : (
                <Input
                  value={accountName}
                  placeholder="Tên chủ tài khoản không dấu"
                  onChange={(e) => setAccountName(String(e.target.value || ''))}
                />
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Nội dung chuyển trả</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, color: '#00796B' }}>{transferContent}</span>
                <Button icon={<CopyOutlined />} onClick={() => copyText(transferContent, 'nội dung chuyển trả')}>
                  Sao chép
                </Button>
              </div>
            </div>

            <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
              Hệ thống chỉ tự duyệt và ghi sổ khi webhook hoặc sao kê tiền ra từ ngân hàng khớp đúng số tiền và nội dung trên.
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
                  Quét mã bằng ứng dụng ngân hàng để chuyển trả
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '20px 14px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                <QrcodeOutlined style={{ fontSize: 36, color: '#94A3B8' }} />
                <div>
                  {qrImgFailed
                    ? 'Không tải được mã VietQR. Kiểm tra lại ngân hàng và số tài khoản.'
                    : 'Chọn ngân hàng và nhập số tài khoản để hiện mã QR.'}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
