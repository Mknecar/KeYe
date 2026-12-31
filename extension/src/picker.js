'use strict';
/* 实时课件判定。用视频时间量停顿，用墙钟时间限制同步写入。
 * 不干预播放器速度。每个候选只保留一张原尺寸静帧。 */
const KeYe = (()=>{
  const W=320,H=180,N=W*H;
'use strict';
// 深色设备框上的异色笔迹可能只改变色相，明暗和墨量几乎不变。
// 仅在小范围内、同方向换色成笔时保存。移动指针通常同时出现相反方向的变化。
function inkShift(a,b,mask,metrics){
  if(metrics.changed<.006||metrics.changed>=.18||metrics.mean>=.085)return false;
  const before=a.data,after=b.data;
  let rising=0,falling=0,x0=320,x1=0,y0=180,y1=0;
  for(let i=0,k=0;i<320*180;i++,k+=4){
    if(mask?.[i])continue;
    const dr=after[k]-before[k],dg=after[k+1]-before[k+1],db=after[k+2]-before[k+2];
    if(Math.max(Math.abs(dr),Math.abs(dg),Math.abs(db))<52)continue;
    const r=before[k]-Math.max(before[k+1],before[k+2]);
    const s=after[k]-Math.max(after[k+1],after[k+2]);
    const blue=before[k+2]-Math.max(before[k],before[k+1]);
    const next=after[k+2]-Math.max(after[k],after[k+1]);
    if(s>50&&s-r>73||blue>50&&blue-next>73)rising++;
    else if(r>50&&r-s>73||next>50&&next-blue>73)falling++;
    else continue;
    const x=i%320,y=i/320|0;
    x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  const n=Math.max(rising,falling);
  return n>=5&&Math.min(rising,falling)<=Math.max(1,n*.22)&&x1-x0<=52&&y1-y0<=38&&(x1-x0+y1-y0>=5);
}
// 抽样缩到 320 × 180 后，6 像素的小数点可能只剩 1 像素。保留靠近原有文字的高反差单笔。
// 指针水平移动常在两处产生相反变化。先限制范围和方向，后处理再用 JPEG 局部检查鼠标。
function padDetail(a,b,mask,x0,x1,y0,y1,add,loss,hot){
  if(!hot||hot>24||x1-x0>13||y1-y0>14||Math.min(add,loss)>Math.max(add,loss)*.55)return false;
  let peak=0,near=0;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const i=y*320+x;
    peak=Math.max(peak,Math.abs(a.ink[i]-b.ink[i]));
  }
  if(peak<(hot===1?105:80))return false;
  for(let y=Math.max(0,y0-8);y<=Math.min(179,y1+8);y++){
    for(let x=Math.max(0,x0-10);x<=Math.min(319,x1+10);x++){
      if(x>=x0&&x<=x1&&y>=y0&&y<=y1)continue;
      const i=y*320+x;
      if(!mask?.[i]&&a.ink[i]>78&&b.ink[i]>78&&Math.abs(a.ink[i]-b.ink[i])<26&&++near>=4)return true;
    }
  }
  return false;
}

  const blankRatio=0.0005;
  function describe(data,mask) {
    // 亮底 / 暗底都按笔迹与底色的距离计。保留彩笔，不把等亮的红笔忽略掉。
    let light=0,used=0,hi=0,lo=0;
    for(let p=0;p<N;p+=3) {
      if(mask?.[p])continue;
      const k=p*4, lum=(data[k]+2*data[k+1]+data[k+2])/4;
      light+=lum;used++;
      if(lum>240) hi++;
      if(lum<14) lo++;
    }
    const white=light/Math.max(used,1)>125;
    const ink=new Uint8Array(N);
    let total=0,edge=0;
    for(let p=0;p<N;p++){
      if(mask?.[p]) continue;
      const i=p*4;
      const f=white?255-Math.min(data[i],data[i+1],data[i+2]):Math.max(data[i],data[i+1],data[i+2]);
      ink[p]=f;
      if(f>=36)total+=Math.min(f/110,1);
      if(p>W)edge+=Math.abs(f-ink[p-W]);
    }
    return {data,ink,white,total,edge,blank:(Math.max(lo,hi)/Math.max(used,1)>.999&&total<N*blankRatio)||edge===0};
  }
  // 只有小块变化两侧都紧邻稳定正文时，才按文字内部的改写处理。
  function insideText(a,b,x0,x1,y0,y1,mask){
    let left=0,right=0;
    for(let y=Math.max(0,y0-3);y<=Math.min(H-1,y1+3);y++){
      for(let x=Math.max(0,x0-15);x<=Math.min(W-1,x1+15);x++){
        const p=y*W+x;
        if(mask?.[p]||Math.min(a.ink[p],b.ink[p])<110||Math.abs(a.ink[p]-b.ink[p])>28)continue;
        if(x<x0-1)left++;else if(x>x1+1)right++;
      }
    }
    return left>=9&&right>=9;
  }
  // 逐行聚合同一处小改写。公式旁边同时展开的下一行不会拉大改写区域，
  // 两个高对比像素组成的小数点也要检查，但仍要求左右都有稳定正文。
  function editedGlyph(a,b,rows,mask){
    let top=0,left=W,right=0,count=0,solid=0;
    for(let y=0;y<=H;y++){
      const i=y*4;
      if(y<H&&rows[i]){
        if(!count)top=y;
        count+=rows[i];solid+=rows[i+1];
        left=Math.min(left,rows[i+2]);right=Math.max(right,rows[i+3]);
      }else if(count){
        if((count>=4||solid>=2)&&count<=110&&right-left<=26&&y-top<=13&&
           insideText(a,b,left,right,top,y-1,mask))return true;
        left=W;right=0;count=solid=0;
      }
    }
    return false;
  }
  function compare(a,b,mask,priority=false) {
    const d=PPTCore.comparisonMetrics(a.data,b.data,mask);
    let add=0,loss=0,hot=0, minX=W,maxX=0,minY=H,maxY=0, blocks=0;
    const tiles=new Uint8Array(40*23);
    let glyphRows;
    for(let p=0;p<N;p++) {
      const diff=b.ink[p]-a.ink[p];
      if(Math.abs(diff)<34)continue;
      const weight=Math.min(1,Math.abs(diff)/96);
      if(diff>0)add+=weight; else loss+=weight;
      const x=p%W,y=(p/W)|0;
      if(Math.abs(diff)>60){
        hot++;
        if(priority){
          glyphRows??=new Uint16Array(H*4);
          const i=y*4;
          if(!glyphRows[i]++)glyphRows[i+2]=x;
          if(Math.abs(diff)>145)glyphRows[i+1]++;
          glyphRows[i+3]=x;
        }
      }
      if(++tiles[(x>>3)+(y>>3)*40]===3)blocks++;
      if(x<minX)minX=x;if(x>maxX)maxX=x;
      if(y<minY)minY=y;if(y>maxY)maxY=y;
    }
    const mass=add+loss, area=Math.max(0,(maxX-minX+1)*(maxY-minY+1));
    // 小指针移动时，原位置消失的墨迹和新位置增加的墨迹接近。
    const pointer=mass<=48 && Math.abs(add-loss)<10 && blocks<=7;
    const tiny=(mass<8&&hot<7)||(mass<19&&area<40);
    const edit=priority&&(inkShift(a,b,mask,d)||padDetail(a,b,mask,minX,maxX,minY,maxY,add,loss,hot))||priority&&hot>=2&&(
      hot>=4&&mass>=4&&mass<=110&&maxX-minX<=26&&maxY-minY<=12&&insideText(a,b,minX,maxX,minY,maxY,mask)||
      editedGlyph(a,b,glyphRows,mask));
    const same=!edit&&d.changed<.18&&d.mean<.085&&(tiny||pointer||hot<3&&mass<32);
    // 少量临时数字、圈画与移动的标记属于同一版面。替换整句或擦除一片则换页。
    const erased=loss>Math.max(60,a.total*.022)&&loss>add*1.9&&(d.changed>.43||loss>a.total*.32);
    const replacement=loss>=55&&add>=40&&loss>add*.24&&d.changed>.42;
    // 稀疏的题干换成密集的下一张课件时，新增笔迹远大于擦除量；
    // 这里单独看上一页消失了多少，避免把整张旧页当作新图的草稿。
    const retired=d.changed>2.2&&loss>Math.max(95,a.total*.085);
    const split=edit||a.white!==b.white||erased||replacement||retired||d.changed>26||
      (loss>25&&add>22&&d.changed>.48&&loss>add*.38&&blocks>6);
    // 老师翻页前常先清空红笔图层。只丢失彩笔、原位露出白纸、正文还在且无新内容，
    // 才把干净底图视为重复。黑板擦除、替换文字、叠加新说明都不满足条件。
    let clearedInk=false;
    if(a.white&&b.white&&loss>=12&&loss<=a.total*.42&&add<=Math.min(8,3+loss*.01)&&d.changed<5){
      let removed=0,colourToWhite=0;
      for(let p=0;p<N;p++){
        if(a.ink[p]-b.ink[p]<34)continue;
        removed++;
        const k=p*4;
        const colour=Math.max(a.data[k],a.data[k+1],a.data[k+2])-Math.min(a.data[k],a.data[k+1],a.data[k+2]);
        if(colour>24&&b.ink[p]<34)colourToWhite++;
      }
      clearedInk=removed>=12&&colourToWhite/removed>=.80;
    }
    return {...d,add,loss,hot,blocks,same,split,edit,erased,area,clearedInk};
  }

  // 擦笔后，平行细线密集的图可能比带标记的版本更容易读。这里仅多留一张候选，
  // 由课后选页在高分辨率下辨别勾和文字。只在检测到清笔时检查，不增加逐帧开销。
  function hasTraces(s,mask){
    let rows=0,thickness=0;
    for(let y=0;y<=H;y++){
      let run=0;
      if(y<H)for(let i=y*W,end=i+W;i<end;i++){
        const k=4*i,r=s.data[k],g=s.data[k+1],b=s.data[k+2],hi=Math.max(r,g,b);
        if(!mask?.[i]&&hi<=203&&hi-Math.min(r,g,b)<48){
          if(++run>=20)break;
        }else run=0;
      }
      if(run>=20)thickness++;
      else{
        if(thickness>0&&thickness<=3&&++rows>=4)return true;
        thickness=0;
      }
    }
    return false;
  }

  // 只有原来是窄列表、正文完全没动、左侧新出现一个彩色标记，才单独保存干净底图。
  function marginCue(a,b,d){
    if(!a.white||!b.white||d.loss>3||d.add<14||d.add>180||d.area>350||d.blocks>8)return false;
    let left=W,right=0,marker=-1,colored=0,rows=0,gap=10;
    for(let y=22;y<H;y++){
      let n=0;
      for(let x=0;x<W;x++){
        const i=y*W+x;
        if(a.ink[i]>=105){left=Math.min(left,x);right=Math.max(right,x);n++;}
        if(b.ink[i]-a.ink[i]<34)continue;
        const k=i*4,r=b.data[k],g=b.data[k+1],v=b.data[k+2];
        if(Math.max(r,g,v)-Math.min(r,g,v)>=65){marker=Math.max(marker,x);colored++;}
      }
      if(n>=4){if(gap>=4)rows++;gap=0;}else gap++;
    }
    return rows>=3&&rows<=9&&right-left<W*.47&&colored>=14&&marker<left&&left-marker<22;
  }
  // 近邻保留完整小图签名，远处的回看用低分辨率指纹预筛，避免每帧扫描所有历史页。
  function fingerprint(s){
    const f=new Uint8Array(80*45);
    for(let y=0;y<H;y+=4)for(let x=0;x<W;x+=4){
      let sum=0;
      for(let j=0;j<4;j++)for(let i=0;i<4;i++)sum+=s.ink[(y+j)*W+x+i];
      f[(y>>2)*80+(x>>2)]=Math.round(sum/16);
    }
    return f;
  }
  function matchPrint(a,b){
    let total=0,hot=0;
    for(let i=0;i<a.length;i++){
      const d=Math.abs(a[i]-b[i]);total+=d;
      if(d>10)hot++;
      if(hot>9||total>1600)return false;
    }
    return true;
  }

  class Picker {
    constructor({keep,copy,release=()=>{},ignore=null,clock=()=>performance.now(),density='normal'}){
      this.keep=keep;this.copy=copy;this.release=release;this.clock=clock;
      this.mask=PPTCore.ignoreMask(ignore,W,H);
      this.dense=density==='dense';
      this.history=[];this.page=null;this.recent=null;this.lastTime=-Infinity;
      this.serial=0;this.latestSave=-Infinity;this.lastValid=-Infinity;
      this.stats={sampled:0,skippedBlank:0,changes:0,commits:0,duplicates:0,clearedInk:0};
    }
    // 故意不按绝对差异删页。板书增长优先更新当前页；擦除、换题、成段替换则另起一页。
    accept(r,forced=false){
      if(!r||r.accepted&&!forced)return;
      r.accepted=true;const s=r.sig;
      let old=this.page;
      const d=old?compare(old.sig,s,this.mask,r.priority):null;
      const cleanCopy=d?.clearedInk&&!d.edit&&!forced&&!this.dense;
      if(cleanCopy&&!hasTraces(s,this.mask)){this.stats.clearedInk++;return;}
      const age=old?r.t-old.start:0;
      const longerStep=old&&age>(this.dense?10:42)&&d.add>=(this.dense?110:520)&&old.last-old.start>=0;
      const boundary=!old||cleanCopy||d.split||longerStep||old.pinned&&!d.same||
        (this.dense?d.changed>0.85&&age>2.5:!d.same&&marginCue(old.sig,s,d));
      if(old&&d.same&&!forced&&!cleanCopy){
        this.stats.duplicates++;return;
      }
      if(boundary||forced){
        const fp=fingerprint(s);
        if(!forced&&!cleanCopy){
          const previous=this.history.findLast(m=>m.part===r.part && matchPrint(m.fp,fp)&&
            (m.sig?compare(m.sig,s,this.mask,r.priority).same:identicalPrint(m.fp,fp)));
          if(previous){
            this.stats.duplicates++;
            // 回看历史帧后新增的内容不能覆盖原先已经定稿的那一页。
            this.page={...previous,sig:s,pinned:true,start:r.t,last:r.t,duplicate:true};
            return;
          }
        }
        const page={seq:++this.serial,start:r.t,last:r.t,part:r.part,sig:s,fp,pinned:forced};
        this.page=page;this.history.push(page);
        if(this.history.length>48)this.history[this.history.length-49].sig=null;
        if(this.history.length>1500)this.history.shift();
      } else {
        old.sig=s;old.last=r.t;old.fp=fingerprint(s);
      }
      this.save(r);
    }
    save(r){
      if(!this.page||this.page.duplicate)return;
      const p=this.page;
      this.latestSave=this.clock();this.stats.commits++;
      this.keep({seq:p.seq,part:p.part,sourceTime:r.t,firstTime:p.start,manual:p.pinned,section:r.section},r.shot);
    }
    promoteBeforeCut(next){
      const r=this.recent;
      if(!r||r.accepted)return;
      if(r.samples>=2 || r.last-r.t>=.19){this.accept(r);return;}
      if(this.page){
        const d=compare(this.page.sig,r.sig,this.mask,r.priority);
        // 紧接硬切的单次公式修改（包括擦去一笔）未必有大片独立墨迹。
        if(d.edit&&next&&compare(r.sig,next,this.mask).split){this.accept(r);return;}
        if(d.clearedInk&&next&&hasTraces(r.sig,this.mask)&&compare(r.sig,next,this.mask).split){
          this.accept(r);return;
        }
        // 两次硬切之间可能只采到一次。检查是否有前后两页都没有的笔迹，
        // 不把两幅图叠加形成的渐变当成独立内容。
        if(r.priority&&next&&d.split&&r.sig.white===this.page.sig.white&&r.sig.white===next.white&&
           compare(r.sig,next,this.mask,true).split){
          let unique=0;
          for(let i=0;i<N;i++){
            if(this.mask?.[i])continue;
            if(r.sig.ink[i]>Math.max(this.page.sig.ink[i],next.ink[i])+75&&++unique>=54){
              this.accept(r);return;
            }
          }
        }
        // 单次出现的收尾批注也能留下。半透明转场、黑场不应盖掉清晰的上一页。
        if(!d.split&&d.add>10&&d.loss<d.add*.45&&r.sig.edge>=this.page.sig.edge*.94&&
           (!next||compare(r.sig,next,this.mask).split))this.accept(r);
      }
    }
    clearRecent(){if(this.recent)this.release(this.recent.shot);this.recent=null;}
    flush(forceLast=true){
      const r=this.recent;
      if(r&&!r.accepted){
        if(forceLast&&(!this.page||r.samples>=2||r.sig.edge>=this.page.sig.edge*.65)){
          this.accept(r);
        }else this.promoteBeforeCut(null);
      }
      this.clearRecent();this.page=null;this.lastTime=-Infinity;this.lastValid=-Infinity;
    }
    observe(data,t,part=1,section='',manual=false){
      if(!Number.isFinite(t))return;
      if(t<this.lastTime-.12||t-this.lastTime>4||this.recent&&this.recent.part!==part)this.flush();
      this.lastTime=t;
      this.stats.sampled++;
      const s=describe(data,this.mask);
      if(s.blank&&!manual) {
        this.stats.skippedBlank++;this.promoteBeforeCut(null);return;
      }
      if(manual&&s.blank)throw Error('当前是空白画面，请等课件出现后再补拍。');
      this.lastValid=t;
      const prev=this.recent;
      const delta=prev&&compare(prev.sig,s,this.mask,prev.priority||this.priority);
      if(prev&&delta.same&&!manual){
        prev.last=t;prev.samples++;
        if(!prev.accepted&&t-prev.t>=.19)this.accept(prev);
        return;
      }
      if(prev) {
        if(!prev.accepted&&t-prev.t>=.42)this.accept(prev);
        else this.promoteBeforeCut(s);
      }
      this.stats.changes++;
      this.clearRecent();
      const r={sig:s,t,last:t,part,section,shot:this.copy(),samples:1,accepted:false,priority:!!this.priority};
      this.recent=r;
      if(manual){this.accept(r,true);return;}
      // 连续书写时即使没有长停顿也保留阶段画面。高运动片段只做稀疏取样。
      const gap=this.clock()-this.latestSave;
      if(!this.page&&this.stats.sampled===1){return;}
      if(gap>2400&&this.page){
        const d=compare(this.page.sig,s,this.mask);
        if(!d.split&&d.add>=30&&d.loss<d.add*.32)this.accept(r);
        else if(gap>12000&&t-this.page.last>22)this.accept(r);
      }
    }
  }
  function identicalPrint(a,b){for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}
  return {Picker,W,H,compare,describe,fingerprint,matchPrint};
})();
