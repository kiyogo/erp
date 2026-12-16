import React, { useState } from 'react';
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import { Button, DatePicker, Form, Input, Select } from '../../custom-ui';
import { PAYMENT_METHOD_OPTIONS } from './tradeTerms';

/** Ô nhập hình thức thanh toán: dùng riêng ở hóa đơn, kèm trong khối điều khoản ở đơn và hợp đồng. */
export const PaymentMethodField: React.FC = () => (
  <Form.Item name="terms_paymentMethod" label="Hình thức thanh toán">
    <Select allowClear options={PAYMENT_METHOD_OPTIONS} placeholder="Chọn hình thức thanh toán" />
  </Form.Item>
);

const row = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 } as const;

/** Khối điều khoản thương mại của đơn hàng, hợp đồng mua hoặc bán. Thu gọn mặc định để gọn form chính. */
export const TradeTermsFields: React.FC<{ withInvoice?: boolean }> = ({ withInvoice }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {withInvoice && (
        <div style={row}>
          <Form.Item name="terms_invoiceNo" label="Số hóa đơn nhà cung cấp"><Input placeholder="Nhập số hóa đơn" /></Form.Item>
          <Form.Item name="terms_invoiceSymbol" label="Ký hiệu hóa đơn"><Input placeholder="Ví dụ: 1C26TAA" /></Form.Item>
        </div>
      )}
      <div style={row}>
        <PaymentMethodField />
        <Form.Item name="terms_paymentTermDays" label="Thời hạn thanh toán (ngày)"><Input type="number" min={0} max={720} placeholder="0" /></Form.Item>
      </div>
      <div>
        <Button
          htmlType="button"
          icon={expanded ? <UpOutlined /> : <DownOutlined />}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Thu gọn điều khoản hợp đồng' : 'Điều khoản hợp đồng và Giao hàng (tùy chọn)'}
        </Button>
      </div>
      {expanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={row}>
            <Form.Item name="terms_contractNo" label="Số hợp đồng"><Input placeholder="Nhập số hợp đồng" /></Form.Item>
            <Form.Item name="terms_signedDate" label="Ngày ký"><DatePicker placeholder="Chọn ngày ký" /></Form.Item>
          </div>
          <div style={row}>
            <Form.Item name="terms_effectiveDate" label="Ngày hiệu lực"><DatePicker placeholder="Chọn ngày hiệu lực" /></Form.Item>
            <Form.Item name="terms_expiryDate" label="Ngày hết hạn"><DatePicker placeholder="Chọn ngày hết hạn" /></Form.Item>
          </div>
          <div style={row}>
            <Form.Item name="terms_deliveryDate" label="Ngày giao hàng"><DatePicker placeholder="Chọn ngày giao hàng" /></Form.Item>
            <Form.Item name="terms_deliveryAddress" label="Địa điểm giao hàng"><Input placeholder="Nhập địa điểm giao hàng" /></Form.Item>
          </div>
          <div style={row}>
            <Form.Item name="terms_penaltyRate" label="Phạt vi phạm (%)"><Input type="number" min={0} max={8} step="0.01" placeholder="Tối đa 8" /></Form.Item>
            <Form.Item name="terms_lateInterestRate" label="Lãi chậm thanh toán (%/năm)"><Input type="number" min={0} max={100} step="0.01" /></Form.Item>
          </div>
          <Form.Item name="terms_warrantyMonths" label="Thời gian bảo hành (tháng)"><Input type="number" min={0} max={600} /></Form.Item>
          <Form.Item name="terms_note" label="Ghi chú điều khoản"><Input.TextArea rows={2} /></Form.Item>
        </div>
      )}
    </div>
  );
};
