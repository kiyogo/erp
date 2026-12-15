import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyVicoIntent, needsPartsReview } from '../vicoReview.mjs';

test('short review requests', () => {
  for (const q of ['check', 'việc gì cần làm nữa?', 'kiem tra', 'rà soát']) {
    assert.equal(classifyVicoIntent(q).kind, 'broad_review');
    assert.equal(classifyVicoIntent(q).runProactiveReview, true);
  }
  assert.equal(classifyVicoIntent('chào Vico').runProactiveReview, false);
});
test('parts purchase review excludes linked and unrelated payments', () => {
  const payment = { transaction_type: 'Chi', status: 'Đã hoàn thành', category: 'Mua linh kiện máy tính' };
  assert.equal(needsPartsReview(payment), true);
  for (const v of [{source_document:'PN-1'}, {status:'Đã hủy'}, {category:'Phí sàn'}, {transaction_type:'Thu'}]) {
    assert.equal(needsPartsReview({...payment,...v}), false);
  }
});
