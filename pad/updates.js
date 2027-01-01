'use strict';
// 下载件和 PDF 都由浏览器保存。更新代码没有执行入口，安装仍交由用户和脚本管理器确认。
const tabletUpdates=(()=>{
  const key='keyeReleaseV1';
  async function request(url,binary,max){
    if(typeof GM.xmlHttpRequest!=='function')throw Error('network');
    const ref=GM.xmlHttpRequest({
      method:'GET',url,anonymous:true,redirect:'error',nocache:true,responseType:'arraybuffer',
      headers:{Accept:binary?'application/octet-stream':'application/vnd.github+json'},
      timeout:binary?16000:8000
    });
    let timer;
    try{
      const timeout=new Promise((_,reject)=>{
        timer=setTimeout(()=>{reject(Error('network'));try{ref.abort?.();}catch{}},binary?17000:9000);
      });
      const res=await Promise.race([ref,timeout]);
      if(res.status===403||res.status===429)throw Error('rate');
      if(res.status!==200)throw Error('network');
      if(res.finalUrl&&res.finalUrl!==url||!res.response?.byteLength||res.response.byteLength>max)
        throw Error('invalid');
      return res.response;
    }finally{clearTimeout(timer);}
  }
  async function save(name,bytes){
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    try{
      const link=document.createElement('a');
      link.download=name;link.href=url;link.rel='noreferrer';link.click();
      // 浏览器不回传保存结果。保留手动安装链接，避免误报保存成功。
      return 'requested';
    }catch{throw Error('download');}
    finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }
  return KeYeUpdates.create({
    version:__KEYE_VERSION__,tablet:true,request,save,
    read:()=>GM.getValue(key,null),write:v=>GM.setValue(key,v),
    pause:()=>new Promise(ok=>setTimeout(ok,120))
  });
})();
