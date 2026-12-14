import React, { useState } from 'react';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Input, Modal, Tag, message } from '../../custom-ui';
import { generalLedgerApi } from '../../api/endpoints';

export interface TaxCodeLookupAppliedData {
  mst: string;
  name: string;
  address: string;
  shortName?: string;
}

export const TaxCodeLookupButton: React.FC<{
  getTaxCode: () => string;
  onApply: (data: TaxCodeLookupAppliedData) => void;
  buttonLabel?: string;
}> = ({ getTaxCode, onApply, buttonLabel = 'Tra MST' }) => {
  const [open, setOpen] = useState(false);
  const [mstInput, setMstInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const runLookup = async (mstRaw: string, refresh = false) => {
    const clean = String(mstRaw || '').replace(/[^0-9-]/g, '').trim();
    if (!/^\d{10}(?:-\d{3})?$/.test(clean)) {
      message.warning('Nhập đúng mã số thuế 10 hoặc 13 chữ số trước khi tra cứu.');
      return;
    }
    setLoading(true);
    try {
      const { data } = await generalLedgerApi.lookupTaxCode(clean, refresh);
      setResult(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tra cứu được mã số thuế.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpen = () => {
    const cur = String(getTaxCode() || '').trim();
    setMstInput(cur);
    setResult(null);
    setOpen(true);
    if (/^\d{10}(?:-\d{3})?$/.test(cur.replace(/[^0-9-]/g, ''))) {
      void runLookup(cur, false);
    }
  };

  return (
    <>
      <Button icon={<SearchOutlined />} onClick={handleOpen}>{buttonLabel}</Button>
      <Modal
        title="Tra mã số thuế doanh nghiệp"
        open={open}
        onCancel={() => setOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setOpen(false)}>Đóng</Button>
            {result?.found && (
              <Button
                type="primary"
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => {
                  onApply({
                    mst: result.mst,
                    name: result.name || '',
                    address: result.address || '',
                    shortName: result.shortName || '',
                  });
                  message.success('Đã cập nhật thông tin từ mã số thuế lên chứng từ.');
                  setOpen(false);
                }}
              >
                Cập nhật lên chứng từ
              </Button>
            )}
          </div>
        }
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Input
              value={mstInput}
              placeholder="Nhập mã số thuế 10 hoặc 13 chữ số"
              onChange={(e: any) => setMstInput(e.target.value)}
              onPressEnter={() => void runLookup(mstInput, false)}
            />
            <Button icon={<SearchOutlined />} loading={loading} onClick={() => void runLookup(mstInput, false)}>Tra cứu</Button>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void runLookup(mstInput, true)}>Lấy lại dữ liệu</Button>
          </div>

          {result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Tag color={result.found ? 'success' : 'warning'}>{result.status || (result.found ? 'Đã tìm thấy' : 'Chưa tìm thấy')}</Tag>
                {result.source && <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Nguồn: {result.source === 'vietqr_business' ? 'Cổng tra cứu doanh nghiệp' : 'Dữ liệu nội bộ ERP'}</span>}
              </div>
              {result.found ? (
                <>
                  <div>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Mã số thuế: </span>
                    <span style={{ color: 'var(--text-primary, #0F172A)' }}>{result.mst}</span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Tên đơn vị: </span>
                    <span style={{ color: 'var(--text-primary, #0F172A)' }}>{result.name}</span>
                  </div>
                  {result.shortName && (
                    <div>
                      <span style={{ color: 'var(--text-muted, #64748B)' }}>Tên viết tắt: </span>
                      <span style={{ color: 'var(--text-primary, #0F172A)' }}>{result.shortName}</span>
                    </div>
                  )}
                  <div>
                    <span style={{ color: 'var(--text-muted, #64748B)' }}>Địa chỉ: </span>
                    <span style={{ color: 'var(--text-primary, #0F172A)' }}>{result.address || 'Chưa có thông tin địa chỉ'}</span>
                  </div>
                </>
              ) : (
                <div style={{ color: 'var(--text-muted, #64748B)' }}>
                  {result.externalError || 'Không tìm thấy thông tin doanh nghiệp khớp mã số thuế này.'}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
};
