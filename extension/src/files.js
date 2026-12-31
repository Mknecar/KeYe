'use strict';
// 保存与分享复用同一份已校验的 PDF。没有文件分享能力时提供正常下载路径。
class PadFiles {
  constructor(link){this.link=link;this.clear();}
  clear(){
    if(this.url)URL.revokeObjectURL(this.url);
    Promise.resolve(this.ready?.clear()).catch(()=>{});
    this.ready=this.file=this.url=null;
    this.fallback=false;this.shareable=false;
    this.link.removeAttribute('href');this.link.removeAttribute('download');this.link.hidden=true;
  }
  prepare(ready,rawName){
    this.clear();this.ready=ready;
    // 留出文件名追加数字的空间，避免多字节中文超过安卓单段文件名上限。
    const name=Array.from(rawName.replace(/\.pdf$/i,'')).slice(0,59).join('').replace(/[. ]+$/,'')+'.pdf';
    this.file=new File([ready.blob],name,{type:'application/pdf'});
    this.url=URL.createObjectURL(this.file);
    this.link.href=this.url;this.link.download=name;
    try{this.shareable=!!navigator.share&&!!navigator.canShare?.({files:[this.file]});}catch{}
  }
  share(){
    if(!this.shareable)throw Error('当前系统没有提供 PDF 分享。');
    return navigator.share({files:[this.file]});
  }
  async save(){
    const api=chrome.downloads;
    this.fallback=true;
    if(!api?.download)return 'manual';
    let id;
    try{id=await api.download({url:this.url,filename:this.file.name,conflictAction:'uniquify',saveAs:false});}
    catch(e){return /cancel|abort/i.test(e.message)?'cancelled':'manual';}
    if(!Number.isInteger(id))return 'manual';
    const result=await new Promise(resolve=>{
      let timer,done=false;
      function end(status){
        if(done)return;
        done=true;clearTimeout(timer);
        try{api.onChanged?.removeListener(change);api.onErased?.removeListener(erased);}catch{}
        resolve(status);
      }
      function check(state,error){
        if(state==='complete')end('saved');
        if(state==='interrupted')end(error==='USER_CANCELED'?'cancelled':'manual');
      }
      function change(event){if(event.id===id)check(event.state?.current,event.error?.current);}
      function erased(which){if(which===id)end('manual');}
      try{
        timer=setTimeout(()=>end('pending'),15000);
        api.onChanged?.addListener(change);
        api.onErased?.addListener(erased);
        if(api.search)api.search({id}).then(([row])=>{
          check(row?.state,row?.error);
          if(!api.onChanged)end('pending');
        }).catch(()=>end('pending'));
        else if(!api.onChanged)end('pending');
      }catch{end('pending');}
    });
    this.fallback=result!=='saved';
    return result;
  }
}
