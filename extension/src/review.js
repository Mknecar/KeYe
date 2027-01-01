'use strict';
(()=>{
  const {$,time,part,caption,size}=UI;
  const link=new URL(location.href), requested=link.searchParams.get('lesson'), auto=link.searchParams.get('export')==='1';
  // 自动导出只执行一次。刷新查看、取消保存后不重复唤起保存窗口。
  link.searchParams.delete('export');history.replaceState(null,'',link);
  let current=null,records=[],pages=[],visible=[],excluded=false,busy=false,job=0,viewIndex=0,viewURL,viewRound=0,loading=false;
  const files=new PadFiles($('download-link'));
  const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('keye-pad-lesson'):null;
  const urls=new Set();
  const show=(id,value)=>{$(id).hidden=!value;};
  function element(tag,cls,text){
    const el=document.createElement(tag);if(cls)el.className=cls;
    if(text!=null)el.textContent=text;return el;
  }
  function setStatus(msg,kind=''){
    $('banner').className=kind;show('banner',!!msg);$('notice').textContent=msg||'';
    show('download-link',files.fallback);
  }
  function failure(e){
    const msg=e?.name==='QuotaExceededError'?'本机存储不足，请清理磁盘后再试。':UI.error(e);
    $('error').textContent=msg;show('error',true);
  }
  function date(at){return new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});}
  function chooseSession(s){
    const el=element('button','lesson-button');
    const name=UI.title(s),detail=caption(s);
    el.append(element('b','',name),element('span','topic',detail),
      element('span','when',date(s.created)+'　'+(s.active?'记录中':s.count+' 张原图')));
    el.title=name+' '+detail;
    el.setAttribute('aria-current',String(s.id===current?.id));
    el.disabled=busy;
    el.addEventListener('click',()=>{if(current?.id!==s.id&&!busy)select(s.id).catch(failure);});
    return el;
  }
  function sidebar(){
    $('session-count').textContent=records.length;
    $('sessions').replaceChildren(...records.map(chooseSession));
  }
  let observer;
  function release(){
    observer?.disconnect();urls.forEach(u=>URL.revokeObjectURL(u));urls.clear();
  }
  function thumbnails(){
    release();
    const sequence=++job;
    observer=new IntersectionObserver((items,self)=>{
      for(const item of items){
        if(!item.isIntersecting)continue;
        const img=item.target;self.unobserve(img);
        Local.image(img.dataset.id,true).then(blob=>{
          if(sequence!==job||!img.isConnected)return;
          const u=URL.createObjectURL(blob);urls.add(u);img.src=u;
        }).catch(()=>{img.alt='此页图片读取失败';});
      }
    },{rootMargin:'360px'});
    $('grid').replaceChildren(...visible.map((p,i)=>{
      const el=element('article','sheet');
      const open=element('button','shot');
      open.setAttribute('aria-label','放大第 '+(i+1)+' 页');
      const img=element('img');img.alt='课件第 '+(i+1)+' 页';img.dataset.id=p.id;
      img.decoding='async';img.width=p.w;img.height=p.h;
      open.append(img);open.onclick=()=>view(i).catch(failure);
      const row=element('div','pagebar');
      const number=element('span','order',String(i+1).padStart(2,'0'));
      const tag=excluded?({navigation:'章节导航',animation:'动画过程',progress:'步骤补全',duplicate:'重复画面'}[p.selectionReason]||''):'';
      const stamp=element('span','timestamp',(current.firstPart!==current.lastPart?'P'+p.part+'  ':'')+time(p.sourceTime)+(tag?'  · '+tag:''));
      const action=element('button','link change',excluded?'恢复':'移出');
      action.setAttribute('aria-label',(excluded?'恢复':'移出')+'第 '+(i+1)+' 页');
      action.disabled=busy||current.active;action.onclick=()=>change([p]);
      row.append(number,stamp,action);el.append(open,row);observer.observe(img);
      return el;
    }));
  }
  function update(){
    const kept=pages.filter(p=>!p.learningExcluded);
    const removed=pages.length-kept.length;
    visible=excluded?pages.filter(p=>p.learningExcluded):kept;
    $('retained').setAttribute('aria-pressed',String(!excluded));
    $('omitted').setAttribute('aria-pressed',String(excluded));
    $('retained').querySelector('span').textContent=kept.length;
    $('omitted').querySelector('span').textContent=removed;
    const folded=pages.filter(p=>p.learningExcluded&&p.selectionReason).length;
    $('note').textContent=folded?'自动收起了 '+folded+' 张过程图或重复画面。可在「已移出」里恢复，重新导出后生效。':'按分集和原片时间排列。每页一张完整画面，时间只在这里显示。';
    $('name').textContent=UI.title(current);$('name').title=current.title;
    $('section').textContent=caption(current);
    const stats=current.stats||{},gaps=(stats.reviewRanges||[]).slice().sort((a,b)=>a.from-b.from);
    show('gaps',gaps.length>0);
    const maxGap=stats.maxPlayingGapMs?(stats.maxPlayingGapMs/1000).toFixed(2)+' 秒':'';
    $('gap-count').textContent=(stats.gapCount?stats.gapCount+' 次采样间隔偏长':'部分采样间隔偏长')+(maxGap?'，最长 '+maxGap+' 原片':'')+'，点此核对';
    $('gap-times').textContent=(stats.sampled?'实际采样 '+stats.sampled+' 次。':'')+
      (stats.padCandidates===1?'旧版会把间隔相近的时段合在一起，下面显示的是范围。':'')+
      (stats.moreRanges?'只列最长的 '+gaps.length+' 次。':'')+
      gaps.map(r=>'P'+r.part+' '+time(r.from)+(r.ms?'（'+(r.ms/1000).toFixed(2)+' 秒）':'–'+time(Math.ceil(r.to)))).join('　');
    document.title=UI.title(current)+' · 课页';
    const p=pages[0],res=p?(pages.every(x=>x.w===p.w&&x.h===p.h)?p.w+' × '+p.h:'多种原始尺寸'):'';
    const mode=current.stats?.curated===1;
    $('meta').replaceChildren(...[date(current.created),res,(current.bytes?size(current.bytes)+' 本地占用':''),folded?(mode?'手图精选 · 收起 ':'精简 ')+folded+' 张 · 可恢复':mode?'手图精选':'原比例单页'].filter(Boolean).map(t=>element('span','',t)));
    $('export').disabled=!kept.length||busy||current.active;
    $('export').querySelector('span').textContent=busy?'处理中…':'导出 PDF'+(kept.length?'（'+kept.length+' 页）':'');
    show('share',files.shareable);
    $('share').disabled=$('export').disabled;
    $('remove').disabled=busy||current.active;$('change').disabled=busy||current.active;
    $('restore-all').disabled=busy||current.active;show('restore-all',excluded&&removed>0);
    $('empty-grid').textContent=excluded?'这里没有移出的页面。':removed?'所有页面已移出。可以到「已移出」里恢复。':'正在等待第一张课件…';
    show('empty-grid',!visible.length);show('note',!!visible.length);
    thumbnails();
  }
  async function resolveActive(item){
    if(!item?.active)return item;
    try{
      const state=await UI.call(item.tabId,'status');
      if(state.active&&state.id===item.id)return item;
    }catch(e){
      if(!/receiving end|no tab|not establish connection/i.test(e.message))return item;
    }
    // 浏览器恢复、崩溃或页面重载后，仅将已失联的会话转为可导出的历史记录。
    return (await Local.end(item.id,item.tabId,item.docId,'课程页已退出。保留了退出前写入的页面。'))||item;
  }
  async function select(id){
    if(loading||busy)return;
    loading=true;
    try{
      let s=await resolveActive(await Local.get(id));
      if(!s||(!s.active&&!s.count))throw Error('该课次已不存在，请刷新历史课件。');
      let loaded=await Local.pages(s.id),fallback='';
      if(!s.active&&!s.error&&!s.selectionDone&&s.stats?.pageChoice===1&&loaded.length>1&&!loaded.some(p=>p.learningExcluded)){
        show('lesson',false);show('intro',false);show('organize',true);
        try{
          const choices=await PadOrganize.chooseFor(s.stats,loaded,id=>Local.image(id),s.stats.ignore,(n,total)=>{
            $('organize').textContent='正在核对文字和图形　'+Math.round(100*n/total)+'%';
          });
          await Local.markSelection(s.id,choices);
        }catch{fallback='精简未完成，本次保留已有页面。';}
        s=await Local.get(id);loaded=await Local.pages(id);
        if(!s)throw Error('该课次已移除。');
      }
      if(current?.id!==s.id)$('gaps').open=false;
      files.clear();current=s;pages=loaded;excluded=false;
      records=records.map(x=>x.id===s.id?s:x);
      link.searchParams.set('lesson',s.id);history.replaceState(null,'',link);
      show('lesson',true);show('intro',false);show('error',false);
      setStatus(s.active?'课程正在记录。请回到视频页，点击课页结束记录。':s.error||fallback,s.error||fallback?'problem':'');
      sidebar();update();
    }finally{loading=false;show('organize',false);}
  }
  async function init(id,run=false){
    records=await Local.list();
    if(!records.length){
      current=null;files.clear();release();$('grid').replaceChildren();sidebar();
      show('intro',true);show('lesson',false);return;
    }
    const selected=records.find(s=>s.id===id);
    await select(selected?.id||records[0].id);
    if(run&&selected&&current?.id===id&&!current.active&&!current.error)await exportPDF();
    else if(id&&!selected)setStatus('未找到指定课次，已显示最近的记录。','problem');
  }
  async function change(rows){
    if(busy||loading||current.active||!rows.length)return;
    const sid=current.id,flag=!excluded;
    const keys=rows.map(p=>({id:p.id,excluded:flag}));
    try{
      loading=true;files.clear();show('share',false);show('download-link',false);
      await Local.exclude(keys);
      channel?.postMessage(sid);
      if(current.id!==sid)return;
      for(const p of rows)p.learningExcluded=flag;
      setStatus(flag?'已移出，仍可在「已移出」中恢复。':'已恢复到原来的时间位置。');
      update();
      if($('viewer').open){
        if(visible.length)await view(Math.min(viewIndex,visible.length-1));
        else $('viewer').close();
      }
    }catch(e){failure(e);}finally{loading=false;}
  }
  function clearViewer(){
    viewRound++;if(viewURL)URL.revokeObjectURL(viewURL);viewURL=null;
    $('original').removeAttribute('src');
  }
  async function view(i){
    const p=visible[i];if(!p)return;
    clearViewer();viewIndex=i;
    const n=viewRound;
    const image=await Local.image(p.id);
    if(n!==viewRound||visible[i]?.id!==p.id)return;
    viewURL=URL.createObjectURL(image);$('original').src=viewURL;
    $('position').textContent='第 '+(i+1)+' / '+visible.length+' 页';
    $('view-time').textContent='P'+p.part+'　'+time(p.sourceTime)+'　'+p.w+' × '+p.h;
    $('back').disabled=i===0;$('next').disabled=i+1>=visible.length;
    $('change').textContent=excluded?'恢复本页':'移出本页';
    if(!$('viewer').open)$('viewer').showModal();
  }
  function step(n){view(viewIndex+n).catch(failure);}
  async function exportPDF(){
    if(busy||loading||!current||current.active)return;
    const s=current;
    busy=true;files.clear();show('error',false);sidebar();update();
    try{
      // 避免另一个历史窗口改动后，用旧的页面列表导出。
      const rows=await Local.pages(s.id);
      pages=rows;const keep=rows.filter(p=>!p.learningExcluded);
      setStatus('正在整理课件…');
      const file=await CoursePDF.prepare(keep,(n,total)=>setStatus('生成 PDF　'+n+' / '+total+' 页'));
      files.prepare(file,UI.fileName(s));
      const details='共 '+keep.length+' 页，'+size(file.blob.size)+'。';
      setStatus('PDF 已生成，正在保存。');
      const state=await files.save();
      if(state==='saved')setStatus('已保存 PDF，'+details+(files.shareable?'点「分享 PDF」选择笔记应用。':'可从浏览器下载列表打开。'),'success');
      else if(state==='pending')setStatus('已发起下载，'+details+'请在下载列表核对，未保存时可手动重试。');
      else if(state==='cancelled')setStatus('已取消保存，候选图仍在。可重新保存。');
      else setStatus('PDF 已生成，'+details+'点「保存到本机」，再从下载列表打开。');
    }catch(e){
      const msg=e.name==='QuotaExceededError'?'磁盘空间不足，课件仍在。请腾出空间后重新导出。':UI.error(e);
      setStatus(msg,'problem');
    }finally{busy=false;sidebar();update();syncIfChanged();}
  }
  $('export').onclick=()=>exportPDF();
  $('share').onclick=async()=>{
    if(busy||loading||!files.shareable)return;
    busy=true;
    try{
      const sent=files.share();
      update();sidebar();await sent;
      setStatus('已交给系统分享，请在目标应用检查是否导入。','success');
    }catch(e){
      setStatus(e.name==='AbortError'?'已取消分享，PDF 仍可使用。':'系统未能分享，可从下载列表打开。');
    }finally{busy=false;update();sidebar();syncIfChanged();}
  };
  $('download-link').onclick=()=>{setStatus('请在下载列表确认 PDF 已保存，然后用笔记应用打开。');};
  let changed=false;
  function syncIfChanged(){
    if(!changed||busy||loading||!current)return;
    changed=false;files.clear();$('viewer').close();
    init(current.id).then(()=>setStatus('另一个窗口更新了课件，请按当前选页重新导出。')).catch(failure);
  }
  if(channel)channel.onmessage=e=>{if(e.data===current?.id){changed=true;syncIfChanged();}};
  $('remove').onclick=()=>{
    if(!current||busy||current.active)return;
    $('impact').textContent='将移除「'+UI.title(current)+'」'+part(current)+' 的 '+pages.length+' 张本地截图，包含已移出页。无法恢复。已导出的 PDF 不受影响。';
    $('confirm').showModal();
  };
  $('cancel').onclick=()=>$('confirm').close();
  $('accept').onclick=async()=>{
    $('confirm').close();
    try{await Local.remove(current.id);channel?.postMessage(current.id);files.clear();link.searchParams.delete('lesson');history.replaceState(null,'',link);await init();}
    catch(e){failure(e);}
  };
  $('retained').onclick=()=>{excluded=false;update();};
  $('omitted').onclick=()=>{excluded=true;update();};
  $('restore-all').onclick=()=>change(visible);
  $('viewer').onclose=clearViewer;
  $('close').onclick=()=>$('viewer').close();
  $('change').onclick=()=>change([visible[viewIndex]]);
  $('back').onclick=()=>step(-1);$('next').onclick=()=>step(1);
  $('viewer').addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft')step(-1);
    if(e.key==='ArrowRight')step(1);
  });
  window.addEventListener('pagehide',()=>{release();clearViewer();files.clear();});
  window.addEventListener('pageshow',e=>{if(e.persisted)init(current?.id).catch(failure);});
  window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue='';}});
  setInterval(async()=>{
    if(!current?.active||busy||loading||document.hidden||$('viewer').open)return;
    const sid=current.id;
    try{
      const s=await resolveActive(await Local.get(sid));
      if(current?.id!==sid||loading||busy)return;
      if(!s||!s.count&&!s.active){await init();return;}
      if(s.updated!==current.updated||!s.active)await select(sid);
    }catch(e){failure(e);}
  },2300);
  init(requested,auto).catch(failure);
})();
