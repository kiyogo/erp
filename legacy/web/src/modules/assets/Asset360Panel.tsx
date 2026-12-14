import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LinkOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Tag } from '../../custom-ui';
import { crmContactsApi, financeDocumentsApi, type CrmContact, type FinanceDocument } from '../../api/endpoints';
import { fetchAllCollectionRows } from '../attendance/TimesheetBoardDialog';

export interface Asset360Target {
  key?: string;
  id?: string;
  code: string;
  name: string;
  supplier?: string;
  supplierId?: string;
  department?: string;
  orgUnitId?: string;
  location?: string;
  assignedTo?: string;
  assignedEmployeeId?: string;
  purchaseDate?: string;
  invoiceNo?: string;
}

type LinkedBucket = {
  title: string;
  route: string;
  items: Array<{ id: string; primary: string; secondary?: string; tag?: string; tagColor?: string }>;
  error?: string;
};

const norm = (val?: unknown) => String(val || '').trim().toLowerCase();

export const Asset360Panel: React.FC<{ asset: Asset360Target }> = ({ asset }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [vendorRecord, setVendorRecord] = useState<CrmContact | null>(null);
  const [orgUnitRecord, setOrgUnitRecord] = useState<any | null>(null);
  const [purchaseInvoices, setPurchaseInvoices] = useState<FinanceDocument[]>([]);
  const [buckets, setBuckets] = useState<LinkedBucket[]>([]);

  const assetId = String(asset.id || asset.key || '').trim();
  const assetCode = norm(asset.code);

  const load360 = async () => {
    setLoading(true);
    try {
      const [
        allocRes,
        transferRes,
        materialsRes,
        consumablesRes,
        repairsRes,
        maintRes,
        auditsRes,
        deprRes,
        ticketsRes,
        disposalRes,
        orgUnitsRes,
        suppliersRes,
        purchaseDocsRes,
      ] = await Promise.allSettled([
        fetchAllCollectionRows<any>('asset_allocations'),
        fetchAllCollectionRows<any>('asset_transfers'),
        fetchAllCollectionRows<any>('asset_materials'),
        fetchAllCollectionRows<any>('asset_consumables'),
        fetchAllCollectionRows<any>('asset_repairs'),
        fetchAllCollectionRows<any>('asset_maintenances'),
        fetchAllCollectionRows<any>('asset_audits'),
        fetchAllCollectionRows<any>('asset_depreciations'),
        fetchAllCollectionRows<any>('tickets'),
        fetchAllCollectionRows<any>('asset_disposals'),
        fetchAllCollectionRows<any>('business_org_units'),
        crmContactsApi.getAll('supplier').then((r) => r.data?.data || []),
        financeDocumentsApi.getAll({ documentType: 'purchase' }).then((r) => r.data?.data || []),
      ]);

      const matchesAsset = (row: any) => {
        if (!row) return false;
        const rowAssetId = String(row.assetId || '').trim();
        if (assetId && rowAssetId && rowAssetId === assetId) return true;
        const rowCode = norm(row.assetCode || row.deviceCode || row.relatedAssetCode);
        if (assetCode && rowCode && rowCode === assetCode) return true;
        if (Array.isArray(row.items) && row.items.some((item: any) => (assetId && item?.assetId === assetId) || (assetCode && norm(item?.assetCode) === assetCode))) {
          return true;
        }
        return false;
      };

      if (suppliersRes.status === 'fulfilled') {
        const supplierList = suppliersRes.value;
        const matchedVendor = (asset.supplierId
          ? supplierList.find((s) => String(s.id || s.key) === asset.supplierId)
          : undefined)
          || (asset.supplier
            ? supplierList.find((s) => norm(s.name) === norm(asset.supplier))
            : undefined)
          || null;
        setVendorRecord(matchedVendor);
      } else {
        setVendorRecord(null);
      }

      if (orgUnitsRes.status === 'fulfilled') {
        const units = orgUnitsRes.value;
        const matchedUnit = (asset.orgUnitId
          ? units.find((u: any) => String(u.id || u.key || u.departmentId) === asset.orgUnitId)
          : undefined)
          || (asset.department
            ? units.find((u: any) => norm(u.name) === norm(asset.department) || norm(u.code) === norm(asset.department))
            : undefined)
          || null;
        setOrgUnitRecord(matchedUnit);
      } else {
        setOrgUnitRecord(null);
      }

      if (purchaseDocsRes.status === 'fulfilled') {
        const docs = purchaseDocsRes.value.filter((doc) => {
          const text = norm(`${doc.code} ${doc.partnerName} ${doc.description}`);
          if (asset.invoiceNo && norm(doc.code) === norm(asset.invoiceNo)) return true;
          if (asset.supplierId && doc.supplierId && String(doc.supplierId) === asset.supplierId && assetCode && text.includes(assetCode)) return true;
          if (assetCode && text.includes(assetCode)) return true;
          return false;
        });
        setPurchaseInvoices(docs);
      } else {
        setPurchaseInvoices([]);
      }

      const nextBuckets: LinkedBucket[] = [
        {
          title: 'Cấp phát và thu hồi',
          route: '/admin/assets/allocation',
          error: allocRes.status === 'rejected' ? 'Không tải được dữ liệu cấp phát.' : undefined,
          items: allocRes.status === 'fulfilled'
            ? allocRes.value.filter(matchesAsset).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.type || 'Phiếu cấp phát'} · ${r.employeeName || r.employeeCode || 'Chưa rõ nhân sự'}`,
                secondary: `${r.date || r.allocationDate || ''} ${r.department ? `· ${r.department}` : ''}`.trim(),
                tag: r.status || 'Đã ghi nhận',
                tagColor: r.status === 'Đã bàn giao' || r.status === 'Hoàn thành' ? 'success' : 'processing',
              }))
            : [],
        },
        {
          title: 'Điều chuyển tài sản',
          route: '/admin/assets/transfer',
          error: transferRes.status === 'rejected' ? 'Không tải được dữ liệu điều chuyển.' : undefined,
          items: transferRes.status === 'fulfilled'
            ? transferRes.value.filter(matchesAsset).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.fromDepartment || r.fromLocation || '-'} -> ${r.toDepartment || r.toLocation || '-'}`,
                secondary: `${r.transferDate || r.date || ''} ${r.receiverName ? `· Nhận: ${r.receiverName}` : ''}`.trim(),
                tag: r.status || 'Đang xử lý',
                tagColor: r.status === 'Đã tiếp nhận' || r.status === 'Hoàn thành' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Linh kiện và phụ tùng',
          route: '/admin/assets/materials',
          error: materialsRes.status === 'rejected' && consumablesRes.status === 'rejected' ? 'Không tải được linh kiện/vật tư.' : undefined,
          items: [
            ...(materialsRes.status === 'fulfilled' ? materialsRes.value : []),
            ...(consumablesRes.status === 'fulfilled' ? consumablesRes.value : []),
          ].filter(matchesAsset).map((r: any) => ({
            id: String(r.id || r.key),
            primary: `${r.code || ''} ${r.name || 'Linh kiện'}`.trim(),
            secondary: `Số lượng: ${r.quantity ?? r.stock ?? 0} ${r.unit || ''}`.trim(),
            tag: r.status || 'Liên kết',
            tagColor: 'cyan',
          })),
        },
        {
          title: 'Sửa chữa sự cố',
          route: '/admin/assets/repairs',
          error: repairsRes.status === 'rejected' ? 'Không tải được lịch sử sửa chữa.' : undefined,
          items: repairsRes.status === 'fulfilled'
            ? repairsRes.value.filter(matchesAsset).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.repairCode || r.code || 'Phiếu sửa chữa'} · ${r.issue || r.description || ''}`.trim(),
                secondary: `${r.reportDate || r.date || ''} · Chi phí: ${Number(r.cost || r.actualCost || 0).toLocaleString('vi-VN')} ₫`,
                tag: r.status || 'Đang sửa',
                tagColor: r.status === 'Hoàn thành' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Bảo trì định kỳ',
          route: '/admin/assets/maintenance',
          error: maintRes.status === 'rejected' ? 'Không tải được lịch bảo trì.' : undefined,
          items: maintRes.status === 'fulfilled'
            ? maintRes.value.filter(matchesAsset).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.planCode || r.code || 'Bảo trì'} · ${r.maintenanceType || r.title || ''}`.trim(),
                secondary: `${r.scheduledDate || r.nextDate || ''} · Kỹ sư: ${r.responsibleEngineer || '-'}`,
                tag: r.status || 'Kế hoạch',
                tagColor: r.status === 'Hoàn thành' ? 'success' : 'processing',
              }))
            : [],
        },
        {
          title: 'Kiểm kê tài sản',
          route: '/admin/assets/audit',
          error: auditsRes.status === 'rejected' ? 'Không tải được đợt kiểm kê.' : undefined,
          items: auditsRes.status === 'fulfilled'
            ? auditsRes.value.filter((r: any) => (
                matchesAsset(r)
                || (asset.department && norm(r.department || r.scope).includes(norm(asset.department)))
              )).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.auditCode || r.code || ''} ${r.title || r.name || 'Đợt kiểm kê'}`.trim(),
                secondary: `${r.startDate || ''} - ${r.endDate || ''} · Trưởng ban: ${r.auditorLeader || '-'}`,
                tag: r.status || 'Kiểm kê',
                tagColor: r.status === 'Hoàn thành' ? 'success' : 'processing',
              }))
            : [],
        },
        {
          title: 'Khấu hao tài sản',
          route: '/admin/assets/depreciation',
          error: deprRes.status === 'rejected' ? 'Không tải được sổ khấu hao.' : undefined,
          items: deprRes.status === 'fulfilled'
            ? deprRes.value.filter(matchesAsset).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.method || 'Khấu hao đường thẳng'} · ${Number(r.monthlyDepreciation || 0).toLocaleString('vi-VN')} ₫/tháng`,
                secondary: `Đã khấu hao: ${Number(r.accumulatedDepreciation || 0).toLocaleString('vi-VN')} ₫ · Còn lại: ${Number(r.netBookValue || 0).toLocaleString('vi-VN')} ₫`,
                tag: r.status || 'Đang trích',
                tagColor: 'blue',
              }))
            : [],
        },
        {
          title: 'Phiếu hỗ trợ (Tickets)',
          route: '/admin/tickets',
          error: ticketsRes.status === 'rejected' ? 'Không tải được danh sách phiếu hỗ trợ.' : undefined,
          items: ticketsRes.status === 'fulfilled'
            ? ticketsRes.value.filter((t: any) => (
                matchesAsset(t)
                || (assetCode && norm(`${t.title} ${t.description} ${t.code}`).includes(assetCode))
              )).map((t: any) => ({
                id: String(t.id || t.key),
                primary: `${t.code || ''} ${t.title || 'Yêu cầu hỗ trợ'}`.trim(),
                secondary: `${t.createdAt ? String(t.createdAt).slice(0, 10) : ''} · Người tạo: ${t.requester || '-'}`,
                tag: t.status || 'Mở',
                tagColor: t.status === 'Đã đóng' || t.status === 'Hoàn thành' ? 'success' : 'warning',
              }))
            : [],
        },
        {
          title: 'Thanh lý tài sản',
          route: '/admin/assets/disposal',
          error: disposalRes.status === 'rejected' ? 'Không tải được hồ sơ thanh lý.' : undefined,
          items: disposalRes.status === 'fulfilled'
            ? disposalRes.value.filter(matchesAsset).map((r: any) => ({
                id: String(r.id || r.key),
                primary: `${r.disposalCode || r.code || 'Phiếu thanh lý'} · ${r.reason || 'Thanh lý'}`,
                secondary: `Ngày: ${r.disposalDate || r.date || '-'} · Thu hồi: ${Number(r.proceeds || r.salvageValue || 0).toLocaleString('vi-VN')} ₫`,
                tag: r.status || 'Thanh lý',
                tagColor: r.status === 'Đã thanh lý' || r.status === 'Hoàn thành' ? 'default' : 'warning',
              }))
            : [],
        },
      ];

      setBuckets(nextBuckets);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load360();
  }, [assetId, assetCode]);

  const totalLinkedRecords = buckets.reduce((sum, b) => sum + b.items.length, 0) + purchaseInvoices.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
          Hồ sơ liên kết 360 độ ({totalLinkedRecords} bản ghi)
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load360()}>
          Làm mới 360
        </Button>
      </div>

      {/* Nguồn mua, Nhà cung cấp, Đơn vị chính thức */}
      <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 12, background: 'var(--bg-subtle, #F8FAFC)', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ color: 'var(--text-primary, #0F172A)' }}>Nguồn mua, đối tác và đơn vị quản lý chính thức</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ color: 'var(--text-muted, #64748B)' }}>Nhà cung cấp CRM:</span>
          <span>
            {vendorRecord ? (
              <Tag color="success">{vendorRecord.name}{vendorRecord.taxCode ? ` · MST ${vendorRecord.taxCode}` : ''}</Tag>
            ) : (
              <span>{asset.supplier || 'Chưa liên kết danh bạ CRM'}</span>
            )}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ color: 'var(--text-muted, #64748B)' }}>Đơn vị tổ chức chính thức:</span>
          <span>
            {orgUnitRecord ? (
              <Tag color="cyan">{orgUnitRecord.name} ({orgUnitRecord.code})</Tag>
            ) : (
              <span>{asset.department || 'Chưa liên kết đơn vị'}</span>
            )}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ color: 'var(--text-muted, #64748B)' }}>Hóa đơn mua liên quan:</span>
          <span>
            {purchaseInvoices.length > 0
              ? purchaseInvoices.map((d) => d.code).join(', ')
              : 'Chưa có chứng từ mua liên kết'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
          <Button icon={<LinkOutlined />} onClick={() => navigate('/admin/crm/suppliers')}>
            Danh bạ nhà cung cấp
          </Button>
          <Button icon={<LinkOutlined />} onClick={() => navigate('/admin/business/org-units')}>
            Cơ cấu tổ chức
          </Button>
          <Button icon={<LinkOutlined />} onClick={() => navigate('/admin/finance/purchasing/invoices')}>
            Hóa đơn mua hàng
          </Button>
        </div>
      </div>

      {/* Các phân hệ vận hành liên kết */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {buckets.map((bucket) => (
          <div key={bucket.title} style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 12, background: 'var(--bg-surface, #FFFFFF)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>
                {bucket.title} ({bucket.items.length})
              </span>
              <Button icon={<LinkOutlined />} onClick={() => navigate(bucket.route)}>
                Mở phân hệ
              </Button>
            </div>
            {bucket.error ? (
              <Alert type="warning" showIcon message={bucket.error} />
            ) : bucket.items.length === 0 ? (
              <div style={{ fontSize: 12, color: '#94A3B8' }}>Chưa có bản ghi liên kết chính thức.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {bucket.items.slice(0, 5).map((item) => (
                  <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 8px', background: 'var(--bg-subtle, #F8FAFC)', borderRadius: 4, fontSize: 12 }}>
                    <div>
                      <div style={{ color: 'var(--text-primary, #0F172A)' }}>{item.primary}</div>
                      {item.secondary && <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 11.5 }}>{item.secondary}</div>}
                    </div>
                    {item.tag && <Tag color={item.tagColor || 'default'}>{item.tag}</Tag>}
                  </div>
                ))}
                {bucket.items.length > 5 && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                    Còn {bucket.items.length - 5} bản ghi khác trong phân hệ gốc.
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
