import {createHash,createHmac,timingSafeEqual} from 'node:crypto';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const hmac=(algorithm,key,body,format)=>createHmac(algorithm,key).update(body).digest(format);
const matches=(value,expected)=>{
  const a=Buffer.from(value||''), b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
};
export function challenge(p,query){
  const code=query.get('challengeCode');
  if(p?.protocol!=='linkedin'||!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(code)
    ||(query.has('applicationId')&&query.get('applicationId')!==p.applicationId))fail(400,'invalid_challenge');
  return {challengeCode:code,challengeResponse:hmac('sha256',p.secret,code,'hex')};
}
export function authenticate(p,raw,headers){
  if(p.protocol==='topcv'){
    if(!matches(headers['secret-key'],p.secret))fail(401,'signature');
  }else if(p.protocol==='indeed'){
    if(!matches(headers['x-indeed-signature'],hmac('sha1',p.secret,raw,'base64')))fail(401,'signature');
  }else if(p.protocol==='linkedin'){
    const escaped=raw.toString('utf8').replace(/[^\x00-\x7f]/g,ch=>'\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0'));
    if(!matches(headers['x-li-signature'],'hmacsha256='+hmac('sha256',p.secret,escaped,'hex')))fail(401,'signature');
  }else fail(401,'protocol');
}
function allowed(p,answers){
  const selected=answers.filter(x=>x.key===p.consentQuestion);
  if(selected.length!==1||selected[0].answer!==p.consentValue)fail(422,'consent_required');
}
function validTime(s){
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s))return false;
  const t=new Date(s.replace(' ','T')+'Z');
  return Number.isFinite(t.getTime())&&t.toISOString().slice(0,19).replace('T',' ')===s;
}
export function application(p,d,company){
  if(p.protocol==='topcv'){
    if(!Number.isSafeInteger(d?.job_id)||d.job_id<=0||!validTime(d.apply_at)||typeof d.candidate_email!=='string'
      ||!d.candidate_name?.trim?.()||!d.download_url)fail(422,'required_fields');
    const accepted=d.personal_data_agreement_accepted_at;
    if(!validTime(accepted)||(d.personal_data_agreement_file_effective_at&&
      (!validTime(d.personal_data_agreement_file_effective_at)||accepted<d.personal_data_agreement_file_effective_at)))fail(422,'consent_required');
    const event=createHash('sha256').update(JSON.stringify([d.job_id,d.candidate_email.trim().toLowerCase(),d.apply_at])).digest('hex');
    return {company,event,job:String(d.job_id),name:d.candidate_name,email:d.candidate_email,phone:d.candidate_phone,
      message:'TopCV SRP - Ứng tuyển '+d.apply_at+' - Đồng ý xử lý hồ sơ '+accepted,media:d.download_url,dataConsent:true};
  }
  if(p.protocol==='indeed'){
    const list=d?.screenerQuestionsAndAnswers?.questionsAndAnswers;
    if(!Array.isArray(list))fail(422,'consent_required');
    allowed(p,list.map(x=>({key:x?.question?.id,answer:x?.answer?.value??x?.answer})));
    const a=d.applicant,f=a?.resume?.file;
    if(f&&(!f.fileName||!f.data||!/[.](pdf|docx?)$/i.test(f.fileName)))fail(422,'resume_format');
    return {company,job:d.job?.jobId,event:d.id,email:a?.email,name:a?.fullName,phone:a?.phoneNumber,
      message:a?.coverletter,dataConsent:true,cv:f?{name:f.fileName,contentBase64:f.data}:undefined};
  }
  if(d?.type!=='EXPORT_JOB_APPLICATION')fail(422,'event_type');
  const q=d.questionResponses,sets=q?.additionalQuestionResponses?.customQuestionSetResponses;
  if(!Array.isArray(sets))fail(422,'consent_required');
  allowed(p,sets.flatMap(s=>Array.isArray(s?.customQuestionResponses)?s.customQuestionResponses.map(x=>{
    const choices=x?.answer?.multipleChoiceAnswerValue?.symbolicNames;
    return {key:x?.questionIdentifier,answer:Array.isArray(choices)&&choices.length===1?choices[0]:null};
  }):[]));
  const a=q?.contactInformationQuestionResponses;
  const resume=q?.resumeQuestionResponses?.resumeQuestionAnswer;
  if(resume&&!resume.mediaUrl)fail(422,'resume_reference');
  return {company,job:d.externalJobId,event:d.jobApplicationId,email:a?.emailAnswer?.value,
    name:[a?.firstNameAnswer?.value,a?.lastNameAnswer?.value].filter(Boolean).join(' '),
    media:resume?.mediaUrl,dataConsent:true};
}
export async function linkedinResume(media,token,download=fetch){
  let url;
  try{url=new URL(media);}catch{fail(422,'resume_reference');}
  if(url.origin!=='https://www.linkedin.com'||url.pathname!=='/ambry/'||url.username||url.password||
    !url.searchParams.get('x-li-ambry-ep')||url.searchParams.has('oauth2_access_token'))fail(422,'resume_reference');
  if(!token)fail(503,'media_token_missing');
  return readResume(await download(url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+token}}));
}
export async function topcvResume(media,download=fetch){
  let url;
  try{url=new URL(media);}catch{fail(422,'resume_reference');}
  if(url.origin!=='https://tuyendung-api.topcv.vn'||url.pathname!=='/api/v1/cv-management/onetime-download'||
    url.username||url.password||url.hash||url.searchParams.size!==1||!url.searchParams.get('token'))fail(422,'resume_reference');
  return readResume(await download(url,{redirect:'error',signal:AbortSignal.timeout(15000)}));
}
async function readResume(response){
  if(!response.ok||!response.body)fail(503,'media_unavailable');
  const chunks=[];let size=0;
  for await(const chunk of response.body){
    size+=chunk.length;if(size>10485760)fail(413,'resume_size');chunks.push(chunk);
  }
  const buf=Buffer.concat(chunks);
  const ext=buf.subarray(0,5).toString()==='%PDF-'?'pdf':buf.subarray(0,4).toString('hex')==='504b0304'?'docx':
    buf.subarray(0,8).toString('hex')==='d0cf11e0a1b11ae1'?'doc':null;
  if(!ext)fail(422,'resume_format');
  return {name:'CV.'+ext,contentBase64:buf.toString('base64')};
}
