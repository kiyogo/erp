import {fileURLToPath} from 'node:url';
import {X509Certificate} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const reject=reason=>{throw Object.assign(new Error(reason),{status:422});};
export function configured(p){
  return [p.caFile,p.signerFile,p.crlFile].every(x=>typeof x==='string'&&isAbsolute(x))
    && /^[a-f0-9]{64}$/i.test(p.signerSha256||'');
}
// Deterministic signing bytes, generated only from the ERP record.
export function signingBytes(company,partner,scope,record){
  const fields=scope==='D02'
    ? ['d02Code','adjustType','oldSalary','newSalary','workRegion','effectiveMonth','filingDate']
    : ['claimCode','regimeType','startDate','leaveDays','calculatedAmount','bankAccount','childrenCount','settlementDate'];
  // Giữ nguyên nội dung ký của hồ sơ cũ, đưa căn cứ mới vào cả bản JSON và XML nếu có.
  const extra = scope === 'D02' ? ['participationDate']
    : ['contributionMonths', 'workCondition', 'birthDate', 'previousLivingChildren', 'recoveryCase', 'visitNumber'];
  fields.push(...extra.filter(field => record[field] != null));
  const values=Object.fromEntries(['employeeId','empCode','empName',...fields].map(k=>[k,record[k]??null]));
  return Buffer.from(JSON.stringify({format:'KIYOVN-HR-1',company,partner,scope,ref:record.key,values}));
}
export function filingBytes(p,company,id,scope,record){
  const original=signingBytes(company,id,scope,record);
  if(p.format!=='xml')return original;
  const {values}=JSON.parse(original);
  const element=(tag,value)=>{
    const text=JSON.stringify(value);
    if(text===undefined)reject('invalid_field');
    return '<'+tag+'>'+text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</'+tag+'>';
  };
  const fields=Object.entries(values).map(([k,v])=>element(k,v)).join('');
  return Buffer.from('<KIYOVN_HR version="1"><company>'+company+'</company><partner>'+id+'</partner><scope>'+scope+'</scope><ref>'+record.key+'</ref><values>'+fields+'</values></KIYOVN_HR>');
}
export async function verifyFiling(p,bytes,expected){
  if(!configured(p))reject('signature_policy_missing');
  const dir=await mkdtemp(join(tmpdir(),'kiyovn-verify-'));
  const run=async(...args)=>(await exec('openssl',args,{cwd:dir,timeout:10000,maxBuffer:1024*1024,encoding:'buffer'})).stdout;
  try{
    const cert=new X509Certificate(await readFile(p.signerFile));
    if(cert.ca||cert.fingerprint256.replaceAll(':','').toLowerCase()!==p.signerSha256.toLowerCase())reject('signer_not_authorized');
    await Promise.all([['signer.pem',cert.toString()],['filing.der',bytes],['roots.pem',await readFile(p.caFile)],['crls.pem',await readFile(p.crlFile)]]
      .map(([name,body])=>writeFile(join(dir,name),body,{mode:0o600})));
    const trust=['-CAfile','roots.pem','-no-CApath','-no-CAstore','-auth_level','2','-purpose','any'];
    const usage=await run('x509','-in','signer.pem','-noout','-ext','keyUsage');
    if(!/Digital Signature|Non Repudiation/.test(usage.toString()))reject('signing_usage_required');
    await run('verify',...trust,'-CRLfile','crls.pem','-crl_check_all','signer.pem');
    if(p.format==='xml'){
      if(bytes.length>1048576)reject('signature_format');
      await writeFile(join(dir,'expected.xml'),expected,{mode:0o600});
      await exec(process.env.HR_PYTHON||'python3',[fileURLToPath(new URL('./hr/xml_token.py',import.meta.url)),
        'verify','--cert','signer.pem','--input','filing.der','--expected','expected.xml'],{cwd:dir,timeout:15000,maxBuffer:8192});
      return {format:'xml',fingerprint:cert.fingerprint256,expires:cert.validTo};
    }
    // Require a single canonical, encapsulated DER SignedData object.
    await run('cms','-cmsout','-inform','DER','-in','filing.der','-outform','DER','-out','normalized.der');
    if(!(await readFile(join(dir,'normalized.der'))).equals(bytes))reject('signature_format');
    await run('cms','-verify','-binary','-inform','DER','-in','filing.der','-nointern','-certfile','signer.pem',
      ...trust,'-signer','verified.pem','-out','content.bin');
    const signer=await readFile(join(dir,'verified.pem'),'utf8');
    if(signer.trim()!==cert.toString().trim())reject('signer_not_authorized');
    if(!(await readFile(join(dir,'content.bin'))).equals(expected))reject('signed_content_mismatch');
    const meta=(await run('cms','-cmsout','-inform','DER','-in','filing.der','-print')).toString();
    if(!/digestAlgorithm:\s+algorithm: sha(256|384|512)\b/.test(meta))reject('signature_digest');
    return {fingerprint:cert.fingerprint256,expires:cert.validTo};
  }catch(e){
    if(e.status===422)throw e;
    reject('signature_or_trust_invalid');
  }finally{await rm(dir,{force:true,recursive:true});}
}
