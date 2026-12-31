'use strict';
const UI=(()=>{
  const $=id=>document.getElementById(id);
  const two=n=>String(n).padStart(2,'0');
  function time(t=0){
    const sec=Math.max(0,Math.floor(Number(t)||0));
    return (sec>=3600?Math.floor(sec/3600)+':':'')+two(Math.floor(sec/60)%60)+':'+two(sec%60);
  }
  const size=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(bytes/1024))+' KB';
  function title(s){
    const title=s.title.replace(/【[^】]*】/g,'').trim();
    return title||s.title||'课程课件';
  }
  function part(s){
    const from=s.firstPart??s.part,to=s.lastPart??s.part;
    return from===to?'P'+from:'P'+from+'–P'+to;
  }
  function caption(s){
    const name=s.firstPart===s.lastPart||s.firstPart===undefined?s.section:'';
    return [part(s),name&&name!==title(s)?name:''].filter(Boolean).join('  ');
  }
  function fileName(s){
    const base=[title(s),caption(s)].join(' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
      .replace(/\s+/g,' ').trim();
    return Array.from(base).slice(0,95).join('').replace(/[. ]+$/,'')+'.pdf';
  }
  async function call(tabId,cmd,fields={}){
    const r=await chrome.tabs.sendMessage(tabId,{scope:'ke-ye-live',cmd,...fields},{frameId:0});
    if(!r?.ok)throw Error(r?.error||'课件记录器没有应答。');
    return r.data;
  }
  function error(e){
    const str=e?.message||'操作未完成。';
    if(/receiving end|not establish connection|port closed|No tab/i.test(str))return '请打开 B 站课程。刚加载插件时，先刷新一下视频页。';
    return str.slice(0,165);
  }
  return {$,time,size,title,part,caption,fileName,call,error};
})();
