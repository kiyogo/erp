import React, { useCallback, useEffect, useState } from 'react';
import { CalculatorOutlined, CheckCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Segmented, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { accountingDepthApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { CoaAccountSelect, DepartmentSelect, InventoryItemSelect, PartnerNameField } from './FinanceMasterSelects';

const fmtVnd = (n: unknown) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// ============================================================================
// #115-#116 Provisions (TK 3521 / 2292) & #117-#120 Special Vouchers (Penalties/Comp/Sponsor)
// ============================================================================
export const ProvisionsAndSpecialVouchersPanel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [sub, setSub] = useState<'provisions' | 'special'>('provisions');
  const [provisions, setProvisions] = useState<any[]>([]);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [b4Total, setB4Total] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [provOpen, setProvOpen] = useState(false);
  const [provDraft, setProvDraft] = useState({
    provisionType: 'warranty_3521',
    targetId: '',
    targetName: '',
    estimatedWarrantyLiabilityVnd: 0,
    openingBalance3521Vnd: 0,
    actualWarrantyUsedVnd: 0,
    investmentCostVnd: 0,
    ownershipPct: 20,
    investeeActualEquityVnd: 0,
    existingProvision2292Vnd: 0,
  });

  const [svOpen, setSvOpen] = useState(false);
  const [svDraft, setSvDraft] = useState({
    voucherType: 'admin_penalty',
    direction: 'expense',
    partnerName: '',
    decisionReference: '',
    amountVnd: 0,
    vatVnd: 0,
    qualifiedSponsorship: false,
    settlementAccount: '1121',
    description: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, vRes] = await Promise.all([
        accountingDepthApi.listProvisions(),
        accountingDepthApi.listSpecialVouchers(),
      ]);
      setProvisions(pRes.data?.data || []);
      setVouchers(vRes.data?.data || []);
      setB4Total(Number(vRes.data?.totalNonDeductibleB4Vnd || 0));
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleSaveProvision = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createProvision({ ...provDraft, entryDate: todayIso() });
      message.success('Đã trích lập / hoàn nhập dự phòng vào Sổ Cái.');
      setProvOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu dự phòng.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSpecial = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createSpecialVoucher({ ...svDraft, entryDate: todayIso() });
      message.success('Đã ghi nhận chứng từ đặc biệt và phân loại thuế TNDN.');
      setSvOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu chứng từ đặc biệt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Segmented
          value={sub}
          onChange={(v: any) => setSub(v)}
          options={[
            { value: 'provisions', label: 'Dự phòng bảo hành (3521) và Đầu tư (2292)' },
            { value: 'special', label: 'Bồi thường, Phạt hợp đồng, Phạt hành chính và Tài trợ' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          {isAdmin && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => (sub === 'provisions' ? setProvOpen(true) : setSvOpen(true))}
            >
              {sub === 'provisions' ? 'Lập bút toán dự phòng' : 'Thêm chứng từ đặc biệt'}
            </Button>
          )}
        </div>
      </div>

      {sub === 'special' && b4Total > 0 && (
        <Alert
          type="warning"
          showIcon
          message={`Tổng khoản chi bị loại trừ khi tính thuế TNDN (chỉ tiêu B4 tờ khai 03/TNDN): ${fmtVnd(b4Total)}`}
        />
      )}

      {sub === 'provisions' ? (
        <KTable
          loading={loading}
          rowKey="key"
          dataSource={provisions}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'Ngày', dataIndex: 'entryDate', key: 'date', width: 110 },
            { title: 'Loại dự phòng', dataIndex: 'provisionType', key: 'type', width: 170, render: (t: string) => (t === 'warranty_3521' ? 'Bảo hành (TK 3521)' : 'Đầu tư tài chính (TK 2292)') },
            { title: 'Đối tượng', dataIndex: 'targetName', key: 'target' },
            { title: 'Chênh lệch trích / hoàn', dataIndex: 'deltaVnd', key: 'delta', width: 160, render: fmtVnd },
            { title: 'Chứng từ Sổ Cái', dataIndex: 'glVoucherCode', key: 'gl', width: 150 },
          ]}
        />
      ) : (
        <KTable
          loading={loading}
          rowKey="key"
          dataSource={vouchers}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 145 },
            { title: 'Ngày', dataIndex: 'entryDate', key: 'date', width: 110 },
            { title: 'Loại', dataIndex: 'voucherType', key: 'type', width: 150 },
            { title: 'Căn cứ / Quyết định', dataIndex: 'decisionReference', key: 'ref', width: 150 },
            { title: 'Đối tượng', dataIndex: 'partnerName', key: 'partner' },
            { title: 'Số tiền', dataIndex: 'amountVnd', key: 'amt', width: 140, render: fmtVnd },
            { title: 'Phân loại TNDN', key: 'cit', width: 170, render: (_: any, r: any) => <Tag color={r.citNonDeductible ? 'error' : 'success'}>{r.citNonDeductible ? 'Loại trừ B4 (không trừ)' : 'Hợp lệ / Bù trừ'}</Tag> },
          ]}
        />
      )}

      <Modal title="Trích lập hoặc Hoàn nhập Dự phòng (TK 3521 / TK 2292)" open={provOpen} onCancel={() => setProvOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Loại dự phòng</div>
              <Select
                value={provDraft.provisionType}
                onChange={(v: string) => setProvDraft((p) => ({ ...p, provisionType: v }))}
                options={[
                  { value: 'warranty_3521', label: 'Dự phòng bảo hành sản phẩm (TK 3521)' },
                  { value: 'investment_2292', label: 'Dự phòng tổn thất đầu tư (TK 2292)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>{provDraft.provisionType === 'warranty_3521' ? 'Sản phẩm bảo hành' : 'Đơn vị nhận đầu tư'}</div>
              {provDraft.provisionType === 'warranty_3521' ? (
                <InventoryItemSelect
                  valueKey="key"
                  value={provDraft.targetId || provDraft.targetName}
                  placeholder="Chọn sản phẩm, hàng hóa"
                  onChange={(val) => setProvDraft((p) => ({ ...p, targetId: val }))}
                  onSelectItem={(it) => setProvDraft((p) => ({ ...p, targetId: it?.key || '', targetName: it?.name || '' }))}
                />
              ) : (
                <PartnerNameField
                  type="partner"
                  allowWalkIn
                  value={provDraft.targetName}
                  placeholder="Chọn đơn vị nhận đầu tư"
                  onChange={(name, c) => setProvDraft((p) => ({ ...p, targetName: name, targetId: c ? String(c.id || c.key || '') : '' }))}
                />
              )}
            </div>
            {provDraft.provisionType === 'warranty_3521' ? (
              <>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Số dư 3521 đầu kỳ (VND)</div>
                  <Input type="number" min={0} value={provDraft.openingBalance3521Vnd} onChange={(e: any) => setProvDraft((p) => ({ ...p, openingBalance3521Vnd: Number(e.target.value) || 0 }))} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Chi phí bảo hành RMA thực tế (VND)</div>
                  <Input type="number" min={0} value={provDraft.actualWarrantyUsedVnd} onChange={(e: any) => setProvDraft((p) => ({ ...p, actualWarrantyUsedVnd: Number(e.target.value) || 0 }))} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Nghĩa vụ bảo hành ước tính cuối kỳ (VND)</div>
                  <Input type="number" min={0} value={provDraft.estimatedWarrantyLiabilityVnd} onChange={(e: any) => setProvDraft((p) => ({ ...p, estimatedWarrantyLiabilityVnd: Number(e.target.value) || 0 }))} />
                </div>
              </>
            ) : (
              <>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Giá gốc khoản đầu tư (VND)</div>
                  <Input type="number" min={0} value={provDraft.investmentCostVnd} onChange={(e: any) => setProvDraft((p) => ({ ...p, investmentCostVnd: Number(e.target.value) || 0 }))} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Tỷ lệ sở hữu (%)</div>
                  <Input type="number" min={0} max={100} value={provDraft.ownershipPct} onChange={(e: any) => setProvDraft((p) => ({ ...p, ownershipPct: Number(e.target.value) || 0 }))} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Vốn CSH thực có bên nhận đầu tư (VND)</div>
                  <Input type="number" min={0} value={provDraft.investeeActualEquityVnd} onChange={(e: any) => setProvDraft((p) => ({ ...p, investeeActualEquityVnd: Number(e.target.value) || 0 }))} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Số dư 2292 đã trích (VND)</div>
                  <Input type="number" min={0} value={provDraft.existingProvision2292Vnd} onChange={(e: any) => setProvDraft((p) => ({ ...p, existingProvision2292Vnd: Number(e.target.value) || 0 }))} />
                </div>
              </>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setProvOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleSaveProvision()}>Lưu và ghi sổ</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Ghi nhận Bồi thường, Phạt hợp đồng, Phạt hành chính hoặc Tài trợ" open={svOpen} onCancel={() => setSvOpen(false)} footer={null} width={620}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Loại chứng từ</div>
              <Select
                value={svDraft.voucherType}
                onChange={(v: string) => setSvDraft((p) => ({ ...p, voucherType: v }))}
                options={[
                  { value: 'admin_penalty', label: 'Phạt hành chính / chậm nộp (loại trừ B4)' },
                  { value: 'contract_penalty', label: 'Phạt vi phạm hợp đồng kinh tế' },
                  { value: 'compensation', label: 'Bồi thường thiệt hại' },
                  { value: 'sponsorship_gift', label: 'Tài trợ và biếu tặng' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Chiều phát sinh</div>
              <Select
                value={svDraft.direction}
                disabled={svDraft.voucherType === 'admin_penalty' || svDraft.voucherType === 'sponsorship_gift'}
                onChange={(v: string) => setSvDraft((p) => ({ ...p, direction: v }))}
                options={[
                  { value: 'expense', label: 'Chi phí / Phải trả (TK 811 / 641)' },
                  { value: 'income', label: 'Thu nhập khác (TK 711)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số quyết định / biên bản</div>
              <Input value={svDraft.decisionReference} onChange={(e: any) => setSvDraft((p) => ({ ...p, decisionReference: e.target.value }))} placeholder="VD: QĐ-XP-2026-01" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đối tượng / Cơ quan</div>
              <PartnerNameField type="partner" allowWalkIn value={svDraft.partnerName} onChange={(name, c) => setSvDraft((p) => ({ ...p, partnerName: name, partnerId: c ? String(c.id || c.key || '') : '' }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền (VND)</div>
              <Input type="number" min={0} value={svDraft.amountVnd} onChange={(e: any) => setSvDraft((p) => ({ ...p, amountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>TK thanh toán / công nợ đối ứng</div>
              <CoaAccountSelect value={svDraft.settlementAccount} onChange={(v) => setSvDraft((p) => ({ ...p, settlementAccount: String(v || '1121') }))} />
            </div>
          </div>
          {svDraft.voucherType === 'sponsorship_gift' && (
            <Checkbox checked={svDraft.qualifiedSponsorship} onChange={(e: any) => setSvDraft((p) => ({ ...p, qualifiedSponsorship: Boolean(e.target.checked) }))}>
              Tài trợ đúng đối tượng luật định (giáo dục, y tế, khắc phục thiên tai) có đủ hồ sơ
            </Checkbox>
          )}
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải</div>
            <Input value={svDraft.description} onChange={(e: any) => setSvDraft((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setSvOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleSaveSpecial()}>Lưu và ghi sổ</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #121 Related-Party Transactions (ND 132/2020 & ND 20/2025), #122 Two-Sided IC, #123 Consolidation NCI/Goodwill
// ============================================================================
export const RelatedPartyAndConsolidationDepthPanel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [sub, setSub] = useState<'rpt' | 'ic' | 'nci'>('rpt');
  const [parties, setParties] = useState<any[]>([]);
  const [ebitdaRuns, setEbitdaRuns] = useState<any[]>([]);
  const [ebitdaDraft, setEbitdaDraft] = useState({
    fiscalYear: new Date().getFullYear(),
    totalRevenueVnd: 0,
    totalRelatedPartyTxVnd: 0,
    operatingProfitVnd: 0,
    interestExpenseVnd: 0,
    depositInterestIncomeVnd: 0,
    depreciationVnd: 0,
  });
  const [partyOpen, setPartyOpen] = useState(false);
  const [partyDraft, setPartyDraft] = useState({ name: '', taxCode: '', ownershipPct: 25, transactionValueVnd: 0 });
  const [icPairs, setIcPairs] = useState<Array<{ id: string; sellerEntity: string; buyerEntity: string; reference: string; sellerBookedVnd: number; buyerBookedVnd: number }>>([]);
  const [icResult, setIcResult] = useState<any | null>(null);
  const [nciDraft, setNciDraft] = useState({
    parentOwnershipPct: 80,
    considerationPaidVnd: 0,
    subsidiaryFairValueNetAssetsVnd: 0,
    subsidiaryProfitAfterTaxVnd: 0,
    unrealizedIntercompanyInventoryProfitVnd: 0,
    goodwillAmortizationYears: 10,
  });
  const [nciResult, setNciResult] = useState<any | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await accountingDepthApi.listRelatedParties();
      setParties(res.data?.parties || []);
      setEbitdaRuns(res.data?.ebitdaRuns || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleAddParty = async () => {
    try {
      await accountingDepthApi.createRelatedParty(partyDraft);
      message.success('Đã thêm bên liên kết theo NĐ 132/2020.');
      setPartyOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu bên liên kết.');
    }
  };

  const handleRunEbitda = async () => {
    try {
      await accountingDepthApi.runRelatedPartyEbitdaCap(ebitdaDraft);
      message.success('Đã tính và lưu giới hạn chi phí lãi vay 30% EBITDA.');
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không tính được 30% EBITDA.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Segmented
        value={sub}
        onChange={(v: any) => setSub(v)}
        options={[
          { value: 'rpt', label: 'Giao dịch liên kết và Trần lãi vay 30% EBITDA (NĐ 132 / NĐ 20)' },
          { value: 'ic', label: 'Đối chiếu nội bộ 2 chiều trước loại trừ' },
          { value: 'nci', label: 'Hợp nhất (Lãi tồn kho chưa thực hiện, NCI và LTTM)' },
        ]}
      />

      {sub === 'rpt' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 14 }}>Danh sách các bên có quan hệ liên kết</div>
            {isAdmin && (
              <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setPartyOpen(true)}>
                Thêm bên liên kết
              </Button>
            )}
          </div>
          <KTable
            rowKey="key"
            dataSource={parties}
            pagination={{ pageSize: 5 }}
            columns={[
              { title: 'Tên bên liên kết', dataIndex: 'name', key: 'name' },
              { title: 'MST', dataIndex: 'taxCode', key: 'mst', width: 140 },
              { title: 'Quan hệ liên kết', dataIndex: 'relationshipType', key: 'rel' },
              { title: 'Sở hữu (%)', dataIndex: 'ownershipPct', key: 'own', width: 110 },
              { title: 'Tổng giá trị GDLK', dataIndex: 'transactionValueVnd', key: 'val', width: 160, render: fmtVnd },
            ]}
          />

          <div style={{ fontSize: 14 }}>Tính giới hạn chi phí lãi vay 30% EBITDA (chuyển tiếp tối đa 5 năm)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Tổng doanh thu năm (VND)</div><Input type="number" value={ebitdaDraft.totalRevenueVnd} onChange={(e: any) => setEbitdaDraft((p) => ({ ...p, totalRevenueVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Tổng giá trị GDLK (VND)</div><Input type="number" value={ebitdaDraft.totalRelatedPartyTxVnd} onChange={(e: any) => setEbitdaDraft((p) => ({ ...p, totalRelatedPartyTxVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Lợi nhuận thuần HĐKD (VND)</div><Input type="number" value={ebitdaDraft.operatingProfitVnd} onChange={(e: any) => setEbitdaDraft((p) => ({ ...p, operatingProfitVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Chi phí lãi vay (VND)</div><Input type="number" value={ebitdaDraft.interestExpenseVnd} onChange={(e: any) => setEbitdaDraft((p) => ({ ...p, interestExpenseVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Lãi tiền gửi, cho vay (VND)</div><Input type="number" value={ebitdaDraft.depositInterestIncomeVnd} onChange={(e: any) => setEbitdaDraft((p) => ({ ...p, depositInterestIncomeVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Chi phí khấu hao (VND)</div><Input type="number" value={ebitdaDraft.depreciationVnd} onChange={(e: any) => setEbitdaDraft((p) => ({ ...p, depreciationVnd: Number(e.target.value) || 0 }))} /></div>
          </div>
          {isAdmin && (
            <div>
              <Button type="primary" icon={<CalculatorOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleRunEbitda()}>
                Tính trần 30% EBITDA và lưu kỳ
              </Button>
            </div>
          )}
          {ebitdaRuns.length > 0 && (
            <KTable
              rowKey="key"
              dataSource={ebitdaRuns}
              pagination={{ pageSize: 5 }}
              columns={[
                { title: 'Năm', dataIndex: 'fiscalYear', key: 'fy', width: 80 },
                { title: 'EBITDA', dataIndex: 'ebitdaVnd', key: 'ebitda', render: fmtVnd },
                { title: 'Lãi vay thuần', dataIndex: 'netInterestVnd', key: 'net', render: fmtVnd },
                { title: 'Trần 30% EBITDA', dataIndex: 'deductibleCap30PctVnd', key: 'cap', render: fmtVnd },
                { title: 'Khống chế chuyển kỳ sau', dataIndex: 'nonDeductibleCurrentYearVnd', key: 'non', render: fmtVnd },
                { title: 'Miễn lập HSGDLK', key: 'ex', render: (_: any, r: any) => <Tag color={r.exemptFromTpDocumentation ? 'success' : 'warning'}>{r.exemptFromTpDocumentation ? 'Miễn (<50 tỷ & <30 tỷ)' : 'Phải lập Hồ sơ giá'}</Tag> },
              ]}
            />
          )}
        </div>
      )}

      {sub === 'ic' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {icPairs.map((pair, idx) => (
            <div key={pair.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 130px 150px 150px', gap: 8 }}>
              <DepartmentSelect valueKey="name" value={pair.sellerEntity} placeholder="Đơn vị bán" onChange={(val) => setIcPairs((p) => p.map((r, i) => (i === idx ? { ...r, sellerEntity: String(val || '') } : r)))} />
              <DepartmentSelect valueKey="name" value={pair.buyerEntity} placeholder="Đơn vị mua" onChange={(val) => setIcPairs((p) => p.map((r, i) => (i === idx ? { ...r, buyerEntity: String(val || '') } : r)))} />
              <Input value={pair.reference} placeholder="Mã chứng từ" onChange={(e: any) => setIcPairs((p) => p.map((r, i) => (i === idx ? { ...r, reference: e.target.value } : r)))} />
              <Input type="number" value={pair.sellerBookedVnd} placeholder="Bên bán ghi" onChange={(e: any) => setIcPairs((p) => p.map((r, i) => (i === idx ? { ...r, sellerBookedVnd: Number(e.target.value) || 0 } : r)))} />
              <Input type="number" value={pair.buyerBookedVnd} placeholder="Bên mua ghi" onChange={(e: any) => setIcPairs((p) => p.map((r, i) => (i === idx ? { ...r, buyerBookedVnd: Number(e.target.value) || 0 } : r)))} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<PlusOutlined />} onClick={() => setIcPairs((p) => [...p, { id: crypto.randomUUID(), sellerEntity: '', buyerEntity: '', reference: '', sellerBookedVnd: 0, buyerBookedVnd: 0 }])}>Thêm cặp đối chiếu</Button>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={async () => {
              const res = await accountingDepthApi.reconcileIntercompanyPairs(icPairs);
              setIcResult(res.data);
            }}>Chạy đối chiếu 2 chiều</Button>
          </div>
          {icResult && (
            <Alert
              type={icResult.mismatchedCount > 0 ? 'warning' : 'success'}
              showIcon
              message={`Khớp: ${icResult.matchedCount} cặp | Lệch: ${icResult.mismatchedCount} cặp | Tổng giá trị đủ điều kiện loại trừ: ${fmtVnd(icResult.totalEliminableVnd)}`}
            />
          )}
        </div>
      )}

      {sub === 'nci' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Tỷ lệ sở hữu công ty mẹ (%)</div><Input type="number" value={nciDraft.parentOwnershipPct} onChange={(e: any) => setNciDraft((p) => ({ ...p, parentOwnershipPct: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Giá phí hợp nhất kinh doanh (VND)</div><Input type="number" value={nciDraft.considerationPaidVnd} onChange={(e: any) => setNciDraft((p) => ({ ...p, considerationPaidVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Tài sản thuần theo GTHL công ty con</div><Input type="number" value={nciDraft.subsidiaryFairValueNetAssetsVnd} onChange={(e: any) => setNciDraft((p) => ({ ...p, subsidiaryFairValueNetAssetsVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>LNST công ty con trong kỳ</div><Input type="number" value={nciDraft.subsidiaryProfitAfterTaxVnd} onChange={(e: any) => setNciDraft((p) => ({ ...p, subsidiaryProfitAfterTaxVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Lãi nội bộ chưa thực hiện trong tồn kho</div><Input type="number" value={nciDraft.unrealizedIntercompanyInventoryProfitVnd} onChange={(e: any) => setNciDraft((p) => ({ ...p, unrealizedIntercompanyInventoryProfitVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 12.5, marginBottom: 4 }}>Số năm phân bổ LTTM (tối đa 10)</div><Input type="number" min={1} max={10} value={nciDraft.goodwillAmortizationYears} onChange={(e: any) => setNciDraft((p) => ({ ...p, goodwillAmortizationYears: Number(e.target.value) || 10 }))} /></div>
          </div>
          <div>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={async () => {
              const res = await accountingDepthApi.computeConsolidationNciGoodwill(nciDraft);
              setNciResult(res.data);
            }}>Tính lợi thế thương mại và NCI (TT 202)</Button>
          </div>
          {nciResult && (
            <Alert
              type="info"
              showIcon
              message={`Lợi thế thương mại (Goodwill): ${fmtVnd(nciResult.goodwillVnd)} (Phân bổ/năm: ${fmtVnd(nciResult.annualGoodwillAmortizationVnd)})`}
              description={`NCI (${nciResult.nciPct}%): Vốn CSH ${fmtVnd(nciResult.nciEquityVnd)} | Lợi nhuận NCI ${fmtVnd(nciResult.nciProfitShareVnd)} | Lợi nhuận cổ đông công ty mẹ ${fmtVnd(nciResult.parentProfitShareVnd)}`}
            />
          )}
        </div>
      )}

      <Modal title="Thêm bên có quan hệ liên kết (NĐ 132/2020)" open={partyOpen} onCancel={() => setPartyOpen(false)} footer={null} width={560}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Tên bên liên kết</div><PartnerNameField type="partner" allowWalkIn value={partyDraft.name} onChange={(name, c) => setPartyDraft((p) => ({ ...p, name, partnerId: c ? String(c.id || c.key || '') : '', taxCode: c?.taxCode || p.taxCode }))} /></div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Mã số thuế</div><Input value={partyDraft.taxCode} onChange={(e: any) => setPartyDraft((p) => ({ ...p, taxCode: e.target.value }))} /></div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Tỷ lệ sở hữu (%)</div><Input type="number" value={partyDraft.ownershipPct} onChange={(e: any) => setPartyDraft((p) => ({ ...p, ownershipPct: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Tổng giá trị GDLK trong năm (VND)</div><Input type="number" value={partyDraft.transactionValueVnd} onChange={(e: any) => setPartyDraft((p) => ({ ...p, transactionValueVnd: Number(e.target.value) || 0 }))} /></div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setPartyOpen(false)}>Hủy</Button>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleAddParty()}>Lưu bên liên kết</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #127 Deferred Tax (VAS 17), #128 Prior-Period Errors (VAS 29), #129-#132 Dossiers, #133 Retention
// ============================================================================
export const DeferredTaxAndCompliancePanel: React.FC<{ initialTab?: 'deferred_tax' | 'prior_errors' | 'dossiers' | 'retention' }> = ({ initialTab = 'deferred_tax' }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [sub, setSub] = useState<'deferred_tax' | 'prior_errors' | 'dossiers' | 'retention'>(initialTab);
  const [deferredItems, setDeferredItems] = useState<any[]>([]);
  const [priorErrors, setPriorErrors] = useState<any[]>([]);
  const [dossiers, setDossiers] = useState<any[]>([]);
  const [retention, setRetention] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  const [dtOpen, setDtOpen] = useState(false);
  const [dtDraft, setDtDraft] = useState({ itemName: '', category: 'liability', carryingAmountVnd: 0, taxBaseVnd: 0, citRatePct: 20 });
  const [errOpen, setErrOpen] = useState(false);
  const [errDraft, setErrDraft] = useState({ errorYear: new Date().getFullYear() - 1, isMaterial: true, impactAmountVnd: 0, impactDirection: 'decrease_profit', counterAccount: '3334', description: '' });
  const [dosOpen, setDosOpen] = useState(false);
  const [dosDraft, setDosDraft] = useState({ dossierType: 'tax_inspection', title: '', decisionNo: '', additionalTaxVnd: 0, penaltyAndInterestVnd: 0 });
  const [activeDossier, setActiveDossier] = useState<any | null>(null);

  const load = useCallback(async () => {
    try {
      const [dtRes, peRes, dRes, retRes] = await Promise.all([
        accountingDepthApi.listDeferredTax(),
        accountingDepthApi.listPriorPeriodErrors(),
        accountingDepthApi.listComplianceDossiers(),
        accountingDepthApi.getArchiveRetention(),
      ]);
      setDeferredItems(dtRes.data?.data || []);
      setPriorErrors(peRes.data?.data || []);
      setDossiers(dRes.data?.data || []);
      setRetention(retRes.data || null);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreateDt = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createDeferredTax({ ...dtDraft, entryDate: todayIso() });
      message.success('Đã ghi nhận thuế TNDN hoãn lại (TK 243 / 347 / 8212).');
      setDtOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu thuế hoãn lại.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateErr = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createPriorPeriodError({ ...errDraft, entryDate: todayIso() });
      message.success('Đã ghi nhận điều chỉnh sai sót năm trước theo VAS 29.');
      setErrOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu điều chỉnh VAS 29.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDos = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createComplianceDossier({ ...dosDraft, openedDate: todayIso() });
      message.success('Đã tạo hồ sơ tuân thủ mới.');
      setDosOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể tạo hồ sơ.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateDossier = async (targetStatus: string, postTaxAssessment = false) => {
    if (!activeDossier) return;
    setSaving(true);
    try {
      await accountingDepthApi.transitionComplianceDossier(activeDossier.key, {
        checklist: activeDossier.checklist,
        targetStatus,
        postTaxAssessment,
      });
      message.success('Đã cập nhật trạng thái hồ sơ tuân thủ.');
      setActiveDossier(null);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Chưa đủ điều kiện chuyển trạng thái hồ sơ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Segmented
          value={sub}
          onChange={(v: any) => setSub(v)}
          options={[
            { value: 'deferred_tax', label: 'Thuế hoãn lại (243 / 347 / 8212)' },
            { value: 'prior_errors', label: 'Sai sót năm trước (VAS 29)' },
            { value: 'dossiers', label: 'Kiểm toán, Thanh tra, Tạm ngừng và Giải thể' },
            { value: 'retention', label: 'Lưu trữ 5 năm / 10 năm / Vĩnh viễn' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          {isAdmin && sub === 'deferred_tax' && <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setDtOpen(true)}>Tính thuế hoãn lại</Button>}
          {isAdmin && sub === 'prior_errors' && <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setErrOpen(true)}>Điều chỉnh VAS 29</Button>}
          {isAdmin && sub === 'dossiers' && <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setDosOpen(true)}>Mở hồ sơ tuân thủ</Button>}
        </div>
      </div>

      {sub === 'deferred_tax' && (
        <KTable
          rowKey="key"
          dataSource={deferredItems}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 140 },
            { title: 'Khoản mục chênh lệch tạm thời', dataIndex: 'itemName', key: 'name' },
            { title: 'Giá trị ghi sổ', dataIndex: 'carryingAmountVnd', key: 'car', render: fmtVnd },
            { title: 'Cơ sở tính thuế', dataIndex: 'taxBaseVnd', key: 'tb', render: fmtVnd },
            { title: 'TK 243 (DTA)', dataIndex: 'targetDta243Vnd', key: 'dta', render: fmtVnd },
            { title: 'TK 347 (DTL)', dataIndex: 'targetDtl347Vnd', key: 'dtl', render: fmtVnd },
          ]}
        />
      )}

      {sub === 'prior_errors' && (
        <KTable
          rowKey="key"
          dataSource={priorErrors}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 145 },
            { title: 'Năm sai sót', dataIndex: 'errorYear', key: 'yr', width: 110 },
            { title: 'Phương pháp', key: 'method', width: 180, render: (_: any, r: any) => <Tag color={r.requiresComparativeRestatement ? 'warning' : 'default'}>{r.requiresComparativeRestatement ? 'Hồi tố (TK 4211)' : 'Phi hồi tố kỳ này'}</Tag> },
            { title: 'Diễn giải', dataIndex: 'description', key: 'desc' },
            { title: 'Chứng từ Sổ Cái', dataIndex: 'glVoucherCode', key: 'gl', width: 150 },
          ]}
        />
      )}

      {sub === 'dossiers' && (
        <KTable
          rowKey="key"
          dataSource={dossiers}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã hồ sơ', dataIndex: 'code', key: 'code', width: 165 },
            { title: 'Loại hồ sơ', dataIndex: 'dossierType', key: 'type', width: 140 },
            { title: 'Tiêu đề', dataIndex: 'title', key: 'title' },
            { title: 'Số quyết định', dataIndex: 'decisionNo', key: 'dec', width: 140 },
            { title: 'Trạng thái', dataIndex: 'status', key: 'st', width: 140, render: (s: string) => <Tag color={s === 'Hoàn tất' || s === 'Đã giải thể' ? 'success' : 'processing'}>{s}</Tag> },
            {
              title: 'Thao tác',
              key: 'act',
              width: 150,
              render: (_: any, r: any) => (
                isAdmin ? <Button onClick={() => setActiveDossier(JSON.parse(JSON.stringify(r)))}>Kiểm tra hồ sơ</Button> : null
              ),
            },
          ]}
        />
      )}

      {sub === 'retention' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Alert
            type="info"
            showIcon
            message={`Phân loại lưu trữ theo Điều 41 Luật Kế toán 88/2015/QH13 và NĐ 174/2016 | Số bản sao lưu hiện có: ${retention?.backupCount ?? 0}`}
          />
          <ExportMenuButton
            fileName="Lich_luu_tru_tai_lieu_ke_toan"
            title="Danh mục thời hạn lưu trữ tài liệu kế toán (5 năm / 10 năm / Vĩnh viễn)"
            getMatrix={() => ({
              headers: ['Phạm vi dữ liệu', 'Số bản ghi', 'Nhóm thời hạn', 'Mốc hết hạn lưu trữ', 'Ghi chú pháp lý'],
              rows: (retention?.schedule || []).map((r: any) => [r.scope, r.recordCount, r.label, r.earliestLawfulPurgeDate || 'Vĩnh viễn', r.reason]),
            })}
          />
          <KTable
            rowKey="scope"
            dataSource={retention?.schedule || []}
            pagination={{ pageSize: 10 }}
            columns={[
              { title: 'Phạm vi dữ liệu', dataIndex: 'scope', key: 'scope', width: 220 },
              { title: 'Số bản ghi', dataIndex: 'recordCount', key: 'cnt', width: 105 },
              { title: 'Phân loại Điều 41', dataIndex: 'label', key: 'label' },
              { title: 'Mốc được tiêu hủy', dataIndex: 'earliestLawfulPurgeDate', key: 'purge', width: 145, render: (v: string | null) => v || 'Vĩnh viễn' },
              { title: 'Trạng thái bảo lưu', key: 'can', width: 160, render: (_: any, r: any) => <Tag color={r.canPurge ? 'warning' : 'success'}>{r.canPurge ? 'Quá hạn tối thiểu' : 'Bắt buộc bảo lưu'}</Tag> },
            ]}
          />
        </div>
      )}

      <Modal title="Tính và Ghi nhận Thuế TNDN hoãn lại (VAS 17 - TK 243 / 347 / 8212)" open={dtOpen} onCancel={() => setDtOpen(false)} footer={null} width={580}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div><div style={{ fontSize: 13, marginBottom: 4 }}>Tên khoản mục chênh lệch tạm thời</div><Input value={dtDraft.itemName} onChange={(e: any) => setDtDraft((p) => ({ ...p, itemName: e.target.value }))} placeholder="VD: Chi phí trích trước chưa có hóa đơn" /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Nhóm khoản mục</div>
              <Select value={dtDraft.category} onChange={(v: string) => setDtDraft((p) => ({ ...p, category: v }))} options={[{ value: 'asset', label: 'Tài sản' }, { value: 'liability', label: 'Nợ phải trả / Dự phòng' }]} />
            </div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Thuế suất TNDN (%)</div><Input type="number" value={dtDraft.citRatePct} onChange={(e: any) => setDtDraft((p) => ({ ...p, citRatePct: Number(e.target.value) || 20 }))} /></div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị ghi sổ kế toán (VND)</div><Input type="number" value={dtDraft.carryingAmountVnd} onChange={(e: any) => setDtDraft((p) => ({ ...p, carryingAmountVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Cơ sở tính thuế (VND)</div><Input type="number" value={dtDraft.taxBaseVnd} onChange={(e: any) => setDtDraft((p) => ({ ...p, taxBaseVnd: Number(e.target.value) || 0 }))} /></div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setDtOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreateDt()}>Lưu và ghi sổ</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Điều chỉnh sai sót năm trước theo VAS 29 (không sửa chứng từ đã khóa)" open={errOpen} onCancel={() => setErrOpen(false)} footer={null} width={580}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Năm phát sinh sai sót</div><Input type="number" value={errDraft.errorYear} onChange={(e: any) => setErrDraft((p) => ({ ...p, errorYear: Number(e.target.value) || 2025 }))} /></div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hướng điều chỉnh lợi nhuận</div>
              <Select value={errDraft.impactDirection} onChange={(v: string) => setErrDraft((p) => ({ ...p, impactDirection: v }))} options={[{ value: 'decrease_profit', label: 'Giảm lợi nhuận chưa phân phối' }, { value: 'increase_profit', label: 'Tăng lợi nhuận chưa phân phối' }]} />
            </div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị điều chỉnh (VND)</div><Input type="number" min={0} value={errDraft.impactAmountVnd} onChange={(e: any) => setErrDraft((p) => ({ ...p, impactAmountVnd: Number(e.target.value) || 0 }))} /></div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>TK đối ứng</div><CoaAccountSelect value={errDraft.counterAccount} onChange={(v) => setErrDraft((p) => ({ ...p, counterAccount: String(v || '3334') }))} /></div>
          </div>
          <Checkbox checked={errDraft.isMaterial} onChange={(e: any) => setErrDraft((p) => ({ ...p, isMaterial: Boolean(e.target.checked) }))}>
            Sai sót trọng yếu (điều chỉnh hồi tố số dư đầu năm TK 4211 và thuyết minh số liệu so sánh)
          </Checkbox>
          <div><div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải sai sót</div><Input value={errDraft.description} onChange={(e: any) => setErrDraft((p) => ({ ...p, description: e.target.value }))} /></div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setErrOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreateErr()}>Ghi bút toán VAS 29</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Mở hồ sơ Kiểm toán, Thanh tra thuế, Tạm ngừng hoặc Giải thể" open={dosOpen} onCancel={() => setDosOpen(false)} footer={null} width={580}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Loại hồ sơ</div>
              <Select
                value={dosDraft.dossierType}
                onChange={(v: string) => setDosDraft((p) => ({ ...p, dossierType: v }))}
                options={[
                  { value: 'audit', label: 'Hồ sơ Kiểm toán độc lập' },
                  { value: 'tax_inspection', label: 'Hồ sơ Thanh tra, kiểm tra thuế' },
                  { value: 'suspension', label: 'Hồ sơ Tạm ngừng kinh doanh' },
                  { value: 'dissolution', label: 'Hồ sơ Giải thể doanh nghiệp' },
                ]}
              />
            </div>
            <div><div style={{ fontSize: 13, marginBottom: 4 }}>Số quyết định / thông báo</div><Input value={dosDraft.decisionNo} onChange={(e: any) => setDosDraft((p) => ({ ...p, decisionNo: e.target.value }))} /></div>
          </div>
          <div><div style={{ fontSize: 13, marginBottom: 4 }}>Tên hồ sơ</div><Input value={dosDraft.title} onChange={(e: any) => setDosDraft((p) => ({ ...p, title: e.target.value }))} placeholder="VD: Hồ sơ thanh tra thuế năm 2024 - 2025" /></div>
          {dosDraft.dossierType === 'tax_inspection' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div><div style={{ fontSize: 13, marginBottom: 4 }}>Thuế truy thu (VND)</div><Input type="number" min={0} value={dosDraft.additionalTaxVnd} onChange={(e: any) => setDosDraft((p) => ({ ...p, additionalTaxVnd: Number(e.target.value) || 0 }))} /></div>
              <div><div style={{ fontSize: 13, marginBottom: 4 }}>Tiền phạt và chậm nộp (VND - loại trừ B4)</div><Input type="number" min={0} value={dosDraft.penaltyAndInterestVnd} onChange={(e: any) => setDosDraft((p) => ({ ...p, penaltyAndInterestVnd: Number(e.target.value) || 0 }))} /></div>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setDosOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreateDos()}>Tạo hồ sơ</Button>
          </div>
        </div>
      </Modal>

      <Modal title={`Kiểm tra điều kiện hoàn tất: ${activeDossier?.code || ''}`} open={Boolean(activeDossier)} onCancel={() => setActiveDossier(null)} footer={null} width={600}>
        {activeDossier && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
            {(activeDossier.checklist || []).map((item: any, idx: number) => (
              <Checkbox
                key={item.id || idx}
                checked={Boolean(item.done)}
                onChange={(e: any) =>
                  setActiveDossier((prev: any) => ({
                    ...prev,
                    checklist: prev.checklist.map((c: any, i: number) => (i === idx ? { ...c, done: Boolean(e.target.checked) } : c)),
                  }))
                }
              >
                {item.title}
              </Checkbox>
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
              <Button onClick={() => void handleUpdateDossier('Đang thực hiện', false)}>Lưu tiến độ</Button>
              {activeDossier.dossierType === 'tax_inspection' && (
                <Button onClick={() => void handleUpdateDossier('Đang thực hiện', true)}>Hạch toán truy thu và phạt</Button>
              )}
              <Button type="primary" icon={<CheckCircleOutlined />} loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleUpdateDossier(activeDossier.dossierType === 'dissolution' ? 'Đã giải thể' : 'Hoàn tất', false)}>
                Xác nhận hoàn tất
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
