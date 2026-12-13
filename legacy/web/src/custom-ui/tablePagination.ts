export interface TablePaginationViewInput {
  isPaginationEnabled: boolean;
  rawDataLength: number;
  filteredDataLength: number;
  current: number;
  pageSize: number;
  explicitTotal?: number;
  hasActiveColumnFilters?: boolean;
}

export interface TablePaginationViewResult {
  total: number;
  totalPages: number;
  effectiveCurrent: number;
  pageSize: number;
  isServerPaginated: boolean;
  sliceStart: number;
  sliceEnd: number;
  startIdx: number;
  rangeStart: number;
  rangeEnd: number;
}

/**
 * Resolves table pagination consistently for both server-side and client-side tables.
 *
 * Server-side paginated tables supply only the current page's rows (`rawDataLength <= pageSize`)
 * alongside a larger `explicitTotal` (`explicitTotal > rawDataLength`). Those rows must never
 * be sliced a second time at `(current - 1) * pageSize`, otherwise every page > 1 renders empty.
 *
 * Client-side paginated tables hold the full dataset (`rawDataLength >= explicitTotal` or no
 * explicit total) and slice at `(effectiveCurrent - 1) * pageSize`, clamping `effectiveCurrent`
 * so shrinking filters never leave the user stranded on an out-of-range empty page.
 */
export function computeTablePaginationView({
  isPaginationEnabled,
  rawDataLength,
  filteredDataLength,
  current,
  pageSize,
  explicitTotal,
  hasActiveColumnFilters = false,
}: TablePaginationViewInput): TablePaginationViewResult {
  const safeRawLen = Math.max(0, Number(rawDataLength) || 0);
  const safeFilteredLen = Math.max(0, Number(filteredDataLength) || 0);
  const safePageSize = Math.max(1, Math.floor(Number(pageSize) || 10));
  const safeCurrent = Math.max(1, Math.floor(Number(current) || 1));

  if (!isPaginationEnabled) {
    return {
      total: safeFilteredLen,
      totalPages: 1,
      effectiveCurrent: 1,
      pageSize: safePageSize,
      isServerPaginated: false,
      sliceStart: 0,
      sliceEnd: safeFilteredLen,
      startIdx: 0,
      rangeStart: safeFilteredLen > 0 ? 1 : 0,
      rangeEnd: safeFilteredLen,
    };
  }

  const hasExplicitTotal = typeof explicitTotal === 'number' && Number.isFinite(explicitTotal) && explicitTotal >= 0;
  const isServerPaginated = hasExplicitTotal && explicitTotal > safeRawLen && safeRawLen <= safePageSize;

  const total = isServerPaginated
    ? Math.max(0, Math.floor(explicitTotal))
    : hasActiveColumnFilters
      ? safeFilteredLen
      : hasExplicitTotal && explicitTotal <= safeFilteredLen
        ? Math.floor(explicitTotal)
        : safeFilteredLen;

  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const effectiveCurrent = Math.min(safeCurrent, totalPages);
  const startIdx = (effectiveCurrent - 1) * safePageSize;
  const sliceStart = isServerPaginated ? 0 : startIdx;
  const sliceEnd = isServerPaginated ? safeFilteredLen : startIdx + safePageSize;
  const rangeStart = total > 0 ? startIdx + 1 : 0;
  const rangeEnd = total > 0 ? Math.min(startIdx + safePageSize, total) : 0;

  return {
    total,
    totalPages,
    effectiveCurrent,
    pageSize: safePageSize,
    isServerPaginated,
    sliceStart,
    sliceEnd,
    startIdx,
    rangeStart,
    rangeEnd,
  };
}
