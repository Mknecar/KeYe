'use strict';
// 同一版面逐步完善时，桌面版给每次写入相同的 seq。Pad 沿用其判定，但每张有自己的存储键。
// family 只表示可比较，不是可以丢弃的依据。不会为暂停、缓冲或单一静帧重复写入。
class PadCandidates extends KeYe.Picker {
  constructor(options){
    let seq=0;
    super({...options,keep:(p,image)=>options.keep({...p,family:p.seq,seq:++seq},image)});
    this.priority=true;
    this.stats.rescued=0;
  }
  promoteBeforeCut(next){
    super.promoteBeforeCut(next);
    const r=this.recent;
    if(!next||!r||r.accepted||!r.priority)return;
    // 一个格子变色，紧接着另一个格子也变色。在 3.5× 下，单错示例可能只有一次取样。
    // 先保存这一张；是否重复由结束后的原图检查判断。忽略区、整屏转场和移动光点不触发。
    if(this.page&&r.sig.white&&this.page.sig.white&&this.cellAppears(this.page.sig.data,r.sig.data)){
      this.accept(r);this.stats.rescued++;return;
    }
    // 开始时显示时间很短的题干，以及翻页前只出现一次的实质性改写。
    // 避免将连续运动中的每一帧写盘。第一帧只在明显切换时保留。
    const after=KeYe.compare(r.sig,next,this.mask,true);
    if(!after.split)return;
    if(!this.page){
      if(this.stats.changes!==1||r.sig.edge<next.edge*.38)return;
    }else{
      const before=KeYe.compare(this.page.sig,r.sig,this.mask,true);
      if(before.same||before.split||before.clearedInk||r.sig.edge<this.page.sig.edge*.94)return;
      if(before.hot<7||before.add<4||before.loss<3||before.blocks>14||before.area>2800)return;
    }
    this.accept(r);this.stats.rescued++;
  }
  cellAppears(a,b){
    let n=0,x0=320,y0=180,x1=0,y1=0;
    for(let i=0,k=0;i<320*180;i++,k+=4){
      if(this.mask?.[i]||b[k]-Math.max(b[k+1],b[k+2])<108||a[k]-Math.max(a[k+1],a[k+2])>60)continue;
      const x=i%320,y=i/320|0;
      n++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      if(x1-x0>32||y1-y0>24)return false;
    }
    const w=x1-x0+1,h=y1-y0+1;
    if(w<5||h<5||n<w*h*.48)return false;
    for(let y=y0+1;y<y1;y++)for(let x=x0+1;x<x1;x++){
      const i=y*320+x,k=i*4;
      if(!this.mask?.[i]&&Math.max(b[k],b[k+1],b[k+2])<167)return true;
    }
    return false;
  }
}
