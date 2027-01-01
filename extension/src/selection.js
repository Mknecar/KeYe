'use strict';
// 仅在课次结束后分析已保存的画面。这里产生可恢复的建议，不写入或删除图像。
const SheetChoice=(()=>{
  const W=640,H=360,N=W*H,TOP=38*W,START=44*W;
  const mask=(v)=>{const a=new Uint8Array(N);if(v&&[v.x,v.y,v.w,v.h].every(Number.isFinite)){
    const x=Math.max(0,Math.floor(v.x*W)),right=Math.min(W,Math.ceil((v.x+v.w)*W));
    for(let y=Math.max(0,Math.floor(v.y*H));y<Math.min(H,Math.ceil((v.y+v.h)*H));y++)a.fill(1,y*W+x,y*W+right);
  }return a;};
  function measure(pixels,ignore){
    if(pixels.length!==N*4&&pixels.length!==N*3)throw Error('课件分析尺寸不符');
    const skip=ignore?mask(ignore):null,channels=pixels.length/N;
    const lum=new Uint8Array(N),chroma=new Uint8Array(N),ink=new Uint8Array(N),edge=new Uint8Array(N);
    const head=new Uint8Array(TOP),vivid=new Uint8Array(N),coloredText=new Uint8Array(N),lines=new Uint16Array(W),rows=new Uint16Array(H);
    const red=new Uint8Array(N),tint=new Int8Array(N);
    let white=0,printed=0,stroke=0,header=0,strong=0,straight=0,x0=W,x1=0,used=0;
    for(let i=0,k=0;i<N;i++,k+=channels){
      if(skip?.[i]){lum[i]=255;continue;}
      const r=pixels[k],g=pixels[k+1],b=pixels[k+2];
      const l=(r+2*g+b)>>2,c=Math.max(r,g,b)-Math.min(r,g,b);
      lum[i]=l;chroma[i]=c;
      if(r>g&&r>b)red[i]=r-Math.max(g,b);
      tint[i]=(g-b)>>1;
      if(l>235)white++;
      used++;
      if(l<170||c>85){ink[i]=1;if(i<TOP){head[i]=1;header++;}else if(i>=START)stroke++;}
    }
    for(let y=44;y<H;y++){
      let length=0;
      for(let x=0;x<W;x++){
        const i=y*W+x,l=lum[i],c=chroma[i];
        if(l<205&&c>102){strong++;vivid[i]=1;}
        // 彩色说明和公式也算正文。看左右紧邻白底的窄笔画，避免整块色带、长导线被当成字。
        if(c>56&&l<183&&x>=2&&x<W-2&&Math.max(lum[i-2],lum[i+2])>222)coloredText[i]=1;
        // 大块高亮和长导线不是正文。统计明暗交界处的深色笔画。
        if(x>=2&&x<W-2&&l<158&&c<58&&Math.max(lum[i-2],lum[i-1],lum[i+1],lum[i+2])>l+48){
          edge[i]=1;printed++;rows[y]++;if(x<x0)x0=x;if(x>x1)x1=x;
        }
        if(l<221&&(c>19||l<121)){length++;lines[x]++;}
        else{
          if(length>=60)straight+=length;length=0;
          if(lines[x]>=55)straight+=lines[x];lines[x]=0;
        }
      }
      if(length>=60)straight+=length;
    }
    for(const n of lines)if(n>=55)straight+=n;
    const bands=[];
    for(let y=44;y<H;y++)if(rows[y]>=6){
      const last=bands[bands.length-1];
      if(last&&last.end+3>=y)last.end=y;else bands.push({start:y,end:y});
    }
    const width=Math.max(0,x1-x0+1);
    const clean=white>used*.66&&header>=100&&header<5400&&printed>=420&&printed<16500;
    // 纯彩色题干可能完全没有黑字。与原有框图判据分开，仍要求浅色背景和稳定标题。
    const paper=white>used*.73&&header>=100&&header<5400&&stroke>=450&&stroke<30000;
    const diagram=clean&&width>W*.37&&straight>=700;
    const outline=clean&&strong<550&&straight<260&&width<=W*.44&&bands.length>=3&&bands.length<=9&&
      bands.every((b,i)=>b.end-b.start<=25&&(!i||b.start-bands[i-1].end>=10));
    return {head,header,ink,edge,printed,stroke,strong,vivid,coloredText,straight,diagram,outline,width,bands:bands.length,clean,
      margin:x0,guide:outline?guideMark(vivid,strong,bands,x0,pixels,channels):null,
      pixels:diagram?pixels:null,tones:paper?{lum,red,chroma,tint}:null};
  }
  // 左侧紧邻条目的单个彩色图标。单凭页数、片头时间或正文相似不能认作章节导航。
  function guideMark(vivid,count,lines,margin,pixels,channels){
    if(count<60)return null;
    let x=W,y=H,right=0,bottom=0,r=0,g=0,b=0;
    for(let p=START;p<N;p++)if(vivid[p]){
      const u=p%W,v=p/W|0,k=p*channels;
      x=Math.min(x,u);right=Math.max(right,u);y=Math.min(y,v);bottom=Math.max(bottom,v);
      r+=pixels[k];g+=pixels[k+1];b+=pixels[k+2];
    }
    const w=right-x+1,h=bottom-y+1;
    if(right>=margin||margin-right>38||w>32||h>32||Math.abs(w-h)>4||count<w*h*.38)return null;
    const row=lines.findIndex(l=>l.start<=(y+bottom)/2&&l.end>=(y+bottom)/2);
    if(row<0)return null;
    return {x,w,h,row,r:r/count,g:g/count,b:b/count,rows:lines.map(l=>(l.start+l.end)/2)};
  }
  function nestedGuide(first,next){
    if(!first?.opening||!next?.followed||first.keys.length!==1||next.summary||sameHeading(first.f,next.f))return false;
    const a=first.mark,b=next.mark;
    return a&&b&&a.row>0&&b.row===0&&a.rows.length===b.rows.length&&
      a.rows.every((y,i)=>Math.abs(b.rows[i]-y)<12)&&Math.abs(a.x-b.x)<12&&
      Math.abs(a.w-b.w)+Math.abs(a.h-b.h)<=5&&Math.abs(a.r-b.r)+Math.abs(a.g-b.g)+Math.abs(a.b-b.b)<65;
  }
  function near(a,i){
    return a[i-1]||a[i+1]||a[i-W]||a[i+W]||a[i-W-1]||a[i-W+1]||a[i+W-1]||a[i+W+1];
  }
  function sameHeading(a,b){
    if(Math.min(a.header,b.header)<100||Math.min(a.header,b.header)<.94*Math.max(a.header,b.header))return false;
    let overlap=0,delta=0;
    for(let i=0;i<TOP;i++){
      if(a.head[i]&&b.head[i])overlap++;
      else if(a.head[i]&&!near(b.head,i)||b.head[i]&&!near(a.head,i))delta++;
    }
    return overlap>=.94*Math.max(a.header,b.header)&&delta<=Math.max(7,Math.min(a.header,b.header)*.009);
  }
  function distance(a,b){
    let common=0,shared=0,gone=0,added=0,peak=0,band=0,rolling=0,tile=0,switched=0;
    const letters=new Uint16Array(H);
    let colorBand=0,colorRow=0,windowInk=0;
    let isolated=0,xMin=W,xMax=0,yMin=H,yMax=0;
    const removed=new Uint16Array(H),tiles=new Uint16Array(20*15);
    for(let y=44;y<H;y++){
      for(let x=0;x<W;x++){
        const i=y*W+x;
        if(a.vivid[i]!==b.vivid[i])switched++;
        if(a.coloredText[i]&&!b.ink[i]&&!near(b.ink,i))letters[y]++;
        if(a.ink[i]&&b.ink[i])shared++;
        if(a.edge[i]&&b.edge[i])common++;
        else if(a.edge[i]&&!near(b.edge,i)){
          gone++;removed[y]++;
          const j=Math.floor(y/24)*20+(x>>5);tile=Math.max(tile,++tiles[j]);
        }else if(b.edge[i]&&!near(a.edge,i))added++;
        // 区分图内色块切换和另外一处很短的黑字改动。高亮底上的文字变浅不算换字。
        if((a.edge[i]&&!b.ink[i]&&!near(b.ink,i)||b.edge[i]&&!a.ink[i]&&!near(a.ink,i))&&
          !near(a.vivid,i)&&!near(b.vivid,i)){
          isolated++;
          if(x<xMin)xMin=x;if(x>xMax)xMax=x;
          if(y<yMin)yMin=y;if(y>yMax)yMax=y;
        }
      }
      peak=Math.max(peak,removed[y]);rolling+=removed[y]-removed[y-13];band=Math.max(band,rolling);
      colorRow=Math.max(colorRow,letters[y]);windowInk+=letters[y]-letters[y-13];colorBand=Math.max(colorBand,windowInk);
    }
    const smallEdit=isolated>=6&&xMax-xMin<=88&&yMax-yMin<=28;
    return {common:common/Math.max(1,Math.min(a.printed,b.printed)),shared:shared/Math.max(1,Math.min(a.stroke,b.stroke)),gone,added,peak,band,tile,switched,colorBand,colorRow,smallEdit};
  }
  function movedDot(a,b,d){
    if(d.common<.99||d.shared<.99||d.gone>20||d.added>30||d.switched<40||d.switched>=100)return false;
    const bounds=()=>({x0:W,x1:0,y0:H,y1:0,n:0});
    const from=bounds(),to=bounds();
    for(let i=START;i<N;i++){
      if(a.vivid[i]===b.vivid[i])continue;
      const rect=a.vivid[i]?from:to,x=i%W,y=(i/W)|0;
      rect.n++;rect.x0=Math.min(rect.x0,x);rect.x1=Math.max(rect.x1,x);
      rect.y0=Math.min(rect.y0,y);rect.y1=Math.max(rect.y1,y);
    }
    const compact=r=>r.n>=14&&r.x1-r.x0<=12&&r.y1-r.y0<=12&&r.n>=(r.x1-r.x0+1)*(r.y1-r.y0+1)*.38;
    return compact(from)&&compact(to)&&Math.min(from.n,to.n)>=.55*Math.max(from.n,to.n)&&
      (from.x1<to.x0||to.x1<from.x0||from.y1<to.y0||to.y1<from.y0);
  }
  // 课件逐项展开时，整页的差异百分比会掩盖一个负号。把变化拆成相连的小块，
  // 分别检查正文消失、式中增笔、指示点和笔迹。只比较相同标题的浅底页。
  function changes(a,b,includeTop=false){
    const u=a.tones,v=b.tones,delta=new Uint8Array(N);
    let count=0;
    for(let i=0;i<N;i++){
      if(Math.abs(u.lum[i]-v.lum[i])<62&&Math.abs(u.red[i]-v.red[i])<40&&
         Math.abs(u.chroma[i]-v.chroma[i])<62&&Math.abs(u.tint[i]-v.tint[i])<40)continue;
      if(i<START&&!includeTop||++count>20000)return null;
      // 文字页上新圈和刚擦去的下划线可能交叠，按方向区分。图中的多色指示点仍按整体分析。
      delta[i]=!a.diagram&&!b.diagram&&u.red[i]-v.red[i]>=40?2:1;
    }
    const stack=new Int32Array(count),regions=[];
    for(let start=includeTop?0:START;start<N;start++){
      if(!delta[start])continue;
      const direction=delta[start];
      stack[0]=start;delta[start]=0;
      let n=1,left=W,right=0,top=H,bottom=0,red=0,color=0,lost=0,added=0,peak=0,over=0;
      for(let j=0;j<n;j++){
        const p=stack[j],x=p%W,y=p/W|0;
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        const d=v.lum[p]-u.lum[p];
        peak=Math.max(peak,Math.abs(d));
        if(Math.max(u.red[p],v.red[p])>=42)red++;
        if(Math.max(u.chroma[p],v.chroma[p])>=60)color++;
        if(Math.max(u.lum[p],v.lum[p])<205)over++;
        if(d>62||u.red[p]-v.red[p]>65||u.chroma[p]-v.chroma[p]>70)lost++;
        if(d< -62||v.red[p]-u.red[p]>65||v.chroma[p]-u.chroma[p]>70)added++;
        // 缩图抗锯齿可能在同一笔中留下一个像素的空隙。
        for(let dy=-2;dy<=2;dy++)for(let dx=Math.max(-2,-x);dx<=Math.min(2,W-1-x);dx++){
          const q=p+dy*W+dx;
          if(delta[q]===direction){delta[q]=0;stack[n++]=q;}
        }
      }
      if(n<=2&&peak<125)continue;
      regions.push({left,right,top,bottom,w:right-left+1,h:bottom-top+1,n,red,color,lost,added,over});
    }
    return regions;
  }

  // 原来的一行字中间多出几笔，即使另一行同时补全也不能把它当成普通增写。
  function inline(a,r){
    if(r.w>25||r.h>24)return false;
    let left=0,right=0;
    for(let y=Math.max(44,r.top-2);y<=Math.min(H-1,r.bottom+2);y++){
      let l=0,h=0;
      // 两侧要有字的笔画，贯穿图表的整条导线不算文字。
      for(let p=y*W+Math.max(0,r.left-24);p<y*W+r.left;p++)l+=a.edge[p]||a.coloredText[p];
      for(let p=y*W+r.right+1;p<=y*W+Math.min(W-1,r.right+24);p++)h+=a.edge[p]||a.coloredText[p];
      if(l>=2)left++;
      if(h>=2)right++;
    }
    return left>=4&&right>=4;
  }
  function underlined(a,b,r){
    if(r.h>12||r.w<5||r.w<2.5*r.h||r.red<r.n*.55)return false;
    // 要有正文压在细线之上，孤立的横线或等式里的负号不能被当作下划线。
    const base=r.lost>r.added?b:a;
    let above=0;
    for(let x=r.left;x<=r.right;x++)for(let y=Math.max(44,r.top-15);y<r.top;y++){
      if(base.ink[y*W+x]){above++;break;}
    }
    if(above<r.w*.25)return false;
    if(r.over<=r.n*.2&&!inline(base,r))return true;
    // 笔锋延长到邻字下方时，检查同色横线是否在上一帧就已存在。
    for(let y=Math.max(44,r.top-2);y<=Math.min(H-1,r.bottom+2);y++){
      let run=0;
      for(let x=Math.max(0,r.left-24);x<=Math.min(W-1,r.right+24);x++){
        if(base.tones.red[y*W+x]>=42){if(++run>=14)return true;}
        else run=0;
      }
    }
    return false;
  }
  function checkStroke(r){
    const {red,n,w,h,over}=r;
    return red>n*.66&&h>=10&&h<=44&&w>=6&&w<=36&&n<w*h*.42&&over>=2&&over<n*.45;
  }
  function dot(r){
    return r.w>=3&&r.h>=3&&r.w<=14&&r.h<=14&&r.n>=r.w*r.h*.46&&
      Math.max(r.w,r.h)<=Math.min(r.w,r.h)*1.7;
  }
  function onWire(a,r){
    if(r.w<3||r.w>11||r.h>11||inline(a,r))return false;
    // 信号点落在有色连线的端点。图外孤立的小圆点和文本中的小数点不走这里。
    const x=(r.left+r.right)>>1,y=(r.top+r.bottom)>>1;
    for(const step of [1,-1,W,-W]){
      let line=0;
      for(let k=2;k<=21;k++){
        if(Math.abs(step)===1&&(x+k*step<0||x+k*step>=W))break;
        if(a.tones.chroma[y*W+x+k*step]>35)line++;else line=0;
        if(line>=14)return true;
      }
    }
    return false;
  }
  // 教师圈选已有数字。墨迹须沿四边分布，中心仍有未替换的正文。
  function ring(a,b,r){
    if(r.red<r.n*.8||r.w<16||r.h<14||r.w>75||r.h>50||r.n>=r.w*r.h*.25)return false;
    const x0=r.left+r.w*.23,x1=r.right-r.w*.23,y0=r.top+r.h*.23,y1=r.bottom-r.h*.23;
    let shared=0,inside=0,side=0;
    for(let y=r.top;y<=r.bottom;y++)for(let x=r.left;x<=r.right;x++){
      const i=y*W+x;
      const diff=Math.abs(a.tones.red[i]-b.tones.red[i])>=40;
      if(x>x0&&x<x1&&y>y0&&y<y1){
        if(diff)inside++;
        if(a.ink[i]&&b.ink[i])shared++;
      }else if(diff){
        if(x<=x0)side|=1;if(x>=x1)side|=2;
        if(y<=y0)side|=4;if(y>=y1)side|=8;
      }
    }
    return side===15&&shared>=12&&inside<=r.n*.06;
  }
  // 红圈穿过同色文字时，差分里可能只剩上下两段弧。
  function circle(a,b,marks){
    if(!marks?.length||marks.length>4||marks.some(r=>r.added<=r.lost||r.red<r.n*.75))return false;
    if(marks.length===1)return ring(a,b,marks[0]);
    const left=Math.min(...marks.map(r=>r.left)),right=Math.max(...marks.map(r=>r.right));
    const top=Math.min(...marks.map(r=>r.top)),bottom=Math.max(...marks.map(r=>r.bottom));
    const n=marks.reduce((s,r)=>s+r.n,0),red=marks.reduce((s,r)=>s+r.red,0);
    return ring(a,b,{left,right,top,bottom,w:right-left+1,h:bottom-top+1,n,red});
  }
  function overlayOnly(a,b,marks){
    // 解题结束后只圈选了已有数字，或仅把多条彩色强调线擦掉。保留无遮挡的标注版。
    if(circle(a,b,marks))return true;
    if(marks.length<2||b.printed<.98*a.printed||!marks.some(r=>underlined(a,b,r)))return false;
    return marks.every(r=>r.red>=r.n*.8&&r.added<=2&&r.lost>r.added&&(
      underlined(a,b,r)||ring(a,b,r)||r.n<=10&&!inline(b,r)||
      r.w>=14&&r.h>=8&&r.h<=35&&r.n<r.w*r.h*.24&&r.over>0&&!inline(b,r)));
  }
  // 孤立角标只有左侧的底字，时钟边沿则夹在两条水平迹线之间。二者都不满足双侧文字判据。
  function localDetail(a,b,r){
    const base=r.lost>r.added?b:a;
    if(r.w<=10&&r.h<=12&&r.h>r.w&&r.n>=8&&r.n>=r.w*r.h*.25&&r.over<=r.n*.24){
      let strokes=0,paper=0;
      for(let y=r.top;y<=r.bottom;y++)for(let x=r.left;x<=r.right;x++){
        if(base.tones.lum[y*W+x]>228)paper++;
      }
      for(let y=Math.max(44,r.top-9);y<=Math.min(H-1,r.bottom+9);y++){
        for(let x=Math.max(0,r.left-12);x<r.left;x++){
          const p=y*W+x;
          if(base.edge[p]||base.coloredText[p])strokes++;
        }
      }
      if(strokes>=12&&paper>r.w*r.h*.85)return true;
    }
    if(r.w>4||r.h<8||r.n<r.h*.65||r.color>r.n*.3)return false;
    const horizontal=y=>{
      for(let row=Math.max(44,y-3);row<=Math.min(H-1,y+3);row++){
        let length=0;
        for(let x=Math.max(r.left-10,0);x<=Math.min(W-1,r.right+10);x++){
          const p=row*W+x;
          if(base.tones.lum[p]<198&&base.tones.chroma[p]<48){if(++length>=8)return true;}
          else length=0;
        }
      }
      return false;
    };
    return horizontal(r.top)&&horizontal(r.bottom);
  }
  // 单笔可能恰好被采成两张。只延迟一张不确定的红色短笔迹，后面若没有覆盖它的
  // 完整勾或圈（包括结束、补拍和分集切换），仍按普通画面处理。
  function completedStroke(a,pending,b,marks){
    if(!a?.tones||!b?.tones||!sameHeading(a,b))return false;
    const r=pending.r;
    marks??=changes(a,b);
    const full=marks?.find(s=>s.n>=r.n*1.4&&s.left<=r.left+2&&s.top<=r.top+2&&
      s.right>=r.right-2&&s.bottom>=r.bottom-2&&
      (a.diagram&&b.diagram&&checkStroke(s)||ring(a,b,s)));
    if(!full&&!circle(a,b,marks))return false;
    let missing=0;
    for(let y=r.top;y<=r.bottom;y++)for(let x=r.left;x<=r.right;x++){
      const i=y*W+x;
      const red=b.tones.red;
      if(pending.f.tones.red[i]-Math.max(red[i],red[i-1],red[i+1],red[i-W],red[i+W])>55)missing++;
    }
    return missing<=r.n*.15;
  }
  // 同色的笔尖沿已有勾的右侧继续向上，不能因为它穿过了时序线就另起一页。
  function extendsStroke(a,r){
    if(r.lost||r.w>10||r.h>12||r.red<r.n*.7||r.n<5)return false;
    const red=a.tones.red;
    for(let y=r.bottom;y<r.bottom+5;y++){
      if(y>=H)return false;
      let found=false;
      for(let x=Math.max(0,r.left-5);x<=Math.min(W-1,r.right+2);x++){
        if(red[y*W+x]>=40){found=true;break;}
      }
      if(!found)return false;
    }
    return true;
  }
  function revised(a,b,marks){
    // 画面里即使有更醒目的信号动画，也要独立保护式中符号和图外消失的红字。
    for(const r of marks){
      if(r.w>100||r.h>32||r.n<3||checkStroke(r)||underlined(a,b,r)||extendsStroke(a,r))continue;
      const background=r.lost>r.added?b:a;
      // 空心的信号点也可能像数字，落在长彩色导线上时由连线判据处理。
      if(r.color>r.n*.25&&onWire(background,r))continue;
      if(localDetail(a,b,r))return true;
      if(r.over<r.n*.4&&inline(background,r)){
        // 多个同尺寸的彩色圆标会从连线穿过设备名。只有找到同形的第二个标记才放行。
        const badge=r.w>=10&&r.h>=10&&r.color>r.n*.4&&r.red<r.n*.5&&
          marks.some(s=>s!==r&&s.color>s.n*.4&&s.red<s.n*.5&&Math.abs(s.w-r.w)<=2&&
            Math.abs(s.h-r.h)<=2&&Math.abs(s.n-r.n)<r.n*.25&&Math.abs(s.top-r.top)>r.h);
        if(!badge)return true;
      }
      if(r.lost>=8&&r.lost>r.added&&r.red>r.n*.6&&r.h>=6&&!dot(r)&&r.n<r.w*r.h*.85)return true;
    }
    return false;
  }
  function continuous(a,b,known){
    if(!sameHeading(a,b))return false;
    const animation=diagramStep(a,b);
    if(!a.tones||!b.tones||a.outline||b.outline)return animation;
    const marks=known??changes(a,b);
    if(!marks)return animation;
    if(animation)return !revised(a,b,marks);
    return progression(a,b,marks);
  }
  function sameList(a,b){
    if(a.bands!==b.bands||Math.abs(a.printed-b.printed)>=Math.max(a.printed,b.printed)*.035||
       !sameHeading(a,b)||!a.tones||!b.tones)return false;
    // 只容忍项目符号左侧的导航变化。正文的小改动不由全页平均值决定。
    const start=Math.min(a.margin,b.margin);
    let different=0;
    for(let y=44;y<H;y++)for(let i=y*W+start;i<(y+1)*W;i++){
      if(Math.abs(a.tones.lum[i]-b.tones.lum[i])>64&&++different>=3)return false;
    }
    return true;
  }
  // 百叶窗式展开快结束时，整行汉字可能只缺一条扫描线。要在同一高度、多个
  // 分散的字上同时补入，才排除对“式中增笔”的误判。单一加号不会满足。
  function sweepRows(blocks){
    const rows=new Map();
    for(const r of blocks){
      if(r.h>2||r.lost||r.added<1||r.color)continue;
      // 解码后相邻字的同一条细缝有时上下相差 1 像素。
      const y=rows.has(r.top-1)?r.top-1:r.top;
      const line=rows.get(y)??{count:0,left:W,right:0,bottom:r.top};
      line.count++;line.left=Math.min(line.left,r.left);line.right=Math.max(line.right,r.right);
      line.bottom=Math.max(line.bottom,r.bottom);
      rows.set(y,line);
    }
    const sweeps=new Set();
    for(const [y,line] of rows)if(line.count>=7&&line.right-line.left>=80){
      for(let lane=y;lane<=line.bottom;lane++)sweeps.add(lane);
    }
    return sweeps;
  }
  function progression(a,b,blocks){
    if(!a.tones||!b.tones||a.outline||b.outline||!sameHeading(a,b))return false;
    blocks??=changes(a,b);
    if(!blocks)return false;
    const plot=a.diagram&&b.diagram;
    const sweeps=!plot&&blocks.length>=7?sweepRows(blocks):null;
    let letters=0,checks=0,erased=0,dots=0,wire=0;
    const plain=[];
    for(const r of blocks){
      const {n,red,lost,added}=r;
      if(sweeps?.has(r.top)&&r.h<=2&&!lost&&added&&!r.color){letters+=added;continue;}
      if(plot&&(dot(r)||r.h<=3&&r.w<=11)&&(onWire(a,r)||onWire(b,r))){wire++;continue;}
      if(plot&&r.w<=14&&r.h<=14&&r.color>=n*.4&&r.over>n*.25&&
          n>=r.w*r.h*.36&&n>=14&&Math.abs(r.w-r.h)<=3&&!inline(a,r)){dots++;continue;}
      if(plot&&dot(r)){
        if(r.color>=n*.6)dots++;
        else plain.push(r);
        continue;
      }
      if(underlined(a,b,r)||!plot&&added>lost&&ring(a,b,r))continue;
      if(plot&&checkStroke(r)){
        checks++;if(lost>added)erased++;
        continue;
      }
      if(plot&&n<=5&&red===n&&blocks.some(s=>s!==r&&s.red>20&&
        r.left<=s.right+6&&r.right>=s.left-6&&r.top<=s.bottom+6&&r.bottom>=s.top-6))continue;
      if(lost>1||added<n*.45||inline(a,r))return false;
      letters+=added;
    }
    // 深色小块必须与多个彩色指示点同排，避免漏掉图外的数值或标点。
    if(plain.length&&!(dots+wire>=2&&plain.every(q=>blocks.filter(r=>r.color>r.n*.6&&
       r.w<=14&&r.h<=14&&Math.abs(r.top-q.top)<4).length>=2)))return false;
    if(erased&&checks<2||dots===1&&!letters&&!checks&&!wire)return false;
    if(!letters)return true;
    return letters>=125&&(plot||a.bands>1||a.strong>550);
  }
  function diagramStep(a,b){
    if(!a.diagram||!b.diagram)return false;
    const d=distance(a,b);
    if(d.common<.82||d.shared<.71&&d.common<.93)return false;
    // 前页有整段即将消失的内容时，不以新版覆盖旧说明。
    if(d.gone>Math.max(290,a.printed*.14)||d.peak>20||d.band>105||d.tile>60)return false;
    // 原文字和颜色都没变，仅在旁边补上短标签时优先保留完整图。
    const label=d.common>.985&&d.shared>.98&&d.gone<=2&&d.colorBand<=6&&
      d.added>=128&&d.switched<50&&b.strong>=a.strong*.92;
    if(d.smallEdit&&!label||d.colorRow>18&&d.colorBand>90)return false;
    const addedText=d.added>Math.max(370,a.printed*.12);
    // 颜色总量相近时，仍能通过着色位置变化辨认沿连线移动的信号。
    const signal=Math.max(a.strong,b.strong)>550&&d.switched>=260;
    const movingMarker=d.common>.93&&d.shared>.90&&d.switched>=100&&d.gone<90&&d.added<220&&d.peak<9;
    const markerAppears=d.common>.995&&d.shared>.993&&d.switched>=50&&d.gone===0&&
      d.added<=32&&d.colorBand<=4&&b.strong>a.strong;
    const continued=addedText&&d.common>.955&&d.gone<=Math.max(12,a.printed*.015)&&d.band<=30&&d.peak<=5;
    // 有些连线分步绘制，颜色很淡。仅在原图文字仍在且明显新增线段时，才按补全处理。
    const extended=d.common>.95&&d.shared>.84&&b.straight>a.straight*1.35&&
      b.strong-a.strong>=110&&d.gone<64&&d.peak<6&&d.band<36;
    if(!signal&&!movingMarker&&!markerAppears&&!continued&&!extended&&!label&&!movedDot(a,b,d))return false;
    return true;
  }
  // A → B → A 的瞬时闪回。像素近乎相同才收起后一次 A，不能跨手动补拍或分集。
  function repeatedFrame(a,b){
    if(!a?.pixels||!b.pixels||!sameHeading(a,b)||a.pixels.length!==b.pixels.length)return false;
    let sum=0,peak=0;
    for(let i=0;i<a.pixels.length;i++){
      const d=Math.abs(a.pixels[i]-b.pixels[i]);
      peak=Math.max(peak,d);
      sum+=d;
    }
    if(sum>=a.pixels.length*.5)return false;
    return peak<44?'repeat':'revision';
  }
  const small=f=>({printed:f.printed,strong:f.strong});
  class Select {
    constructor(){this.removed=new Map();this.group=[];this.lists=[];this.previous=null;this.first=null;this.part=null;this.pending=null;}
    finishGroup(){
      const group=this.group;
      if(group.length>=2){
        const last=group.at(-1),first=group[0];
        const rich=last.f.printed>first.f.printed*1.35&&last.f.printed>first.f.printed+520;
        const best=Math.max(...group.map(x=>x.f.strong));
        const active=group.filter(x=>x.f.strong>=Math.max(1350,best*.74));
        const demo=active.at(-1);
        // 图例逐渐补全取末版。连续分配或移动的高亮，保留一个有效状态与末尾总结。
        const keepDemo=demo&&demo!==last&&active.length>=2&&last.f.strong<best*.55;
        for(const row of group){
          if(keepDemo&&row===demo)continue;
          if(row===last&&(rich||!keepDemo||last.f.printed>demo.f.printed+120||last.newText))continue;
          this.removed.set(row.key,'animation');
        }
      }
      this.group=[];this.first=null;this.previous=null;
    }
    finishPart(){
      this.finishGroup();
      this.earlier=null;this.latest=null;
      const [first,next]=this.lists;
      if(nestedGuide(first,next))this.removed.set(first.keys[0],'navigation');
      for(const l of this.lists){
        if(l.keys.length<2)continue;
        for(const key of l.keys.slice(l.summary&&l.keys.length>=3?0:1))this.removed.set(key,'navigation');
      }
      this.lists=[];
    }
    add(page,f,details={}){
      const regular=page.part===this.part&&!page.manual&&!page.learningExcluded&&f;
      if(this.pending){
        const p=this.pending;
        this.pending=null;
        if(regular&&completedStroke(this.previous,p,f,details.blocks))this.removed.set(p.page.id,'animation');
        else{this.append(p.page,p.f,p.details);details={};}
      }
      const a=this.previous;
      if(regular&&a?.tones&&f.tones&&sameHeading(a,f)){
        const marks=details.blocks??changes(a,f);
        details.blocks=marks;
        const plain=marks?.length<=5?marks.filter(s=>!underlined(a,f,s)):[];
        const r=plain.length===1&&plain[0];
        if(r&&r.w<=55&&r.h<=35&&r.red>=r.n*.82&&r.added>=5&&r.lost<=1){
          this.pending={page,f,details,r};return;
        }
      }
      this.append(page,f,details);
    }
    append(page,f,details){
      const key=page.id;
      if(page.part!==this.part||page.manual||page.learningExcluded||!f){
        this.finishPart();this.part=page.part;
        if(page.manual||page.learningExcluded||!f)return;
      }
      const priorFrame=this.previous;
      if(priorFrame&&details.cursorIn&&!details.blocks.length){
        this.removed.set(key,'animation');return;
      }
      if(priorFrame?.tones&&f.tones&&!priorFrame.diagram&&!f.diagram&&sameHeading(priorFrame,f)){
        const marks=details.blocks??changes(priorFrame,f);
        details.blocks=marks;
        if(marks?.length&&overlayOnly(priorFrame,f,marks)){
          this.removed.set(key,'animation');return;
        }
      }
      const prior=this.earlier,interval=page.sourceTime-this.latest?.time;
      if(prior&&this.group.length===1&&this.latest?.f.diagram&&interval>0&&interval<1.5&&
         page.sourceTime===page.firstTime&&!this.removed.has(prior.key)){
        const back=repeatedFrame(prior.f,f);
        if(back==='repeat'){this.removed.set(key,'animation');return;}
        // 回到原图但有局部强变化，可能是改了数字或符号。后面的补全也不能把它覆盖。
        if(back==='revision'){this.finishPart();return;}
      }
      this.earlier=this.latest;this.latest={key,time:page.sourceTime,f};
      if(f.outline){
        const previous=this.lists.find(l=>sameList(l.f,f));
        if(previous){previous.keys.push(key);previous.mark??=f.guide;}
        else{
          if(this.lists.length>=10){this.finishPart();}
          // 目录只需保留标题、亮度和少量数字，不持有整套特征或原始像素。
          const {head,header,width,printed,bands,margin}=f;
          const summary={head,header,width,printed,bands,margin,tones:f.tones&&{lum:f.tones.lum}};
          this.lists.push({keys:[key],f:summary,mark:f.guide,
            intro:!this.earlier&&page.firstTime>=0&&page.firstTime<3,summary:false});
        }
      }else if(f.clean){
        const last=this.lists.at(-1);
        if(last&&!last.followed){
          last.followed=true;last.opening=last.intro&&page.firstTime>0&&page.firstTime<17;
        }
        for(const l of this.lists){
          if(f.width>l.f.width*1.5&&f.printed>l.f.printed*2.3&&f.bands>=l.f.bands&&sameHeading(l.f,f))l.summary=true;
        }
      }
      const next=this.previous&&continuous(this.previous,f,details.blocks);
      if(!next||(this.first!==this.previous&&(!sameHeading(this.first,f)||
          distance(this.first,f).common<.74&&!progression(this.first,f)))){
        this.finishGroup();this.first=f;
      }
      const newText=this.previous&&f.strong<this.previous.strong*.55&&distance(this.previous,f).added>96;
      this.group.push({key,f:small(f),newText});this.previous=f;
    }
    finish(){
      if(this.pending){const p=this.pending;this.pending=null;this.append(p.page,p.f,p.details);}
      this.finishPart();return this.removed;
    }
  }
  // 小数点和课内鼠标在缩略图上都可能只占三四个像素。只对这类歧义点回读两张
  // JPEG 的局部原图，检查箭头的黑色竖边、斜边、白心和下端。识别失败时按正文处理。
  function arrow(before,after){
    const W=48;
    let x=W,y=W,right=0,bottom=0,black=0;
    for(let i=0;i<W*W;i++){
      const k=i*4;
      if(before[k+1]-after[k+1]<72||after[k+1]>150)continue;
      x=Math.min(x,i%W);y=Math.min(y,i/W|0);right=Math.max(right,i%W);bottom=Math.max(bottom,i/W|0);
      black++;
    }
    const w=right-x+1,h=bottom-y+1;
    if(black<15||w<8||w>21||h<13||h>29||h<w*1.15||h>w*2.4)return false;
    const dark=(i,j)=>after[4*((y+j)*W+x+i)+1]<150;
    let stem=0,slant=0,white=0,core=0,tail=0;
    for(let j=0;j<h*.83;j++){
      if(dark(0,j)||dark(1,j))stem++;
      if(j>=w)continue;
      if(dark(j,j)||j&&dark(j-1,j)||j+1<w&&dark(j+1,j))slant++;
      // 三角形下缘本身是黑色横边，不计入白色内芯。
      if(j>=w*.84)continue;
      for(let i=2;i<j-2;i++){
        core++;if(!dark(i,j))white++;
      }
    }
    for(let j=Math.floor(h*.74);j<h;j++)for(let i=Math.floor(w*.36);i<w-1;i++)if(dark(i,j))tail++;
    return stem>=h*.7&&slant>=w*.75&&core>=8&&white>=core*.8&&tail>=3;
  }
  async function cursorCheck(a,b,m,ctx){
    if(!a?.image||!b.image||a.w!==b.w||a.h!==b.h||!(a.w>=960&&a.h>=540)||!a.tones||!b.tones||
      !sameHeading(a,b)||a.outline||b.outline)return;
    const marks=changes(a,b,true);
    if(!marks)return;
    m.blocks=marks;
    const small=marks.filter(r=>r.w<=8&&r.h<=10&&r.n<=38&&r.color<=2);
    if(!small.length||small.length>3||marks.length>40)return;
    const crop=async (f,x,y)=>{
      const bitmap=await createImageBitmap(f.image,Math.round(x*f.w/W),Math.round(y*f.h/H),
        Math.round(16*f.w/W),Math.round(16*f.h/H),{resizeWidth:48,resizeHeight:48,resizeQuality:'high'});
      try{ctx.drawImage(bitmap,0,0);return ctx.getImageData(0,0,48,48).data;}
      finally{bitmap.close();}
    };
    for(const r of small){
      const x=Math.floor((r.left+r.right)/2)-8,y=Math.floor((r.top+r.bottom)/2)-8;
      if(x<0||y<0||x+16>W||y+16>H)continue;
      try{
        const p=await crop(a,x,y),q=await crop(b,x,y);
        if(arrow(p,q)){m.cursorIn=true;r.pointer=true;}
        else if(arrow(q,p))r.pointer=true;
      }catch{/* 局部解码不可用，保留原判断。 */}
    }
    m.blocks=marks.filter(r=>!r.pointer);
  }
  async function choose(pages,read,ignore,onProgress){
    const picker=new Select(),canvas=document.createElement('canvas'),probe=document.createElement('canvas');
    canvas.width=W;canvas.height=H;
    probe.width=probe.height=48;
    const local=probe.getContext('2d',{alpha:false,willReadFrequently:true});
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    if(!ctx)throw Error('无法检查画面');
    try{
      for(const [i,p] of pages.entries()){
        if(i%4===0||i===pages.length-1)onProgress?.(i+1,pages.length);
        if(p.manual||p.learningExcluded){picker.add(p,null);continue;}
        const image=await read(p.id);
        const bmp=await createImageBitmap(image,{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
        try{
          ctx.drawImage(bmp,0,0,W,H);
          const f=measure(ctx.getImageData(0,0,W,H).data,ignore),m={};
          f.image=image;f.w=p.w;f.h=p.h;
          if(local&&picker.part===p.part)await cursorCheck(picker.previous,f,m,local);
          picker.add(p,f,m);
        }finally{bmp.close();}
      }
      return picker.finish();
    }finally{canvas.width=canvas.height=probe.width=probe.height=0;}
  }
  return {measure,Select,choose,continuous,distance,sameHeading,W,H,changes,revised,checkStroke,underlined,cursorCheck,arrow,onWire,dot,inline,localDetail};
})();
