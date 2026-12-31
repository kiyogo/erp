import React from 'react';
import { Input } from '../../custom-ui';
import { proposalAmount } from '../../../../shared/proposalAmount.mjs';

export function ProposalAmountInput({ value = '', onChange, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  const amount = proposalAmount(value);
  return <div style={{ display: 'grid', gap: 3 }}>
    <Input {...props} type="text" inputMode="numeric" value={value} onChange={onChange} />
    {value !== '' && <span aria-live="polite" style={{ color: amount == null ? 'var(--color-error, #dc2626)' : 'var(--text-secondary, #475569)' }}>
      {amount == null ? 'Nhập số đồng nguyên, ví dụ 521.000' : amount.toLocaleString('vi-VN') + ' đ'}
    </span>}
  </div>;
}
