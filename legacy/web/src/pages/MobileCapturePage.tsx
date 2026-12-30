import React, { useEffect, useRef, useState } from 'react';
import { CameraOutlined, CheckCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Tag, message } from '../custom-ui';
import { cameraHandoffApi, type CameraHandoffSession } from '../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được ảnh đã chụp.'));
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.readAsDataURL(file);
  });
}

export const MobileCapturePage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const token = new URLSearchParams(location.search || '').get('token') || '';

  const [session, setSession] = useState<CameraHandoffSession | null>(null);
  const [expired, setExpired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadSession = async () => {
    if (!token) {
      setErrorMsg('Thiếu mã phiên chụp ảnh từ máy tính.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const { data } = await cameraHandoffApi.getSession(token);
      setSession(data.session);
      setExpired(Boolean(data.expired));
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Không mở được phiên chụp ảnh. Kiểm tra lại tài khoản đăng nhập.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSession();
  }, [token]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !token) return;
    setUploading(true);
    let okCount = 0;
    try {
      for (let i = 0; i < fileList.length; i += 1) {
        const file = fileList[i];
        if (file.size > 10 * 1024 * 1024) {
          message.error(`Ảnh ${file.name} vượt quá 10 MB.`);
          continue;
        }
        const b64 = await readFileAsBase64(file);
        const { data } = await cameraHandoffApi.attachPhoto(token, {
          fileName: file.name || `hoa_don_${i + 1}.jpg`,
          mimeType: file.type || 'image/jpeg',
          contentBase64: b64,
        });
        setSession(data.session);
        okCount += 1;
      }
      if (okCount > 0) {
        message.success(`Đã gửi ${okCount} ảnh sang phiếu đang mở trên máy tính.`);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Gửi ảnh sang máy tính thất bại.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div style={{ maxWidth: 520, margin: '24px auto', padding: '16px 14px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ fontSize: 18, color: 'var(--text-primary, #0F172A)' }}>Chụp chứng từ gửi về máy tính</div>
        <Button onClick={() => navigate(-1)}>Quay lại</Button>
      </div>

      {loading ? (
        <div style={{ fontSize: 14, color: '#64748B' }}>Đang xác minh công ty và mã phiếu...</div>
      ) : errorMsg ? (
        <div style={{ padding: 14, borderRadius: 8, background: '#FEF2F2', color: '#B91C1C', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>{errorMsg}</div>
          <div>
            <Button icon={<ReloadOutlined />} onClick={() => void loadSession()}>Thử lại</Button>
          </div>
        </div>
      ) : session ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, borderRadius: 8, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Tag color="processing">{session.companyName}</Tag>
            <Tag>{session.docCode}</Tag>
            <Tag color={expired ? 'error' : 'success'}>{expired ? 'Đã hết hạn' : 'Đang kết nối'}</Tag>
          </div>

          <div style={{ fontSize: 13.5, color: 'var(--text-secondary, #475569)', lineHeight: 1.5 }}>
            Ảnh chụp tại đây chỉ gắn vào đúng phiếu {session.docCode} của tài khoản {session.userName || 'hiện tại'}. Bạn có thể chụp nhiều trang hóa đơn rồi xem ngay trên máy tính.
          </div>

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />

          <Button
            type="primary"
            icon={<CameraOutlined />}
            style={PRIMARY_BTN}
            loading={uploading}
            disabled={expired}
            onClick={() => inputRef.current?.click()}
          >
            {expired ? 'Mã đã hết hạn - Tạo mã mới trên máy tính' : 'Mở máy ảnh chụp hoặc chọn ảnh'}
          </Button>

          {(session.attachments || []).length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 13, color: '#0F766E' }}>
                <CheckCircleOutlined style={{ marginRight: 6 }} />
                Đã gửi {session.attachments.length} ảnh vào phiếu
              </div>
              {session.attachments.map((att) => (
                <div key={att.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', fontSize: 13 }}>
                  <span>{att.fileName}</span>
                  <span style={{ fontSize: 12, color: '#64748B' }}>{Math.max(1, Math.round(att.fileSize / 1024))} KB</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
