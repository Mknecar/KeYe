'use strict';
(()=>{
 const {$,time,call}=UI;
 let tabId,state=null,busy=false,ignore=null,drag=null,selecting=false,version=0,flash='',flashUntil=0,refreshing=false;
 const screen=$('screen'), mask=$('mask');
 const dock=$('dock-enabled');
 chrome.storage.local.get('dockEnabled').then(v=>{dock.checked=v.dockEnabled!==false;}).catch(()=>{dock.disabled=true;});
 dock.addEventListener('change',async()=>{
   try{await chrome.storage.local.set({dockEnabled:dock.checked});}
   catch{dock.checked=!dock.checked;say('暂时无法保存悬浮条设置。');}
 });
 const show=(id,yes)=>{$(id).hidden=!yes;};
 const put=(id,s)=>{if($(id).textContent!==s)$(id).textContent=s;};
 function hint(text,problem=false){put('hint',text);$('hint').classList.toggle('issue',problem);}
 function render(s) {
   state=s;
   const active=!!s.active,ready=!!s.ready,done=!!(s.finished&&s.id&&s.count&&!active);
   put('title',s.course?UI.title(s.course):'打开一节 B 站课程');
   $('title').title=s.course?.title||'';
   put('subtitle',s.course?UI.caption(s.course):'支持哔哩哔哩网页版');
   $('subtitle').title=$('subtitle').textContent;
   if(s.preview)$('live').src=s.preview;
   show('live',ready&&!!$('live').getAttribute('src'));show('empty',$('live').hidden);
   put('state',active?(s.hold?'记录暂停':s.ended?'本集已播完':s.playing?'记录中':'等待播放')+' · 候选 '+s.count+' 张':
     s.count?'候选 '+s.count+' 张':ready?'可以开始':'等待画面');
   $('signal').className=active?(s.hold?'held':'on'):ready?'ok':'';
   put('info',s.w?time(s.time)+'  /  '+Number((s.rate||1).toFixed(2))+'×  /  '+s.w+' × '+s.h:'');
   show('config',ready&&!active);show('actions',active);
   $('pause').disabled=busy||s.closing;put('pause',s.hold?'继续记录':'暂停记录');
   $('main').disabled=busy||s.closing||(!active&&!ready&&!done)||selecting;
   show('again',done&&ready);$('again').disabled=busy||selecting;
   show('pad-option',!selecting);
   put('main',busy?'处理中…':active?'结束并导出 PDF':done?'导出本节 PDF':s.count?'开始新记录':'开始记录');
   put('foot',active?'请让课程页保持在前台，收起工具条后会继续记录。':'原图保存在本机，去重后仍可恢复');
   if(selecting)hint('在画面上拖出不参与比较的区域，点「取消框选」可退出。');
   else if(Date.now()<flashUntil)hint(flash);
   else if(s.warn)hint(s.warn,true);
   else if(done)hint('上一次记录已自动收尾，导出后仍可调整选页。');
   else if(!s.course)hint('刚加载或更新过插件？刷新视频页后再打开。');
   else if(!ready)hint('请先播放视频，等第一张课件出现。');
   else if(s.hold)hint('已暂停截取，视频照常播放。');
   else if(active&&s.ended)hint('本集已播完，正在保存剩余画面。');
   else if(s.h<720)hint('当前片源低于 720p。小字较多时，建议先提高画质。',true);
   else if(active)hint('画面取自视频本身，时间和按钮不会印进 PDF。');
   else hint('按当前播放速度记录，无需下载视频。');
 }
 function say(s){flash=s;flashUntil=Date.now()+2200;hint(s);}
 async function refresh(){
   if(busy||refreshing||selecting||!tabId)return;
   refreshing=true;const v=version;
   try{
     const s=await call(tabId,'status',{preview:true});
     if(!busy&&version===v)render(s);
   }catch(e){if(!busy&&version===v)render({ready:false,active:false,warn:UI.error(e)});}
   finally{refreshing=false;}
 }
 async function openHistory(id='',auto=false){
   const url=new URL(chrome.runtime.getURL('review.html'));
   if(id)url.searchParams.set('lesson',id);
   if(auto)url.searchParams.set('export','1');
   await chrome.tabs.create({url:url.href});
   window.close();
 }
 async function act(cmd){
   if(!tabId||busy)return;
   busy=true;version++;flashUntil=0;
   render(state||{});
   try{
     const previous=state;
     const next=await call(tabId,cmd,{id:previous?.id,config:{density:$('density').value,ignore}});
     if(cmd==='stop'){
       if(next.count){await openHistory(next.id,!next.error);return;}
       throw Error(next.error||'这段还没有清晰的课件画面，请重新开始。');
     }
     if(cmd==='start'){selecting=false;ignore=null;paint();say('已开始。可以收起弹窗继续听课。');}
     render(next);
   }catch(e){flash=UI.error(e);flashUntil=Date.now()+4200;hint(flash,true);}
   finally{busy=false;if(state)render(state);await refresh();}
 }
 function paint(){
   const r=drag?.rect||ignore;mask.hidden=!r;
   if(r)Object.assign(mask.style,{left:100*r.x+'%',top:100*r.y+'%',width:100*r.w+'%',height:100*r.h+'%'});
   screen.classList.toggle('picking',selecting);
   put('ignore',selecting?'取消框选':ignore?'清除忽略区':'忽略动态区');
 }
 function point(e){
   const b=screen.getBoundingClientRect();
   const clamp=x=>Math.min(1,Math.max(0,x));
   return {x:clamp((e.clientX-b.left)/b.width),y:clamp((e.clientY-b.top)/b.height)};
 }
 $('ignore').onclick=()=>{
   if(ignore)ignore=null;else selecting=!selecting;
   drag=null;paint();render(state);
 };
 screen.onpointerdown=e=>{
   if(!selecting||e.button!==0)return;
   e.preventDefault();screen.setPointerCapture(e.pointerId);drag=point(e);
 };
 screen.onpointermove=e=>{
   if(!drag)return;
   const p=point(e);
   drag.rect={x:Math.min(p.x,drag.x),y:Math.min(p.y,drag.y),w:Math.abs(p.x-drag.x),h:Math.abs(p.y-drag.y)};
   paint();
 };
 screen.onpointerup=()=>{
   if(!drag)return;
   const r=drag.rect;drag=null;
   if(r&&r.w>.025&&r.h>.03&&r.w*r.h<=.55){ignore=r;selecting=false;paint();render(state);say('只在检测时忽略选区，导出保留完整画面。');}
   else{paint();hint('请框选小块区域，不能覆盖大半张课件。',true);}
 };
 screen.onpointercancel=()=>{drag=null;paint();};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&selecting){e.preventDefault();selecting=false;drag=null;paint();render(state);}});
 $('history').onclick=()=>openHistory(state?.id);
 $('main').onclick=()=>state?.finished&&state?.id&&state?.count&&!state?.active?openHistory(state.id,true):act(state?.active?'stop':'start');
 $('again').onclick=()=>act('start');
 $('pause').onclick=()=>act('toggle');
 chrome.tabs.query({active:true,currentWindow:true}).then(([tab])=>{
   tabId=tab?.id;
   if(!tabId){render({warn:'请从视频页打开插件。'});return;}
   refresh();setInterval(refresh,1250);
 }).catch(e=>render({warn:UI.error(e)}));
})();
