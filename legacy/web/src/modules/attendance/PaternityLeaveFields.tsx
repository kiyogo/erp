import React from 'react';
import { Form, Input, Select } from '../../custom-ui';

const birthCases = [
  { value: 'standard', label: 'Sinh một con thông thường' },
  { value: 'special', label: 'Sinh một con phải phẫu thuật hoặc dưới 32 tuần' },
  { value: 'second', label: 'Sinh một con là con thứ hai từ 01/07/2026' },
  { value: 'multiple', label: 'Sinh từ hai con, không phẫu thuật' },
  { value: 'multipleSurgery', label: 'Sinh từ hai con, phải phẫu thuật' },
];

export function PaternityLeaveFields() {
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <Form.Item name="birthDate" label="Ngày sinh con" rules={[{ required: true }]}>
          <Input type="date" />
        </Form.Item>
        <Form.Item name="childrenCount" label="Số con sinh lần này" rules={[{ required: true }]}>
          <Input type="number" min={1} step={1} />
        </Form.Item>
      </div>
      <Form.Item name="birthCase" label="Trường hợp sinh" rules={[{ required: true }]}>
        <Select options={birthCases} placeholder="Chọn trường hợp sinh" />
      </Form.Item>
      <div style={{ fontSize: 14, marginBottom: 14 }}>
        Nếu vợ đã có một con đẻ còn sống và sinh thêm một con từ 01/07/2026, chọn sinh con thứ hai.
        Nhập số ngày làm việc của đợt này. Mỗi đợt phải bắt đầu trong 60 ngày kể từ ngày sinh.
      </div>
    </>
  );
}

export function PaternityLeaveDetails({ leave }: { leave: { birthDate?: string; birthCase?: string; childrenCount?: number } }) {
  if (!leave.birthDate) return null;
  return (
    <div>
      Ngày sinh con {leave.birthDate.split('-').reverse().join('/')}, số con {leave.childrenCount}, {birthCases.find(item => item.value === leave.birthCase)?.label}
    </div>
  );
}
