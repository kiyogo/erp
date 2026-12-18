import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTablePaginationView } from '../src/custom-ui/tablePagination.ts';

test('Server-side pagination never double-slices page 2..N (fixes No Data on Cash Transactions & other paged lists)', () => {
  // Page 42 of 52 (total 1032, pageSize 20, API returned 20 rows for page 42)
  const page42 = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 20,
    filteredDataLength: 20,
    current: 42,
    pageSize: 20,
    explicitTotal: 1032,
  });
  assert.equal(page42.isServerPaginated, true);
  assert.equal(page42.total, 1032);
  assert.equal(page42.totalPages, 52);
  assert.equal(page42.effectiveCurrent, 42);
  assert.equal(page42.sliceStart, 0);
  assert.equal(page42.sliceEnd, 20);
  assert.equal(page42.startIdx, 820);
  assert.equal(page42.rangeStart, 821);
  assert.equal(page42.rangeEnd, 840);

  // Last page (page 52 of 52, API returned remaining 12 rows)
  const lastPage = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 12,
    filteredDataLength: 12,
    current: 52,
    pageSize: 20,
    explicitTotal: 1032,
  });
  assert.equal(lastPage.isServerPaginated, true);
  assert.equal(lastPage.sliceStart, 0);
  assert.equal(lastPage.sliceEnd, 12);
  assert.equal(lastPage.rangeStart, 1021);
  assert.equal(lastPage.rangeEnd, 1032);

  // Server-side page with local column filter still keeps all matching rows on current page
  const filteredServerPage = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 20,
    filteredDataLength: 7,
    current: 42,
    pageSize: 20,
    explicitTotal: 1032,
    hasActiveColumnFilters: true,
  });
  assert.equal(filteredServerPage.isServerPaginated, true);
  assert.equal(filteredServerPage.sliceStart, 0);
  assert.equal(filteredServerPage.sliceEnd, 7);
});

test('Client-side pagination slices full dataset accurately and clamps out-of-range page after filtering', () => {
  // Full 71 rows passed with explicit total=71 (e.g. Cash batch sync modal), page 2
  const clientPage2 = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 71,
    filteredDataLength: 71,
    current: 2,
    pageSize: 20,
    explicitTotal: 71,
  });
  assert.equal(clientPage2.isServerPaginated, false);
  assert.equal(clientPage2.sliceStart, 20);
  assert.equal(clientPage2.sliceEnd, 40);
  assert.equal(clientPage2.rangeStart, 21);
  assert.equal(clientPage2.rangeEnd, 40);

  // User was on page 5, then search shrinks dataset to 4 rows -> clamps to page 1 instead of showing No Data
  const shrunk = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 4,
    filteredDataLength: 4,
    current: 5,
    pageSize: 10,
  });
  assert.equal(shrunk.isServerPaginated, false);
  assert.equal(shrunk.total, 4);
  assert.equal(shrunk.effectiveCurrent, 1);
  assert.equal(shrunk.sliceStart, 0);
  assert.equal(shrunk.sliceEnd, 10);
  assert.equal(shrunk.rangeStart, 1);
  assert.equal(shrunk.rangeEnd, 4);

  // Empty dataset reports [0, 0] range cleanly
  const empty = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 0,
    filteredDataLength: 0,
    current: 1,
    pageSize: 20,
    explicitTotal: 0,
  });
  assert.equal(empty.total, 0);
  assert.equal(empty.rangeStart, 0);
  assert.equal(empty.rangeEnd, 0);
  assert.equal(empty.sliceStart, 0);
  assert.equal(empty.sliceEnd, 20);
});

test('Selecting "Tất cả" (100000) renders all rows on page 1 for both client and server paginated lists', () => {
  const fullServerAll = computeTablePaginationView({
    isPaginationEnabled: true,
    rawDataLength: 1829,
    filteredDataLength: 1829,
    current: 1,
    pageSize: 100000,
    explicitTotal: 1829,
  });
  assert.equal(fullServerAll.total, 1829);
  assert.equal(fullServerAll.totalPages, 1);
  assert.equal(fullServerAll.sliceStart, 0);
  assert.equal(fullServerAll.sliceEnd, 100000);
  assert.equal(fullServerAll.rangeStart, 1);
  assert.equal(fullServerAll.rangeEnd, 1829);
});
