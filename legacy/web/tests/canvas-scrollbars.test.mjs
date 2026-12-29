import assert from 'node:assert/strict';
import test from 'node:test';
import { scrollHandle } from '../src/custom-ui/canvasScrollbars.ts';

test('no scrollbar for empty, fitting or very small regions', () => {
  for (const [view, total] of [[0, 0], [200, 200], [300, 200], [32, 500]]) {
    assert.equal(scrollHandle(view, total, 0), null);
  }
});

test('both ends stay inside the viewport and dragging covers the full scroll range', () => {
  for (const [view, total] of [[500, 1000], [250, 100000], [900, 901]]) {
    const first = scrollHandle(view, total, -1);
    const last = scrollHandle(view, total, total);
    assert.equal(first.start, 4);
    assert.ok(first.length >= 24);
    assert.ok(Math.abs(last.start + last.length - (view - 4)) < 1e-7);
    assert.ok(Math.abs((last.start - first.start) / first.scale - (total - view)) < 1e-6);
    assert.ok(Math.abs(scrollHandle(view, total, (total - view) / 2).start - (last.start + first.start) / 2) < 1e-7);
  }
});
