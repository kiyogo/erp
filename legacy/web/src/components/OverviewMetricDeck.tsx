import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Modal, Tag, message } from '../custom-ui';
import { overviewMetricsApi, type OverviewDomain, type OverviewMetricItem } from '../api/endpoints';
import { useDomainEventInvalidation } from '../services/domainEvents';

interface OverviewMetricDeckProps {
  domain: OverviewDomain;
  title?: string;
}

export const OverviewMetricDeck: React.FC<OverviewMetricDeckProps> = ({ domain, title }) => {
  const navigate = useNavigate();
  const [period, setPeriod] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date()));
  const [metrics, setMetrics] = useState<OverviewMetricItem[]>([]);
  const [updatedAt, setUpdatedAt] = useState('');
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([]);
  const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);
  const [orderKeys, setOrderKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await overviewMetricsApi.getDomain(domain, { period });
      const payload = res.data?.data;
      if (payload) {
        setMetrics(Array.isArray(payload.metrics) ? payload.metrics : []);
        setUpdatedAt(payload.updatedAt || '');
        setPinnedKeys(payload.preferences?.pinnedKeys || []);
        setHiddenKeys(payload.preferences?.hiddenKeys || []);
        setOrderKeys(payload.preferences?.orderKeys || []);
      }
    } catch {
      setMetrics([]);
    } finally {
      setLoading(false);
    }
  }, [domain, period]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  useDomainEventInvalidation([
    'link.confirmed', 'link.unlinked', 'alert.updated', 'cash.updated',
    'payroll.disbursed', 'recruitment.ats_synced', 'recruitment.transferred_to_employee',
  ], () => {
    void loadMetrics();
  });

  const orderedVisibleMetrics = useMemo(() => {
    const hiddenSet = new Set(hiddenKeys);
    const pinnedSet = new Set(pinnedKeys);
    const orderIndex = new Map(orderKeys.map((k, idx) => [k, idx]));
    return metrics
      .filter((m) => !hiddenSet.has(m.key))
      .sort((a, b) => {
        const pinDiff = (pinnedSet.has(b.key) ? 1 : 0) - (pinnedSet.has(a.key) ? 1 : 0);
        if (pinDiff !== 0) return pinDiff;
        const idxA = orderIndex.has(a.key) ? (orderIndex.get(a.key) as number) : 999;
        const idxB = orderIndex.has(b.key) ? (orderIndex.get(b.key) as number) : 999;
        if (idxA !== idxB) return idxA - idxB;
        return (b.priority === 'high' ? 1 : 0) - (a.priority === 'high' ? 1 : 0);
      });
  }, [metrics, hiddenKeys, pinnedKeys, orderKeys]);

  const savePrefs = async (nextPinned: string[], nextHidden: string[], nextOrder: string[]) => {
    setPinnedKeys(nextPinned);
    setHiddenKeys(nextHidden);
    setOrderKeys(nextOrder);
    try {
      await overviewMetricsApi.savePreferences({
        domain,
        pinnedKeys: nextPinned,
        hiddenKeys: nextHidden,
        orderKeys: nextOrder,
      });
      message.success('Đã lưu tùy chỉnh thẻ tổng quan.');
    } catch {
      message.error('Không lưu được tùy chỉnh thẻ.');
    }
  };

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {title && <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', fontWeight: 400 }}>{title}</span>}
          {updatedAt && (
            <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
              Cập nhật: {new Date(updatedAt).toLocaleString('vi-VN')}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Input
            type="month"
            value={period}
            onChange={(e: any) => setPeriod(e.target.value)}
            style={{ width: 155 }}
          />
          <Button onClick={() => void loadMetrics()} loading={loading}>Làm mới</Button>
          <Button onClick={() => setCustomizeOpen(true)}>Tùy chỉnh thẻ</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
        {orderedVisibleMetrics.map((metric) => {
          const isPinned = pinnedKeys.includes(metric.key);
          return (
            <div
              key={metric.key}
              onClick={() => { if (metric.drilldownRoute) navigate(metric.drilldownRoute); }}
              style={{
                background: 'var(--bg-surface, #FFFFFF)',
                border: isPinned ? '1px solid #009688' : '1px solid var(--border-color, #E2E8F0)',
                borderRadius: 8,
                padding: '12px 14px',
                cursor: metric.drilldownRoute ? 'pointer' : 'default',
              }}
              title={metric.formula}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', fontWeight: 400 }}>{metric.label}</span>
                {isPinned && <Tag color="green">Đã ghim</Tag>}
              </div>
              <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', fontWeight: 400, marginTop: 4 }}>
                {metric.formattedValue}
              </div>
              <div style={{ fontSize: 12, color: metric.trend === 'up' ? '#16A34A' : metric.trend === 'down' ? '#DC2626' : 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {metric.deltaLabel}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted, #94A3B8)', marginTop: 4 }}>
                {metric.formula}
              </div>
            </div>
          );
        })}
      </div>

      <Modal title="Tùy chỉnh thẻ tổng quan" open={customizeOpen} onCancel={() => setCustomizeOpen(false)} footer={null} width={600}>
        <div style={{ display: 'grid', gap: 8 }}>
          {metrics.map((m) => {
            const isPinned = pinnedKeys.includes(m.key);
            const isHidden = hiddenKeys.includes(m.key);
            return (
              <div key={m.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 10px', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6 }}>
                <div>
                  <div style={{ fontSize: 13.5 }}>{m.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{m.formula}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    onClick={() => {
                      const next = isPinned ? pinnedKeys.filter((k) => k !== m.key) : [...pinnedKeys, m.key];
                      void savePrefs(next, hiddenKeys, orderKeys);
                    }}
                  >
                    {isPinned ? 'Bỏ ghim' : 'Ghim'}
                  </Button>
                  <Button
                    onClick={() => {
                      const next = isHidden ? hiddenKeys.filter((k) => k !== m.key) : [...hiddenKeys, m.key];
                      void savePrefs(pinnedKeys, next, orderKeys);
                    }}
                  >
                    {isHidden ? 'Hiện lại' : 'Ẩn thẻ'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
};
