import { useCallback, useEffect, useRef, useState } from 'react';
import { financeDocumentsApi, type FinanceDocument } from '../api/endpoints';
import { message } from '../custom-ui';

export function useTradeDocuments(documentType: 'sale' | 'purchase', withHistory: boolean) {
  const [data, setData] = useState<FinanceDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const loadData = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError('');
    try {
      const response = await financeDocumentsApi.getAll({ documentType, debtHistory: withHistory ? 1 : undefined });
      if (current !== request.current) return;
      if (!Array.isArray(response.data?.data)) throw new Error('Dữ liệu chứng từ không hợp lệ.');
      setData(response.data.data);
    } catch (err: any) {
      if (current !== request.current) return;
      const text = err?.response?.data?.message || (documentType === 'sale' ? 'Không tải được dữ liệu bán hàng.' : 'Không tải được dữ liệu mua hàng.');
      setData([]);
      setError(text);
      message.error(text);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [documentType, withHistory]);

  useEffect(() => {
    void loadData();
    return () => { request.current++; };
  }, [loadData]);
  return { data, loading, error, loadData };
}
