import React from 'react';
import { Button, Modal } from '../../custom-ui';
import { hrPages, type HrPage } from '../hr/hrTools';

const Payroll = React.lazy(()=>import('../finance/PayrollModule').then(m=>({default:m.PayrollModule})));
const Insurance = React.lazy(()=>import('../insurance/InsuranceModule').then(m=>({default:m.InsuranceModule})));
const Hiring = React.lazy(()=>import('../hr/RecruitmentModule').then(m=>({default:m.RecruitmentModule})));

function Content({page}:{page:HrPage}) {
  switch (page) {
    case 'jobs': case 'cv': return <Hiring embedded initialCvInbox={page==='cv'}/>;
    case 'calculate': case 'disburse': case 'accounting': case 'insurance': return <Payroll embeddedPage={page}/>;
    default: return <Insurance embeddedPage={page}/>;
  }
}

export function HrWorkspace({page,change}:{page:HrPage,change:(value:HrPage|null)=>void}) {
  const dirty = React.useRef(false);
  function navigate(next:HrPage|null) {
    if (next===page) return;
    if (dirty.current && !window.confirm('Bạn đã nhập dữ liệu. Rời màn hình có thể mất thay đổi chưa lưu. Tiếp tục?')) return;
    dirty.current=false;
    change(next);
  }
  return <Modal title={'Nhân sự · '+hrPages[page]} width={1240} open footer={null} onCancel={()=>navigate(null)}>
    <nav aria-label="Nhân sự trong Vico" style={{display:'flex',flexWrap:'wrap',gap:6}}>
      {(Object.keys(hrPages) as HrPage[]).map(k=><Button key={k} type={k===page?'primary':'default'} onClick={()=>navigate(k)}>{hrPages[k]}</Button>)}
    </nav>
    <p>Thao tác trực tiếp trên ERP. Nội dung hồ sơ không được gửi vào hội thoại.</p>
    <div style={{maxHeight:'64vh',overflow:'auto'}} onChangeCapture={()=>{dirty.current=true}}>
      <React.Suspense fallback={<p>Đang mở màn hình…</p>}><Content key={page} page={page}/></React.Suspense>
    </div>
  </Modal>;
}
