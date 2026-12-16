import React, { Suspense } from 'react';
import type { BankCashSyncModalProps } from '../modules/finance/CashTransactionsModule';

const LazyBankCashSyncModal = React.lazy(() =>
  import('../modules/finance/CashTransactionsModule').then((mod) => ({
    default: mod.BankCashSyncModal,
  })),
);

export const parseBankSyncPresetFromRoute = (
  route?: string | null,
): { transferType: 'all' | 'in' | 'out'; bankAccountId?: string } | null => {
  const raw = String(route || '').trim();
  if (!raw || !raw.includes('openBankSync=1')) return null;
  const qIdx = raw.indexOf('?');
  const sp = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');
  const tType = sp.get('transferType');
  return {
    transferType: tType === 'in' || tType === 'out' ? tType : 'all',
    bankAccountId: sp.get('bankAccountId') || undefined,
  };
};

export const InlineBankCashSyncModal: React.FC<BankCashSyncModalProps> = (props) => {
  if (!props.open) return null;
  return (
    <Suspense fallback={null}>
      <LazyBankCashSyncModal {...props} />
    </Suspense>
  );
};
