import React, { useEffect, useMemo, useState } from 'react';
import { OverviewMetricDeck } from '../../components/OverviewMetricDeck';
import {
  BarChartOutlined,
  ClockCircleOutlined,
  DownloadOutlined,
  PieChartOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { Progress, Segmented, Tag } from '../../custom-ui';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { auditLogsApi, type AuditLogEntry } from '../../api/endpoints';
import { dataService, type AssetRecord } from '../../services/dataService';

const TODAY = new Date();

const formatMoney = (amount: number) => `${(Number(amount) || 0).toLocaleString('vi-VN')} ₫`;

const parseDate = (value?: string) => {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const daysBetween = (left: Date, right: Date) => Math.ceil((right.getTime() - left.getTime()) / (1000 * 60 * 60 * 24));

export const AssetOverviewModule: React.FC = () => {
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [activeTab, setActiveTab] = useState<'category' | 'lifecycle' | 'maintenance'>('category');

  useEffect(() => {
    const normalizeAsset = (raw: any): AssetRecord => ({
      ...raw,
      key: String(raw?.key || raw?.id || raw?.code || ''),
      code: String(raw?.code || ''),
      name: String(raw?.name || ''),
      category: String(raw?.category || 'Chưa phân loại'),
      assignedTo: String(raw?.assignedTo || ''),
      department: String(raw?.department || ''),
      purchaseDate: String(raw?.purchaseDate || ''),
      value: Number(raw?.originalPrice ?? raw?.value ?? 0),
      status: String(raw?.status || 'Đang sử dụng'),
    });
    const syncAssets = () => {
      const genericItems = dataService.getGenericData('asset_items');
      const primaryList = Array.isArray(genericItems) && genericItems.length > 0
        ? genericItems
        : dataService.getAssets();
      setAssets(Array.isArray(primaryList) ? primaryList.map(normalizeAsset) : []);
    };
    syncAssets();
    void dataService.refreshGenericData('asset_items').then(() => syncAssets()).catch(() => undefined);
    const unsubscribe = dataService.subscribe(syncAssets);
    auditLogsApi.getAll(1, 50).then((response) => {
      setLogs(response.data.data || []);
    }).catch((err) => {
      console.warn('Không thể tải nhật ký hoạt động tài sản:', err);
    });
    return unsubscribe;
  }, []);

  const totalOriginalValue = assets.reduce((sum, item) => sum + Number(item.value || 0), 0);
  const inUseCount = assets.filter((item) => item.status === 'Đang sử dụng').length;
  const inStockCount = assets.filter((item) => item.status === 'Trong kho').length;
  const issueCount = assets.filter((item) => /sửa|bảo trì|thanh lý|kiểm kê/i.test(item.status || '')).length;

  const categoryBreakdown = useMemo(() => {
    const grouped = new Map<string, { count: number; value: number }>();
    assets.forEach((item) => {
      const key = item.category || 'Chưa phân loại';
      const current = grouped.get(key) || { count: 0, value: 0 };
      current.count += 1;
      current.value += Number(item.value || 0);
      grouped.set(key, current);
    });
    return Array.from(grouped.entries())
      .sort((left, right) => right[1].value - left[1].value)
      .map(([name, value], index) => ({
        name,
        count: value.count,
        value: value.value,
        pct: totalOriginalValue > 0 ? Math.round((value.value / totalOriginalValue) * 100) : 0,
        color: ['#009688', '#0F766E', '#D97706', '#16A34A', '#64748B'][index % 5],
      }));
  }, [assets, totalOriginalValue]);

  const lifecycleStats = useMemo(() => {
    const recentAssets = assets.filter((item) => {
      const purchaseDate = parseDate(item.purchaseDate);
      return purchaseDate ? daysBetween(purchaseDate, TODAY) <= 365 : false;
    }).length;
    const agedAssets = assets.filter((item) => {
      const purchaseDate = parseDate(item.purchaseDate);
      return purchaseDate ? daysBetween(purchaseDate, TODAY) > 365 * 3 : false;
    }).length;
    return { recentAssets, agedAssets };
  }, [assets]);

  const recentActivities = useMemo(() => (
    logs
      .filter((item) => /tài sản|assets/i.test(item.module || '') || /tài sản/i.test(item.detail || ''))
      .slice(0, 6)
  ), [logs]);

  return (
    <div className="kiyovn-overview-page">
      <OverviewMetricDeck domain="inventory_assets" title="Tổng quan kho và tài sản theo kỳ" />
      <div className="kiyovn-overview-header">
        <div>
          <h1 className="kiyovn-overview-title">Tổng quan tài sản</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HelpGuideButton guideKey="assets_list" />
          <ExportMenuButton
            label="Xuất báo cáo"
            fileName="Bao_cao_tai_san"
            title="Tổng quan danh mục tài sản"
            disabled={assets.length === 0}
            getMatrix={() => ({
              headers: ['Mã tài sản', 'Tên tài sản', 'Nhóm', 'Người sử dụng', 'Bộ phận', 'Ngày mua', 'Giá trị (VND)', 'Trạng thái'],
              rows: assets.map((a) => [a.code || '', a.name || '', a.category || '', a.assignedTo || '', a.department || '', a.purchaseDate || '', Number(a.value || 0), a.status || '']),
            })}
          />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tổng nguyên giá tài sản</div>
          <div style={{ fontSize: 24, color: '#009688' }}>
            {formatMoney(totalOriginalValue)}
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tài sản đang khai thác</div>
          <div style={{ fontSize: 24, color: 'var(--text-primary, #0F172A)' }}>
            {inUseCount} / {assets.length || 0}
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tài sản cần xử lý</div>
          <div style={{ fontSize: 24, color: '#D97706' }}>
            {issueCount}
          </div>
        </div>

        <div className="kiyovn-kpi-card">
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Vòng đời tài sản</div>
          <div style={{ fontSize: 24, color: '#16A34A' }}>
            {lifecycleStats.recentAssets} mới
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <Segmented
          value={activeTab}
          onChange={(val: any) => setActiveTab(val)}
          options={[
            { value: 'category', label: 'Cơ cấu nhóm tài sản' },
            { value: 'lifecycle', label: 'Vòng đời' },
            { value: 'maintenance', label: 'Hoạt động gần đây' },
          ]}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        {(activeTab === 'category' || activeTab === 'lifecycle') && (
          <div className="kiyovn-panel-card">
            <h2 style={{ fontSize: 15, margin: 0, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
              {activeTab === 'category' ? <PieChartOutlined style={{ color: '#009688' }} /> : <ClockCircleOutlined style={{ color: '#D97706' }} />}
              {activeTab === 'category' ? 'Cơ cấu tài sản theo nhóm' : 'Phân tầng vòng đời tài sản'}
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {activeTab === 'category' ? (
                categoryBreakdown.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chưa có tài sản để tổng hợp.</div>
                ) : categoryBreakdown.map((cat) => (
                  <div key={cat.name}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4, gap: 12 }}>
                      <span style={{ color: 'var(--text-primary, #0F172A)' }}>{cat.name} ({cat.count} cái)</span>
                      <span style={{ color: cat.color }}>{formatMoney(cat.value)} ({cat.pct}%)</span>
                    </div>
                    <div style={{ background: 'var(--bg-subtle, #F1F5F9)', height: 8, borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ width: `${cat.pct}%`, background: cat.color, height: '100%', borderRadius: 4 }} />
                    </div>
                  </div>
                ))
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tài sản mua trong 12 tháng gần nhất</span>
                    <span style={{ fontSize: 18, color: '#16A34A' }}>{lifecycleStats.recentAssets}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Tài sản đã trên 3 năm sử dụng</span>
                    <span style={{ fontSize: 18, color: '#D97706' }}>{lifecycleStats.agedAssets}</span>
                  </div>
                  <div style={{ paddingTop: 6 }}>
                    <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', marginBottom: 6 }}>Tỷ lệ tài sản đang khai thác</div>
                    <Progress percent={assets.length > 0 ? Math.round((inUseCount / assets.length) * 100) : 0} strokeColor="#009688" showInfo />
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {(activeTab === 'maintenance' || activeTab === 'category') && (
          <div className="kiyovn-panel-card">
            <h2 style={{ fontSize: 15, margin: 0, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
              {activeTab === 'maintenance' ? <ToolOutlined style={{ color: '#009688' }} /> : <BarChartOutlined style={{ color: '#009688' }} />}
              Nhật ký tài sản gần đây
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {recentActivities.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Chưa có nhật ký tài sản trong audit log.</div>
              ) : recentActivities.map((act) => (
                <div key={act.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, paddingBottom: 10, borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
                  <Tag color={/xóa/i.test(act.action) ? 'error' : /cập nhật/i.test(act.action) ? 'warning' : 'green'}>
                    {act.module || 'Tài sản'}
                  </Tag>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{act.action}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>{act.user} - {act.timestamp}</div>
                    {act.detail ? <div style={{ fontSize: 11.5, color: 'var(--text-secondary, #475569)', marginTop: 2 }}>{act.detail}</div> : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
