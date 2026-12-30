import React, { useEffect, useRef, useState } from 'react';
import { ReloadOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { Button, Modal, Tag, message } from '../../custom-ui';
import { cameraHandoffApi, type CameraHandoffSession } from '../../api/endpoints';
import { QRCode } from '../../modules/ekyc/qr/QRCode';

export interface PhoneCameraHandoffModalProps {
  open: boolean;
  docType?: string;
  docId?: string;
  docCode?: string;
  onCancel: () => void;
  onPhotoReceived?: (attachment: { id: string; fileName: string; mimeType: string; fileSize: number; uploadedAt: string }) => void;
}

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };

export const PhoneCameraHandoffModal: React.FC<PhoneCameraHandoffModalProps> = ({
  open,
  docType = 'finance_document',
  docId,
  docCode = 'Phiếu mua nháp',
  onCancel,
  onPhotoReceived,
}) => {
  const [loading, setLoading] = useState(false);
  const [session, setSession] = useState<CameraHandoffSession | null>(null);
  const [mobilePath, setMobilePath] = useState('');
  const [expired, setExpired] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(600);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const startNewSession = async () => {
    setLoading(true);
    setErrorMsg('');
    setExpired(false);
    try {
      const { data } = await cameraHandoffApi.createSession({ docType, docId, docCode });
      setSession(data.session);
      setMobilePath(data.mobilePath);
      seenIdsRef.current = new Set((data.session.attachments || []).map((a) => a.id));
      const ms = Math.max(0, Date.parse(data.session.expiresAt) - Date.now());
      setSecondsLeft(Math.floor(ms / 1000));
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Không tạo được mã chụp bằng điện thoại.';
      setErrorMsg(msg);
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      setSession(null);
      setMobilePath('');
      setErrorMsg('');
      setExpired(false);
      return;
    }
    void startNewSession();
  }, [open, docId, docCode]);

  useEffect(() => {
    if (!open || !session || expired) return;
    const tick = window.setInterval(() => {
      const left = Math.max(0, Math.floor((Date.parse(session.expiresAt) - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) setExpired(true);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [open, session, expired]);

  useEffect(() => {
    if (!open || !session?.token || expired) return;
    let alive = true;
    const poll = window.setInterval(async () => {
      try {
        const { data } = await cameraHandoffApi.getSession(session.token);
        if (!alive) return;
        setSession(data.session);
        if (data.expired) {
          setExpired(true);
          return;
        }
        for (const att of data.session.attachments || []) {
          if (!seenIdsRef.current.has(att.id)) {
            seenIdsRef.current.add(att.id);
            message.success(`Đã nhận ảnh từ điện thoại: ${att.fileName}`);
            onPhotoReceived?.(att);
          }
        }
      } catch (err: any) {
        if (!alive) return;
        const st = err?.response?.status;
        if (st === 403 || st === 410) {
          setExpired(true);
          setErrorMsg(err?.response?.data?.message || 'Phiên chụp ảnh đã dừng do hết hạn hoặc thay đổi quyền.');
        }
      }
    }, 3000);
    return () => {
      alive = false;
      window.clearInterval(poll);
    };
  }, [open, session?.token, expired, onPhotoReceived]);

  const fullUrl = mobilePath && typeof window !== 'undefined'
    ? `${window.location.origin}${mobilePath}`
    : '';
  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <Modal
      open={open}
      title="Chụp hóa đơn bằng điện thoại"
      onCancel={onCancel}
      footer={null}
      width={500}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
        <div style={{ fontSize: 13.5, color: 'var(--text-secondary, #475569)', lineHeight: 1.5 }}>
          Quét mã QR bằng điện thoại đã đăng nhập đúng tài khoản này. Ảnh chụp sẽ gắn trực tiếp vào hồ sơ đang mở mà không làm mất dữ liệu đang nhập. Thiết bị thứ hai chỉ được gửi ảnh, không sửa hoặc ký phiếu.
        </div>

        {errorMsg && (
          <div style={{ padding: '10px 12px', borderRadius: 6, background: '#FEF2F2', color: '#B91C1C', fontSize: 13 }}>
            {errorMsg}
          </div>
        )}

        {session && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: 14, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Tag color="processing">{session.companyName}</Tag>
              <Tag>{session.docCode}</Tag>
              <Tag color={expired ? 'error' : 'success'}>
                {expired ? 'Mã đã hết hạn' : `Còn ${mins}:${secs}`}
              </Tag>
            </div>

            {!expired && fullUrl ? (
              <div style={{ padding: 10, background: '#FFFFFF', borderRadius: 8 }}>
                <QRCode value={fullUrl} size={196} ecLevel="M" />
              </div>
            ) : (
              <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 13, color: '#64748B' }}>
                Mã dùng một lần đã hết hiệu lực. Bấm Tạo mã mới để tiếp tục mà không mất bản nháp.
              </div>
            )}

            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
              Mã phiên dùng một lần: {session.shortCode}
            </div>

            {fullUrl && !expired && (
              <Button
                onClick={() => {
                  void navigator.clipboard?.writeText(fullUrl).then(
                    () => message.success('Đã sao chép liên kết chụp ảnh cho điện thoại.'),
                    () => message.warning('Không sao chép được liên kết tự động.'),
                  );
                }}
              >
                Sao chép liên kết
              </Button>
            )}
          </div>
        )}

        {session && (session.attachments || []).length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, color: '#0F766E' }}>
              <CheckCircleOutlined style={{ marginRight: 6 }} />
              Đã nhận {session.attachments.length} ảnh từ điện thoại
            </div>
            {session.attachments.map((att) => (
              <div key={att.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
                <span>{att.fileName}</span>
                <span style={{ fontSize: 12, color: '#64748B' }}>{Math.max(1, Math.round(att.fileSize / 1024))} KB</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void startNewSession()}>
            Tạo mã mới
          </Button>
          <Button type="primary" style={PRIMARY_BTN} onClick={onCancel}>
            Xong, giữ nháp
          </Button>
        </div>
      </div>
    </Modal>
  );
};
