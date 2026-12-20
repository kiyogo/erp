import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync,rmSync } from 'node:fs';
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
import {authority} from './hrTestAuthority.mjs';
import {verifyFiling} from '../hrSignature.mjs';
import {linkedinResume} from '../hrJobProviders.mjs';
import {createHash,randomBytes,createHmac} from 'node:crypto';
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
const ca=authority(directory);
const native=protocol=>({type:'cv',protocol,consentQuestion:'consent',consentValue:'YES',jobs:{dev:'job-test'},secret:secret()});
const partners={indeed:native('indeed'),linkedin:native('linkedin'),jobs:{type:'cv',secret:secret(),jobs:{developer:'job-test'}},mock:{...ca.policy,type:'insurance',enabled:true,secret:secret(),endpoint:await start(partner)+'/filings'}};
const config={company:'test',erp:base,partners,file:path.join(directory,'bridge.sqlite'),allowTest:true};
let app=gateway(config),origin=await start(app);
const stop=srv=>new Promise(resolve=>srv.close(resolve));
after(async()=>{await stop(app);await stop(partner);rmSync(path.dirname(ca.policy.caFile),{recursive:true,force:true});});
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
async function signFiling(scope,key){
  const {payload}=await send('prepare/mock',{scope,code:key,ref:key,event:'prepare-'+key},200,true);
  return ca.sign(Buffer.from(payload,'base64'));
}
test('D02: admin, file hash, one outbound, receipt correlation, monotonic status',async()=>{
  const staff=(await request('/users','POST',{email:'insured@example.test',name:'Insured Staff',password:'Insured-26!Secure',employeeCode:'TEST-INS',role:'USER'},201)).user;
  await request('/collections/insurance_adjustments','POST',{record:{key:'D02-TEST',d02Code:'D02-TEST',adjustType:'Báo tăng mới',employeeId:staff.id,newSalary:10000000,workRegion:'I',effectiveMonth:'2026-09',filingDate:'2026-09-10'}},201);
  const raw=await signFiling('D02','D02-TEST');
  const doc={event:'test-1',code:'D02-TEST',ref:'D02-TEST',scope:'D02',confirm:true,signedBase64:raw.toString('base64'),sha256:createHash('sha256').update(raw).digest('hex')};
  const submit=(data,status)=>send('submit/mock',data,status,true);
  await send('submit/mock',doc,403);
  await submit({...doc,confirm:false},422);
  await submit({...doc,sha256:'invalid'},422);
  const tampered=Buffer.from(raw);tampered[tampered.length-1]^=1;
  const change=file=>({...doc,signedBase64:file.toString('base64'),sha256:createHash('sha256').update(file).digest('hex')});
  await submit(change(tampered),422);
  await submit(change(Buffer.from('unsigned')),422);
  await submit(change(ca.sign(Buffer.from('other filing'))),422);
  assert.equal((await send('verify/mock',doc,200,true)).verified,true);
  assert.equal(sent,0);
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
  const endpoint = origin + '/api/v1/hr-bridge/status/insurance';
  assert.equal((await fetch(endpoint)).status, 403);
  const { events } = await (await fetch(endpoint, { headers })).json();
  assert.ok(events.every(event => ['D02', 'HSB'].includes(event.scope)));
  const matches = events.filter(event => event.ref === doc.ref && event.code === doc.code);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].state, 'approved');
  assert.equal(matches[0].receipt, 'R-1');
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
  await request('/collections/insurance_regimes','POST',{record:{key,claimCode:key,regimeType:'Ốm đau ngắn ngày',contributionMonths:25,workCondition:'normal',employeeId:staff.id,leaveDays:2,startDate:'2026-03-02',calculatedAmount:1000000,bankAccount:'0123456789 - Ngân hàng thử'}},201);
  const raw=await signFiling('HSB',key);
  const doc={event:'claim1',scope:'HSB',code:key,ref:key,confirm:true,signedBase64:raw.toString('base64'),sha256:createHash('sha256').update(raw).digest('hex')};
  assert.equal((await send('submit/mock',doc,200,true)).state,'pending');
  const receipt={event:'claim2',submission:'claim1',code:key,receipt:'HSB-1',state:'received'};
  await send('receipt/mock',{...receipt,receipt:'R-1'},409);
  await send('receipt/mock',receipt);
  const key2='HSB-TEST-2';
  await request('/collections/insurance_regimes','POST',{record:{key:key2,claimCode:key2,regimeType:'Ốm đau ngắn ngày',contributionMonths:25,workCondition:'normal',employeeId:staff.id,leaveDays:2,startDate:'2026-04-02',calculatedAmount:1000000,bankAccount:'0123456789 - Ngân hàng thử'}},201);
  await send('submit/mock',{...doc,event:'claim3',code:key2,ref:key2},422,true);
  const second=await signFiling('HSB',key2);
  await send('submit/mock',{...doc,event:'claim3',code:key2,ref:key2,signedBase64:second.toString('base64'),sha256:createHash('sha256').update(second).digest('hex')},200,true);
  await send('receipt/mock',{...receipt,event:'claim4',submission:'claim3',code:key2},409);
  await send('receipt/mock',{...receipt,event:'claim5',state:'approved'});
  assert.equal((await request('/collections/insurance_regimes/'+key)).record.approvalStatus,'Đang thẩm định');
});
test('CMS rejects revoked signer, missing CRL, wrong certificate and trailing data',async()=>{
  const isolated=authority(directory);
  try {
    const message=Buffer.from('KIYOVN demo'),signed=isolated.sign(message);
    const check=(policy,bytes=signed)=>verifyFiling(policy,bytes,message);
    assert.ok((await check(isolated.policy)).fingerprint);
    await assert.rejects(check({...isolated.policy,signerSha256:'0'.repeat(64)}),/not_authorized/);
    await assert.rejects(check({...isolated.policy,crlFile:'/nonexistent/test.crl'}),/trust_invalid/);
    await assert.rejects(check(isolated.policy,Buffer.concat([signed,Buffer.from('extra')])),/format/);
    isolated.revoke();
    await assert.rejects(check(isolated.policy),/trust_invalid/);
  }finally{rmSync(path.dirname(isolated.policy.caFile),{recursive:true,force:true});}
});
async function deliver(id,payload,signed=true){
  const body=JSON.stringify(payload);
  const secret=partners[id].secret;
  const signatureHeaders=id==='indeed'?{'X-Indeed-Signature':createHmac('sha1',secret).update(body).digest('base64')}:
    {'X-LI-Signature':'hmacsha256='+createHmac('sha256',secret).update(body).digest('hex')};
  return fetch(origin+'/api/v1/hr-bridge/apply/'+id,{method:'POST',body,headers:{'Content-Type':'application/json',...(signed?signatureHeaders:{})}});
}
test('Indeed Apply verifies raw JSON, explicit consent and CV bytes',async()=>{
  const data={id:'ia-001',job:{jobId:'dev'},applicant:{fullName:'Ứng Viên',email:'indeed@example.test',phoneNumber:'0900000001',
    resume:{file:{fileName:'cv.pdf',data:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}}},
    screenerQuestionsAndAnswers:{questionsAndAnswers:[{question:{id:'consent'},answer:{value:'YES'}}]}};
  assert.equal((await deliver('indeed',data,false)).status,401);
  assert.equal((await deliver('indeed',{...data,screenerQuestionsAndAnswers:null})).status,400);
  const response=await deliver('indeed',data);assert.equal(response.status,200,await response.text());
  assert.equal((await deliver('indeed',data)).status,409);
  assert.ok((await request('/collections/hr_recruitment_candidates')).data.find(c=>c.email===data.applicant.email)?.cvFileId);
});
test('LinkedIn challenge, signed application, restricted CV download',async()=>{
  const code='fcab12ea-c085-4999-8fb7-512791919cc1';
  const r=await fetch(origin+'/api/v1/hr-bridge/apply/linkedin?challengeCode='+code);
  assert.equal((await r.json()).challengeResponse,createHmac('sha256',partners.linkedin.secret).update(code).digest('hex'));
  const data={type:'EXPORT_JOB_APPLICATION',jobApplicationId:'urn:li:jobApplication:123',externalJobId:'dev',questionResponses:{
    contactInformationQuestionResponses:{firstNameAnswer:{value:'QA'},lastNameAnswer:{value:'Test'},emailAnswer:{value:'linkedin@example.test'}},
    additionalQuestionResponses:{customQuestionSetResponses:[{customQuestionResponses:[{questionIdentifier:'consent',answer:{multipleChoiceAnswerValue:{symbolicNames:['YES']}}}]}]}}};
  assert.equal((await deliver('linkedin',data,false)).status,401);
  const response=await deliver('linkedin',data);assert.equal(response.status,200,await response.text());
  assert.equal((await deliver('linkedin',data)).status,200);
  const original=Buffer.from('%PDF-1.4\n%%EOF');
  const cv=await linkedinResume('https://www.linkedin.com/ambry/?x-li-ambry-ep=test','demo',async(url,opts)=>{
    assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer demo');return new Response(original);
  });
  assert.deepEqual(Buffer.from(cv.contentBase64,'base64'),original);
  await assert.rejects(linkedinResume('https://other.invalid/ambry/?x-li-ambry-ep=test','demo'),/resume_reference/);
});
test('Only retry confirmed throttling. An uncertain delivery cannot be reported as a success.',async()=>{
  let calls=0;
  const fake=http(async(req,res)=>{
    for await(const _ of req){}
    calls++;
    if(calls===1){res.writeHead(429);res.end();return;}
    if(calls===2){res.writeHead(201);res.end('{"applicationCode":"app1"}');return;}
    res.writeHead(503);res.end('{}');
  });
  const erp=(await start(fake))+'/api/v1';
  const isolated=gateway({...config,erp,file:':memory:'});
  const endpoint=await start(isolated);
  const route='/api/v1/hr-bridge/apply/jobs';
  async function attempt(event){
    const body=JSON.stringify({event,job:'developer',company:'test',email:'example@example.test',dataConsent:true});
    const time=String(Math.floor(Date.now()/1000));
    const r=await fetch(endpoint+route,{method:'POST',headers:{'content-type':'application/json','x-hr-time':time,'x-hr-signature':signature(partners.jobs.secret,route,time,body)},body});
    await r.text();return r.status;
  }
  try{
    assert.equal(await attempt('a'),429);
    assert.equal(await attempt('a'),200);
    assert.equal(await attempt('a'),200);
    assert.equal(await attempt('b'),503);
    assert.equal(await attempt('b'),503);
    assert.equal(calls,3);
  }finally{await stop(isolated);await stop(fake);}
});
test('TopCV SRP: private one-time download survives a throttled upload and restart',async()=>{
  let downloads=0,attempts=0;
  const provider={type:'cv',protocol:'topcv',jobs:{42:'job-test'},secret:secret(),cacheKey:secret()};
  const original=Buffer.from('%PDF-1.4\nTest CV one time link\n%%EOF');
  const fake=http(async(req,res)=>{
    const data=[];for await(const part of req)data.push(part);
    if(++attempts===1){res.writeHead(429);res.end();return;}
    const uploaded=await fetch(base+req.url.slice('/api/v1'.length),{method:'POST',headers:{'content-type':'application/json'},body:Buffer.concat(data)});
    res.writeHead(uploaded.status);res.end(await uploaded.text());
  });
  const erp=(await start(fake))+'/api/v1';
  const settings={...config,partners:{topcv:provider},erp,file:path.join(directory,'topcv.sqlite'),mediaFetch:async(url,opts)=>{
    assert.equal(url.hostname,'tuyendung-api.topcv.vn');assert.equal(opts.redirect,'error');assert.equal(opts.headers,undefined);
    downloads++;return new Response(original);
  }};
  let g=gateway(settings),host=await start(g);
  const payload={job_id:42,job_title:'QA',candidate_name:'Ứng viên thử',candidate_email:'topcv@example.test',candidate_phone:'0900000987',
    apply_at:'2026-12-01 12:00:00',personal_data_agreement_accepted_at:'2026-12-01 11:59:00',
    personal_data_agreement_file_effective_at:'2026-01-01 00:00:00',download_url:'https://tuyendung-api.topcv.vn/api/v1/cv-management/onetime-download?token=test'};
  const post=async(delta={},key=provider.secret)=>{
    const response=await fetch(host+'/api/v1/hr-bridge/apply/topcv',{method:'POST',headers:{'content-type':'application/json','Secret-Key':key},body:JSON.stringify({...payload,...delta})});
    await response.text();return response.status;
  };
  try{
    assert.equal(await post({},'wrong'),401);
    assert.equal(await post({personal_data_agreement_accepted_at:null}),422);
    assert.equal(await post({job_id:13}),422);
    assert.equal(await post({candidate_email:'invalid@example.test',download_url:'https://invalid.example/test'}),422);
    assert.equal(downloads,0);
    assert.equal(await post(),429);
    await stop(g);
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(settings.file);
    const cached=Buffer.from(db.prepare('SELECT encrypted FROM hr_media').get().encrypted);
    assert.equal(cached.includes(original.toString('base64')),false);
    db.close();
    g=gateway(settings);host=await start(g);
    assert.equal(await post(),200);
    assert.equal(await post({download_url:payload.download_url+'2'}),200);
    assert.equal(downloads,1);assert.equal(attempts,2);
    const people=(await request('/collections/hr_recruitment_candidates')).data.filter(c=>c.email===payload.candidate_email);
    assert.equal(people.length,1);assert.ok(people[0].cvFileId);
    const readback=new DatabaseSync(settings.file);
    assert.equal(readback.prepare('SELECT count(*) AS n FROM hr_media').get().n,0);readback.close();
  }finally{await stop(g);await stop(fake);}
});

test('Maildir to ERP: two named job sources, HTML and text, quarantine and replay',async()=>{
  const {mkdirSync,writeFileSync,readdirSync}=await import('node:fs');
  const {execFile}=await import('node:child_process');
  const run=(await import('node:util')).promisify(execFile);
  const names=['VietnamWorks','CareerViet'];
  const routes=names.map(source=>({source,partner:source,folder:path.join(directory,source),job:'dev',
    sender:'sender@'+source.toLowerCase()+'.example.test',authenticatedDelivery:true,consentLine:'AGREED-TO-PROCESS'}));
  const ps=Object.fromEntries(names.map(name=>[name,{type:'cv',secret:secret(),jobs:{dev:'job-test-mail'}}]));
  const app2=gateway({...config,partners:ps,file:path.join(directory,'mail.sqlite')});
  const localUrl=await start(app2);
  const settings=path.join(directory,'mail.json');
  writeFileSync(settings,JSON.stringify({partners:ps,mailboxes:routes,company:config.company,port:Number(new URL(localUrl).port)}),{mode:0o600});
  const mime=(route,i,consent,from=route.sender)=>{
    const lines=['Tên ứng viên: QA '+i,'Email: applicant'+i+'@example.test','Điện thoại: 090000010'+i,consent];
    return ['From: '+from,'To: qa@example.test','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary=demo','','--demo',
      'Content-Type: text/'+(i?'html':'plain')+'; charset=utf-8','Content-Transfer-Encoding: 8bit','',
      i?lines.map(x=>'<p>'+x+'</p>').join(''):lines.join('\r\n'),'--demo','Content-Type: application/pdf',
      'Content-Disposition: attachment; filename="cv.pdf"','Content-Transfer-Encoding: base64','',
      Buffer.from('%PDF-1.4\nCV-'+i+'\n%%EOF').toString('base64'),'--demo--',''].join('\r\n');
  };
  try{
    await request('/collections/hr_job_openings','POST',{record:{key:'job-test-mail',jobCode:'TD-MAIL',title:'Mail QA',department:'QA',level:'Junior',headcountNeeded:2,deadline:new Date(Date.now()+864000000).toISOString().slice(0,10),status:'Đang tuyển dụng'}},201);
    for(const [i,route] of routes.entries()){
      const inbox=path.join(route.folder,'new');
      mkdirSync(inbox,{recursive:true,mode:0o700});
      writeFileSync(path.join(inbox,'valid'),mime(route,i,route.consentLine));
      writeFileSync(path.join(inbox,'duplicate'),mime(route,i,route.consentLine));
      writeFileSync(path.join(inbox,'unknown'),mime(route,i,'NO'));
      writeFileSync(path.join(inbox,'bad-sender'),mime(route,i,route.consentLine,'other@example.test'));
    }
    const result=await run(process.env.HR_PYTHON||'python3',['hr/mail_import.py',settings],{cwd});
    assert.deepEqual(JSON.parse(result.stdout),{accepted:4,review:4,retry:0});
    const events=(await (await fetch(localUrl+'/api/v1/hr-bridge/status',{headers})).json()).events;
    assert.equal(events.length,2);
    const records=(await request('/collections/hr_recruitment_candidates')).data;
    for(const [i,route] of routes.entries()){
      const rows=records.filter(row=>row.email==='applicant'+i+'@example.test');
      assert.equal(rows.length,1);assert.ok(rows[0].cvFileId);
      assert.equal(events.find(e=>e.ref===rows[0].key).partner,route.source);
      assert.equal(readdirSync(path.join(route.folder,'review')).length,2);
    }
  }finally{await stop(app2);rmSync(settings,{force:true});}
});
