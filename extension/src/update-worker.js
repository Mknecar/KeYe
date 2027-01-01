'use strict';
const desktopUpdates=(()=>{
  const key='keyeReleaseV1';
  const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
  async function request(url,binary,max){
    const response=await fetch(url,{
      headers:{Accept:binary?'application/octet-stream':'application/vnd.github+json'},
      cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
      redirect:binary?'follow':'error',signal:AbortSignal.timeout(binary?16000:8000)
    });
    if(response.status===403||response.status===429)throw Error('rate');
    if(response.status!==200)throw Error('network');
    if(response.url!==url&&(!binary||new URL(response.url).origin!=='https://release-assets.githubusercontent.com'))
      throw Error('invalid');
    if(Number(response.headers.get('content-length'))>max)throw Error('invalid');
    const reader=response.body.getReader(),buffer=new Uint8Array(max);
    let n=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if(n+value.length>max){await reader.cancel();throw Error('invalid');}
      buffer.set(value,n);n+=value.length;
    }
    return buffer.slice(0,n).buffer;
  }
  // Service Worker 没有 createObjectURL。包小于 1 MiB，直接交给下载器，避免重新请求未核对的内容。
  async function save(filename,bytes){
    const values=new Uint8Array(bytes);
    let binary='';
    for(let i=0;i<values.length;i+=16384)binary+=String.fromCharCode(...values.subarray(i,i+16384));
    try{
      const id=await chrome.downloads.download({url:'data:application/zip;base64,'+btoa(binary),
        filename,saveAs:false,conflictAction:'uniquify'});
      for(let i=0;i<16;i++){
        const [item]=await chrome.downloads.search({id});
        if(item?.state==='complete')return 'saved';
        if(item?.state==='interrupted')throw Error('download');
        await sleep(180);
      }
      return 'requested';
    }catch{throw Error('download');}
  }
  return KeYeUpdates.create({
    version:chrome.runtime.getManifest().version,request,save,
    read:async()=>(await chrome.storage.local.get(key))[key],
    write:value=>chrome.storage.local.set({[key]:value})
  });
})();
// 只接受本扩展两个页面的动作名，消息中不接收网络地址、文件名或下载内容。
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg?.scope!=='keye-update'||sender.id!==chrome.runtime.id)return;
  const page=sender.url?.split(/[?#]/)[0];
  if(!['popup.html','review.html'].some(n=>page===chrome.runtime.getURL(n)))return;
  desktopUpdates(msg.action).then(reply,()=>reply({status:'network'}));
  return true;
});
