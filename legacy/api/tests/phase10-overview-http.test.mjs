import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runWorkspaceReview } from '../vicoReview.mjs';

test('finance HTTP overview and Vico agree on outstanding posted invoices, net of returns', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-overview-'));
  t.after(() => rmSync(directory, {recursive:true,force:true}));
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const env = {
    PATH:process.env.PATH, USE_SQLITE:'true', DATABASE_URL:'', PORT:String(port), HOST:'127.0.0.1',
    KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH:path.join(directory,'test.sqlite'),
    KIYOVN_FILES_DIR:path.join(directory,'files'), SEED_ADMIN_EMAIL:'audit@example.test',
    SEED_ADMIN_PASSWORD:'Audit-Test-26!Secure', SEED_ADMIN_EMPLOYEE_CODE:'TEST-ADMIN',
    JWT_SECRET:'isolated-test-secret-not-for-deployment',
  };
  const offline = path.join(directory,'offline.cjs');
  writeFileSync(offline,`require('node:net').Socket.prototype.connect = function(){throw Error('Outbound connections disabled in overview fixture')};globalThis.fetch=async()=>{throw Error('Offline fixture')};`);
  const args=['--require',offline,'index.mjs'];
  const seed = spawnSync(process.execPath,[...args,'--seed-admin'],{cwd,env,encoding:'utf8',timeout:30000});
  assert.equal(seed.status,0,seed.stderr);
  const db = new DatabaseSync(env.KIYOVN_DB_PATH);
  const actor = db.prepare('SELECT id,role FROM users WHERE email=?').get(env.SEED_ADMIN_EMAIL);
  const insert = db.prepare(`INSERT INTO finance_documents(id,code,document_type,subtype,partner_name,amount,paid_amount,document_date,due_date,status,created_by,created_at,updated_at,adjusts_document_id)
    VALUES(?,?,?,?,'TEST',?,?,?,'2020-04-01',?,?,'2020-04-01','2020-04-01',?)`);
  const add = (id,type,kind,amount,paid=0,status='Hoàn thành',parent=null,date='2020-04-01') =>
    insert.run(String(id),'DOC-'+id,type,kind,amount,paid,date,status,actor.id,parent?String(parent):null);
  add(1,'sale','Báo giá',2000000);
  add(2,'invoice','Đầu ra',3000000,0,'Hóa đơn nháp');
  add(3,'invoice','Đầu ra',200000,50000);
  add(4,'invoice','Đầu vào',100000);
  add(5,'sale','Bán hàng',500000,100000);
  add(6,'sale','Hàng bán bị trả lại',30000,0,'Hoàn thành',5);
  add(7,'sale','Giảm giá hàng bán',50000,0,'Đã hủy',5);
  add(8,'purchase','Mua hàng',90000,10000,'Hoàn thành',null,'2020-03-31');
  const review=await runWorkspaceReview(db,{actor,groups:['debts']});
  db.close();
  const server=spawn(process.execPath,args,{cwd,env,stdio:['ignore','ignore','pipe']});
  let log='';
  server.stderr.on('data',chunk=>{log+=chunk;});
  try {
    const base='http://127.0.0.1:'+port+'/api/v1';
    for(let i=0;i<100;i++){
      try {if((await fetch(base+'/health')).ok) break;}catch{}
      if(server.exitCode!==null || i===99)throw Error(log || 'server unavailable');
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const login=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:env.SEED_ADMIN_EMAIL,password:env.SEED_ADMIN_PASSWORD})});
    assert.equal(login.status,200);
    const session=await login.json();
    const response=await fetch(base+'/finance/overview?dateFrom=2020-04-01&dateTo=2020-04-30',{headers:{Authorization:'Bearer '+(session.access_token||session.token)}});
    assert.equal(response.status,200);
    const {documents}=await response.json();
    assert.deepEqual(documents,{receivable:520000,overdueReceivable:520000,payable:180000,overduePayable:180000,sales:670000,purchases:100000});
    const byRule=Object.fromEntries(review.groups[0].findings.map(f=>[f.ruleId,f.amountVnd]));
    assert.equal(byRule.DEBT_AR_OVERDUE,documents.overdueReceivable);
    assert.equal(byRule.DEBT_AP_OVERDUE,documents.overduePayable);
  } finally {
    if(server.exitCode===null)await new Promise(resolve=>{server.once('exit',resolve);server.kill()});
  }
});
