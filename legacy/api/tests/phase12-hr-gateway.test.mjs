import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { after, test } from 'node:test';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-recruitment-test-'));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env, DATABASE_URL:'', USE_SQLITE: 'true', PORT: String(port), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'), KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'recruitment@example.test', SEED_ADMIN_PASSWORD: 'Recruitment-Test-26!Safe',
  SEED_ADMIN_EMPLOYEE_CODE: 'TEST-RECRUITMENT', JWT_SECRET: 'isolated-recruitment-test-secret-not-for-deployment',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', chunk => { logs += chunk; }); server.stderr.on('data', chunk => { logs += chunk; });
after(async () => {
  if (server.exitCode === null) { const exit = new Promise(resolve => server.once('exit', resolve)); server.kill(); await exit; }
  console.log(`Recruitment API evidence: ${directory}`);
});
const base = `http://127.0.0.1:${port}/api/v1`;
for (let attempt = 0; attempt < 100; attempt++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || attempt === 99) throw new Error(logs);
  await new Promise(resolve => setTimeout(resolve, 100));
}
const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }) });
assert.equal(login.status, 200);
const session = await login.json();
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token || session.token}` };
async function request(route, method = 'GET', payload, expected = 200) {
  const response = await fetch(`${base}${route}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}

import {createServer as http} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {gateway,signature} from '../hrGateway.mjs';
const secret=()=>randomBytes(32).toString('hex');
const start=async srv=>{await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));return 'http://127.0.0.1:'+srv.address().port;};
let sent=0;
const partner=http(async(req,res)=>{
  const chunks=[];for await (const c of req)chunks.push(c);
  assert.equal(signature(partners.mock.secret,req.url,req.headers['x-hr-time'],Buffer.concat(chunks)),req.headers['x-hr-signature']);
  assert.equal(req.headers.authorization,undefined);
  sent++;res.writeHead(202);res.end();
});
const partners={jobs:{type:'cv',secret:secret(),jobs:{developer:'job-test'}},mock:{type:'insurance',enabled:true,secret:secret(),endpoint:await start(partner)+'/filings'}};
const config={company:'test',erp:base,partners,file:path.join(directory,'bridge.sqlite'),allowTest:true};
let app=gateway(config),origin=await start(app);
const stop=srv=>new Promise(resolve=>srv.close(resolve));
after(async()=>{await stop(app);await stop(partner);});
async function send(route,payload,expected=200,auth=false,offset=0){
  const url='/api/v1/hr-bridge/'+route;
  const time=String(Math.floor(Date.now()/1000)+offset);
  const body=JSON.stringify({company:'test',...payload});
  const key=partners[route.split('/')[1]].secret;
  const r=await fetch(origin+url,{method:'POST',body,headers:auth?headers:{'content-type':'application/json','x-hr-time':time,
    'x-hr-signature':signature(key,url,time,body)}});
  const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result;
}
test('CV webhook: consent, scope, signature, duplicates and persistent source',async()=>{
  await request('/collections/hr_job_openings','POST',{record:{key:'job-test',jobCode:'TD-TEST',title:'QA',department:'Test',level:'Junior',headcountNeeded:1,deadline:new Date(Date.now()+864000000).toISOString().slice(0,10),status:'Đang tuyển dụng'}},201);
  const cv={job:'developer',name:'CV Test',email:'applicant@example.test',phone:'0900000000',event:'cv1',dataConsent:true,cv:{name:'test.pdf',contentBase64:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}};
  const apply=(data,status)=>send('apply/jobs',data,status);
  await apply({...cv,dataConsent:false},422);
  await apply({...cv,job:'other'},422);
  await apply({...cv,company:'other'},422);
  await send('apply/jobs',cv,401,false,-3600);
  await send('apply/jobs',cv,401,true);
  assert.equal((await apply(cv)).state,'imported');
  await stop(app);app=gateway(config);origin=await start(app);
  assert.equal((await apply(cv)).duplicate,true);
  await apply({...cv,name:'Mismatch'},409);
  const people=(await request('/collections/hr_recruitment_candidates')).data;
  assert.equal(people.length,1);assert.ok(people[0].cvFileId);
  const status=origin+'/api/v1/hr-bridge/status';
  assert.equal((await fetch(status)).status,403);
  const info=await (await fetch(status,{headers})).json();
  assert.equal(info.events[0].ref,people[0].key);
  assert.equal(JSON.stringify(info).includes(partners.jobs.secret),false);
});
test('D02: admin, file hash, one outbound, receipt correlation, monotonic status',async()=>{
  const staff=(await request('/users','POST',{email:'insured@example.test',name:'Insured Staff',password:'Insured-26!Secure',employeeCode:'TEST-INS',role:'USER'},201)).user;
  await request('/collections/insurance_adjustments','POST',{record:{key:'D02-TEST',d02Code:'D02-TEST',adjustType:'Báo tăng mới',employeeId:staff.id,newSalary:10000000,workRegion:'I',effectiveMonth:'2026-09',filingDate:'2026-09-10'}},201);
  const raw=Buffer.from('sandbox sample only');
  const doc={event:'test-1',code:'D02-TEST',ref:'D02-TEST',scope:'D02',confirm:true,signedBase64:raw.toString('base64'),sha256:createHash('sha256').update(raw).digest('hex')};
  const submit=(data,status)=>send('submit/mock',data,status,true);
  await send('submit/mock',doc,403);
  await submit({...doc,confirm:false},422);
  await submit({...doc,sha256:'invalid'},422);
  assert.equal((await submit(doc)).state,'pending');
  assert.equal((await submit(doc)).duplicate,true);
  await submit({...doc,event:'another'},409);
  assert.equal(sent,1);
  const receipt={event:'callback-1',submission:doc.event,code:doc.code,receipt:'R-1',state:'received'};
  const notify=(data,status)=>send('receipt/mock',data,status);
  await notify({...receipt,code:'other'},409);
  await notify(receipt);
  await notify({...receipt,event:'callback-2',state:'approved',receipt:'R-2'},409);
  await notify({...receipt,event:'callback-2',state:'approved'});
  await notify({...receipt,event:'callback-3'},409);
  assert.equal((await submit(doc)).state,'approved');
});
test('HSB: isolate receipt numbers across filings, no automatic benefit disbursement',async()=>{
  const staff=(await request('/users','POST',{email:'benefit@example.test',name:'Benefit Staff',password:'Benefit-26!Secure',employeeCode:'TEST-HSB',role:'USER'},201)).user;
  const account=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'benefit@example.test',password:'Benefit-26!Secure'})});
  assert.equal(account.status,200);
  const staffSession=await account.json();
  const staffToken=staffSession.token||staffSession.access_token;
  assert.ok(staffToken);
  const status=await fetch(origin+'/api/v1/hr-bridge/status',{headers:{authorization:'Bearer '+staffToken}});
  assert.equal(status.status,403);
  const key='HSB-TEST';
  await request('/collections/insurance_regimes','POST',{record:{key,claimCode:key,regimeType:'Ốm đau ngắn ngày',employeeId:staff.id,leaveDays:2,startDate:'2026-03-02',calculatedAmount:1000000,bankAccount:'0123456789 - Ngân hàng thử'}},201);
  const raw=Buffer.from('HSB sample only');
  const doc={event:'claim1',scope:'HSB',code:key,ref:key,confirm:true,signedBase64:raw.toString('base64'),sha256:createHash('sha256').update(raw).digest('hex')};
  assert.equal((await send('submit/mock',doc,200,true)).state,'pending');
  const receipt={event:'claim2',submission:'claim1',code:key,receipt:'HSB-1',state:'received'};
  await send('receipt/mock',{...receipt,receipt:'R-1'},409);
  await send('receipt/mock',receipt);
  const key2='HSB-TEST-2';
  await request('/collections/insurance_regimes','POST',{record:{key:key2,claimCode:key2,regimeType:'Ốm đau ngắn ngày',employeeId:staff.id,leaveDays:2,startDate:'2026-04-02',calculatedAmount:1000000,bankAccount:'0123456789 - Ngân hàng thử'}},201);
  await send('submit/mock',{...doc,event:'claim3',code:key2,ref:key2},200,true);
  await send('receipt/mock',{...receipt,event:'claim4',submission:'claim3',code:key2},409);
  await send('receipt/mock',{...receipt,event:'claim5',state:'approved'});
  assert.equal((await request('/collections/insurance_regimes/'+key)).record.approvalStatus,'Đang thẩm định');
});
