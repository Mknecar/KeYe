'use strict';
// 只在当前扩展隔离环境调用记录器。页面不能通过合成事件、消息桥或自定义 URL 控制课件。
const PadDock=(()=>{
  const css="*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}\n[hidden]{display:none!important}\n.dock{\n  --fg:#f4fffc;--light:#adf1d9;--faint:#bdd4d5;--panel:#102f36;\n  position:relative;display:flex;align-items:center;gap:3px;padding:5px;\n  background:var(--panel);color:var(--fg);border-radius:22px;\n  box-shadow:0 2px 5px #00161724,0 9px 24px #00181d36,inset 0 0 0 1px #d2fff929;\n  pointer-events:auto;user-select:none;-webkit-user-select:none;\n  font:500 15px/1.32 \"Microsoft YaHei UI\",\"PingFang SC\",system-ui,sans-serif;\n  -webkit-text-size-adjust:100%;font-variant-numeric:tabular-nums;direction:ltr;\n  white-space:nowrap;color-scheme:dark;letter-spacing:0;\n}\n.dock.right{flex-direction:row-reverse}\nbutton{\n  appearance:none;display:flex;position:relative;align-items:center;justify-content:center;\n  gap:6px;font:inherit;line-height:1.2;background:transparent;border:0;color:inherit;\n  margin:0;border-radius:15px;height:46px;min-width:46px;cursor:pointer;touch-action:manipulation;\n  padding:0 13px;white-space:nowrap;\n}\nbutton:focus-visible{outline:3px solid #ffd472;outline-offset:-3px}\nbutton:disabled{opacity:.58;cursor:wait}\n.mode{color:var(--light);box-shadow:inset 0 0 0 1px #adf1d940}\n.mode svg{width:15px;height:15px}\nsvg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linejoin:round;stroke-linecap:round;flex:none}\n.grip{padding:0;touch-action:none;cursor:grab;border-radius:17px}\n.grip svg{width:28px;height:28px;stroke:none}\n.grip:active{cursor:grabbing}\n.light{width:11px;height:11px;background:#ff786b;box-shadow:0 0 0 2px var(--panel);border-radius:50%;position:absolute;right:3px;top:3px}\n.hold .light,.warn .light{background:#ffd06b}\n.done .light{background:var(--light)}\n.dock:not(.open){padding:2px;border-radius:19px}\n.dock:not(.open) .body{display:none}\n.body{display:flex;gap:5px;align-items:center}\n.reading{display:flex;flex-direction:column;gap:1px;min-width:87px;padding:0 12px 0 9px;position:relative}\n.reading::after{content:\"\";position:absolute;top:3px;bottom:3px;right:0;border-right:1px solid #d2fff930}\n.reading strong{font-size:14px;font-weight:650;color:var(--fg);display:flex;align-items:center;gap:6px}\n.reading small{color:var(--faint);font-size:12px;font-weight:450;line-height:17px}\n.primary{background:var(--light);color:#062f2d;font-weight:650;padding:0 16px}\n.open .grip{background:#20444b}\n.open .grip .light{display:none}\n.recording .reading strong::before{content:\"\";width:7px;height:7px;border-radius:50%;background:#ff786b}\n.recording.hold .reading strong::before,.recording.warn .reading strong::before{background:#ffd06b}\n.dock.narrow .body{gap:2px}\n.narrow .reading{min-width:0;padding-inline:5px 9px}\n.narrow .reading strong{font-size:13px}\n.narrow button:not(.grip){padding-inline:10px;font-size:14px}\n.narrow button:not(.grip) svg{display:none}\n.dock.stack .body{display:grid;grid-template-columns:auto auto;gap:3px}\n.stack .reading{grid-column:1/-1;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;min-height:30px}\n.stack .reading::after{display:none}\n.stack .mode{grid-column:1/-1;height:40px}\n.dock.narrow .reading:not([hidden])+.mode:not([hidden]){height:40px;grid-column:1/-1}\n.dock.narrow .body:has(.reading:not([hidden])+.mode:not([hidden])){display:grid;grid-template-columns:auto auto}\n.narrow .body:has(.mode:not([hidden])) .reading{grid-column:1/-1;flex-direction:row;gap:8px;justify-content:space-between}\n.dock.stack{align-items:flex-start}\n.tip{position:absolute;top:calc(100% + 8px);left:0;white-space:normal;min-width:165px;\n  background:#102f36;color:#fff6d7;box-shadow:0 3px 12px #00161736;border-radius:13px;\n  line-height:1.55;font-size:13px;padding:9px 13px;pointer-events:none}\n.right .tip{right:0;left:auto}\n.above .tip{bottom:calc(100% + 8px);top:auto}\n@media(hover:hover){button:enabled:hover{background:#27515a}.primary:enabled:hover{background:#c0ffe6}}\nbutton:enabled:active{filter:brightness(.86)}\n@media(prefers-reduced-motion:no-preference){.open .body{animation:enter .14s ease-out}@keyframes enter{from{opacity:.25;transform:translateY(2px)}}}\n";
  const glyphs={
    book:[['M2 5.5Q2 4 3.5 4H11V21H3.5Q2 21 2 19.5Z','#9de8cd'],['M12.5 4.5 20.5 2.5Q22 2 22 3.7V17Q22 18.5 21 18.8L12.5 21Z','#f6ffff'],['M15 3.8 18.5 3V10L16.7 9 15 10.7Z','#f9ca5d'],['M4.5 9H9V10.3H4.5ZM4.5 12H9V13.3H4.5ZM4.5 15H8V16.3H4.5Z','#006d66']],
    start:'M12 3a9 9 0 1 0 .001 0M12 9a3 3 0 1 0 .001 0',
    pause:'M8 5v14M16 5v14',resume:'M6.5 4 19 12 6.5 20Z',
    finish:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    mode:'M3 8h17l-4-4M21 16H4l4 4',
    history:'M3 12a9 9 0 1 0 3-6.6L3 8m0-5v5h5m4-1v5l3 2'
  };
  function icon(name){
    const ns='http://www.w3.org/2000/svg';
    const el=document.createElementNS(ns,'svg');
    el.setAttribute('viewBox','0 0 24 24');el.setAttribute('aria-hidden','true');
    for(const [d,color] of (Array.isArray(glyphs[name])?glyphs[name]:[[glyphs[name]]])){
      const p=document.createElementNS(ns,'path');
      p.setAttribute('d',d);if(color)p.setAttribute('fill',color);el.append(p);
    }
    return el;
  }
  function node(tag,cls=''){
    const n=document.createElement(tag);n.className=cls;return n;
  }
  function put(n,text){if(n.textContent!==text)n.textContent=text;}
  function label(n,name,text){
    if(n.dataset.glyph!==name||n.textContent!==text){
      n.dataset.glyph=name;n.replaceChildren(icon(name),document.createTextNode(text));
    }
  }
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function mount({control,status,msg}){
    const host=node('div'),root=host.attachShadow({mode:'closed'});
    const sheet=new CSSStyleSheet();sheet.replaceSync(css);root.adoptedStyleSheets=[sheet];
    const dock=node('div','dock'),grip=node('button','grip'),light=node('i','light');
    host.style.cssText='all:initial!important;box-sizing:border-box!important;position:fixed!important;inset:auto!important;top:0!important;left:0!important;width:max-content!important;height:max-content!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;background:transparent!important;padding:0!important;overflow:visible!important;z-index:2147483647!important;pointer-events:none!important;transform-origin:0 0!important;';
    const body=node('div','body'),readout=node('div','reading'),title=node('strong'),count=node('small');
    const secondary=node('button'),primary=node('button','primary'),tip=node('div','tip');
    const mode=node('button','mode');
    let density='curated';
    dock.setAttribute('role','group');dock.setAttribute('aria-label','课页');
    grip.title='点按展开或收起，拖动换边';
    grip.append(icon('book'),light);
    tip.setAttribute('role','status');tip.hidden=true;
    readout.append(title,count);body.append(readout,mode,secondary,primary);dock.append(grip,body,tip);root.append(dock);
    let enabled=true,expanded=false,busy=false,drag=null,side='right',level=.68,blockUntil=0;
    let state=null,lastState='',bounds=null,video=null,queued=0,interval=0,foldTimer=0,tipTimer=0,openedId=null;
    const viewport=window.visualViewport;
    const observer=new ResizeObserver(()=>schedule());
    function setVideo(v){
      if(video===v)return;
      observer.disconnect();video=v;
      if(v)observer.observe(v);
    }
    function draw(s){
      state=s;
      const finished=s.finished&&openedId!==s.id;
      const key=JSON.stringify([s.id,s.active,s.closing,s.hold,s.ready,s.playing,s.ended,s.count,s.warn,finished,expanded,busy,density]);
      if(key===lastState)return;
      lastState=key;
      const caution=!!s.warn,live=s.active;
      dock.classList.toggle('open',expanded);
      dock.classList.toggle('recording',live);
      dock.classList.toggle('hold',s.hold);
      dock.classList.toggle('warn',caution);
      dock.classList.toggle('done',!live&&!!s.count&&!caution);
      light.hidden=!live&&!s.count&&!caution;
      grip.setAttribute('aria-label',expanded?'收起课页':'展开课页');
      grip.setAttribute('aria-expanded',String(expanded));
      readout.hidden=!live&&!s.count&&!caution;
      mode.hidden=!!live||!!s.closing;
      mode.disabled=busy;
      label(mode,'mode',density==='curated'?'手图精选':'精简动画');
      mode.title='下一份课件的选页方式，点按切换';
      mode.setAttribute('aria-label','新记录使用'+mode.textContent+'，点按切换');
      put(title,live?(s.closing?'正在收尾':s.hold?'已暂停':s.ended?'已播完':caution?'请留意':s.playing?'记录中':'等待播放'):caution?'记录中断':'已保存');
      put(count,'候选 '+s.count+' 张');
      label(secondary,live?(s.hold?'resume':'pause'):finished?'start':'history',live?(s.hold?'继续':'暂停'):finished?'新记录':'历史课件');
      label(primary,live||finished?'finish':'start',busy?'处理中…':live?'结束导出':finished?'导出课件':s.count?'新记录':'开始记录');
      primary.disabled=busy||s.closing||(!s.ready&&!live&&!finished);
      secondary.disabled=busy||s.closing;
    }
    function message(s,duration=5000){
      clearTimeout(tipTimer);tip.hidden=!s;put(tip,s||'');
      if(s)tipTimer=setTimeout(()=>{tip.hidden=true;},duration);
      schedule();
    }
    function place(forceTop=false){
      if(document.hidden||!enabled||!video?.isConnected){host.remove();return;}
      const r=video.getBoundingClientRect(),vx=viewport?.offsetLeft||0,vy=viewport?.offsetTop||0;
      const left=Math.max(vx,r.left),top=Math.max(vy,r.top),right=Math.min(vx+(viewport?.width||innerWidth),r.right);
      const bottom=Math.min(vy+(viewport?.height||innerHeight),r.bottom);
      let scale=Math.max(1,1/(viewport?.scale||1));
      if(right-left<Math.min(148*scale,185)||bottom-top<64*scale){host.remove();return;}
      const fullscreen=document.fullscreenElement;
      const target=fullscreen&&fullscreen.tagName!=='VIDEO'&&fullscreen.contains(video)?fullscreen:document.documentElement;
      if(host.parentNode!==target||forceTop){
        if(host.matches(':popover-open'))host.hidePopover();
        target.append(host);
        try{host.popover='manual';host.showPopover();}
        catch{host.removeAttribute('popover');}
      }
      const width=(right-left)/scale;
      const sideRight=side==='right';
      dock.classList.toggle('right',sideRight);
      dock.classList.toggle('narrow',width<400);
      dock.classList.toggle('stack',width<306);
      const dw=dock.offsetWidth,dh=dock.offsetHeight;
      scale=Math.min(scale,(right-left-8)/dw,(bottom-top-6)/dh);
      const pad=Math.min(14*scale,(right-left-dw*scale)/2,(bottom-top-dh*scale)/2);
      const x0=left+pad,x1=right-pad-dw*scale,y0=top+pad,y1=bottom-pad-dh*scale;
      let x=sideRight?x1:x0,y=y0+Math.max(0,y1-y0)*level;
      const centerX=(sideRight?dw-25:25)*scale;
      if(drag?.moved){x=clamp(drag.x-centerX,x0,x1);y=clamp(drag.y-25*scale,y0,y1);}
      bounds={top:y0,bottom:y1,mid:(left+right)/2,scale,x,y};
      tip.style.width=Math.min(300,Math.max(165,(right-left-2*pad)/scale))+'px';
      dock.classList.toggle('above',y-top>bottom-y-dh*scale);
      host.style.setProperty('transform','translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0) scale('+scale+')','important');
    }
    function refresh(top=false){
      if(document.hidden||!enabled){host.remove();return;}
      try{
        if(!chrome.runtime.id){suspend();return;}
        const s=status(),v=s.course?Bili.player():null;
        const alert=s.warn&&s.warn!==state?.warn&&!!(s.active||state?.active);
        setVideo(v);
        draw(s);place(top);
        if(alert)message(s.warn);
      }catch{host.remove();}
    }
    function schedule(){
      if(queued||document.hidden)return;
      queued=requestAnimationFrame(()=>{queued=0;place();});
    }
    function setOpen(on){
      clearTimeout(foldTimer);expanded=on;
      if(on)msg('dailyUpdate').then(s=>{
        if(expanded&&!state?.warn&&!busy&&['saved','requested'].includes(s?.status)&&s.latest){
          message('课页 '+s.latest+' · '+(s.status==='saved'?'已下载':'已请求下载')+'，请在历史课件查看更新说明',4000);
        }
      }).catch(()=>{});
      if(!on)message('');
      else if(state?.warn)message(state.warn);
      refresh();
      if(on&&state?.active&&!state.hold&&!state.warn)foldSoon(5500);
    }
    function foldSoon(delay=2000){
      clearTimeout(foldTimer);
      foldTimer=setTimeout(()=>{if(!busy&&!drag)setOpen(false);},delay);
    }
    async function action(e,main){
      if(!e.isTrusted||busy||!expanded||!state||drag)return;
      if(main==='mode'){
        if(state.active||state.closing)return;
        density=density==='curated'?'normal':'curated';
        refresh();
        message(density==='curated'?'新记录优先留完整图和独立标注':'新记录沿用原来的动画精简规则',2300);
        return;
      }
      const cmd=state.active?(main?'stop':'toggle'):state.finished&&openedId!==state.id?(main?'export':'start'):(main?'start':'history');
      const id=state.id;
      clearTimeout(foldTimer);message('');busy=true;refresh();
      try{
        if(cmd==='history'){await msg('openReview',{});setOpen(false);return;}
        if(cmd==='export'){await msg('openReview',{id,auto:true});openedId=id;setOpen(false);return;}
        const s=await control({cmd,id,config:{density}});
        if(cmd==='start'&&s.active)density='curated';
        if(cmd==='stop'){
          if(!s.count)throw Error(s.error||'还没有清晰画面，这次没有生成 PDF。');
          await msg('openReview',{id:s.id,auto:!s.error});
          setOpen(false);
        }else if(!s.hold)foldSoon();
      }catch(err){message(Bili.errorText(err));}
      finally{busy=false;refresh();}
    }
    // Android 滑动后的第一次轻触可能只发 pointerup，没有 click。按下和松开必须在同一按钮内，
    // 且没有超过移动阈值。用 touchend 取消兼容鼠标事件，防止收起后点穿到底下的播放器。
    const touchClick=e=>e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents;
    function bind(button,main){
      let down=null;
      button.onpointerdown=e=>{
        if(e.isTrusted&&e.pointerType==='touch'&&e.isPrimary&&!button.disabled)
          down={id:e.pointerId,x:e.clientX,y:e.clientY};
      };
      button.onpointermove=e=>{
        if(down?.id===e.pointerId&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>10*(bounds?.scale||1))down=null;
      };
      button.onpointercancel=()=>{down=null;};
      button.onpointerup=e=>{
        if(!e.isTrusted||!down||down.id!==e.pointerId)return;
        const start=down;down=null;
        const box=button.getBoundingClientRect();
        if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom||
           Math.hypot(e.clientX-start.x,e.clientY-start.y)>10*(bounds?.scale||1))return;
        action(e,main);
      };
      button.onclick=e=>{if(!touchClick(e))action(e,main);};
    }
    bind(mode,'mode');bind(secondary,false);bind(primary,true);
    grip.onpointerdown=e=>{
      if(!e.isTrusted||!e.isPrimary||e.button!==0||!bounds)return;
      clearTimeout(foldTimer);blockUntil=0;
      drag={id:e.pointerId,x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY,moved:false};
      grip.setPointerCapture(e.pointerId);
    };
    grip.onpointermove=e=>{
      if(!drag||e.pointerId!==drag.id||!e.isTrusted)return;
      const d=drag;
      if(!d.moved&&Math.hypot(e.clientX-d.x0,e.clientY-d.y0)<7*(bounds?.scale||1))return;
      d.moved=true;d.x=e.clientX;d.y=e.clientY;schedule();
    };
    grip.onpointerup=e=>{
      if(!drag||e.pointerId!==drag.id||!e.isTrusted)return;
      const d=drag;drag=null;
      if(d.moved&&bounds){
        blockUntil=performance.now()+420;
        side=e.clientX>bounds.mid?'right':'left';
        level=clamp((e.clientY-bounds.top-25*bounds.scale)/Math.max(1,bounds.bottom-bounds.top),0,1);
        chrome.storage.local.set({dockPosition:{side,level}}).catch(()=>{});
      }else if(e.pointerType==='touch')setOpen(!expanded);
      schedule();
    };
    grip.onlostpointercapture=grip.onpointercancel=()=>{if(drag){drag=null;blockUntil=performance.now()+420;schedule();}};
    grip.onclick=e=>{if(e.isTrusted&&!touchClick(e)&&performance.now()>blockUntil)setOpen(!expanded);};
    dock.addEventListener('touchend',e=>{if(e.cancelable)e.preventDefault();},{passive:false});
    dock.oncontextmenu=e=>e.preventDefault();
    for(const name of ['pointerdown','pointerup','pointermove','click','dblclick','touchstart','touchend','keydown','keyup']){
      dock.addEventListener(name,e=>{e.stopPropagation();if(e.key==='Escape')setOpen(false);});
    }
    document.addEventListener('pointerdown',e=>{
      if(expanded&&!busy&&!e.composedPath().includes(host)&&e.isTrusted)setOpen(false);
    },true);
    function preferences(p){
      if('dockEnabled' in p)enabled=p.dockEnabled!==false;
      if(p.dockPosition&&!drag){
        side=p.dockPosition.side==='left'?'left':'right';
        if(Number.isFinite(p.dockPosition.level))level=clamp(p.dockPosition.level,0,1);
      }
      refresh();
    }
    function suspend(){
      clearInterval(interval);interval=0;clearTimeout(foldTimer);clearTimeout(tipTimer);
      cancelAnimationFrame(queued);queued=0;drag=null;setVideo(null);host.remove();
    }
    function resume(){
      if(!interval)interval=setInterval(()=>refresh(),850);
      refresh();
    }
    chrome.storage.onChanged.addListener((changes,area)=>{
      if(area==='local')preferences(Object.fromEntries(Object.entries(changes).map(([k,v])=>[k,v.newValue])));
    });
    chrome.storage.local.get(['dockPosition','dockEnabled']).then(preferences).catch(()=>{}).finally(resume);
    addEventListener('pagehide',suspend);
    addEventListener('pageshow',resume);
    addEventListener('resize',schedule,{passive:true});
    addEventListener('scroll',schedule,{passive:true,capture:true});
    viewport?.addEventListener('resize',schedule);
    viewport?.addEventListener('scroll',schedule);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else resume();});
    document.addEventListener('fullscreenchange',()=>{drag=null;refresh(true);schedule();});
  }
  return {mount};
})();
