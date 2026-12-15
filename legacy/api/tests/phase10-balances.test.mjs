import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { runWorkspaceReview } from '../vicoReview.mjs';

async function review(type, paid, credit, subtype = 'Hàng hóa', cancelled = false, seed = null) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE finance_documents(id,code,document_type,subtype,partner_name,description,amount,paid_amount,document_date,due_date,status,tax_code,adjusts_document_id);
      CREATE TABLE collection_records(id,record_key,owner_id,payload_json,created_at,updated_at,scope);
      CREATE TABLE tax_hub_einvoices(id,invoice_number,reference_code,issued_date,total_amount,status);
      CREATE TABLE finance_input_einvoices(id,invoice_series,invoice_number,seller_name,seller_tax_code,invoice_date,total_amount,status);`);
    const add = db.prepare("INSERT INTO finance_documents VALUES(?,?,?,?,'ABC','',?,?,'2026-01-01','2026-01-10',?,'',?)");
    add.run('1','DOC',type,subtype,10000000,paid,'Hoàn thành',null);
    if (credit) add.run('2','CREDIT',type,'Trả hàng',credit,0,cancelled?'Đã hủy':'Hoàn thành','1');
    if (seed) seed(db);
    const result = await runWorkspaceReview(db,{actor:{role:'ADMIN',id:'test'},groups:[type==='sale'?'sales':'purchasing','debts'],now:new Date('2026-02-01T05:00:00Z')});
    assert.equal(result.groups.length,2);
    for (const group of result.groups) assert.ok(!['error','partial','forbidden'].includes(group.status), JSON.stringify(group));
    if (seed) return result.groups.flatMap(g=>g.findings);
    return result.groups.flatMap(g=>g.findings).filter(f=>/OVERDUE|OVERCOLLECTED/.test(f.ruleId)).map(f=>f.amountVnd);
  } finally { db.close(); }
}
for (const type of ['sale','purchase']) {
  test(type+' partial return reconciles to both reports',async()=>assert.deepEqual(await review(type,4000000,1000000),[5000000,5000000]));
  test(type+' full settlement after discount',async()=>assert.deepEqual(await review(type,9000000,1000000),[]));
  test(type+' cancelled credit is ignored',async()=>assert.deepEqual(await review(type,4000000,1000000,'Hàng hóa',true),[6000000,6000000]));
}
test('quotes are not receivables',async()=>assert.deepEqual(await review('sale',0,0,'Báo giá'),[]));

async function invoices(type, seed) {
  return review(type,10000000,0,'Hàng hóa',false,seed);
}
test('issued invoice without matching sale is a question, never a required cash voucher',async()=>{
  const rows=await invoices('sale', db=>{
    const add=db.prepare("INSERT INTO tax_hub_einvoices VALUES(?,?,?,'2026-01-01',4000,?)");
    add.run('x','0009','SHOP-999','issued');
    add.run('y','0010','DOC','issued');
    add.run('z','0011','SHOP-100','draft');
  });
  const flags=rows.filter(f=>f.ruleId==='SALE_INVOICE_LINK_REVIEW');
  assert.deepEqual(flags.map(f=>f.refCode),['0009']);
  assert.equal(flags[0].severity,'suspect');
});
test('explicit sales link through internal electronic invoice resolves the reference',async()=>{
  const rows=await invoices('sale',db=>{
    db.exec("INSERT INTO tax_hub_einvoices VALUES('1','0009','SHOP-999','2026-01-01',4000,'issued')");
    db.prepare("INSERT INTO collection_records VALUES('f','ff','',?,'','','finance_einvoices')").run(JSON.stringify({sourceDocumentId:'1',referenceCode:'SHOP-999',status:'Đã phát hành'}));
  });
  assert.equal(rows.some(f=>f.ruleId==='SALE_INVOICE_LINK_REVIEW'),false);
});
for (const [tax,number,expected] of [['0123','001',false],['0123','002',true],['0999','001',true]]) {
  test('verify seller and invoice identity '+tax+'/'+number,async()=>{
    const rows=await invoices('purchase',db=>{
      db.exec("UPDATE finance_documents SET tax_code='0123'");
      db.prepare("INSERT INTO collection_records VALUES('t','1','',?,'','','finance_document_terms')").run(JSON.stringify({terms:{invoiceNo:'001',invoiceSymbol:'A26'}}));
      db.prepare("INSERT INTO finance_input_einvoices VALUES('i','A26',?,'ABC',?,'2026-01-01',10000000,'verified')").run(number,tax);
    });
    assert.equal(rows.some(f=>f.ruleId==='PUR_INVOICE_LINK_REVIEW'),expected);
  });
}
