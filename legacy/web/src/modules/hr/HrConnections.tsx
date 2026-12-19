import React,{useState} from 'react';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import api from '../../api/axios';
import {Button, Select} from '../../custom-ui';

type Filing = {scope:'D02'|'HSB',ref:string,code:string};
type Result = {company:string,providers:{id:string,type:string,enabled:boolean,canVerify:boolean,protocol:string,format?:string}[],events:{
  partner:string,event:string,scope:string,ref:string,code:string,state:string,receipt:string,at:string
}[]};
const labels:Record<string,string>={rate_limited:'ERP đang giới hạn lượt nhập, chờ gửi lại',pending:'Chờ đối chiếu, chưa xác nhận',received:'Đối tác đã tiếp nhận',approved:'Đối tác báo duyệt',needs_info:'Yêu cầu bổ sung',rejected:'Từ chối',imported:'Đã nhập CV'};
export function HrConnections({filings,onSources,onReceipts}:{filings?:Filing[],onReceipts?:(values:Map<string,string>)=>void,onSources?:(mapping:Map<string,string>)=>void}) {
  const [expanded,setExpanded]=useState(false);
  const [data,setData]=useState<Result>();
  const [partner,setPartner]=useState('');
  const [record,setRecord]=useState('');
  const [verified,setVerified]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [file,setFile]=useState<File>();
  const providers=data?.providers.filter(p=>p.type===(filings?'insurance':'cv'))||[];
  const events=data?.events.filter(e=>filings?e.scope!=='cv':e.scope==='cv')||[];
  const eligible = filings?.filter(f => !events.some(e => e.scope === f.scope && e.ref === f.ref && e.state !== 'rejected'));
  async function refresh(){
    setBusy(true);setVerified(false);
    try{
      const {data:result}=await api.get<Result>(filings ? '/hr-bridge/status/insurance' : '/hr-bridge/status');
      if(!Array.isArray(result.events)||!Array.isArray(result.providers))throw Error();
      setData(result);
      onReceipts?.(new Map(result.events.filter(e => e.scope !== 'cv').map(e => [
        JSON.stringify([e.scope, e.ref, e.code]), [labels[e.state] || e.state, e.partner, e.receipt].filter(Boolean).join(' - '),
      ])));
      onSources?.(new Map(result.events.filter(e=>e.scope==='cv'&&e.state==='imported').map(e=>[e.ref,e.partner])));
      setNotice('Đã đọc sổ giao dịch nội bộ. Trạng thái đối tác cần đối chiếu với biên nhận gốc.');
    }catch{setData(undefined);onReceipts?.(new Map());setNotice('Chưa đọc được đầu nối. Kiểm tra quyền quản trị và cấu hình máy chủ.');}
    finally{setBusy(false);}
  }
  const selected=eligible?.find(f=>f.scope+':'+f.ref===record);
  const xml=providers.find(p=>p.id===partner)?.format==='xml';
  async function prepare(){
    if(!selected||!data||!partner||busy)return;
    setBusy(true);setVerified(false);
    try{
      const {data:packet}=await api.post('/hr-bridge/prepare/'+encodeURIComponent(partner),{...selected,company:data.company,event:crypto.randomUUID()});
      const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(packet.payload),c=>c.charCodeAt(0))],{type:packet.format==='xml'?'application/xml':'application/json'}));
      const a=document.createElement('a');
      a.download=selected.scope+'-'+selected.code+(packet.format==='xml'?'.xml':'.json');a.href=url;a.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      setNotice(xml?'Đã tạo XML KIYOVN. Kiểm tra hồ sơ, ký bằng tiện ích PKCS#11 trên máy có thiết bị và chọn lại tệp XML đã ký.':'Đã tạo bản nội bộ để ký. Kiểm tra thông tin, ký CMS dạng DER đính kèm nội dung, rồi chọn tệp .p7m.');
    }catch{setNotice('Không tạo được bản ký. Hãy tải lại hồ sơ và kiểm tra trạng thái.');}
    finally{setBusy(false);}
  }
  async function submit(checkOnly:boolean){
    if(!selected||!data||!partner||!file||busy)return;
    if(xml&&file.size>1048576){setNotice('XML không vượt quá 1 MB.');return;}
    if(!file.size||file.size>10485760){setNotice('Tệp phải có dữ liệu và không vượt quá 10 MB.');return;}
    if(!checkOnly&&(!verified||!window.confirm('Gửi '+file.name+' cho '+partner+' - đơn vị '+data.company+' - hồ sơ '+selected.code+'? Kiểm tra đúng người và chữ ký trước khi gửi.')))return;
    setBusy(true);
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
      let binary='';
      for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
      const {data:response}=await api.post('/hr-bridge/'+(checkOnly?'verify':'submit')+'/'+encodeURIComponent(partner),{...selected,company:data.company,event:crypto.randomUUID(),signedBase64:btoa(binary),sha256,confirm:true});
      if(checkOnly){
        if(response.verified!==true)throw Error();
        setVerified(true);
        setNotice('Chữ ký '+(xml?'XML':'CMS')+' hợp lệ theo cấu hình nội bộ - Hết hạn '+new Date(response.expires).toLocaleDateString('vi-VN')+' - SHA-256 '+response.fingerprint);
        return;
      }
      setRecord('');setFile(undefined);setVerified(false);
      await refresh();
    }catch(error:any){
      setVerified(false);
      const reason=error?.response?.data?.error||'';
      if(reason==='signed_content_mismatch'||reason==='record_changed')setNotice('Nội dung không khớp hồ sơ hiện tại. Tải lại bản để ký.');
      else if(checkOnly||/sign|trust|attachment/.test(reason))setNotice('Chưa xác minh được chữ ký. Kiểm tra tệp, chứng thư và danh sách thu hồi.');
      else {
        await refresh();
        setNotice('Chưa xác định được kết quả gửi. Đối chiếu sổ giao dịch với biên nhận trước khi thử lại.');
      }}
    finally{setBusy(false);}
  }
  return <div style={{padding:'10px 0'}}>
    <Button
      icon={expanded ? <DownOutlined style={{ fontSize: 11 }} /> : <RightOutlined style={{ fontSize: 11 }} />}
      onClick={() => setExpanded((prev) => !prev)}
    >
      {filings?'Kết nối BHXH và biên nhận':'Đồng bộ từ website tuyển dụng'}
    </Button>
    {expanded && <div style={{marginTop:10,display:'flex',flexDirection:'column',gap:8}}>
    <div><Button disabled={busy} onClick={()=>void refresh()}>Kiểm tra đầu nối</Button></div>
    <p role="status" style={{overflowWrap:"anywhere",margin:0}}>{notice}</p>
    {data&&<><p>Đơn vị {data.company} - {providers.map(p=>p.id+' ('+p.protocol+')').join(', ')||'Chưa cấu hình đối tác'}</p>
    {!filings&&providers.length>0&&<div style={{display:'grid',gap:8,marginBottom:12}}>
      {providers.map(p=><div key={p.id} style={{overflowWrap:'anywhere'}}>
        <span>{p.id}</span> - {p.protocol==='topcv'?'TopCV SRP - Secret-Key':p.protocol==='indeed'?'Indeed Apply - X-Indeed-Signature':p.protocol==='linkedin'?'LinkedIn Apply Connect - X-LI-Signature':'KIYOVN - HMAC-SHA256'}
        <div>Đường dẫn nhận CV trên máy chủ API <code>/api/v1/hr-bridge/apply/{p.id}</code></div>
      </div>)}
    </div>}
    {filings&&<p>Định dạng nội bộ KIYOVN - {xml?'XMLDSig với USB Token hoặc HSM':'CMS đính kèm'}. Đây là bước kiểm tra nội bộ trước khi chuyển qua đối tác.</p>}
    {filings&&<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
      <Select
        aria-label="Đầu nối BHXH"
        style={{ minWidth: 210 }}
        allowClear
        placeholder="Chọn đầu nối"
        disabled={busy}
        value={partner || undefined}
        onChange={(val)=>{setPartner(String(val||''));setVerified(false);setNotice('');setFile(undefined);}}
        options={providers.map((p)=>({
          value: p.id,
          disabled: !p.canVerify,
          label: `${p.id} - ${p.format==='xml'?'XML':'CMS'}${!p.canVerify?' (chưa cấu hình chứng thư)':p.enabled?'':' (chỉ kiểm tra)'}`,
        }))}
      />
      <Select
        aria-label="Hồ sơ BHXH"
        style={{ minWidth: 210 }}
        allowClear
        placeholder="Chọn hồ sơ"
        disabled={busy}
        value={record || undefined}
        onChange={(val)=>{setRecord(String(val||''));setFile(undefined);setVerified(false);setNotice('');}}
        options={(eligible || []).map((f)=>({ value: `${f.scope}:${f.ref}`, label: `${f.scope} - ${f.code}` }))}
      />
      <Button disabled={busy||!selected||!partner} onClick={()=>void prepare()}>Tải bản để ký</Button>
      <label>Tệp {xml?'XML':'CMS'} đã ký <input accept={xml?'.xml':'.p7m,.cms,.der'} key={record+partner} disabled={busy||!record||!partner} type="file" onChange={e=>{setFile(e.target.files?.[0]);setVerified(false);setNotice('');}}/></label>
      <Button disabled={busy||!selected||!partner||!file} onClick={()=>void submit(true)}>Xác thực chữ ký</Button>
      <Button disabled={busy||!verified||!selected||!file||!providers.some(p=>p.id===partner&&p.enabled)} onClick={()=>void submit(false)}>Gửi qua đối tác</Button>
    </div>}
    <p style={{margin:0}}>{filings ? 'Kết quả gần nhất theo hồ sơ' : 'Giao dịch tuyển dụng gần nhất'}</p>
    <div style={{maxHeight:240,overflow:'auto'}}>{events.map(e=><div key={e.partner+'/'+e.event}>
      {new Date(e.at).toLocaleString('vi-VN')} - {e.partner} - {e.code} - {labels[e.state]||e.state} - {e.receipt||e.event}
    </div>)}</div></>}
    </div>}
  </div>;
}
