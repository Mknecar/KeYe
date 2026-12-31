'use strict';
// 旧记录原地读取。新记录的目录在脚本管理器中，原图和缩略图交给 PadVault 加密后保存在本机。
const PadShelf=(()=>{
  const prefix='ky1.',tab=crypto.randomUUID(),own=new Set();
  const key=id=>prefix+'s.'+id,asset=id=>prefix+'i.'+id;
  const put=(k,v)=>GM.setValue(k,v);
  const getDoc=async id=>{
    const d=await GM.getValue(key(id),null);
    if(d?.vault&&d.vault.origin!==location.origin)return null;
    // 首版会把正常连播记成错误。仅识别两条明确的切课提示，不改写现场、不操作用户已经调整过的页。
    if(d&&!d.active&&d.stats?.padCandidates===1&&d.stats.pageChoice===1&&
       ['课程已切换，上一节课已保留。','已切换到其他视频，记录已停止。'].includes(d.error)){
      d.stats.closedBy='switched';d.error='';
    }
    // 仅为首轮自动建议重算一次。已手动调整过的原图保持原有状态，不影响已导出的文件。
    if(d?.selectionDone&&(d.selectionRevision||0)<6&&!d.adjusted&&!d.active&&!d.error&&
       d.rows.filter(r=>r.learningExcluded).length===d.initialFolded&&
       d.rows.every(r=>!!r.learningExcluded===!!r.selectionReason)){
      d.selectionDone=false;
      for(const row of d.rows){row.learningExcluded=false;delete row.selectionReason;}
    }
    return d;
  };
  const publicDoc=d=>{
    if(!d)return null;
    const {rows,...s}=d;
    return {...s,count:rows.length};
  };
  function jpegBlob(url){
    if(!url?.startsWith('data:image/jpeg;base64,'))throw Error('这张候选图读取失败，其他课件仍可打开。');
    let bytes;
    if(typeof Uint8Array.fromBase64==='function')bytes=Uint8Array.fromBase64(url.slice(23));
    else{
      const raw=atob(url.slice(23));bytes=new Uint8Array(raw.length);
      for(let k=0;k<raw.length;k++)bytes[k]=raw.charCodeAt(k);
    }
    if(bytes[0]!==255||bytes[1]!==216||bytes.at(-1)!==217)throw Error('课件图像不完整。');
    return new Blob([bytes],{type:'image/jpeg'});
  }
  async function begin(course){
    const id=crypto.randomUUID(),created=Date.now();
    const vault=await PadVault.create(id);
    const s={...course,id,created,updated:created,active:true,bytes:0,rows:[],error:'',firstPart:course.part,lastPart:course.part,owner:tab,vault};
    try{await put(key(id),s);}catch(e){await PadVault.remove(s).catch(()=>{});throw e;}
    own.add(id);
    return {id};
  }
  async function keep({id,page,image,thumb}){
    const d=await getDoc(id);
    if(!own.has(id)||!d?.active||d.owner!==tab)throw Error('该课次已结束，已保存的画面仍在。');
    if(!Number.isSafeInteger(page.seq)||page.seq<=0||page.seq<=d.rows.at(-1)?.seq)throw Error('截图顺序异常，已停止写入。');
    if(!image.startsWith('data:image/jpeg;base64,')||!thumb.startsWith('data:image/jpeg;base64,'))throw Error('图片编码失败。');
    const rid=id+'-'+page.seq,bytes=Math.round(.75*(image.length+thumb.length-46));
    const row={...page,id:rid,lesson:id,assetBytes:bytes,learningExcluded:false};
    // 每张候选单独存。图像写完再登记，不让半张图片进入 PDF 目录。
    if(d.vault?.version!==1)throw Error('请刷新后重新开始记录。');
    await PadVault.put(row,jpegBlob(image),jpegBlob(thumb));
    d.rows.push(row);d.updated=Date.now();d.bytes+=bytes;
    d.firstPart=Math.min(d.firstPart,row.part);d.lastPart=Math.max(d.lastPart,row.part);
    try{await put(key(id),d);}catch(e){await PadVault.discard([row]).catch(()=>{});throw e;}
    return {count:d.rows.length,bytes:d.bytes};
  }
  async function end({id,reason,stats}){
    const d=await getDoc(id);
    if(!own.has(id)||d?.owner!==tab)throw Error('该记录不在当前页面。');
    d.active=false;d.updated=Date.now();d.error=reason||'';d.stats=stats;
    if(d.rows.length)await put(key(id),d);
    else{if(d.vault)await PadVault.remove(d);await GM.deleteValue(key(id));}
    own.delete(id);await GM.deleteValue(prefix+'live.'+id);
    return {id,count:d.rows.length};
  }
  async function heartbeat(){
    for(const id of own)await put(prefix+'live.'+id,Date.now());
  }
  setInterval(()=>{if(own.size)heartbeat().catch(()=>{});},15000);
  async function get(id){
    const d=await getDoc(id);
    if(!d)return null;
    const s=publicDoc(d);
    // 失联课次仅以只读快照开放导出。其他标签页即便在后台被挂起，也不会被改写或删除。
    if(s.active&&s.owner!==tab&&Date.now()-Math.max(s.updated,await GM.getValue(prefix+'live.'+id,0))>65000){
      s.active=false;s.snapshot=true;s.error='原标签页暂时没有应答，当前仅可导出已保存的原图。';
    }
    return s;
  }
  async function list(){
    const items=[];
    for(const k of await GM.listValues()){
      if(!k.startsWith(prefix+'s.'))continue;
      const item=await get(k.slice((prefix+'s.').length));
      if(item&&(item.count||item.active))items.push(item);
    }
    return items.sort((a,b)=>b.updated-a.updated);
  }
  async function pages(id){
    const d=await getDoc(id);
    PadVault.remember(d);
    return (d?.rows||[]).slice().sort((a,b)=>a.part-b.part||a.sourceTime-b.sourceTime||a.seq-b.seq);
  }
  async function image(id,small=false){
    const cached=await PadVault.read(id,small);
    if(cached)return cached;
    const courseId=id.replace(/-\d+$/,'');
    const doc=await getDoc(courseId);
    if(doc?.vault){
      PadVault.remember(doc);
      const sealed=await PadVault.read(id,small);if(sealed)return sealed;
      throw Error('这张课件不在本节目录里。');
    }
    const assetData=await GM.getValue(asset(id),null);
    return jpegBlob(small?assetData?.thumb:assetData?.image);
  }
  async function jpeg(id){return new Uint8Array(await (await image(id)).arrayBuffer());}
  async function markSelection(id,choices){
    const d=await getDoc(id);
    if(!d||d.active||d.selectionDone||d.error||d.stats?.pageChoice!==1||d.rows.some(p=>p.learningExcluded))return;
    const chosen=d.rows.filter(p=>!p.manual&&choices.has(p.id));
    if(chosen.length>=d.rows.length)return;
    for(const row of chosen){row.learningExcluded=true;row.selectionReason=choices.get(row.id);}
    d.selectionDone=true;d.selectionRevision=6;d.initialFolded=chosen.length;
    await put(key(id),d);
  }
  async function exclude(updates){
    if(!updates.length)return;
    const id=updates[0].id.replace(/-\d+$/,'');
    const doc=await getDoc(id);
    if(!doc||doc.active)throw Error('记录还在进行，暂时无法改动原图。');
    const lookup=new Map(doc.rows.map(r=>[r.id,r]));
    for(const p of updates){
      const row=lookup.get(p.id);
      if(!row||typeof p.excluded!=='boolean')throw Error('选页记录已变化，请重新打开。');
      row.learningExcluded=p.excluded;
    }
    doc.adjusted=true;await put(key(id),doc);
  }
  async function remove(id){
    const d=await getDoc(id);
    if(!d||d.active)throw Error('请先结束记录。');
    if(d.vault)await PadVault.remove(d);
    else for(const r of d.rows)await GM.deleteValue(asset(r.id));
    await GM.deleteValue(key(id));
    await GM.deleteValue(prefix+'live.'+id);
  }
  async function position(){return {dockPosition:await GM.getValue(prefix+'pos',null)};}
  return {begin,keep,end,get,list,pages,image,jpeg,markSelection,exclude,remove,position,
    remember:v=>put(prefix+'pos',v)};
})();
