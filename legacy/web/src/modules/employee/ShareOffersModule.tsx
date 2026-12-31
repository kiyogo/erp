import React, { useEffect, useState } from 'react';
import { shareOffersApi, type ShareOffer } from '../../api/endpoints';
import { KTable } from '../../components/KTable';
import { Button, Form, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { EmployeeSelect } from '../hr/EmployeeSelect';

const statusText = { pending: 'Chờ trả lời', accepted: 'Đã nhận', declined: 'Đã từ chối' };
const amount = (offer: ShareOffer) => offer.value.toLocaleString('vi-VN', { maximumSignificantDigits: 17 })
  + (offer.unit === 'shares' ? ' cổ phần' : '%');
const date = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

export function ShareOffersModule({ admin = false }: { admin?: boolean }) {
  const [rows, setRows] = useState<ShareOffer[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<ShareOffer['unit']>('shares');
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      setRows((await shareOffersApi.list()).data.data);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không tải được đề nghị cổ phần.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const send = async (values: any) => {
    if (saving) return;
    setSaving(true);
    try {
      await shareOffersApi.create({ employeeId: values.employeeId, terms: values.terms, unit, value: Number(values.value) });
      setOpen(false);
      message.success('Đã gửi đề nghị cho nhân viên.');
      await load();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không gửi được đề nghị.');
    } finally {
      setSaving(false);
    }
  };

  const reply = (offer: ShareOffer, status: 'accepted' | 'declined') => {
    const action = status === 'accepted' ? 'Nhận' : 'Từ chối';
    Modal.confirm({
      title: action + ' ' + amount(offer) + '?',
      content: 'Bạn chỉ trả lời một lần. Phản hồi chưa xác lập quyền sở hữu cổ phần.',
      okText: action,
      cancelText: 'Quay lại',
      onOk: async () => {
        setSaving(true);
        try {
          await shareOffersApi.reply(offer.key, status);
          message.success('Đã lưu phản hồi.');
        } catch (error: any) {
          message.error(error?.response?.data?.message || 'Không lưu được phản hồi.');
        } finally {
          await load();
          setSaving(false);
        }
      },
    });
  };

  return (
    <div style={{ display: 'grid', gap: 14, padding: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
        <span style={{ flex: 1, fontSize: 18 }}>Đề nghị cổ phần</span>
        <Button loading={loading} onClick={() => void load()}>Làm mới</Button>
        {admin && <Button type="primary" onClick={() => { form.resetFields(); setUnit('shares'); setOpen(true); }}>Chia cổ phần</Button>}
      </div>
      <div>Phản hồi chỉ ghi nhận ý kiến. Sổ cổ đông được cập nhật riêng khi đủ hồ sơ.</div>
      <KTable rowKey="key" dataSource={rows} pagination={{ pageSize: 10 }} scroll={{ x: 760 }}
        locale={{ emptyText: loading ? 'Đang tải...' : 'Chưa có đề nghị cổ phần.' }}
        columns={[
          ...(admin ? [{ title: 'Nhân viên', key: 'employee', width: 190, render: (_: unknown, row: ShareOffer) => row.employeeName + ' - ' + row.employeeCode }] : []),
          { title: 'Ngày gửi', key: 'createdAt', width: 155, render: (_: unknown, row: ShareOffer) => date(row.createdAt) },
          { title: 'Đề nghị', key: 'amount', width: 140, render: (_: unknown, row: ShareOffer) => amount(row) },
          { title: 'Điều kiện', key: 'terms', render: (_: unknown, row: ShareOffer) =>
            <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.terms}</div> },
          { title: 'Phản hồi', key: 'status', width: 190, render: (_: unknown, row: ShareOffer) =>
            !admin && row.status === 'pending' ? <div style={{ display: 'flex', gap: 4 }}>
              <Button type="primary" disabled={saving} onClick={() => reply(row, 'accepted')}>Nhận</Button>
              <Button disabled={saving} onClick={() => reply(row, 'declined')}>Từ chối</Button>
            </div> : <div><Tag>{statusText[row.status]}</Tag>{row.repliedAt && <div>{date(row.repliedAt)}</div>}</div> },
        ]} />
      {admin && <Modal title="Chia cổ phần" open={open} onCancel={() => setOpen(false)} footer={null} width={560}>
        <Form form={form} layout="vertical" onFinish={send} style={{ marginTop: 14 }}>
          <Form.Item name="employeeId" label="Nhân viên" rules={[{ required: true }]}>
            <EmployeeSelect valueKey="id" placeholder="Chọn nhân viên" />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Form.Item label="Đơn vị">
              <Select value={unit} options={[{ value: 'shares', label: 'Số cổ phần' }, { value: 'percent', label: 'Tỷ lệ (%)' }]}
                onChange={(next) => { setUnit(next); form.setFieldsValue({ value: '' }); }} />
            </Form.Item>
            <Form.Item name="value" label={unit === 'shares' ? 'Số cổ phần' : 'Tỷ lệ (%)'} rules={[{ required: true }]}>
              <Input type="number" min={unit === 'shares' ? 1 : 0} max={unit === 'percent' ? 100 : undefined} step={unit === 'shares' ? 1 : 'any'} />
            </Form.Item>
          </div>
          <Form.Item name="terms" label="Điều kiện phân bổ" rules={[{ required: true, whitespace: true }]}>
            <Input.TextArea rows={3} maxLength={2000} placeholder="Loại cổ phần, cơ sở tính, thời điểm và điều kiện nhận" />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4, marginTop: 14 }}>
            <Button disabled={saving} onClick={() => setOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving}>Gửi đề nghị</Button>
          </div>
        </Form>
      </Modal>}
    </div>
  );
}
