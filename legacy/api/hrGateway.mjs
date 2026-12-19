import {configured,filingBytes,verifyFiling} from './hrSignature.mjs';
import {topcvResume,application,authenticate,challenge,linkedinResume} from './hrJobProviders.mjs';
// One instance, ERP origin, ledger and partner key set per company.
// Partner adapters translate their native payloads to this private HTTP contract.
import {createServer} from 'node:http';
import {createCipheriv,createDecipheriv,randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto';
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

export function gateway({erp,company,partners,file,allowTest=false,mediaFetch}) {
  if(!valid(company)||!/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(erp)||!file) throw Error('Invalid ERP configuration');
  const keys=new Set();
  for(const [id,p] of Object.entries(partners)){
    if(!valid(id)||!['cv','insurance'].includes(p.type)||typeof p.secret!=='string'||p.secret.length<32||keys.has(p.secret))throw Error('Invalid partner configuration');
    keys.add(p.secret);
    if(p.protocol==='topcv'){
      if(p.type!=='cv'||!(/^[a-f0-9]{64}$/i.test(p.cacheKey||''))||p.cacheKey===p.secret)throw Error('TopCV requires a separate private cache key');
    }else if(p.protocol&&(!['indeed','linkedin'].includes(p.protocol)||p.type!=='cv'||!valid(p.consentQuestion)||typeof p.consentValue!=='string'||!p.consentValue))throw Error('Invalid recruitment protocol');
    if(p.type==='insurance'){
      if(p.format!==undefined&&!['xml','cms'].includes(p.format))throw Error('Unsupported filing format');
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
  db.exec('CREATE TABLE IF NOT EXISTS hr_media (digest TEXT PRIMARY KEY, expires INTEGER, encrypted BLOB)');
  const purge=()=>db.prepare('DELETE FROM hr_media WHERE expires<=?').run(Date.now());
  purge();
  const timer=setInterval(purge,60000).unref();

  async function oneTimeFile(p,digest,media,retry){
    const key=Buffer.from(p.cacheKey,'hex'),aad=Buffer.from(digest);
    const saved=db.prepare('SELECT encrypted FROM hr_media WHERE digest=? AND expires>?').get(digest,Date.now());
    if(saved){
      const blob=Buffer.from(saved.encrypted);
      const cipher=createDecipheriv('aes-256-gcm',key,blob.subarray(0,12));
      cipher.setAAD(aad);cipher.setAuthTag(blob.subarray(12,28));
      return parse(Buffer.concat([cipher.update(blob.subarray(28)),cipher.final()]));
    }
    if(retry)fail(409,'request_new_download');
    const cv=await topcvResume(media,allowTest?mediaFetch:undefined);
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(aad);
    const contents=Buffer.concat([cipher.update(JSON.stringify(cv),'utf8'),cipher.final()]);
    db.prepare('INSERT INTO hr_media VALUES (?,?,?)').run(digest,Date.now()+86400000,Buffer.concat([iv,cipher.getAuthTag(),contents]));
    return cv;
  }
  const entry=(p,id)=>db.prepare('SELECT * FROM hr_events WHERE company=? AND partner=? AND event=?').get(company,p,id);
  const insert=(partner,id,digest,state,ref='',scope='',code='',receipt='')=>
    db.prepare('INSERT INTO hr_events VALUES (?,?,?,?,?,?,?,?,?,?)').run(company,partner,id,digest,state,ref,scope,code,receipt,new Date().toISOString());
  const local=async(path,auth)=> {
    const r=await fetch(erp+path,{...options,headers:{authorization:auth},signal:AbortSignal.timeout(10000)});
    if(!r.ok)fail(r.status,'erp_denied');
    return r.json();
  };
  async function run(req) {
    const li=/^\/api\/v1\/hr-bridge\/apply\/([a-zA-Z0-9_.:-]+)\?(.+)$/.exec(req.url);
    if(req.method==='GET'&&li&&Object.hasOwn(partners,li[1]))return challenge(partners[li[1]],new URLSearchParams(li[2]));
    const match=/^\/api\/v1\/hr-bridge\/(status|apply|prepare|verify|submit|receipt)(?:\/([a-zA-Z0-9_.:-]+))?$/.exec(req.url);
    if(!match)fail(404,'route');
    const [,op,id]=match;
    if(req.method!==(op==='status'?'GET':'POST'))fail(405,'method');
    const p=Object.hasOwn(partners,id)?partners[id]:null;
    if(op!=='status'&&p?.type!==(op==='apply'?'cv':'insurance'))fail(404,'unknown_partner');
    if(['status','submit','prepare','verify'].includes(op)){
      const auth=req.headers.authorization;
      if(!auth?.startsWith('Bearer ')||(await local('/auth/account-overview',auth)).role!=='ADMIN')fail(403,'admin_required');
      if(op==='status')return {company,providers:Object.entries(partners).map(([id,p])=>({id,type:p.type,format:p.format||"cms",protocol:p.protocol||'kiyovn',enabled:p.type==='cv'||(p.enabled===true&&configured(p)),canVerify:p.type==='insurance'&&configured(p)})),
        events:id==='insurance'
          ? db.prepare(`SELECT partner,event,state,ref,scope,code,receipt,at FROM (
              SELECT *, ROW_NUMBER() OVER (PARTITION BY scope,ref,code ORDER BY at DESC,rowid DESC) AS position
              FROM hr_events WHERE company=? AND scope IN ('D02','HSB')
            ) WHERE position=1 ORDER BY at DESC`).all(company)
          : db.prepare("SELECT partner,event,state,ref,scope,code,receipt,at FROM hr_events WHERE company=? AND scope IN ('D02','HSB','cv') ORDER BY at DESC LIMIT 1000").all(company)};
    }
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) fail(415,'content_type');
    const raw=await read(req);
    if(op==='apply'&&p.protocol)authenticate(p,raw,req.headers);
    else if(op==='apply'||op==='receipt'){
      const time=req.headers['x-hr-time'],sig=req.headers['x-hr-signature'];
      if(!/^\d{10}$/.test(time)||Math.abs(Date.now()/1000-Number(time))>300||!/^[a-f0-9]{64}$/.test(sig)
        ||!timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(signature(p.secret,req.url,time,raw),'hex')))fail(401,'signature');
    }
    const data=op==='apply'&&p.protocol?application(p,parse(raw),company):parse(raw);
    if(data?.company!==company||!valid(data.event))fail(422,'company_or_event');
    const digest=p.protocol==='topcv'?hash(JSON.stringify({...data,partner:id,media:undefined})):hash(raw);
    const old=['prepare','verify'].includes(op)?null:entry(id,data.event);
    if(old?.digest!==undefined&&old.digest!==digest)fail(409,'event_conflict');
    const retry=op==='apply'&&old?.scope==='cv'&&old.state==='rate_limited';
    if(old&&!retry){

      if(op==='apply'&&old.state!=='imported')fail(old.state==='pending'?503:422,'application_not_accepted');
      if(op==='apply'&&p.protocol==='indeed')fail(409,'duplicate_application');
      return {duplicate:true,state:old.state,ref:old.ref};
    }
    if(op==='apply'){
      const job=Object.hasOwn(p.jobs||{},data.job)?p.jobs[data.job]:null;
      if(!valid(job))fail(p.protocol==='indeed'?404:422,'job_mapping');
      if(retry&&old.code!==job)fail(409,'job_mapping_changed');
      if(data.dataConsent!==true||typeof data.email!=='string'||!data.email.trim())fail(422,'job_or_consent');
      if(data.media&&p.protocol==='linkedin'){
        data.cv=await linkedinResume(data.media,p.accessToken);
        if(!retry&&entry(id,data.event))fail(409,'duplicate_application');
      }
      if(retry){
        const claimed=db.prepare("UPDATE hr_events SET state='pending',at=? WHERE company=? AND partner=? AND event=? AND digest=? AND state='rate_limited'").run(new Date().toISOString(),company,id,data.event,digest);
        if(!claimed.changes)fail(503,'delivery_in_progress');
      }else insert(id,data.event,digest,'pending','','cv',job);
      if(p.protocol==='topcv'){
        try{data.cv=await oneTimeFile(p,digest,data.media,retry);}
        catch(e){
          db.prepare("UPDATE hr_events SET state='rejected' WHERE company=? AND partner=? AND event=?").run(company,id,data.event);
          throw e;
        }
      }
      const {name,email,phone,region,country,province,ward,cv,dataConsent,talentPoolConsent}=data;
      const body=JSON.stringify({name,email,phone,region,country,province,ward,cv,dataConsent,talentPoolConsent,
        message:'['+id+' / '+data.event+'] '+String(data.message||'').slice(0,4500)});
      const r=await fetch(erp+'/public/recruitment/jobs/'+encodeURIComponent(job)+'/applications',{
        ...options,method:'POST',headers,body,signal:AbortSignal.timeout(25000)});
      if(r.status===429){
        db.prepare("UPDATE hr_events SET state='rate_limited' WHERE company=? AND partner=? AND event=?").run(company,id,data.event);
        fail(429,'retry_later');
      }
      const result=await r.json();
      if(r.status!==201||!valid(result.applicationCode)){
        if(r.status>=400&&r.status<500)db.prepare("UPDATE hr_events SET state='rejected' WHERE company=? AND partner=? AND event=?").run(company,id,data.event);
        fail(r.status>=400?r.status:502,'application_not_accepted');
      }
      db.prepare("UPDATE hr_events SET state='imported',ref=? WHERE company=? AND partner=? AND event=?").run(result.applicationCode,company,id,data.event);
      if(p.protocol==='topcv')db.prepare('DELETE FROM hr_media WHERE digest=?').run(digest);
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
    if((op==='submit'&&(p.enabled!==true||data.confirm!==true))||!Object.hasOwn(scopes,data.scope)||!valid(data.ref))fail(422,'filing_disabled_or_invalid');
    const {record}=await local('/collections/'+scopes[data.scope]+'/'+encodeURIComponent(data.ref),req.headers.authorization);
    const code=record?.[data.scope==='D02'?'d02Code':'claimCode'];
    if(!code||code!==data.code||record.key!==data.ref||(record.companyId&&record.companyId!==company))fail(409,'record_mismatch');
    if((data.scope==='D02'?record.vssSubmissionStatus:record.approvalStatus)!==(data.scope==='D02'?'Chờ nộp':'Đang thẩm định'))fail(409,'check_existing_filing');
    const expected=filingBytes(p,company,id,data.scope,record);
    if(op==='prepare')return {format:p.format||'cms',payload:expected.toString('base64'),sha256:hash(expected)};
    const bytes=Buffer.from(String(data.signedBase64||''),'base64');
    if(!bytes.length||bytes.length>10485760||bytes.toString('base64')!==data.signedBase64||hash(bytes)!==data.sha256)fail(422,'attachment_integrity');
    const verified=await verifyFiling(p,bytes,expected);
    if(op==='verify')return {verified:true,...verified};
    const latest=await local('/collections/'+scopes[data.scope]+'/'+encodeURIComponent(data.ref),req.headers.authorization);
    if(!latest.record||!filingBytes(p,company,id,data.scope,latest.record).equals(expected)
      ||record.vssSubmissionStatus!==latest.record.vssSubmissionStatus||record.approvalStatus!==latest.record.approvalStatus)fail(409,'record_changed');
    const body=JSON.stringify({...(p.format==='xml'?{format:'KIYOVN-XML-1'}:{}),company,event:data.event,scope:data.scope,ref:data.ref,code,signedBase64:data.signedBase64,sha256:data.sha256});
    try{insert(id,data.event,digest,'pending',data.ref,data.scope,code);}catch(e){if(e.errcode===1555||e.errcode===2067)fail(409,'check_existing_filing');throw e;}
    const time=String(Math.floor(Date.now()/1000));
    const r=await fetch(p.endpoint,{...options,method:'POST',signal:AbortSignal.timeout(25000),body,
      headers:{...headers,'idempotency-key':data.event,'x-hr-time':time,'x-hr-signature':signature(p.secret,new URL(p.endpoint).pathname,time,body)}});
    if(!r.ok)fail(502,'check_delivery_before_retry');
    return {state:entry(id,data.event).state};
  }
  const linkedErrors={signature:'SIGNATURE_MISMATCH',retry_later:'TOO_MANY_REQUESTS',consent_required:'MISSING_REQUIRED_RESPONSE',
    duplicate_application:'DUPLICATE_APPLICATION_RECEIVED',delivery_in_progress:'TRANSIENT_ERROR',media_unavailable:'TRANSIENT_ERROR'};
  const server=createServer({requestTimeout:35000},async(req,res)=>{
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    try {res.end(JSON.stringify(await run(req)));}
    catch(e){
      res.statusCode=e.status||502;
      const provider=partners[req.url.split('/').at(-1)];
      const error=e.status?e.message:'check_delivery_before_retry';
      if(provider?.protocol==='indeed'&&res.statusCode===422)res.statusCode=400;
      res.end(JSON.stringify(provider?.protocol==='linkedin'
        ?{errorCode:linkedErrors[error]||(res.statusCode>=500?'TRANSIENT_ERROR':'OTHER')}
        :{error}));
    }
  });
  server.on('close',()=>{clearInterval(timer);db.close();});
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077);
  const config=JSON.parse(readFileSync(process.env.HR_GATEWAY_CONFIG,'utf8'));
  gateway({...config,allowTest:false}).listen(config.port||9187,'127.0.0.1');
}
