import { formatStandardCode } from '../../utils/systemCode';
import { todayVietnamIso } from '../../utils/vnDate';
import React, { useEffect, useState } from 'react';
import { Form, Input, Select, Button, Modal, message } from '../../custom-ui';
import { EmployeePayload, EnterpriseEmployee, employeesApi } from '../../api/endpoints';
import {
  dataService,

  isTempClientKey,
  resolveCanonicalEntityId,
} from '../../services/dataService';
import { DepartmentSelect, PositionSelect } from '../finance/FinanceMasterSelects';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (employee: EnterpriseEmployee) => void;
  existingEmployees?: EnterpriseEmployee[];
  orgUnitOptions: Array<{ label: string; value: string }>;
  positionOptions: Array<{ label: string; value: string }>;
  workStatusOptions: Array<{ label: string; value: string }>;
  onOrgUnitCreated?: (unitName: string) => void;
  onPositionCreated?: (positionName: string) => void;
};

export const EmployeeQuickFormFields: React.FC<Pick<Props, 'orgUnitOptions' | 'positionOptions' | 'workStatusOptions' | 'onOrgUnitCreated' | 'onPositionCreated'>> = ({ workStatusOptions, onOrgUnitCreated, onPositionCreated }) => (
  <>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
      <Form.Item name="code" label="Mã nhân viên" rules={[{ required: true }]}><Input placeholder="Nhập mã nhân viên..." /></Form.Item>
      <Form.Item name="name" label="Họ và tên" rules={[{ required: true }]}><Input placeholder="Nhập họ và tên nhân viên..." /></Form.Item>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
      <Form.Item name="email" label="Email công việc" rules={[{ required: true, type: 'email' }]}><Input placeholder="Nhập email công việc..." /></Form.Item>
      <Form.Item name="phone" label="Số điện thoại"><Input placeholder="Nhập số điện thoại..." /></Form.Item>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
      <Form.Item name="department" label="Đơn vị">
        <DepartmentSelect
          multiple
          placeholder="Chọn đơn vị..."
          onCreated={(unit) => {
            const name = String(unit.name || unit.unitName || '').trim();
            if (name) onOrgUnitCreated?.(name);
          }}
        />
      </Form.Item>
      <Form.Item name="position" label="Chức danh">
        <PositionSelect
          multiple
          placeholder="Chọn chức danh..."
          onCreated={(pos) => {
            const name = String(pos.name || '').trim();
            if (name) onPositionCreated?.(name);
          }}
        />
      </Form.Item>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
      <Form.Item name="salaryBase" label="Lương cơ bản"><Input type="number" step={500000} placeholder="Nhập số tiền VNĐ..." /></Form.Item>
      <Form.Item name="status" label="Trạng thái"><Select options={workStatusOptions} placeholder="Chọn trạng thái..." /></Form.Item>
      <Form.Item name="joinDate" label="Ngày vào làm"><Input type="date" /></Form.Item>
    </div>
  </>
);

export const EmployeeQuickCreateDialog: React.FC<Props> = ({ open, onClose, onCreated, existingEmployees = [], orgUnitOptions, positionOptions, workStatusOptions, onOrgUnitCreated, onPositionCreated }) => {
  const [form] = Form.useForm();
  const initialized = React.useRef(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) { initialized.current = false; return; }
    if (initialized.current) return;
    initialized.current = true;
    form.resetFields();
    form.setFieldsValue({
      code: formatStandardCode('NV'),
      department: [],
      position: [],
      // Do not default probation/candidate status to 'Chính thức'; require explicit contract status.
      status: undefined,
      // Use Vietnam local date (Asia/Ho_Chi_Minh), not UTC date.
      joinDate: todayVietnamIso(),
    });
  }, [open, form, workStatusOptions]);

  const save = async (values: EmployeePayload) => {
    const normEmail = String(values.email || '').trim().toLowerCase();
    const normCode = String(values.code || '').trim().toLowerCase();
    const duplicate = existingEmployees.find((emp) => {
      const empEmail = String(emp.email || '').trim().toLowerCase();
      const empCode = String(emp.employeeCode || emp.code || '').trim().toLowerCase();
      return (normEmail && empEmail === normEmail) || (normCode && empCode === normCode);
    });
    if (duplicate) {
      message.error(`Nhân viên đã tồn tại với cùng email hoặc mã nhân viên (${duplicate.employeeCode || duplicate.code || duplicate.email}).`);
      return;
    }
    setSaving(true);
    try {
      const response = await employeesApi.create({
        ...values,
        department: Array.isArray(values.department) ? values.department.filter(Boolean).join(', ') : values.department,
        position: Array.isArray(values.position) ? values.position.filter(Boolean).join(', ') : values.position,
        salaryBase: Number(values.salaryBase) || 0,
      });
      const created = response.data?.employee;
      const canonicalId = resolveCanonicalEntityId(created);
      if (!created || !canonicalId || isTempClientKey(canonicalId)) {
        throw new Error('Máy chủ không trả về mã định danh hợp lệ cho nhân viên mới.');
      }
      const normalized: EnterpriseEmployee = {
        ...created,
        id: canonicalId,
        key: canonicalId,
      };
      dataService.cacheEmployee(normalized);
      const delivery = response.data?.delivery;
      if (delivery?.status === 'sent') message.success('Đã tạo nhân viên và gửi email kích hoạt.');
      else message.warning(delivery?.message || 'Đã thêm nhân viên. Kiểm tra trạng thái gửi email kích hoạt.');
      onClose();
      onCreated(normalized);
    } catch (error: any) {
      message.error(error?.response?.data?.message || error?.message || 'Không thể thêm nhân viên.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Thêm mới nhân sự"
      open={open}
      onCancel={() => !saving && onClose()}
      confirmLoading={saving}
      maskClosable={!saving}
      footer={null}
      width="min(760px, calc(100vw - 32px))"
    >
      <div onSubmit={(e) => e.stopPropagation()}>
        <Form form={form} layout="vertical" onFinish={save}>
          <EmployeeQuickFormFields
            orgUnitOptions={orgUnitOptions}
            positionOptions={positionOptions}
            workStatusOptions={workStatusOptions}
            onOrgUnitCreated={onOrgUnitCreated}
            onPositionCreated={onPositionCreated}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, marginTop: 14 }}>
            <Button htmlType="button" disabled={saving} onClick={(e: React.MouseEvent) => { e.stopPropagation(); onClose(); }}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} disabled={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>Thêm nhân viên</Button>
          </div>
        </Form>
      </div>
    </Modal>
  );
};
