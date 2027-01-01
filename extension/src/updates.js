'use strict';
// 两端共用更新规则。只读取固定仓库的正式 Release，下载的字节只交给文件保存接口。
const KeYeUpdates=(()=>{
  const repo='https://github.com/Mknecar/KeYe';
  const base='https://api.github.com/repos/Mknecar/KeYe/releases/';
  const raw='https://raw.githubusercontent.com/Mknecar/KeYe/';
  const limit=1024*1024;
  function valid(version){
    return typeof version==='string'&&/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(version)
      &&version.split('.').every(n=>Number(n)<=65535);
  }
  function newer(a,b){
    if(!valid(a)||!valid(b))return false;
    const x=a.split('.').map(Number),y=b.split('.').map(Number);
    for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];
    return false;
  }
  function install(version){
    if(!valid(version))throw Error('version');
    return raw+'v'+version+'/userscript/KeYe.user.js';
  }
  function release(info,tablet){
    const tag=info?.tag_name,v=typeof tag==='string'&&tag.startsWith('v')?tag.slice(1):'';
    if(!valid(v)||info.draft!==false||info.prerelease!==false||
       info.html_url!==repo+'/releases/tag/'+tag||!Array.isArray(info.assets))throw Error('invalid');
    const name=tablet?'KeYe.user.js':'KeYe-'+v+'.zip';
    const matches=info.assets.filter(a=>a?.name===name);
    const a=matches[0];
    if(matches.length!==1||a.state!=='uploaded'||!Number.isSafeInteger(a.id)||a.id<=0||
      a.url!==base+'assets/'+a.id||a.browser_download_url!==repo+'/releases/download/'+tag+'/'+name||
      !Number.isSafeInteger(a.size)||a.size<=0||a.size>limit||
      typeof a.digest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(a.digest))throw Error('invalid');
    // 脚本只读取对应标签下的文件，并与 Release 附件的长度和摘要逐一核对。
    return {version:v,name,size:a.size,digest:a.digest,url:tablet?install(v):base+'assets/'+a.id};
  }
  async function verify(asset,bytes,tablet){
    if(bytes?.byteLength!==asset.size)throw Error('invalid');
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hex=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
    if('sha256:'+hex!==asset.digest)throw Error('invalid');
    const b=new Uint8Array(bytes);
    if(tablet){
      const meta=new TextDecoder().decode(b.subarray(0,3072)).split('// ==/UserScript==')[0];
      if(!meta.startsWith('// ==UserScript==')||!/^\/\/ @name\s+课页 Pad\r?$/m.test(meta)
        ||!/^\/\/ @namespace\s+https:\/\/github\.com\/Mknecar\/KeYe\r?$/m.test(meta)
        ||meta.match(/^\/\/ @version\s+(\S+)/m)?.[1]!==asset.version)throw Error('invalid');
    }else if(b[0]!==80||b[1]!==75||b[2]!==3||b[3]!==4)throw Error('invalid');
  }
  function localDay(time){
    const d=new Date(time);
    return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');
  }
  function create({version,tablet=false,read,write,request,save,now=Date.now,pause}){
    if(!valid(version))throw Error('version');
    let running;
    const info=s=>({
      current:version,latest:valid(s.latest)?s.latest:'',status:s.status||'idle',
      automatic:s.automatic!==false
    });
    async function perform(action){
      const old=await read()||{},day=localDay(now());
      if(action==='enable'||action==='disable'){
        const next={...old,automatic:action==='enable'};
        await write(next);
        return info(next);
      }
      if(action==='daily'){
        if(old.automatic===false||old.current===version&&old.day===day){
          return info(old.current===version?old:{automatic:old.automatic});
        }
      }
      // 先登记今天的检查。离线、限流或中途关闭不会在每次翻开课页时反复请求。
      const marker=crypto.randomUUID();
      const state={day,marker,current:version,automatic:old.automatic!==false,status:'checking',
        saved:valid(old.saved)?old.saved:'',receipt:old.receipt==='saved'?'saved':'requested'};
      await write(state);
      // 脚本可能同时跑在多个标签里。短暂让出后，只有最后一个登记者可以下载。
      if(pause)await pause();
      const owned=async()=>{const current=await read();return current?.marker===marker;};
      if(!await owned())return info(await read()||{});
      try{
        const releaseBytes=await request(base+'latest',false,256*1024);
        let body;
        try{body=JSON.parse(new TextDecoder().decode(releaseBytes));}catch{throw Error('invalid');}
        const asset=release(body,tablet);
        state.latest=asset.version;
        if(!newer(asset.version,version))state.status='current';
        else if(state.saved===asset.version&&action!=='again')state.status=state.receipt;
        else{
          const bytes=await request(asset.url,true,asset.size);
          await verify(asset,bytes,tablet);
          if(!await owned())return info(await read()||{});
          const result=await save(asset.name,bytes);
          if(!['requested','saved'].includes(result))throw Error('download');
          state.saved=asset.version;state.status=state.receipt=result;
        }
      }catch(e){
        state.status=['invalid','rate','download'].includes(e?.message)?e.message:'network';
      }
      const latest=await read()||{};
      if(latest.marker!==marker)return info(latest);
      state.automatic=latest.automatic!==false;
      await write(state);
      return info(state);
    }
    return function check(action='daily'){
      if(!['daily','manual','again','enable','disable'].includes(action))return Promise.reject(Error('action'));
      if(running){
        if(action==='enable'||action==='disable')return running.then(()=>check(action));
        return running;
      }
      running=perform(action).finally(()=>{running=null;});
      return running;
    };
  }
  return {create,valid,newer,release,verify,install,repo,base,limit};
})();
