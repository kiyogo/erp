import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DeleteOutlined, ReloadOutlined, RollbackOutlined, SearchOutlined } from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Button, Input, message, Modal, Pagination, Select, Tag } from '../../custom-ui';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { adminTrashApi, type AdminTrashItem } from '../../api/endpoints';
import { emitLocalDomainInvalidation, useDomainEventInvalidation } from '../../services/domainEvents';

const DEFAULT_PAGE_SIZE = 25;

const TRASH_SCOPE_LABELS: Record<string, string> = {
  sql_contracts: 'Hợp đồng',
  sql_tasks: 'Nhiệm vụ',
  sql_finance_documents: 'Đơn hàng / Chứng từ',
  sql_bank_accounts: 'Tài khoản ngân hàng',
  sql_input_einvoices: 'Hóa đơn đầu vào',
  file_nodes: 'Tệp / Thư mục',
  documents: 'Tài liệu soạn thảo',
  hr_recruitment_candidates: 'Ứng viên',
  finance_general_ledger: 'Bút toán sổ cái',
  finance_fixed_assets: 'Tài sản cố định',
  finance_inventory: 'Vật tư / Hàng hóa',
  finance_loans: 'Khoản vay',
  workflow_requests: 'Đề xuất quy trình',
  business_travels: 'Đề xuất công tác',
};

function formatScopeLabel(scope: string, fallback?: string): string {
  return fallback || TRASH_SCOPE_LABELS[scope] || scope;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN');
}

export const AdminTrashModule: React.FC = () => {
  const [items, setItems] = useState<AdminTrashItem[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [searchText, setSearchText] = useState('');
  const [scope, setScope] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyItemId, setBusyItemId] = useState('');
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const response = await adminTrashApi.getAll(page, pageSize, searchText.trim(), scope);
      setItems(response.data.data || []);
      setScopes(response.data.scopes || []);
      setTotal(response.data.pagination?.total || 0);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải thùng rác.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, scope, searchText]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadItems(), 200);
    return () => window.clearTimeout(timer);
  }, [loadItems]);

  useDomainEventInvalidation(['alerts', 'contracts', 'files', 'tasks', 'overviews'], () => {
    void loadItems();
  });

  const emitAllChanged = () => {
    emitLocalDomainInvalidation(['alerts', 'contracts', 'hr', 'sales', 'purchasing', 'cash', 'bank', 'files', 'tasks', 'documents', 'overviews']);
  };

  const restore = async (item: AdminTrashItem) => {
    if (busyItemId) return;
    setBusyItemId(item.id);
    try {
      await adminTrashApi.restore(item.id);
      message.success(`Đã khôi phục “${item.label}”.`);
      setSelectedRowKeys((prev) => prev.filter((id) => id !== item.id));
      emitAllChanged();
      await loadItems();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể khôi phục bản ghi.');
    } finally {
      setBusyItemId('');
    }
  };

  const permanentlyDelete = (item: AdminTrashItem) => {
    Modal.confirm({
      title: 'Xóa vĩnh viễn khỏi cơ sở dữ liệu?',
      content: `“${item.label}” và các liên kết liên quan sẽ bị xóa hoàn toàn khỏi cơ sở dữ liệu, không thể khôi phục.`,
      okText: 'Xóa vĩnh viễn',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        if (busyItemId) return;
        setBusyItemId(item.id);
        try {
          await adminTrashApi.permanentlyDelete(item.id, true);
          message.success(`Đã xóa vĩnh viễn “${item.label}”.`);
          setSelectedRowKeys((prev) => prev.filter((id) => id !== item.id));
          emitAllChanged();
          await loadItems();
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể xóa vĩnh viễn bản ghi.');
          throw error;
        } finally {
          setBusyItemId('');
        }
      },
    });
  };

  const handleRestoreSelected = async () => {
    if (!selectedRowKeys.length || busyItemId) return;
    setBusyItemId('__batch_restore__');
    try {
      const res = await adminTrashApi.restoreBatch(selectedRowKeys);
      const count = Number(res.data?.restoredCount || 0);
      message.success(`Đã khôi phục ${count} mục đã chọn.`);
      setSelectedRowKeys([]);
      emitAllChanged();
      await loadItems();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể khôi phục các mục đã chọn.');
    } finally {
      setBusyItemId('');
    }
  };

  const handlePurgeBatch = (all: boolean) => {
    const count = all ? total : selectedRowKeys.length;
    if (count <= 0 || busyItemId) return;
    Modal.confirm({
      title: all ? 'Làm trống toàn bộ Thùng rác?' : `Xóa vĩnh viễn ${count} mục đã chọn?`,
      content: all
        ? `Toàn bộ ${count} mục trong Thùng rác sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu.`
        : `${count} mục đã chọn cùng toàn bộ liên kết liên quan sẽ bị xóa hoàn toàn khỏi cơ sở dữ liệu.`,
      okText: 'Xóa vĩnh viễn',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        setBusyItemId('__batch_purge__');
        try {
          const res = await adminTrashApi.purgeBatch(all ? { all: true, force: true } : { ids: selectedRowKeys, force: true });
          const deletedCount = Number(res.data?.deletedCount || count);
          message.success(`Đã xóa vĩnh viễn ${deletedCount} mục khỏi cơ sở dữ liệu.`);
          setSelectedRowKeys([]);
          emitAllChanged();
          await loadItems();
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không thể xóa vĩnh viễn.');
          throw error;
        } finally {
          setBusyItemId('');
        }
      },
    });
  };

  const columns = useMemo(() => [
    {
      title: 'Bản ghi',
      dataIndex: 'label',
      key: 'label',
      render: (label: string, item: AdminTrashItem) => (
        <div>
          <div style={{ fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>{label}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 3 }}>{item.recordKey}</div>
        </div>
      ),
    },
    {
      title: 'Phân hệ dữ liệu',
      dataIndex: 'scope',
      key: 'scope',
      width: 155,
      render: (value: string, item: AdminTrashItem) => (
        <Tag color="blue">{formatScopeLabel(value, item.entityTypeLabel)}</Tag>
      ),
    },
    { title: 'Thời điểm xóa', dataIndex: 'deletedAt', key: 'deletedAt', width: 150, render: (value: string) => formatDate(value) },
    { title: 'Người xóa', dataIndex: 'deletedBy', key: 'deletedBy', width: 145 },
    {
      title: 'Thao tác', key: 'actions', width: 235,
      render: (_: unknown, item: AdminTrashItem) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
          <Button icon={<RollbackOutlined />} disabled={Boolean(busyItemId)} loading={busyItemId === item.id} onClick={() => void restore(item)}>Khôi phục</Button>
          <Button danger icon={<DeleteOutlined />} disabled={Boolean(busyItemId)} onClick={() => permanentlyDelete(item)}>Xóa vĩnh viễn</Button>
        </div>
      ),
    },
  ], [busyItemId]);

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <DeleteOutlined style={{ fontSize: 21, color: '#009688' }} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 400, color: 'var(--text-primary, #0F172A)' }}>Thùng rác</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Khôi phục dữ liệu đã xóa hoặc xóa vĩnh viễn khỏi cơ sở dữ liệu.</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {selectedRowKeys.length > 0 && (
            <>
              <Button icon={<RollbackOutlined />} loading={busyItemId === '__batch_restore__'} disabled={Boolean(busyItemId)} onClick={() => void handleRestoreSelected()}>
                Khôi phục ({selectedRowKeys.length})
              </Button>
              <Button danger icon={<DeleteOutlined />} loading={busyItemId === '__batch_purge__'} disabled={Boolean(busyItemId)} onClick={() => handlePurgeBatch(false)}>
                Xóa vĩnh viễn ({selectedRowKeys.length})
              </Button>
            </>
          )}
          {total > 0 && (
            <Button danger icon={<DeleteOutlined />} disabled={Boolean(busyItemId)} onClick={() => handlePurgeBatch(true)}>
              Làm trống thùng rác
            </Button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Input prefix={<SearchOutlined style={{ color: '#94A3B8' }} />} placeholder="Tìm tên, mã bản ghi hoặc phân hệ..." value={searchText} onChange={event => { setSearchText(event.target.value); setPage(1); }} style={{ width: 320, maxWidth: '100%' }} allowClear />
          <Select value={scope} onChange={value => { setScope(value); setPage(1); }} style={{ width: 230 }} options={[{ value: '', label: 'Tất cả phân hệ' }, ...scopes.map(value => ({ value, label: formatScopeLabel(value) }))]} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HelpGuideButton guideKey="admin_trash" />
          <Button icon={<ReloadOutlined />} onClick={() => void loadItems()} loading={loading}>Làm mới</Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          enableExport={false}
          scroll={{ x: 'max-content' }}
          dataSource={items}
          columns={columns}
          rowKey="id"
          pagination={false}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys.map(String)),
          }}
          locale={{ emptyText: loading ? 'Đang tải thùng rác...' : 'Thùng rác đang trống.' }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 14px' }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>{total ? `Hiển thị ${(page - 1) * pageSize + 1} đến ${Math.min(page * pageSize, total)} trên ${(Number(total) || 0).toLocaleString('vi-VN')} bản ghi` : 'Không có bản ghi'}</span>
          <Pagination current={page} pageSize={pageSize} total={total} showSizeChanger disabled={loading || Boolean(busyItemId)} onChange={(nextPage, nextSize) => { setPage(nextPage); setPageSize(nextSize); }} />
        </div>
      </div>
    </div>
  );
};
