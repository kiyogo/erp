import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileTextOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Input, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';

interface ReportMeta {
  id: string;
  code: string;
  title: string;
  description: string;
}

interface ReportTheme {
  key: string;
  label: string;
  reports: ReportMeta[];
}

interface ReportDataPayload {
  reportId: string;
  title: string;
  from: string;
  to: string;
  headers: string[];
  rows: (string | number)[][];
  totalCount: number;
}

const currentYearStart = () => `${new Date().getFullYear()}-01-01`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const AccountingReportCenterPanel: React.FC = () => {
  const [themes, setThemes] = useState<ReportTheme[]>([]);
  const [selectedThemeKey, setSelectedThemeKey] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const [dateFrom, setDateFrom] = useState(currentYearStart);
  const [dateTo, setDateTo] = useState(todayIso);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [activeReport, setActiveReport] = useState<ReportMeta | null>(null);
  const [reportData, setReportData] = useState<ReportDataPayload | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const { data } = await generalLedgerApi.getReportCenterCatalog();
      const list = Array.isArray(data?.themes) ? data.themes : [];
      setThemes(list);
      if (list.length > 0 && list[0].reports.length > 0 && !activeReport) {
        const first = list[0].reports[0];
        setActiveReport(first);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh mục chủ đề báo cáo kế toán.');
    } finally {
      setCatalogLoading(false);
    }
  }, [activeReport]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const fetchReportData = useCallback(
    async (report: ReportMeta | null, from: string, to: string) => {
      if (!report) return;
      setDataLoading(true);
      try {
        const { data } = await generalLedgerApi.getReportCenterData({
          reportId: report.id,
          from,
          to,
        });
        setReportData(data);
      } catch (err: any) {
        message.error(err?.response?.data?.message || `Không tải được dữ liệu báo cáo ${report.title}.`);
      } finally {
        setDataLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeReport) {
      void fetchReportData(activeReport, dateFrom, dateTo);
    }
  }, [activeReport, dateFrom, dateTo, fetchReportData]);

  const filteredThemes = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return themes
      .filter((t) => selectedThemeKey === 'all' || t.key === selectedThemeKey)
      .map((t) => ({
        ...t,
        reports: t.reports.filter(
          (r) =>
            !q ||
            r.title.toLowerCase().includes(q) ||
            r.code.toLowerCase().includes(q) ||
            r.description.toLowerCase().includes(q),
        ),
      }))
      .filter((t) => t.reports.length > 0);
  }, [themes, selectedThemeKey, searchText]);

  const tableColumns = useMemo(() => {
    const headers = reportData?.headers || [];
    return headers.map((h, idx) => ({
      title: h,
      dataIndex: `c_${idx}`,
      key: `c_${idx}`,
      render: (val: unknown) => {
        if (typeof val === 'number') {
          return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{val.toLocaleString('vi-VN')}</span>;
        }
        return String(val ?? '');
      },
    }));
  }, [reportData?.headers]);

  const tableRows = useMemo(() => {
    return (reportData?.rows || []).map((row, rIdx) => {
      const obj: Record<string, any> = { key: `row_${rIdx}` };
      row.forEach((cell, cIdx) => {
        obj[`c_${cIdx}`] = cell;
      });
      return obj;
    });
  }, [reportData?.rows]);

  const totalReportCount = useMemo(() => themes.reduce((sum, t) => sum + t.reports.length, 0), [themes]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Select
            value={selectedThemeKey}
            style={{ width: 280 }}
            onChange={(val: string) => setSelectedThemeKey(val)}
            options={[
              { value: 'all', label: `Tất cả ${themes.length || 10} chủ đề (${totalReportCount} báo cáo)` },
              ...themes.map((t) => ({ value: t.key, label: `${t.label} (${t.reports.length})` })),
            ]}
          />
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo tên báo cáo, ký hiệu mẫu..."
            value={searchText}
            onChange={(e: any) => setSearchText(e.target.value)}
            style={{ width: 260 }}
            allowClear
          />
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Từ ngày:</span>
          <Input type="date" value={dateFrom} style={{ width: 150 }} onChange={(e: any) => setDateFrom(e.target.value)} />
          <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đến ngày:</span>
          <Input type="date" value={dateTo} style={{ width: 150 }} onChange={(e: any) => setDateTo(e.target.value)} />
          <Button
            icon={<ReloadOutlined />}
            loading={dataLoading || catalogLoading}
            onClick={() => void fetchReportData(activeReport, dateFrom, dateTo)}
          >
            Làm mới
          </Button>
          <ExportMenuButton
            label="Xuất báo cáo"
            fileName={`${activeReport?.code || 'Bao_cao_ke_toan'}_${dateFrom}_${dateTo}`}
            title={reportData?.title || activeReport?.title || 'Báo cáo Kế toán'}
            disabled={!reportData || reportData.rows.length === 0}
            getMatrix={() => ({
              headers: reportData?.headers || [],
              rows: reportData?.rows || [],
            })}
          />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(290px, 340px) minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            maxHeight: 680,
            overflowY: 'auto',
            paddingRight: 4,
          }}
        >
          {filteredThemes.map((theme) => (
            <div
              key={theme.key}
              style={{
                background: 'var(--bg-surface, #FFFFFF)',
                border: '1px solid var(--border-color, #E2E8F0)',
                borderRadius: 8,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 13, color: '#009688', marginBottom: 2 }}>{theme.label}</div>
              {theme.reports.map((rep) => {
                const isActive = activeReport?.id === rep.id;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setActiveReport(rep)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: `1px solid ${isActive ? '#009688' : 'transparent'}`,
                      background: isActive ? 'rgba(0, 150, 136, 0.08)' : 'transparent',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      color: 'var(--text-primary, #0F172A)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 13, color: isActive ? '#00796B' : 'var(--text-primary, #0F172A)' }}>{rep.title}</span>
                      <Tag color={isActive ? 'cyan' : 'default'}>{rep.code}</Tag>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{rep.description}</div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div
          style={{
            background: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid var(--border-color, #E2E8F0)',
            borderRadius: 8,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileTextOutlined style={{ color: '#009688' }} />
              <div>
                <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
                  {reportData?.title || activeReport?.title || 'Chọn báo cáo ở danh sách bên trái'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                  Kỳ dữ liệu: {dateFrom} đến {dateTo} · Tổng số dòng thực tế: {(reportData?.totalCount ?? 0).toLocaleString('vi-VN')}
                </div>
              </div>
            </div>
            {activeReport && <Tag color="cyan">{activeReport.code}</Tag>}
          </div>

          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              rowKey="key"
              loading={dataLoading}
              dataSource={tableRows}
              columns={tableColumns}
              pagination={{ pageSize: 15, showSizeChanger: true }}
              locale={{ emptyText: 'Chưa có dữ liệu phát sinh trong kỳ cho mẫu báo cáo này.' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
