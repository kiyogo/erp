import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { overviewDocuments } from '../overviewDocuments.mjs';

test('overview separates live debt and period totals, respecting Vietnamese dates and invoice labels', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE finance_documents(id,document_type,subtype,amount,paid_amount,document_date,due_date,status,adjusts_document_id)');
    const insert = db.prepare("INSERT INTO finance_documents VALUES(?,?,?,?,? ,?,'2026-04-01',?,?)");
    const add = (id,type,kind,amount,paid=0,status='Hoàn thành',parent=null,date='2026-04-01') =>
      insert.run(id,type,kind,amount,paid,date,status,parent);
    add(1,'sale','Báo giá',2000000);
    add(2,'invoice','Đầu ra',3000000,0,'Hóa đơn nháp');
    add(3,'invoice','Đầu ra',200000,50000);
    add(4,'invoice','Đầu vào',100000);
    add(5,'sale','Bán hàng',500000,100000);
    add(6,'sale','Hàng bán bị trả lại',30000,0,'Hoàn thành',5);
    add(7,'sale','Giảm giá hàng bán',50000,0,'Đã hủy',5);
    add(8,'purchase','Mua hàng',90000,10000,'Hoàn thành',null,'2026-03-31');
    const before = await overviewDocuments(db,'2026-04-01','2026-04-30',new Date('2026-04-01T16:59:59Z'));
    const after = await overviewDocuments(db,'2026-04-01','2026-04-30',new Date('2026-04-01T17:00:00Z'));
    assert.equal(before.documentBalances.overdueReceivable,0);
    assert.deepEqual({...after.documentBalances},{receivable:520000,overdueReceivable:520000,payable:180000,overduePayable:180000});
    assert.deepEqual({...after.documentTotals},{sales:670000,purchases:100000});
  } finally { db.close(); }
});
