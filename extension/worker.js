'use strict';
importScripts('src/page-store.js','src/store.js','src/updates.js','src/update-worker.js');

async function badge(tabId,text,color='#006F69',title='课页 · 记录与导出'){
  try{
    await Promise.all([chrome.action.setBadgeText({tabId,text}),chrome.action.setBadgeBackgroundColor({tabId,color}),
      chrome.action.setTitle({tabId,title})]);
  }catch{/* 标签页可能已经关闭。 */}
}
function ownTab(sender){
  return sender.id===chrome.runtime.id && Number.isInteger(sender.tab?.id)&&sender.frameId===0&&
    /^https:\/\/(?:www\.bilibili\.com\/(?:video|list)|m\.bilibili\.com\/video)\//.test(sender.url||'');
}
async function dispatch(q,sender){
  if(!ownTab(sender))throw Error('只能记录当前 B 站视频。');
  if(q.cmd==='dailyUpdate')return desktopUpdates('daily');
  const tab=sender.tab.id,doc=sender.documentId;
  if(q.cmd==='openReview'){
    const url=new URL(chrome.runtime.getURL('review.html'));
    if(q.id){
      const s=await Local.get(q.id);
      if(!s||s.docId!==doc||s.tabId!==tab)throw Error('请从历史课件查看这次记录。');
      url.searchParams.set('lesson',s.id);
      if(q.auto&&!s.active&&s.count&&!s.error)url.searchParams.set('export','1');
    }
    await chrome.tabs.create({url:url.href});
    return true;
  }
  if(q.cmd==='begin'){
    const s=await Local.start(q.course,tab,doc);
    await badge(tab,'●','#007864','正在记录 · 点击课页结束并导出');
    return {id:s.id};
  }
  if(q.cmd==='keep'){
    const s=await Local.commit(q.id,tab,doc,q.page,q.image,q.thumb);
    await badge(tab,String(s.count),'#007864','已存 '+s.count+' 张候选图 · 点击结束并导出');
    return {count:s.count,bytes:s.bytes};
  }
  if(q.cmd==='finish'){
    const s=await Local.end(q.id,tab,doc,q.reason,q.stats);
    if(s)await badge(tab,q.reason?'!':'',q.reason?'#A43D27':'#006F69',q.reason||'课页 · 记录与导出');
    return {count:s?.count||0,id:s?.id};
  }
  throw Error('未知的记录动作。');
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg?.scope!=='ke-ye-store')return;
  dispatch(msg,sender).then(data=>reply({ok:true,data})).catch(err=>{
    const text=err?.name==='QuotaExceededError'?'本地空间不足，已保存的课件仍可导出。':err.message||'未能写入本机，请检查剩余空间。';
    reply({ok:false,error:text});
  });
  return true;
});
chrome.tabs.onRemoved?.addListener(tabId=>{
  Local.forTab(tabId).then(items=>Promise.all(items.map(s=>Local.end(s.id,tabId,s.docId,'课程标签页已关闭。')))).catch(()=>{});
});
chrome.runtime.onStartup?.addListener(async()=>{
  for(const s of await Local.list())if(s.active)await Local.end(s.id,s.tabId,s.docId,'浏览器重启前保存的课件。');
});
