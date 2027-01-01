'use strict';
// 为每个候选分配独立原图，单节自动收尾。
(()=>{
  const msg=(cmd,fields={})=>chrome.runtime.sendMessage({scope:'ke-ye-store',cmd,...fields}).then(r=>{
    if(!r?.ok)throw Error(r?.error||'本机存储没有应答。');return r.data;
  });
  const jpeg=(canvas,quality)=>{
    const image=canvas.toDataURL('image/jpeg',quality);
    if(!image.startsWith('data:image/jpeg;base64,'))throw Error('本次截图编码失败。');
    return Promise.resolve(image);
  };
  function previewOf(canvas){
    const c=Bili.canvas();c.width=Math.min(384,canvas.width);
    c.height=Math.round(c.width*canvas.height/canvas.width);
    c.getContext('2d',{alpha:false}).drawImage(canvas,0,0,c.width,c.height);
    return c.toDataURL('image/jpeg',.86);
  }
  let active=null,initializing=false,last=null,notice='';
  class Session {
    constructor(id,course,video,config){
      this.id=id;this.course=course;this.video=video;this.stopped=false;this.paused=false;
      this.count=0;this.pending=0;this.bytes=0;this.series=Promise.resolve();this.failure='';this.warn='';
      this.lastSample=-Infinity;this.wall=-Infinity;this.lastValidWall=0;
      this.pool=[];this.snapshot=null;this.low=Bili.canvas();this.low.width=KeYe.W;this.low.height=KeYe.H;
      this.context=this.low.getContext('2d',{willReadFrequently:true,alpha:false});
      if(!this.context)throw Error('当前页面无法初始化画面采样。');
      this.picker=new PadCandidates({
        density:'normal',ignore:config.ignore||null,
        copy:()=>{const shot=this.snapshot;this.snapshot=null;return shot;},
        release:canvas=>this.recycle(canvas),
        keep:(page,canvas)=>this.queue(page,canvas)
      });
      Object.assign(this.picker.stats,{videoTicks:0,backupTicks:0,maxPlayingGapMs:0,slowGaps:0,reviewRanges:[]});
      Object.assign(this.picker.stats,{pageChoice:1,padCandidates:2,gapCount:0,rateAtStart:video.playbackRate});
      if(config.density!=='normal')this.picker.stats.curated=1;
      if(config.ignore)this.picker.stats.ignore=config.ignore;
      this.onSeek=()=>{
        clearTimeout(this.seekTimer);
        this.picker.stats.seeks=(this.picker.stats.seeks||0)+1;
        this.separate();
      };
      // 暂停中连拖进度条时，只取最后落点。若马上继续播放，由帧回调接手。
      this.onSeeked=()=>{
        clearTimeout(this.seekTimer);
        this.seekTimer=setTimeout(()=>{
          this.seekTimer=null;
          if(!this.paused&&!this.stopped&&this.video?.paused&&!this.video.seeking)this.sampleNow();
        },230);
      };
      this.onEnd=()=>{
        if(this.stopped)return;
        if(!this.paused&&!this.video.seeking)this.sampleNow();
        this.complete('ended');
      };
      this.onPause=()=>{if(!this.paused&&!this.stopped&&!this.video?.seeking&&!this.seekTimer)this.sampleNow();};
    }
    recycle(canvas){
      if(!this.pool.length)this.pool.push(canvas);
      else canvas.width=canvas.height=0;
    }
    queue(page,canvas){
      if(this.failure)return;
      if(this.pending>=8)throw Error('本机写入速度跟不上，已保留写入成功的页面。');
      const meta={...page,w:canvas.width,h:canvas.height};
      const thumb=previewOf(canvas);
      // 只编码选中页。立即取出 JPEG，避免播放繁忙时等待空闲回调挤满写入队列。
      const encoding=jpeg(canvas,.95).then(image=>({image}),error=>({error}));
      this.pending++;
      this.series=this.series.then(async()=>{
        const {image,error}=await encoding;
        if(error)throw error;
        if(this.failure)return;
        const result=await msg('keep',{id:this.id,page:meta,image,thumb});
        this.count=result.count;this.bytes=result.bytes;
      }).catch(e=>{this.failure=Bili.errorText(e);queueMicrotask(()=>this.finish(this.failure));})
      .finally(()=>{this.pending--;});
    }
    hook(v){
      this.video=v;
      v.addEventListener('seeking',this.onSeek);v.addEventListener('seeked',this.onSeeked);
      v.addEventListener('ended',this.onEnd);
      v.addEventListener('pause',this.onPause);
      this.frameLoop();
    }
    unhook(){
      clearTimeout(this.seekTimer);this.seekTimer=null;
      const v=this.video;
      if(v&&this.frameID!=null)v.cancelVideoFrameCallback?.(this.frameID);
      this.frameID=null;
      v?.removeEventListener('seeking',this.onSeek);v?.removeEventListener('seeked',this.onSeeked);
      v?.removeEventListener('ended',this.onEnd);
      v?.removeEventListener('pause',this.onPause);
    }
    start(){
      this.hook(this.video);
      this.sampleNow();
      // 帧回调可能稀疏或停止。以共享时钟限流，只在进度确实前进后补取。
      // 35ms 是检查时间，不是保存图片的频率；暂停、缓冲时不复制画面。
      this.backup=setInterval(()=>this.tick(true),35);
      this.guard=setInterval(()=>this.check(),430);
    }
    tick(backup){
      const v=this.video;
      if(this.stopped||this.paused||!v||v.paused||v.ended||v.seeking||v.readyState<2)return;
      const elapsed=performance.now()-this.wall;
      // 5× 时按 35 ms 轮询，原先要等第三次检查才补帧，已跨过约 0.525 秒原片。
      // 给定时器相位偏差留余量。低倍速和主回调的节奏不变，两条路径仍共用同一个时间戳。
      const priority=v.playbackRate>=2&&v.playbackRate<=3.5;
      const backupDelay=priority||v.playbackRate>4?52:78;
      if(elapsed<(backup?backupDelay:45))return;
      // 两条路径都读原片 currentTime，不能把迟到的 mediaTime 当成用户向后拖动。
      const t=v.currentTime,delta=t-this.lastSample;
      if(!Number.isFinite(t)||delta<(priority ? .12 : .21))return;
      const stats=this.picker.stats;
      if(Number.isFinite(delta)){
        stats.maxPlayingGapMs=Math.max(stats.maxPlayingGapMs,Math.round(delta*1000));
        if(delta>.65)stats.slowGaps++;
        // 标记实际未观察到的原片区间。用户主动定位时 separate() 已重置 lastSample。
        if(delta>(priority ? .45 : .65)){
          const ranges=stats.reviewRanges;
          ++stats.gapCount;
          const gap={part:this.course.part,from:this.lastSample,to:t,ms:Math.round(delta*1000)};
          if(ranges.length<48)ranges.push(gap);
          else{
            stats.moreRanges=true;
            let k=0;
            for(let j=1;j<ranges.length;j++)if(ranges[j].ms<ranges[k].ms)k=j;
            if(gap.ms>ranges[k].ms)ranges[k]=gap;
          }
        }
      }
      if(backup)stats.backupTicks++;else stats.videoTicks++;
      this.sampleNow(false,t);
    }
    frameLoop(){
      if(this.stopped||!this.video?.requestVideoFrameCallback)return;
      this.frameID=this.video.requestVideoFrameCallback(()=>{
        if(this.stopped)return;
        this.frameLoop();
        this.tick(false);
      });
    }
    separate(){
      try{this.picker.flush(true);}catch(e){this.finish(Bili.errorText(e));}
      this.lastSample=-Infinity;
    }
    check(){
      if(this.stopped)return;
      try{
        const id=Bili.identity();
        if(!id||id.courseId!==this.course.courseId){this.complete('switched');return;}
        const next=Bili.player();
        if(!next||!Bili.ready(next)){
          this.warn=next?.seeking?'正在定位课程进度…':'等待播放器显示画面…';
          return;
        }
        if(next!==this.video){
          this.unhook();this.separate();this.hook(next);
        }
        if(this.paused)return;
        if(document.hidden){this.warn='课程页在后台，浏览器可能降低采样频率。';return;}
        if(next.paused&&!this.seekTimer&&!next.ended&&performance.now()-this.wall>440&&Math.abs(this.lastSample-next.currentTime)>.12)this.sampleNow();
        if(next.paused&&this.picker.recent&&!this.picker.recent.accepted&&performance.now()-this.wall>310){
          this.picker.accept(this.picker.recent);
        }
      }catch(e){this.finish(Bili.errorText(e));}
    }
    sampleNow(_=false,time=this.video?.currentTime){
      if(this.stopped||this.paused)return;
      try {
        if(!Bili.ready(this.video))return;
        const id=Bili.identity();
        if(!id||id.courseId!==this.course.courseId){this.complete('switched');return;}
        if(this.video.mediaKeys)throw Error('这段画面受保护，记录已停止。');
        this.wall=performance.now();this.lastSample=time;
        // 两次 drawImage(video) 之间解码器可能已经翻页。先固定一帧，再缩图检测和保存。
        // 只读视频纹理，不合成 DOM 弹幕、字幕轨、播放器控件或悬浮条。
        this.snapshot=Bili.draw(this.video,this.pool.pop()||Bili.canvas());
        try{
          this.context.drawImage(this.snapshot,0,0,KeYe.W,KeYe.H);
          const pixels=this.context.getImageData(0,0,KeYe.W,KeYe.H).data;
          this.picker.priority=true;
          this.picker.observe(pixels,time,id.part,this.course.section,false);
        }finally{
          if(this.snapshot){this.recycle(this.snapshot);this.snapshot=null;}
        }
        if(this.picker.lastValid===time){this.lastValidWall=this.wall;this.warn='';}
        else if(this.wall-this.lastValidWall>2600)this.warn='画面暂时为空，已跳过空白帧。';
      }catch(e){
        this.finish(Bili.errorText(e));
      }
    }
    async toggle(){
      if(!this.paused){this.paused=true;this.separate();await this.series;}
      else{this.paused=false;this.warn='';this.sampleNow();}
    }
    complete(kind){
      if(this.stopped)return this.done;
      this.picker.stats.closedBy=kind;
      return this.finish();
    }
    finish(reason=''){
      if(this.done)return this.done;
      this.stopped=true;
      this.unhook();clearInterval(this.guard);clearInterval(this.backup);
      this.done=(async()=>{
        try{
          if(!this.failure)this.picker.flush(true);
        }catch(e){this.failure=Bili.errorText(e);}
        this.pool.length=0;this.picker.history.length=0;
        await this.series;
        let result={count:this.count,id:this.id};
        try{result=await msg('finish',{id:this.id,reason:this.failure||reason,stats:this.picker.stats})||result;}
        catch(e){this.failure=Bili.errorText(e);}
        last={...result,finished:!!this.picker.stats.closedBy&&!this.failure&&!!result.count};notice=this.failure||reason;
        if(active===this)active=null;
        return {...result,error:this.failure,stats:this.picker.stats};
      })();
      return this.done;
    }
  }
  function status(preview=false){
    const s=active,v=s?.video||Bili.player(),course=s?.course||Bili.course();
    const ready=!!course&&Bili.ready(v);
    const state={active:!!s,closing:!!s?.stopped,hold:s?.paused||false,ended:!!v?.ended,playing:!!v&&!v.paused&&!v.ended,
      id:s?.id||last?.id,count:s?.count??last?.count??0,finished:!s&&!!last?.finished,bytes:s?.bytes||0,pending:s?.pending||0,
      course,ready,time:v?.currentTime||0,rate:v?.playbackRate||1,w:v?.videoWidth||0,h:v?.videoHeight||0,
      warn:s?.failure||s?.warn||notice,stats:s?.picker.stats};
    if(ready&&preview){
      try{state.preview=Bili.preview(v);}
      catch(e){state.warn=Bili.errorText(e);state.ready=false;}
    }
    return state;
  }
  async function control(q){
    if(q.cmd==='status')return status(!!q.preview);
    if(q.cmd==='start'){
      if(active||initializing)return status();
      initializing=true;
      try{
        const course=Bili.course(),video=Bili.player();
        if(!course||!Bili.ready(video))throw Error('先播放需要记录的 B 站视频。');
        Bili.preview(video); // 在创建课次前验证像素可读性。
        const {id}=await msg('begin',{course});
        try{
          if(Bili.identity()?.courseId!==course.courseId)throw Error('视频已切换，请重新开始。');
          active=new Session(id,course,video,q.config||{});
          last=null;notice='';active.start();
        }catch(e){await msg('finish',{id,reason:Bili.errorText(e)});active=null;throw e;}
        return status();
      }finally{initializing=false;}
    }
    if(!active||q.id!==active.id)throw Error('这节课已停止，请在历史课件中查看。');
    if(q.cmd==='stop'){
      if(!active.paused&&!active.stopped&&Bili.ready(active.video))active.sampleNow();
      return await active.finish();
    }
    if(q.cmd==='toggle')await active.toggle();
    else throw Error('操作无效。');
    return status();
  }
  chrome.runtime.onMessage.addListener((q,sender,reply)=>{
    if(sender.id!==chrome.runtime.id||q?.scope!=='ke-ye-live')return;
    control(q).then(data=>reply({ok:true,data}),e=>reply({ok:false,error:Bili.errorText(e)}));
    return true;
  });
  PadDock.mount({control,status,msg});
  addEventListener('pagehide',()=>active?.complete('page-exit'));
})();
