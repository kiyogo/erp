import React, { useEffect, useState } from 'react';
import { DownloadOutlined } from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Alert, Button, Segmented, Select, Tag, message } from '../../custom-ui';
import { pitDeclarationApi, taxHubApi, type PitDeclaration } from '../../api/endpoints';
import { downloadFile, exportRowsToXlsx } from '../../utils/fileExporter';
import { PitFinalizationModule } from './PitFinalizationModule';
import { PitVouchersModule } from './PitVouchersModule';

const money = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`;
const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const currentYear = Number(now.slice(0, 4));
// Kỳ kê khai: 12 tháng và 4 quý của năm nay và năm trước.
const PERIOD_OPTIONS = [currentYear, currentYear - 1].flatMap((year) => [
  ...[4, 3, 2, 1].map((quarter) => ({ label: `Quý ${quarter}/${year}`, value: `${year}-Q${quarter}` })),
  ...Array.from({ length: 12 }, (_, index) => 12 - index).map((month) => ({ label: `Tháng ${month}/${year}`, value: `${year}-${String(month).padStart(2, '0')}` })),
]);
const COUNT_INDICATORS = new Set(['21', '22', '23', '24', '25']);
const ORDER = ['21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36'];

const periodDateRange = (period: string): { from: string; to: string } => {
  const quarterMatch = /^(\d{4})-Q([1-4])$/.exec(period);
  if (quarterMatch) {
    const year = Number(quarterMatch[1]);
    const quarter = Number(quarterMatch[2]);
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
    return {
      from: `${year}-${String(startMonth).padStart(2, '0')}-01`,
      to: `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(period);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      from: `${year}-${String(month).padStart(2, '0')}-01`,
      to: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  return { from: '', to: '' };
};

/** Tờ khai 05/KK-TNCN: chỉ tiêu tổng hợp từ phiếu lương đã chi trả và sổ thu nhập vãng lai của kỳ, hạn nộp và bảng kê từng cá nhân. */
export const PitDeclarationModule: React.FC = () => {
  const [subTab, setSubTab] = useState<'declaration' | 'finalization' | 'vouchers'>('declaration');
  const [period, setPeriod] = useState(now);
  const [data, setData] = useState<PitDeclaration | null>(null);

  useEffect(() => {
    if (subTab !== 'declaration') return;
    pitDeclarationApi.get(period).then(({ data: response }) => setData(response)).catch((error) => {
      setData(null);
      message.error(error?.response?.data?.message || 'Không lập được tờ khai.');
    });
  }, [period, subTab]);

  const indicatorRows = data ? ORDER.map((code) => ({ code, label: data.labels[code], value: data.indicators[code] ?? 0 })) : [];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Segmented
        value={subTab}
        onChange={(v: any) => setSubTab(v)}
        options={[
          { value: 'declaration', label: 'Tờ khai 05/KK-TNCN' },
          { value: 'finalization', label: 'Quyết toán TNCN năm' },
          { value: 'vouchers', label: 'Chứng từ khấu trừ TNCN' },
        ]}
      />
      {subTab === 'finalization' ? (
        <PitFinalizationModule />
      ) : subTab === 'vouchers' ? (
        <PitVouchersModule />
      ) : (
      <>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Select value={period} options={PERIOD_OPTIONS} onChange={(value) => setPeriod(String(value))} style={{ width: 180 }} showSearch />
          {data && <Tag color={data.mustFile ? 'warning' : 'default'}>{data.mustFile ? `Phải khai và nộp chậm nhất ${data.deadline}` : 'Không phát sinh khấu trừ: không phải khai kỳ này'}</Tag>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<DownloadOutlined />} onClick={() => {
            const range = periodDateRange(period);
            void taxHubApi.exportHtkkXml('05_KK_TNCN', { period, from: range.from || undefined, to: range.to || undefined }).then(({ data: xml }) => {
              downloadFile(`HTKK_05_KK_TNCN_${period}.xml`, new Blob([xml], { type: 'application/xml;charset=utf-8' }));
              message.success(`Đã xuất XML 05/KK-TNCN kỳ ${period}. Hãy kiểm tra lại trên phần mềm HTKK chính thức trước khi nộp.`);
            }).catch((error: any) => message.error(error?.response?.data?.message || 'Không xuất được XML.'));
          }}>Xuất XML HTKK</Button>
          <Button icon={<DownloadOutlined />} disabled={!data} onClick={() => {
          if (!data) return;
          exportRowsToXlsx(`To_khai_05KK_${data.period}`, [{ title: 'Chỉ tiêu', dataIndex: 'code' }, { title: 'Nội dung', dataIndex: 'label' }, { title: 'Giá trị', dataIndex: 'value' }], indicatorRows.map((row) => ({ ...row, code: `[${row.code}]` })));
          exportRowsToXlsx(`Bang_ke_05KK_${data.period}`, [
            { title: 'Họ tên', dataIndex: 'name' }, { title: 'Nguồn', dataIndex: 'sourceLabel' }, { title: 'Cư trú', dataIndex: 'residentLabel' }, { title: 'Số lần trả', dataIndex: 'payments' },
            { title: 'Thu nhập chịu thuế', dataIndex: 'taxable' }, { title: 'Thuế đã khấu trừ', dataIndex: 'tax' },
          ], data.rows.map((row) => ({ ...row, sourceLabel: row.source === 'casual' ? 'Thu nhập vãng lai' : 'Phiếu lương', residentLabel: row.resident ? 'Có' : 'Không' })));
          message.success('Đã xuất tờ khai và bảng kê.');
        }}>Xuất tờ khai</Button>
        </div>
      </div>
      {data && <Alert type="info" showIcon message={`Kỳ ${data.filingMethod.toLowerCase()} ${data.period}: ${data.deadlineBasis}. Tiền lương được kê khai theo ngày chi trả thực tế. Thu nhập chịu thuế là tổng thu nhập trừ phần miễn thuế, chưa trừ giảm trừ gia cảnh, bảo hiểm. Chỉ tiêu mẫu 05/KK-TNCN theo Thông tư 89/2026/TT-BTC (từ 01/07/2026) hoặc Thông tư 80/2021/TT-BTC (kỳ trước 01/07/2026).`} />}
      <div className="transparent-table-card">
        <KTable dataSource={indicatorRows} rowKey="code" pagination={false} columns={[
          { title: 'Chỉ tiêu', dataIndex: 'code', key: 'code', width: 90, render: (code: string) => `[${code}]` },
          { title: 'Nội dung', dataIndex: 'label', key: 'label' },
          { title: 'Giá trị', dataIndex: 'value', key: 'value', width: 200, render: (value: number, row: { code: string }) => (COUNT_INDICATORS.has(row.code) ? `${value} người` : money(value)) },
        ]} />
      </div>
      <div style={{ color: 'var(--text-primary, #0F172A)' }}>Bảng kê từng cá nhân</div>
      <div className="transparent-table-card">
        <KTable dataSource={data?.rows || []} rowKey="key" pagination={{ pageSize: 10 }} columns={[
          { title: 'Họ tên', dataIndex: 'name', key: 'name' },
          { title: 'Nguồn', key: 'source', render: (_: unknown, row: PitDeclaration['rows'][number]) => (row.source === 'casual' ? 'Thu nhập vãng lai' : 'Phiếu lương') },
          { title: 'Cư trú', key: 'resident', render: (_: unknown, row: PitDeclaration['rows'][number]) => (row.resident ? 'Có' : 'Không') },
          { title: 'Số lần trả', dataIndex: 'payments', key: 'payments' },
          { title: 'Thu nhập chịu thuế', dataIndex: 'taxable', key: 'taxable', render: money },
          { title: 'Thuế đã khấu trừ', dataIndex: 'tax', key: 'tax', render: money },
        ]} />
      </div>
      </>
      )}
    </div>
  );
};
