// One instance, ERP origin, ledger and partner key set per company.
// Partner adapters translate their native payloads to this private HTTP contract.
import {createServer} from 'node:http';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const hash = text=>createHash('sha256').update(text).digest('hex');
const fail = (status,reason)=>{throw Object.assign(new Error(reason),{status});};
const valid = value=>typeof value==='string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(value) && !['.','..'].includes(value);
export function signature(secret,path,time,raw) {
  return createHmac('sha256',secret).update(time+'\n'+path+'\n').update(raw).digest('hex');
}
async function read(req){
  let n=0;const chunks=[];
  for await (const c of req) {n+=c.length;if(n>15*1024**2) fail(413,'payload_limit');chunks.push(c);}
  return Buffer.concat(chunks);
}
const parse = raw=>{try{return JSON.parse(raw.toString('utf8'));}catch{fail(400,'invalid_json');}};
const options = {redirect:'error'};
const headers = {'content-type':'application/json'};
const phases = {pending:['received','rejected','approved','needs_info'],received:['approved','rejected','needs_info'],needs_info:['approved','rejected']};
const scopes = {D02:'insurance_adjustments',HSB:'insurance_regimes'};

export function gateway({erp,company,partners,file,allowTest=false}) {
  if(!valid(company)||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(erp)||!file) throw Error('Invalid ERP configuration');
  const keys=new Set();
  for(const [id,p] of Object.entries(partners)){
    if(!valid(id)||!['cv','insurance'].includes(p.type)||typeof p.secret!=='string'||p.secret.length<32||keys.has(p.secret))throw Error('Invalid partner configuration');
    keys.add(p.secret);
    if(p.type==='insurance'){
      const target=new URL(p.endpoint);
      if(target.username||target.password||target.hash||target.search||!(target.protocol==='https:'||(allowTest&&target.hostname==='127.0.0.1'&&target.protocol==='http:')))throw Error('Invalid insurance endpoint');
    }
  }
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS hr_events(
    company TEXT,partner TEXT,event TEXT,digest TEXT,state TEXT,ref TEXT,scope TEXT,code TEXT,receipt TEXT,at TEXT,
    PRIMARY KEY(company,partner,event));
    CREATE UNIQUE INDEX IF NOT EXISTS hr_one_filing ON hr_events(company,scope,ref)
    WHERE scope IN ('D02','HSB') AND state <> 'rejected';`);
  const entry=(p,id)=>db.prepare('SELECT * FROM hr_events WHERE company=? AND partner=? AND event=?').get(company,p,id);
  const insert=(partner,id,digest,state,ref='',scope='',code='',receipt='')=>
    db.prepare('INSERT INTO hr_events VALUES (?,?,?,?,?,?,?,?,?,?)').run(company,partner,id,digest,state,ref,scope,code,receipt,new Date().toISOString());
  const local=async(path,auth)=> {
    const r=await fetch(erp+path,{...options,headers:{authorization:auth},signal:AbortSignal.timeout(10000)});
    if(!r.ok)fail(r.status,'erp_denied');
    return r.json();
  };
  async function run(req) {
    const match=/^\/api\/v1\/hr-bridge\/(status|apply|submit|receipt)(?:\/([a-zA-Z0-9_.:-]+))?$/.exec(req.url);
    if(!match)fail(404,'route');
    const [,op,id]=match;
    if(req.method!==(op==='status'?'GET':'POST'))fail(405,'method');
    const p=Object.hasOwn(partners,id)?partners[id]:null;
    if(op!=='status'&&p?.type!==(op==='apply'?'cv':'insurance'))fail(404,'unknown_partner');
    if(op==='status'||op==='submit'){
      const auth=req.headers.authorization;
      if(!auth?.startsWith('Bearer ')||(await local('/auth/account-overview',auth)).role!=='ADMIN')fail(403,'admin_required');
      if(op==='status')return {company,providers:Object.entries(partners).map(([id,p])=>({id,type:p.type,enabled:p.type==='cv'||p.enabled===true})),
        events:db.prepare("SELECT partner,event,state,ref,scope,code,receipt,at FROM hr_events WHERE company=? AND scope IN ('D02','HSB','cv') ORDER BY at DESC LIMIT 1000").all(company)};
    }
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) fail(415,'content_type');
    const raw=await read(req);
    if(op!=='submit'){
      const time=req.headers['x-hr-time'],sig=req.headers['x-hr-signature'];
      if(!/^\d{10}$/.test(time)||Math.abs(Date.now()/1000-Number(time))>300||!/^[a-f0-9]{64}$/.test(sig)
        ||!timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(signature(p.secret,req.url,time,raw),'hex')))fail(401,'signature');
    }
    const data=parse(raw);
    if(data?.company!==company||!valid(data.event))fail(422,'company_or_event');
    const digest=hash(raw);
    const old=entry(id,data.event);
    if(old){
      if(old.digest!==digest)fail(409,'event_conflict');
      return {duplicate:true,state:old.state,ref:old.ref};
    }
    if(op==='apply'){
      const job=Object.hasOwn(p.jobs||{},data.job)?p.jobs[data.job]:null;
      if(!valid(job)||data.dataConsent!==true||typeof data.email!=='string'||!data.email.trim())fail(422,'job_or_consent');
      const {name,email,phone,region,country,province,ward,cv,dataConsent,talentPoolConsent}=data;
      const body=JSON.stringify({name,email,phone,region,country,province,ward,cv,dataConsent,talentPoolConsent,
        message:'['+id+' / '+data.event+'] '+String(data.message||'').slice(0,4500)});
      insert(id,data.event,digest,'pending','','cv',job);
      const r=await fetch(erp+'/public/recruitment/jobs/'+encodeURIComponent(job)+'/applications',{
        ...options,method:'POST',headers,body,signal:AbortSignal.timeout(25000)});
      const result=await r.json();
      if(r.status!==201||!valid(result.applicationCode)){
        if(r.status>=400&&r.status<500)db.prepare("UPDATE hr_events SET state='rejected' WHERE company=? AND partner=? AND event=?").run(company,id,data.event);
        fail(r.status>=400?r.status:502,'application_not_accepted');
      }
      db.prepare("UPDATE hr_events SET state='imported',ref=? WHERE company=? AND partner=? AND event=?").run(result.applicationCode,company,id,data.event);
      return {state:'imported',ref:result.applicationCode};
    }
    if(op==='receipt'){
      const original=entry(id,String(data.submission));
      if(!original||!Object.hasOwn(scopes,original.scope)||!valid(data.receipt)||data.code!==original.code||
        (original.receipt&&original.receipt!==data.receipt)||!phases[original.state]?.includes(data.state))fail(409,'receipt_mismatch');
      db.exec('BEGIN IMMEDIATE');
      try {
        const used=db.prepare("SELECT event FROM hr_events WHERE company=? AND partner=? AND receipt=? AND scope IN ('D02','HSB') AND event<>?").get(company,id,data.receipt,original.event);
        if(used)fail(409,'receipt_already_used');
        insert(id,data.event,digest,data.state,original.event,'callback',data.code,data.receipt);
        const update=db.prepare('UPDATE hr_events SET state=?,receipt=?,at=? WHERE company=? AND partner=? AND event=? AND state=?')
          .run(data.state,data.receipt,new Date().toISOString(),company,id,original.event,original.state);
        if(!update.changes)fail(409,'state_changed');
        db.exec('COMMIT');
      } catch(e){db.exec('ROLLBACK');throw e;}
      return {state:data.state};
    }
    if(p.enabled!==true||data.confirm!==true||!Object.hasOwn(scopes,data.scope)||!valid(data.ref))fail(422,'filing_disabled_or_invalid');
    const {record}=await local('/collections/'+scopes[data.scope]+'/'+encodeURIComponent(data.ref),req.headers.authorization);
    const code=record?.[data.scope==='D02'?'d02Code':'claimCode'];
    if(!code||code!==data.code||record.key!==data.ref||(record.companyId&&record.companyId!==company))fail(409,'record_mismatch');
    if((data.scope==='D02'?record.vssSubmissionStatus:record.approvalStatus)!==(data.scope==='D02'?'Chờ nộp':'Đang thẩm định'))fail(409,'check_existing_filing');
    const bytes=Buffer.from(String(data.signedBase64||''),'base64');
    if(!bytes.length||bytes.length>10485760||bytes.toString('base64')!==data.signedBase64||hash(bytes)!==data.sha256)fail(422,'attachment_integrity');
    const body=JSON.stringify({company,event:data.event,scope:data.scope,ref:data.ref,code,signedBase64:data.signedBase64,sha256:data.sha256});
    try{insert(id,data.event,digest,'pending',data.ref,data.scope,code);}catch(e){if(e.errcode===1555||e.errcode===2067)fail(409,'check_existing_filing');throw e;}
    const time=String(Math.floor(Date.now()/1000));
    const r=await fetch(p.endpoint,{...options,method:'POST',signal:AbortSignal.timeout(25000),body,
      headers:{...headers,'idempotency-key':data.event,'x-hr-time':time,'x-hr-signature':signature(p.secret,new URL(p.endpoint).pathname,time,body)}});
    if(!r.ok)fail(502,'check_delivery_before_retry');
    return {state:entry(id,data.event).state};
  }
  const server=createServer({requestTimeout:35000},async(req,res)=>{
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    try {res.end(JSON.stringify(await run(req)));}
    catch(e){res.statusCode=e.status||502;res.end(JSON.stringify({error:e.status?e.message:'check_delivery_before_retry'}));}
  });
  server.on('close',()=>db.close());
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077);
  const config=JSON.parse(readFileSync(process.env.HR_GATEWAY_CONFIG,'utf8'));
  gateway({...config,allowTest:false}).listen(config.port||9187,'127.0.0.1');
}
