import React,{useState} from 'react';
import api from '../../api/axios';
import {Button} from '../../custom-ui';

type Filing = {scope:'D02'|'HSB',ref:string,code:string};
type Result = {company:string,providers:{id:string,type:string,enabled:boolean}[],events:{
  partner:string,event:string,scope:string,ref:string,code:string,state:string,receipt:string,at:string
}[]};
const labels:Record<string,string>={pending:'Chờ đối chiếu, chưa xác nhận',received:'Đối tác đã tiếp nhận',approved:'Đối tác báo duyệt',needs_info:'Yêu cầu bổ sung',rejected:'Từ chối',imported:'Đã nhập CV'};
export function HrConnections({filings,onSources}:{filings?:Filing[],onSources?:(mapping:Map<string,string>)=>void}) {
  const [data,setData]=useState<Result>();
  const [partner,setPartner]=useState('');
  const [record,setRecord]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [file,setFile]=useState<File>();
  const providers=data?.providers.filter(p=>p.type===(filings?'insurance':'cv'))||[];
  const events=data?.events.filter(e=>filings?e.scope!=='cv':e.scope==='cv')||[];
  async function refresh(){
    setBusy(true);
    try{
      const {data:result}=await api.get<Result>('/hr-bridge/status');
      if(!Array.isArray(result.events)||!Array.isArray(result.providers))throw Error();
      setData(result);
      onSources?.(new Map(result.events.filter(e=>e.scope==='cv'&&e.state==='imported').map(e=>[e.ref,e.partner])));
      setNotice('Đã đọc sổ giao dịch nội bộ. Trạng thái đối tác cần đối chiếu với biên nhận gốc.');
    }catch{setData(undefined);setNotice('Chưa đọc được đầu nối. Kiểm tra quyền quản trị và cấu hình máy chủ.');}
    finally{setBusy(false);}
  }
  const selected=filings?.find(f=>f.scope+':'+f.ref===record);
  async function submit(){
    if(!selected||!data||!partner||!file||busy)return;
    if(!file.size||file.size>10485760){setNotice('Tệp phải có dữ liệu và không vượt quá 10 MB.');return;}
    if(!window.confirm('Gửi '+file.name+' cho '+partner+' · đơn vị '+data.company+' · hồ sơ '+selected.code+'? Kiểm tra đúng người và chữ ký trước khi gửi.'))return;
    setBusy(true);
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
      let binary='';
      for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
      await api.post('/hr-bridge/submit/'+encodeURIComponent(partner),{...selected,company:data.company,event:crypto.randomUUID(),signedBase64:btoa(binary),sha256,confirm:true});
      setRecord('');setFile(undefined);
      await refresh();
    }catch{setNotice('Chưa xác định được kết quả. Kiểm tra biên nhận và làm mới sổ giao dịch trước khi gửi lại.');}
    finally{setBusy(false);}
  }
  return <details style={{padding:'10px 0'}}>
    <summary>{filings?'Kết nối BHXH và biên nhận':'Đồng bộ từ website tuyển dụng'}</summary>
    <Button disabled={busy} onClick={()=>void refresh()}>Kiểm tra đầu nối</Button>
    <p role="status">{notice}</p>
    {data&&<><p>Đơn vị {data.company} · {providers.map(p=>p.id).join(', ')||'Chưa cấu hình đối tác'}</p>
    {filings&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <select aria-label="Đầu nối BHXH" disabled={busy} value={partner} onChange={e=>setPartner(e.target.value)}>
        <option value="">Chọn đầu nối</option>{providers.map(p=><option key={p.id} disabled={!p.enabled} value={p.id}>{p.id}{p.enabled?'':' (tắt gửi)'}</option>)}
      </select>
      <select aria-label="Hồ sơ BHXH" disabled={busy} value={record} onChange={e=>{setRecord(e.target.value);setFile(undefined);}}>
        <option value="">Chọn hồ sơ</option>{filings.map(f=><option key={f.scope+':'+f.ref} value={f.scope+':'+f.ref}>{f.scope} · {f.code}</option>)}
      </select>
      <label>Tệp đã ký <input key={record} disabled={busy||!record} type="file" onChange={e=>setFile(e.target.files?.[0])}/></label>
      <Button disabled={busy||!selected||!file||!providers.some(p=>p.id===partner&&p.enabled)} onClick={()=>void submit()}>Gửi qua đối tác</Button>
    </div>}
    <p>Giao dịch gần nhất (tối đa 1.000 giao dịch cho cả hai nhóm)</p>
    <div style={{maxHeight:240,overflow:'auto'}}>{events.map(e=><div key={e.partner+'/'+e.event}>
      {new Date(e.at).toLocaleString('vi-VN')} · {e.partner} · {e.code} · {labels[e.state]||e.state} · {e.receipt||e.event}
    </div>)}</div></>}
  </details>;
}
