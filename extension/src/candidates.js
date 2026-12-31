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
}
