import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {gateway,signature} from '../hrGateway.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';

import {fileURLToPath} from 'node:url';
import {authority} from './hrTestAuthority.mjs';
import {filingBytes,verifyFiling} from '../hrSignature.mjs';

test('SoftHSM: sign and verify D02 + HSB, forbid content changes, extra signature, untrusted CA and revocation',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hr-xml-'));
  try{
    const ca=authority(dir),other=authority(dir);
    const p={...ca.policy,format:'xml'};
    mkdirSync(join(dir,'tokens'));
    const conf=join(dir,'softhsm2.conf');
    writeFileSync(conf,'directories.tokendir = '+join(dir,'tokens')+'\nobjectstore.backend = file\n');
    const env={...process.env,SOFTHSM2_CONF:conf};
    const hsm=(args)=>execFileSync(process.env.HR_TEST_HSM_UTIL||'softhsm2-util',['--module',env.HR_TEST_HSM_MODULE,...args],{env,stdio:'pipe'});
    const pin=randomBytes(12).toString('hex');
    hsm(['--init-token','--free','--label','QA','--so-pin',randomBytes(12).toString('hex'),'--pin',pin]);
    hsm(['--import',join(dirname(p.signerFile),'leaf.key'),'--token','QA','--label','QA-Key','--id','01','--pin',pin]);
    const python=process.env.HR_PYTHON||'python3';
    const source=fileURLToPath(new URL('../hr',import.meta.url));
    const sign=(payload)=>execFileSync(python,['-c',`
import os,sys
from xml_token import device_sign,x509
cert=x509.load_pem_x509_certificate(open(sys.argv[1],'rb').read())
pin=sys.stdin.buffer.readline().strip().decode()
sys.stdout.buffer.write(device_sign(sys.stdin.buffer.read(),cert,os.environ['HR_TEST_HSM_MODULE'],'QA','01',pin))
`,p.signerFile],{env,cwd:source,input:Buffer.concat([Buffer.from(pin+'\n'),payload])});
    for(const scope of ['D02','HSB']){
      const doc={key:'T1',employeeId:'e1',empName:'Thử & <test>',d02Code:'D1',claimCode:'C1',newSalary:8000000,leaveDays:3};
      const payload=filingBytes(p,'demo','mock',scope,doc);
      const signed=sign(payload);
      assert.equal((await verifyFiling(p,signed,payload)).format,'xml');
      await roundtrip(p,scope,doc,signed);
      const changed=filingBytes(p,'demo','mock',scope,{...doc,employeeId:'other'});
      await assert.rejects(verifyFiling(p,signed,changed));
      await assert.rejects(verifyFiling(p,Buffer.from(signed.toString().replace('e1"','e2"')),payload));
      await assert.rejects(verifyFiling(p,Buffer.from(signed.toString().replace('</KIYOVN_HR>','<Extra/></KIYOVN_HR>')),payload));
      await assert.rejects(verifyFiling({...p,caFile:other.policy.caFile},signed,payload));
      if(scope==='HSB'){ca.revoke();await assert.rejects(verifyFiling(p,signed,payload));}
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

async function roundtrip(policy,scope,doc,signed){
  const secret=randomBytes(32).toString('hex');
  const start=async srv=>{await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));return 'http://127.0.0.1:'+srv.address().port;};
  const stop=srv=>new Promise(ok=>srv.close(ok));
  const record={...doc,vssSubmissionStatus:'Chờ nộp',approvalStatus:'Đang thẩm định'};
  const erp=createServer((req,res)=>res.end(JSON.stringify(req.url.endsWith('/account-overview')?{role:'ADMIN'}:{record})));
  const packets=[];
  const mock=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const raw=Buffer.concat(chunks);
    if(signature(secret,req.url,req.headers['x-hr-time'],raw)!==req.headers['x-hr-signature']){res.writeHead(401);res.end();return;}
    packets.push(JSON.parse(raw.toString()));res.writeHead(202);res.end();
  });
  const endpoint=await start(mock)+'/file';
  const bridge=gateway({erp:await start(erp)+'/api/v1',company:'demo',file:':memory:',allowTest:true,partners:{mock:{...policy,type:'insurance',secret,enabled:true,endpoint}}});
  const url=await start(bridge)+'/api/v1/hr-bridge/';
  try{
    const headers={Authorization:'Bearer local-test','content-type':'application/json'};
    const request={company:'demo',event:'sign1',scope,code:scope==='D02'?doc.d02Code:doc.claimCode,ref:doc.key,confirm:true};
    const send=async(op,payload)=>{
      const r=await fetch(url+op+'/mock',{headers,method:'POST',body:JSON.stringify(payload)});
      return {status:r.status,...await r.json()};
    };
    const prepared=await send('prepare',request);
    assert.equal(prepared.format,'xml');
    assert.deepEqual(Buffer.from(prepared.payload,'base64'),filingBytes(policy,'demo','mock',scope,doc));
    const data={...request,signedBase64:signed.toString('base64'),sha256:createHash('sha256').update(signed).digest('hex')};
    assert.equal((await send('verify',data)).verified,true);
    record.employeeId='changed';
    assert.equal((await send('submit',data)).status,422);
    assert.equal(packets.length,0);
    record.employeeId=doc.employeeId;
    assert.equal((await send('submit',data)).state,'pending');
    assert.equal((await send('submit',data)).duplicate,true);
    assert.equal(packets.length,1);assert.equal(packets[0].format,'KIYOVN-XML-1');
    assert.deepEqual(Buffer.from(packets[0].signedBase64,'base64'),signed);
  }finally{await Promise.all([bridge,erp,mock].map(stop));}
}
