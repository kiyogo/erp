/// <reference types="vite/client" />
import React,{useEffect,useRef,useState} from 'react';
import {Button} from '../../custom-ui';

export function CvPreview({url}:{url:string}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [page,setPage]=useState(1);
  const [count,setCount]=useState(0);
  const [message,setMessage]=useState('Đang mở PDF…');
  useEffect(()=>{
    let active=true;
    let dispose=()=>{};
    setMessage('Đang mở PDF…');
    async function render(){
      const [pdf,worker]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
      if(!active)return;
      pdf.GlobalWorkerOptions.workerSrc=worker.default;
      const job=pdf.getDocument({url,isEvalSupported:false,enableXfa:false,maxImageSize:16000000});
      dispose=()=>{void job.destroy().catch(()=>{});};
      const doc=await job.promise;
      if(!active)return;
      setCount(doc.numPages);
      const p=await doc.getPage(page);
      if(!active)return;
      const size=p.getViewport({scale:1});
      const viewport=p.getViewport({scale:Math.min(2,1600/size.width,2200/size.height)});
      const output=document.createElement('canvas');
      output.width=Math.ceil(viewport.width);output.height=Math.ceil(viewport.height);
      await p.render({canvas:output,viewport}).promise;
      if(!active||!canvas.current)return;
      const el=canvas.current;
      el.width=output.width;el.height=output.height;
      el.getContext('2d')!.drawImage(output,0,0);
      setMessage('');
    }
    void render().catch(()=>{if(active)setMessage('Không đọc được trang PDF. Kiểm tra tệp hoặc tải bản gốc.');});
    return ()=>{active=false;dispose();};
  },[url,page]);
  return <>
    <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
      <a href={url} download="CV.pdf">Tải PDF</a>
      <Button disabled={page<=1} onClick={()=>setPage(page-1)}>Trang trước</Button>
      {count>0&&<span>Trang {page}/{count}</span>}
      <Button disabled={page>=count} onClick={()=>setPage(page+1)}>Trang sau</Button>
    </div>
    {message&&<p role="status">{message}</p>}
    <div style={{maxHeight:'60vh',overflow:'auto'}}>
      <canvas hidden={!!message} ref={canvas} aria-label={'CV trang '+page} style={{maxWidth:'100%'}}/>
    </div>
  </>;
}
