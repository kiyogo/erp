import React, { useEffect, useState } from 'react';
import { Pagination } from '../custom-ui';

export function useDialogPagination<T>(
  items: T[] | undefined | null,
  resetKey?: string | number | boolean | null,
  defaultPageSize = 10,
) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pageItems = list.slice(startIndex, startIndex + pageSize);

  return {
    page: safePage,
    pageSize,
    total,
    startIndex,
    pageItems,
    onChange: (nextPage: number, nextSize: number) => {
      setPage(nextPage);
      setPageSize(nextSize);
    },
  };
}

export const DialogPaginationBar: React.FC<{
  current: number;
  pageSize: number;
  total: number;
  unitLabel?: string;
  onChange: (page: number, pageSize: number) => void;
}> = ({ current, pageSize, total, unitLabel = 'dòng', onChange }) => {
  if (total <= 0) return null;
  const start = (current - 1) * pageSize + 1;
  const end = Math.min(total, current * pageSize);
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 10,
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
        Hiển thị {start}-{end} / {total} {unitLabel}
      </span>
      <Pagination
        current={current}
        pageSize={pageSize}
        total={total}
        showSizeChanger
        onChange={onChange}
      />
    </div>
  );
};
