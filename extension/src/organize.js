'use strict';
// 归并通信示意图中连线的着色动画。必须同时识别成对的设备框和多条贯通的连接带。
// 全部判定只用于可撤销的自动建议。手选、普通课件和任意一处有效字形改写都是边界。
const DiagramSteps=(()=>{
  const {W,H}=SheetChoice,N=W*H;
  function ranges(values,threshold,gap=0){
    const out=[];
    for(let i=0;i<values.length;i++)if(values[i]>=threshold){
      const prev=out.at(-1);
      if(!prev||i-prev.end>gap+1)out.push({start:i,end:i});else prev.end=i;
    }
    return out;
  }
  // 强笔迹才会发起比较。另一幅图中的同色浅边也可以证明它仍在，避免缩放时误判同一条细线。
  function support(px,boxes){
    const C=px.length/N,near=new Uint8Array(N);
    for(let i=0,k=0;i<N;i++,k+=C){
      const r=px[k],g=px[k+1],b=px[k+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b);
      if(hi<192)near[i]|=1;
      if(hi-lo>34&&lo<208&&Math.max(b,g)>r+14)near[i]|=2;
      if(boxes&&lo>146)near[i]|=4;
      if(r-Math.max(g,b)>32&&r>98)near[i]|=8;
    }
    return near;
  }
  function detect(pixels){
    const channels=pixels.length/N,cols=new Uint16Array(W),fill=new Uint8Array(N),tone=new Uint8Array(N);
    let white=0;
    for(let i=0,k=0;i<N;i++,k+=channels){
      const r=pixels[k],g=pixels[k+1],b=pixels[k+2];
      const l=tone[i]=Math.min(r,g,b);
      if(l>=238)white++;
      if(i>=H*W*.19&&l<157&&Math.max(g,b)-r>59&&Math.max(g,b)>150){
        cols[i%W]++;fill[i]=1;
      }
    }
    if(white<.63*N)return;
    const spans=ranges(cols,Math.ceil(.13*H),1).filter(a=>a.end-a.start>W*.046&&a.end-a.start<W*.30);
    if(spans.length!==2)return;
    const [a,b]=spans;
    const space=b.start-a.end;
    if(space<W*.15||space>W*.68||Math.abs(a.end-a.start-b.end+b.start)>W*.05)return;
    function band(span){
      const counts=new Uint16Array(H),w=span.end-span.start+1;
      for(let y=0;y<H;y++)for(let x=span.start;x<=span.end;x++)counts[y]+=fill[y*W+x];
      const blocks=ranges(counts,w*.64,18).filter(q=>q.end-q.start>H*.12);
      if(blocks.length!==1)return;
      const q=blocks[0];
      let covered=0;for(let j=q.start;j<=q.end;j++)covered+=counts[j];
      if(covered>=.77*w*(q.end-q.start+1))return q;
    }
    const u=band(a),v=band(b);
    if(!u||!v||Math.abs(u.start-v.start)>4||Math.abs(u.end-v.end)>4)return;
    const top=Math.min(u.start,v.start),bottom=Math.max(u.end,v.end);
    const rows=new Uint16Array(H);
    for(let y=top;y<=bottom;y++)for(let x=a.end+3;x<b.start-2;x++)if(tone[y*W+x]<231)rows[y]++;
    const rails=ranges(rows,(space-5)*.74,1).filter(r=>r.end-r.start>=3&&r.end-r.start<=.08*H);
    if(rails.length<2||rails.length>6)return;
    return {a,b,top,bottom,rails,fill,tone};
  }
  // 演示中有时请求字样先消失，应答再出现。两侧同时有字的画面可以覆盖它们，
  // 若没有同框的完整步骤，各端的标注至少各保留一次。只记页号和行特征。
  function sideLabels(){
    const groups=[];let last;
    function reset(){last=null;}
    function add(p,px){
      const box=detect(px);
      if(!box){reset();return;}
      const {a,b,top,bottom,rails}=box,C=px.length/N;
      const heading=px.slice(0,38*W*C);
      const samePlate=last&&last.part===p.part&&last.w===p.w&&last.h===p.h&&
        Math.abs(a.start-last.left)<=2&&Math.abs(b.end-last.right)<=2&&
        Math.abs(last.top-top)<=2&&Math.abs(last.bottom-bottom)<=2&&sameTitleInk(last.heading,heading);
      if(!samePlate){
        last={part:p.part,w:p.w,h:p.h,left:a.start,right:b.end,top,bottom,heading,items:[]};
      }
      function words(from,to){
        let best=0;
        for(const rail of rails){
          const mid=Math.round((rail.start+rail.end)/2);
          let count=0,x0=W,x1=0,y0=H,y1=0;
          for(let y=mid-14;y<=mid+14;y++)for(let x=from;x<=to;x++){
            const k=(y*W+x)*C;
            if(Math.max(px[k],px[k+1],px[k+2])>=148)continue;
            count++;x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
          }
          if(count>=40&&x1-x0>=12&&y1-y0>=5&&y1-y0<=23&&count<(x1-x0+1)*(y1-y0+1)*.75)
            best=Math.max(best,count);
        }
        return best;
      }
      const left=words(Math.max(a.start-95,0),a.start-4),right=words(b.end+4,Math.min(b.end+95,W-1));
      // 信号名可能只出现在设备框内几秒。按字行的横纵跨度及填充率排除连线末端的实心光点。
      function signal(span){
        const count=new Uint16Array(H),lefts=new Uint16Array(H),rights=new Uint16Array(H);
        lefts.fill(W);
        for(let y=top+Math.round((bottom-top)*.26);y<bottom-15;y++)for(let x=span.start+2;x<span.end-1;x++){
          const k=(y*W+x)*C;
          if(px[k]<130||px[k]-Math.max(px[k+1],px[k+2])<=50)continue;
          count[y]++;lefts[y]=Math.min(x,lefts[y]);rights[y]=Math.max(x,rights[y]);
        }
        let highest=0;
        for(const line of ranges(count,3,1)){
          const h=line.end-line.start+1;if(h<5||h>20)continue;
          let n=0,x0=W,x1=0;
          for(let y=line.start;y<=line.end;y++){
            if(count[y]<3)continue;
            n+=count[y];x0=Math.min(x0,lefts[y]);x1=Math.max(x1,rights[y]);
          }
          const w=x1-x0+1;
          if(n>=36&&w>=16&&w>=1.6*h&&n<w*h*.82)highest=Math.max(highest,n);
        }
        return highest;
      }
      const labelA=signal(a),labelB=signal(b);
      if(!left&&!right&&!labelA&&!labelB)return;
      if(!last.items.length)groups.push(last.items);
      last.items.push({id:p.id,left,right,labelA,labelB});
    }
    function finish(choices){
      for(const items of groups)for(const side of ['left','right','labelA','labelB']){
        const peak=items.reduce((n,t)=>Math.max(n,t[side]),0);
        const colored=side==='labelA'||side==='labelB';
        if(!peak||items.some(t=>t[side]>=peak*(colored ? .86 : .90)&&!choices.has(t.id)))continue;
        const valid=items.filter(t=>t[side]>=peak*.94);
        const best=colored?valid.at(-1):valid.sort((a,b)=>Number(!!b.left&&!!b.right)-Number(!!a.left&&!!a.right))[0];
        if(best)choices.delete(best.id);
      }
      reset();groups.length=0;
    }
    return {add,reset,finish};
  }
  // 保留框内反白文字、彩色公式和框外时钟。连线区只忽略贯通色带上的运动。
  function describe(px){
    const shape=detect(px);
    if(!shape)return;
    const {a,b,top,bottom,rails,tone}=shape,C=px.length/N;
    const marks=new Uint8Array(N),points=[],heads=[],angle=new Uint8Array(H),moving=new Uint8Array(N);
    for(const q of rails)angle.fill(1,q.start-3,q.end+4);
    // 找到正沿连线移动的实心圆。以圆心、填充率和纵横比约束，框内红字、空心圈均保留。
    for(const q of rails){
      const mid=Math.round((q.start+q.end)/2),red=new Uint16Array(W);
      for(let y=mid-13;y<=mid+13;y++)for(let x=a.start;x<=b.end;x++){
        const k=(y*W+x)*C;
        if(px[k]>194&&px[k]-Math.max(px[k+1],px[k+2])>152)red[x]++;
      }
      for(const s of ranges(red,4)){
        const d=s.end-s.start+1;
        if(d<9||d>24)continue;
        let high=0,total=0;
        for(let x=s.start;x<=s.end;x++){high=Math.max(high,red[x]);total+=red[x];}
        if(high<d*.76||high>d*1.3||total<d*high*.58||total>d*high*.94)continue;
        const cx=(s.start+s.end)/2;
        for(let y=mid-14;y<=mid+14;y++)for(let x=s.start-2;x<=s.end+2;x++){
          if((x-cx)**2+(y-mid)**2<(d*.5+2.5)**2)moving[y*W+x]=1;
        }
      }
    }
    let note=0;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=y*W+x,k=i*C,r=px[k],g=px[k+1],blue=px[k+2];
      if(moving[i])continue;
      const high=Math.max(r,g,blue),red=r-Math.max(g,blue)>64;
      const box=y>=top-1&&y<=bottom+1&&((x>=a.start-1&&x<=a.end+1)||(x>=b.start-1&&x<=b.end+1));
      let code=0;
      if(box){
        if(y<=top+1||y>=bottom-1||x<=a.start+1||x>=b.end-1||Math.abs(x-b.start)<=1||Math.abs(x-a.end)<=1)continue;
        if(tone[i]>187)code=4;
        else if(red&&r>145)code=8;
      }else{
        if(y<38&&red){note++;continue;}
        if(x>=a.end-1&&x<=b.start+1&&y>=top-1&&y<=bottom+1){
          if(angle[y])continue;
          if((x<a.end+15||x>b.start-15)&&high-tone[i]>30)continue;
        }
        if(high<149)code=1;
        else if(red&&r>145)code=8;
        else if(high-tone[i]>65&&tone[i]<159)code=2;
      }
      if(code){marks[i]=code;(y<38?heads:points).push(i);}
    }
    if(heads.length<110)return;
    const signature=[a.start,a.end,b.start,b.end,top,bottom,...rails.map(r=>(r.start+r.end)/2)];
    return {signature,marks,points,heads,note,near:support(px,true),title:px.slice(0,W*38*C)};
  }
  function fits(a,b,heading=false){
    const src=heading?a.heads:a.points,buf=b.near;
    let total=0;const missing=new Map();
    let over=0,x0=W,x1=0,y0=H,y1=0;
    for(const i of src){
      const c=a.marks[i];
      if(c&(buf[i]|buf[i+1]|buf[i-1]|buf[i+W]|buf[i-W]))continue;
      if(heading&&c===2&&b.note&&(buf[i]&8))continue;
      // 穿过标签的新路线有时盖住一两行红色像素。只忽略确有新线、分布细而长的交叉点。
      if(a.route&&b.route&&!heading&&c===8&&(buf[i]&3)&&b.points.length>a.points.length+45){
        const x=i%W,y=i/W|0;over++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
        continue;
      }
      const cell=((i%W)>>3)+(((i/W|0)>>3)<<7);
      const n=(missing.get(cell)||0)+1;missing.set(cell,n);
      if(n>(c===4?4:2)||++total>6)return false;
    }
    if(over<=2)return true;
    const width=x1-x0,height=y1-y0,span=Math.max(width,height);
    if(over>26||span<42||Math.min(width,height)>2)return false;
    let covered=0;
    for(let j=0;j<=span;j++){
      let hit=false;
      for(let d=-2;d<=3;d++){
        const i=(y0+(height>width?j:d))*W+x0+(width>height?j:d);
        if(buf[i]&3){hit=true;break;}
      }
      if(hit)covered++;
    }
    return covered>=span*.75;
  }
  function same(a,b){
    if(a.signature.length!==b.signature.length||!a.signature.every((x,i)=>Math.abs(x-b.signature[i])<=2))return false;
    return sameTitleInk(a.title,b.title)&&fits(a,b,true)&&fits(b,a,true);
  }
  function sameTitleInk(x,y){
    // 相同底板只改一个字仍是新主题。按原坐标比较标题，避免相邻笔画把改字“补”回来。
    const C=x.length/(W*38);
    let changed=0,redA=0,redB=0;
    for(let i=0;i<x.length;i+=C){
      if(Math.max(Math.abs(x[i]-y[i]),Math.abs(x[i+1]-y[i+1]),Math.abs(x[i+2]-y[i+2]))<66)continue;
      const u=x[i]-Math.max(x[i+1],x[i+2])>30,v=y[i]-Math.max(y[i+1],y[i+2])>30;
      if(u||v){if(u&&!v)redA++;if(v&&!u)redB++;continue;}
      if(++changed>3)return false;
    }
    if(Math.min(redA,redB)>4)return false;
    return true;
  }
  // 宽的灰色主干和多条垂直支路。这里连线本身表示方向，必须把黑色回路、彩色去程分别保留下来。
  function routes(px){
    const C=px.length/N;
    const pale=(i)=>{const k=i*C,r=px[k],g=px[k+1],b=px[k+2];return r>181&&r<230&&Math.max(r,g,b)-Math.min(r,g,b)<14;};
    let mid=0;
    for(let y=50;y<H-26;y+=3){
      let span=0;
      for(let x=0;x<W;x+=5)if(pale(y*W+x))span++;
      if(span>W*.145){mid=y;break;}
    }
    if(!mid)return;
    let bottom=mid;
    for(let y=mid;y<H&&y-bottom<=3;y++){
      let n=0;
      for(let x=0;x<W;x+=5)if(pale(y*W+x))n++;
      if(n>=W*.14)bottom=y+1;
    }
    if(bottom-mid<4||bottom-mid>26||bottom>H-22)return;
    const legs=new Uint16Array(W);
    for(let y=bottom;y<bottom+17;y++)for(let x=0;x<W;x++)if(pale(y*W+x))legs[x]++;
    const runs=ranges(legs,13,4).filter(q=>q.end-q.start>=4&&q.end-q.start<=32);
    if(runs.length<3||runs.length>12)return;
    const heads=[],marks=new Uint8Array(N),points=[];
    let color=0;
    for(let i=0,k=0;i<N;i++,k+=C){
      const r=px[k],g=px[k+1],b=px[k+2];
      const code=r-Math.max(g,b)>76?8:b-r>56&&b-g>22?2:Math.max(r,g,b)<143?1:0;
      if(!code)continue;
      marks[i]=code;
      if(code===8)color++;
      (i<W*38?heads:points).push(i);
    }
    if(color<260||heads.length<300||points.length<1200)return;
    return {route:true,heads,marks,points,note:color,near:support(px,false),title:px.slice(0,W*38*C),signature:[bottom,...runs.map(q=>Math.round((q.start+q.end)/2))]};
  }
  function begin(choices,extract=describe,protectedIds){
    const rest=[];
    function finish(){rest.length=0;}
    function add(p,pixels){
      if(p.manual||p.learningExcluded){finish();return;}
      const cur=extract(pixels),prev=rest.at(-1);
      if(!cur){finish();return;}
      if(prev&&(prev.part!==p.part||p.w!==prev.w||p.h!==prev.h||!same(cur,prev.f)))finish();
      const meta=[cur.signature.join(','),cur.heads.length,cur.points.length,cur.note];
      protectedIds?.add(p.id);
      for(let j=rest.length-1;j>=0;j--){
        const older=rest[j],a=older.f;
        if(!same(cur,a))continue;
        const oldCovered=fits(a,cur),newCovered=fits(cur,a);
        if(!oldCovered&&!newCovered)continue;
        if(newCovered&&(!oldCovered||a.note>cur.note+9)){
          choices.set(p.id,oldCovered?'animation':'progress');return meta;
        }
        choices.set(older.id,newCovered?'animation':'progress');
        rest.splice(j,1);
      }
      rest.push({id:p.id,f:cur,w:p.w,h:p.h,part:p.part});
      if(rest.length>8)rest.shift();
      return meta;
    }
    return {add,finish};
  }
  return {begin,describe,routes,sideLabels};
})();

'use strict';
// 仅比较结束后同版浅底文字页。无法证明所有变化都来自强调笔，就保留原页。
const Emphasis=(()=>{
  const W=640,H=360,N=W*H,bodyRow=44;
  const red=(pixels,k)=>Math.max(0,pixels[k]-Math.max(pixels[k+1],pixels[k+2]));

  function redChanges(a,b){
    const mask=new Uint8Array(N),other=[];
    let count=0;
    for(let i=0,k=0;i<N;i++,k+=4){
      const distance=Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
      if(distance<24)continue;
      if(i<bodyRow*W&&distance>=35)return null;
      const before=red(a,k),after=red(b,k);
      if(Math.abs(before-after)>=20&&Math.max(before,after)>=28){
        if(i<bodyRow*W||++count>1800)return null;
        mask[i]=before>after?2:1;
      }else if(distance>=25){
        if(other.length>=500)return null;
        other.push({i,distance});
      }
    }
    if(count<18)return null;
    // 抗锯齿与 JPEG 色度溢出可以触及边上一两像素。其余位置逐点保护正文细节。
    for(const {i,distance} of other){
      const radius=distance<52?2:distance<69?1:0;
      const x=i%W,y=Math.floor(i/W);
      let fringe=false;
      for(let dy=Math.max(-radius,-y);dy<=Math.min(radius,H-1-y)&&!fringe;dy++){
        for(let dx=Math.max(-radius,-x);dx<=Math.min(radius,W-1-x);dx++){
          if(mask[i+dy*W+dx]){fringe=true;break;}
        }
      }
      if(!fringe)return null;
    }
    return mask;
  }

  function regions(mask){
    const result=[];
    for(let start=bodyRow*W;start<N;start++){
      const direction=mask[start];
      if(!direction)continue;
      const points=[start];
      let left=W,right=0,top=H,bottom=0;
      mask[start]=0;
      for(const i of points){
        const x=i%W,y=Math.floor(i/W);
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(let dy=Math.max(-2,-y);dy<=Math.min(2,H-1-y);dy++){
          for(let dx=Math.max(-2,-x);dx<=Math.min(2,W-1-x);dx++){
            const j=i+dy*W+dx;
            if(mask[j]!==direction)continue;
            mask[j]=0;
            points.push(j);
          }
        }
      }
      result.push({direction,points,left,right,top,bottom,w:right-left+1,h:bottom-top+1});
      if(result.length>14)return null;
    }
    return result;
  }

  const textAt=(tones,i)=>tones.lum[i]<177&&tones.chroma[i]<56;

  function belowText(r,base){
    if(r.h>8||r.w<r.h*2.5||r.points.length>r.w*3)return false;
    let above=0,below=0,immediate=0;
    for(let x=r.left;x<=r.right;x++){
      for(let y=r.top-1;y>=Math.max(bodyRow,r.top-15);y--){
        if(textAt(base,y*W+x)){above++;break;}
      }
      for(let y=r.bottom+1;y<=Math.min(H-1,r.bottom+8);y++){
        if(textAt(base,y*W+x)){
          below++;
          if(y<=r.bottom+4)immediate++;
          break;
        }
      }
    }
    return above>=r.w*.23&&below<=r.w*.19&&immediate<=r.w*.06;
  }

  function circle(r,base){
    if(r.w<20||r.w>105||r.h<18||r.h>55||r.w>r.h*2.7||r.h>r.w*1.5||
       r.points.length<r.w+r.h||r.points.length>r.w*r.h*.24)return false;
    const innerLeft=r.left+r.w*.36,innerRight=r.right-r.w*.36;
    const innerTop=r.top+r.h*.21,innerBottom=r.bottom-r.h*.21;
    let left=0,right=0,top=0,bottom=0,inner=0,text=0;
    for(const i of r.points){
      const x=i%W,y=Math.floor(i/W);
      if(y<innerTop)top++;
      else if(y>innerBottom)bottom++;
      else if(x<innerLeft)left++;
      else if(x>innerRight)right++;
      else inner++;
    }
    if(Math.min(top,bottom)<r.w*.23||Math.min(left,right)<r.h*.32||inner>r.points.length*.16)return false;
    for(let y=Math.ceil(innerTop);y<=innerBottom;y++){
      for(let x=Math.ceil(r.left+r.w*.22);x<=r.right-r.w*.22;x++)text+=textAt(base,y*W+x);
    }
    // 红字 O、0 的内部为空。圈选内部应仍能看到同一行底文。
    return text>=Math.max(15,r.w*r.h*.022);
  }

  function replacedFragments(fragments,lines){
    if(fragments.length<2||fragments.length>3)return false;
    const erased=2;
    const ordered=fragments.slice().sort((a,b)=>a.left-b.left);
    const left=ordered[0].left,right=ordered.at(-1).right;
    const top=Math.min(...ordered.map(r=>r.top)),bottom=Math.max(...ordered.map(r=>r.bottom));
    if(bottom-top>4||right-left<16||right-left>34||
       ordered.some((r,i)=>r.direction!==erased||i>0&&r.left-ordered[i-1].right>11))return false;
    // 一起擦去的短扫笔，由同一行的另一侧长下划线提供证据。
    return lines.some(r=>r.direction!==erased&&r.w>=32&&r.top>bottom&&r.top-bottom<=7&&
      r.left<=right+7&&r.right>=left-7);
  }

  function sameText(a,b){
    if(!a?.clean||!b?.clean||!a.tones||!b.tones||a.diagram||b.diagram||a.outline||b.outline||
       Math.max(a.straight,b.straight)>520||Math.min(a.printed,b.printed)<1100||
       a.rgba?.length!==N*4||b.rgba?.length!==N*4)return false;
    const mask=redChanges(a.rgba,b.rgba);
    if(!mask)return false;
    const marks=regions(mask);
    if(!marks)return false;
    const lines=[],fragments=[];
    let circled=0;
    for(const r of marks){
      const base=r.direction===1?a.tones:b.tones;
      if(r.w>=16&&belowText(r,base))lines.push(r);
      else if(r.w>=5&&r.w<16&&belowText(r,base))fragments.push(r);
      else if(circle(r,base))circled++;
      else return false;
    }
    if(fragments.length&&!replacedFragments(fragments,lines))return false;
    return circled>0||lines.some(r=>r.w>=26);
  }

  return {sameText};
})();




'use strict';
// 对比同一画面的两张原图。只有单个格子的扫描条纹变清楚且字形一致，才收起前图。
const CellWipe=(()=>{
  const W=640,H=360,N=W*H;
  const pixel=(x,y)=>4*(y*W+x);
  const brightness=(p,k)=>Math.max(p[k],p[k+1],p[k+2]);
  const red=(p,k)=>Math.max(0,p[k]-Math.max(p[k+1],p[k+2]));

  function changedArea(a,b){
    let left=W,right=0,top=H,bottom=0,count=0;
    for(let k=0;k<N*4;k+=4){
      if(Math.abs(a[k]-b[k])<13&&Math.abs(a[k+1]-b[k+1])<13&&Math.abs(a[k+2]-b[k+2])<13)continue;
      const i=k/4,x=i%W,y=Math.floor(i/W);
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(top<44||right-left>57||bottom-top>44||++count>2100)return null;
    }
    return count>=20&&right-left>=10&&bottom-top>=10?{left,right,top,bottom}:null;
  }

  function lineColor(p,left,right,y){
    const values=[];
    for(let x=left;x<=right;x++)values.push(red(p,pixel(x,y)));
    values.sort((a,b)=>a-b);
    return values[values.length>>1];
  }

  function colorBand(p,{left,right,top,bottom}){
    const low=Math.max(44,top-2),high=Math.min(H-1,bottom+2);
    const rows=[];
    for(let y=low;y<=high;y++)rows.push(lineColor(p,left+2,right-2,y));
    const cutoff=Math.max(...rows)>110?104:18;
    const first=rows.findIndex(c=>c>=cutoff),last=rows.findLastIndex(c=>c>=cutoff);
    if(first<0||last-first<9||rows.slice(first,last+1).some(c=>c<cutoff))return null;
    const y0=low+first,y1=low+last;
    if(top<y0-3||bottom>y1+3)return null;
    const edge=[];
    for(let x=left;x<=right;x++){
      let colored=0;
      for(let y=y0+2;y<=y1-2;y++)if(red(p,pixel(x,y))>=cutoff)colored++;
      if(colored>=(y1-y0-3)*.55)edge.push(x);
    }
    if(edge.length<9)return null;
    const x0=edge[0],x1=edge.at(-1);
    if(x0-left>3||right-x1>3||edge.length<(x1-x0+1)*.76)return null;
    return {x0,x1,y0,y1,cutoff};
  }

  // 两条框线都须向格子外延伸，排除飘过的光标、红色手写线和孤立文字。
  function gridBorders(p,{x0,x1,y0,y1}){
    function extendsAt(y){
      let left=0,right=0;
      for(let x=Math.max(0,x0-14);x<=x0-3;x++)left+=brightness(p,pixel(x,y))<220;
      for(let x=x1+3;x<=Math.min(W-1,x1+14);x++)right+=brightness(p,pixel(x,y))<220;
      return Math.max(left,right)>=10;
    }
    return [y0-2,y0-1,y0,y0+1].some(extendsAt)&&[y1-1,y1,y1+1,y1+2].some(extendsAt);
  }

  function uniformity(a,b,{x0,x1,y0,y1,cutoff}){
    const before=[],after=[];
    for(let y=y0+2;y<=y1-2;y++){
      before.push(lineColor(a,x0+1,x1-1,y));
      after.push(lineColor(b,x0+1,x1-1,y));
    }
    const target=Math.max(...after);
    const spread=target-Math.min(...after);
    const pale=cutoff<100;
    if(spread>(pale?8:34))return null;
    const visible=before.filter(c=>c>=target*(pale ? .44 : .30)).length;

    let crossings=0,roughA=0,roughB=0,stronger=0;
    for(let i=0;i<before.length;i++){
      if(after[i]-before[i]>=(pale?4:7))stronger++;
      if(!i)continue;
      roughA+=Math.abs(before[i]-before[i-1]);
      roughB+=Math.abs(after[i]-after[i-1]);
      if((before[i]>=target*.56)!==(before[i-1]>=target*.56))crossings++;
    }
    const striped=!pale&&crossings>=4;
    if(striped)return visible>=before.length*.5?{striped}:null;
    // 轻微扫描线还须在多行上变得更均匀。两张清晰格的压缩抖动没有方向性证据。
    const sum=values=>values.reduce((total,n)=>total+n,0);
    const deepest=after.reduce((n,value,i)=>Math.max(n,value-before[i]),0);
    if(visible<before.length*.8||stronger<(pale?3:2)||deepest<(pale?7:17)||
       roughA<roughB+Math.max(12,roughA*.20)||sum(after)-sum(before)<before.length*3)return null;
    return {striped};
  }

  function sameGlyph(a,b,{x0,x1,y0,y1},striped){
    const fadedRows=new Set();
    if(striped){
      for(let y=y0+2;y<=y1-2;y++){
        const level=lineColor(b,x0+1,x1-1,y);
        if(lineColor(a,x0+1,x1-1,y)<level*.56)fadedRows.add(y);
      }
    }
    function difference(from,to){
      let total=0;
      for(let y=y0+2;y<=y1-2;y++){
        for(let x=x0+1;x<=x1-1;x++){
          const ink=brightness(from,pixel(x,y));
          if(ink>=122)continue;
          total++;
          let matching=255;
          // 百叶窗交界把抗锯齿向左右各带出一个像素。只在已识别的浅扫描行放宽一次。
          const horizontal=fadedRows.has(y)?2:1;
          for(let dy=-1;dy<=1;dy++){
            for(let dx=Math.max(-horizontal,x0+1-x);dx<=Math.min(horizontal,x1-1-x);dx++)matching=Math.min(matching,brightness(to,pixel(x+dx,y+dy)));
          }
          if(matching>=142)return false;
        }
      }
      return total>=3;
    }
    return difference(a,b)&&difference(b,a);
  }

  // 数字翻转时允许旧字形从上一张已保留的原码中核对。没有原码或整格新字时不折叠。
  function changing(previous,a,b,band,refine=false){
    const {x0,x1,y0,y1,cutoff}=band;
    if(!previous||cutoff<100||!gridBorders(previous,band))return false;
    let high=0,low=0,steps=0,source=0,target=0,bit=0;
    for(let y=y0+1;y<y1;y++){
      const p=lineColor(a,x0+1,x1-1,y);
      if(lineColor(previous,x0+1,x1-1,y)>42||lineColor(b,x0+1,x1-1,y)<166)return false;
      // 三倍缩小后的白色扫描缝有时会混入红底。只在原始格、待定格、完成格三图齐备时检查相对色差。
      const state=refine?(p>=176?1:p<=105?-1:0):(p>=140?1:p<70?-1:0);
      if(state===1)high++;
      if(state===-1)low++;
      if(state&&bit&&state!==bit)steps++;
      bit=state||bit;
      for(let x=x0+1;x<x1;x++){
        const j=pixel(x,y);
        if(brightness(previous,j)<136)source++;
        if(brightness(b,j)<136)target++;
        if(brightness(a,j)>=150)continue;
        let match=false;
        for(const k of [j,j-4,j+4,j-4*W,j+4*W])
          if(brightness(previous,k)<157||brightness(b,k)<157)match=true;
        if(!match)return false;
      }
    }
    return high>=3&&low>=3&&steps>=6&&source>=5&&target>=5;
  }
  function covered(a,b,previous,refine=false){
    if(a?.length!==N*4||b?.length!==N*4)return false;
    const area=changedArea(a,b);
    if(!area)return false;
    const band=colorBand(b,area);
    if(!band||!gridBorders(b,band))return false;
    const improvement=uniformity(a,b,band);
    for(let y=area.top;y<=area.bottom;y++)for(let x=area.left;x<=area.right;x++){
      if(x>=band.x0-1&&x<=band.x1+1&&y>=band.y0-1&&y<=band.y1+1)continue;
      const j=pixel(x,y);
      if(Math.max(Math.abs(a[j]-b[j]),Math.abs(a[j+1]-b[j+1]),Math.abs(a[j+2]-b[j+2]))>47)return false;
    }
    return Boolean(improvement&&sameGlyph(a,b,band,improvement.striped))||changing(previous,a,b,band)||
      refine&&changing(previous,a,b,band,true);
  }

  return {covered};
})();





'use strict';
// 在原图已入库、常规选页已有结果后，比较同一讲义中的递进画面。
// 只产生“某一张原图足以替代另一张原图”的建议。不能拿几张不同时间的局部拼成证据。
const MotionSteps=(()=>{
  const {W,H}=SheetChoice,N=W*H,head=W*38;
  function boundary(a,b){
    const elapsed=b.sourceTime-a?.sourceTime;
    return !a||a.part!==b.part||a.w!==b.w||a.h!==b.h||b.manual||b.learningExcluded||
      Number.isFinite(elapsed)&&(elapsed<0||elapsed>45);
  }
  // 高亮的格子可能表示改错之前和之后。用“实心底色+内部字形”区分错误位和移动光点。
  function highlights(){
    const groups=[],trail=[],wipes=[];
    let last,signature='',stack;
    function reset(){last=stack=null;signature='';trail.length=0;}
    // 百叶窗切换到下一格的途中，两格可能先后只出现几条红纹。只有前后两个清晰状态都在
    // 且其余内容没变，才移出中间帧。只暂存最近的着色片段，不在历史库保存特征。
    function wipe(a,cell){
      const {from,to,y0,y1}=cell;
      let clear=0,area=0;
      for(let y=y0;y<=y1;y++)for(let x=from;x<to;x++){
        const k=4*(W*y+x);
        if(a[k]-Math.max(a[k+1],a[k+2])<45)clear++;
        area++;
      }
      return clear>=area*.97;
    }
    function sameOutside(a,b,{from,to,y0,y1}){
      let stray=0;
      for(let i=0,k=0;i<N;i++,k+=4){
        const d=Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
        if(d<59)continue;
        if((i/W|0)>=y0-2&&(i/W|0)<=y1+2&&i%W>=from-2&&i%W<=to+1)continue;
        if(d>128||++stray>1)return false;
      }
      return true;
    }
    function striped(image,{from,to,y0,y1}){
      let peaks=0,up=false,last=0;
      for(let y=y0;y<=y1;y++){
        let sum=0;
        for(let x=from;x<to;x++){
          const k=4*(W*y+x);
          sum+=image[k]-Math.max(image[k+1],image[k+2]);
        }
        const strength=sum/(to-from);
        if(strength>last+35&&!up){up=true;peaks++;}
        else if(last-strength>35)up=false;
        last=strength;
      }
      return peaks>=3;
    }
    function inspect(id,px,blocks){
      if(blocks.length>9){trail.length=0;return;}
      const complete=blocks.filter(r=>!striped(px,r));
      const item={id,px,complete};
      if(complete.length>1){
        for(let k=trail.length-1;k>=0;k--){
          const old=trail[k];
          if(old.complete.length!==complete.length-1||!old.complete.every(r=>complete.some(b=>b.key===r.key)))continue;
          const extra=complete.find(b=>!old.complete.some(r=>b.key===r.key));
          if(!extra||!old.complete.some(r=>Math.abs(r.y0-extra.y0)<=3&&Math.abs(r.y1-extra.y1)<=3))continue;
          // 起始与结束两张都将保留，光标可随讲解移动。准备收起的中间帧必须与终稿逐点核对。
          if(!wipe(old.px,extra)||!sameCaption(old.px,px))continue;
          const mid=trail.slice(k+1).filter(t=>striped(t.px,extra)&&sameOutside(t.px,px,extra)).map(t=>t.id);
          if(mid.length)wipes.push({from:old.id,to:id,mid});
          break;
        }
      }
      trail.push(item);if(trail.length>9)trail.shift();
    }
    function sameCaption(a,b){
      for(let k=0;k<head*4;k+=4)if(Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]))>70)return false;
      return true;
    }
    function add(p,px){
      if(boundary(last,p))reset();
      if(p.manual||p.learningExcluded)return;
      last=p;
      const spans=[];
      for(let y=42;y<H;y++){
        let start=-1,end=-1;
        for(let j=0,k=y*W*4;j<=W;j++,k+=4){
          if(j<W&&px[k]-Math.max(px[k+1],px[k+2])>118){
            if(start<0)start=j;
            end=j;
          }
          // 数字的竖笔画会将色块分割。只在同一行跨过狭窄缝隙，随后在原图中复核填充率。
          if(start>=0&&(j-end>4||j===W)){
            const x=end+1,n=x-start;
            if(n>=9&&n<=72){
              let s=spans.find(a=>a.y1>=y-3&&Math.abs(a.from-x+n)<=2&&Math.abs(a.to-x)<=2);
              if(!s){s={from:x-n,to:x,y0:y,hits:0};spans.push(s);}
              s.y1=y;s.hits++;
              if(spans.length>64){reset();return;}
            }
            start=-1;
          }
        }
      }
      const cells=[];
      for(const r of spans){
        const w=r.to-r.from,h=r.y1-r.y0+1;
        if(h<9||h>46||w<h*.55||w>h*2||r.hits<4)continue;
        let fill=0,ink=0;
        for(let y=r.y0;y<=r.y1;y++)for(let x=r.from;x<r.to;x++){
          const j=4*(y*W+x);
          if(px[j]-Math.max(px[j+1],px[j+2])>96)fill++;
          if(y>r.y0+1&&y<r.y1-1&&x>r.from+1&&x<r.to-2&&Math.max(px[j],px[j+1],px[j+2])<137)ink++;
        }
        if(fill>=w*h*.62&&ink>=5)cells.push({...r,key:Math.round((r.from+r.to)/8)+'.'+Math.round((r.y0+r.y1)/8)});
      }
      if(!cells.length){reset();return;}
      inspect(p.id,px,cells);
      const key=cells.map(r=>r.key).sort().join(',');
      if(!stack||key!==signature){stack=[];groups.push(stack);signature=key;}
      const top=Math.min(...cells.map(r=>r.y0)),bottom=Math.max(...cells.map(r=>r.y1));
      let outside=0;
      for(let y=top;y<=bottom;y++)for(let x=0;x<W;x++){
        const j=4*(y*W+x);
        if(px[j]-Math.max(px[j+1],px[j+2])>80&&!cells.some(r=>x>=r.from-2&&x<=r.to+1))outside++;
      }
      stack.push({id:p.id,outside,incomplete:cells.some(r=>striped(px,r))});
    }
    function finish(removed){
      for(const group of groups){
        const whole=group.filter(r=>!r.incomplete);
        const options=whole.length?whole:group;
        const clear=options.reduce((a,b)=>b.outside<a.outside?b:a);
        // 尚未看到下一格完全展开便结束时，仍需要前一格独立、清楚的版本。
        if(!options.some(r=>r.outside<=clear.outside+12&&!removed.has(r.id)))removed.delete(clear.id);
      }
      for(const q of wipes)for(const id of q.mid)removed.set(id,'animation');
      for(const q of wipes){removed.delete(q.from);removed.delete(q.to);}
      groups.length=wipes.length=0;reset();
    }
    return {add,reset,finish};
  }
  function spans(a,min,gap=0){
    const out=[];
    for(let i=0;i<a.length;i++)if(a[i]>=min){
      if(out.length&&i-out.at(-1).r<=gap+1)out.at(-1).r=i;
      else out.push({l:i,r:i});
    }
    return out;
  }
  // 从同高竖边找出方波。两个相邻竖边之间只能有一个电平，表格的上下框不合格。
  function waveform(line,limit){
    const bands=[];
    for(let x=0;x<W;x++){
      let top=0,end=0;
      for(let y=40;y<limit;y++){
        if(line[y*W+x]){if(!top)top=y;end=y;}
        if(!top||y-end<3&&y+1<limit)continue;
        if(end-top>=10&&end-top<=50){
          let b=bands.find(g=>Math.abs(g.top-top)<=2&&Math.abs(g.end-end)<=2);
          if(!b){b={top,end,x:[]};bands.push(b);}
          if(!b.x.length||x-b.x.at(-1)>2)b.x.push(x);
          if(bands.length>85)return;
        }
        top=0;
      }
    }
    let best;
    for(const b of bands){
      const {x,top,end}=b;
      if(x.length<2||x.length>56)continue;
      let pulses=0,prev=0,valid=true;
      for(let i=1;i<x.length;i++){
        const lo=x[i-1]+3,hi=x[i]-3,w=hi-lo+1;
        if(w<3||w>134){valid=false;break;}
        let up=0,down=0;
        for(let j=lo;j<=hi;j++){
          for(let y=top-2;y<=top+2;y++)if(line[y*W+j]){up++;break;}
          for(let y=end-2;y<=end+2;y++)if(line[y*W+j]){down++;break;}
        }
        const lane=up>down?1:2;
        if(Math.max(up,down)<w*.65||Math.min(up,down)>w*.24||prev===lane){valid=false;break;}
        prev=lane;pulses++;
      }
      if(!valid||!pulses||best&&best.x.length>=x.length)continue;
      const extent=(point,step)=>{
        let last=point;
        for(let col=point;col>=0&&col<W&&Math.abs(col-last)<=3;col+=step){
          for(let d=-2;d<=2;d++)if(line[(top+d)*W+col]||line[(end+d)*W+col]){last=col;break;}
        }
        return last;
      };
      const left=extent(x[0],-1),right=extent(x.at(-1),1);
      best={...b,left,right};
    }
    return best;
  }
  const BLACK=1,BLUE=2,RED=4,OTHER=8;
  // 每个像素一个字节保存弱笔画的颜色类别，仅强笔画会发起覆盖检查。避免缓存整套原图。
  function describe(px){
    const line=new Uint8Array(N),ink=new Uint8Array(N);
    let paper=0,header=0,body=0,wire=0,redBody=0;
    const important=[],color=[];
    for(let i=0,k=0;i<N;i++,k+=4){
      const r=px[k],g=px[k+1],b=px[k+2],lo=Math.min(r,g,b),hi=Math.max(r,g,b),d=hi-lo;
      if(lo>=235)paper++;
      const blue=b-r>12&&b-g>4,red=r-Math.max(g,b);
      if(blue){line[i]=1;if(i>=head)wire++;}
      if(hi<202&&d<74)ink[i]|=BLACK;
      if(blue)ink[i]|=BLUE;
      if(red>19)ink[i]|=RED;
      if(d>24&&!blue&&red<=19)ink[i]|=OTHER;
      let c=0;
      if(hi<151&&d<60)c=BLACK;
      else if(red>47)c=RED;
      else if(blue&&b-r>32)c=BLUE;
      else if(d>65&&!blue&&red<=19)c=OTHER;
      if(!c)continue;
      if(i<head)header++;else body++;
      if(i>=head&&c===RED)redBody++;
      if(c===BLUE)color.push(i);
      else important.push(i*16+c);
      if(important.length+color.length>30500)return;
    }
    if(paper<N*.73||header<90)return;
    const devices=wire>=460?frames(line):null;
    const wave=wire>=55?waveform(line,devices?.top||H):null;
    const f={ink,important,color,body,header,wave,devices,redBody};
    if(devices)classify(f);
    return f;
  }
  function aligned(a,b){
    if(!a||!b||Math.abs(a.top-b.top)>2||Math.abs(a.end-b.end)>2)return false;
    return a.x.every(x=>b.x.some(j=>Math.abs(j-x)<=1));
  }
  function visible(ink,i,c){
    return (ink[i]|ink[i+1]|ink[i-1]|ink[i-W]|ink[i+W])&c;
  }
  function headerMatch(a,b){
    // 原坐标比较两遍，防止“同模板换一个字”被当成同一标题。
    for(const [src,dst] of [[a,b],[b,a]]){
      let misses=0;
      for(const i of src.color){
        if(i>=head)break;
        if(!(dst.ink[i]&BLUE)&&++misses>4)return false;
      }
      for(const code of src.important){
        const i=code>>4,c=code&15;
        if(i>=head)break;
        if(c===RED&&src.devices&&i>=W*24&&titleUnderline(src))continue;
        if(!dst.body&&c===BLACK&&i%W>=W*.64)continue;
        if(!(dst.ink[i]&c)&&++misses>4)return false;
      }
    }
    return true;
  }
  function titleUnderline(f){
    if(f.underline!=null)return f.underline;
    let left=W,right=0,top=H,end=0,n=0;
    for(const k of f.important){
      const i=k>>4;
      if(i>=head)break;
      if((k&15)!==RED)continue;
      left=Math.min(left,i%W);right=Math.max(right,i%W);
      top=Math.min(top,i/W|0);end=Math.max(end,i/W|0);n++;
    }
    return f.underline=top>=24&&right-left>=25&&end-top<=5&&n>=right-left;
  }
  function plotted(a,b){
    const u=a.wave,v=b.wave;
    if(!v||!aligned(u,v)||u.left<v.left-1||u.right>v.right+1)return false;
    // 保留横线的两端及所有跳变。只允许向图外延伸，不能在原有两条边之间插入新边。
    if(v.x.some(x=>x>u.left+2&&x<u.right-2&&!u.x.some(t=>Math.abs(t-x)<=1)))return false;
    for(const i of a.color){
      const y=i/W|0;if(y<u.top-2||y>u.end+2)continue;
      if(!visible(b.ink,i,BLUE))return false;
    }
    return true;
  }
  function unchanged(a,b){
    for(const code of a.important){
      const i=code>>4,c=code&15;
      if(i>=head&&!(b.ink[i]&c))return false;
    }
    for(const i of a.color)if(i>=head&&!visible(b.ink,i,BLUE))return false;
    return true;
  }
  // 只出现标题、角落说明或底部提示的空白页。部分展开的副标题也必须被后图覆盖。
  function opening(a,b){
    if(a.body>900||a.devices||a.wave||b.body<a.body+650)return false;
    // 只剩几条稀疏的扫描纹，还未出现一行字。后图必须逐点含有这些旧笔画。
    if(a.body<100&&a.body>0&&b.body>10*a.body&&unchanged(a,b)){
      const counts=new Uint16Array(H);let left=W,right=0,lines=0;
      for(const k of a.important)if((k>>4)>=head){
        const p=k>>4;if(!counts[p/W|0]++)lines++;
        left=Math.min(left,p%W);right=Math.max(right,p%W);
      }
      if(lines>=3&&right-left>75&&counts.every((n,y)=>!n||!counts[y-1]&&!counts[y+1]))return true;
    }
    let misses=0;
    for(const k of a.important){
      const i=k>>4,c=k&15;
      if(i>=head&&(c!==RED||i<W*H*.70))return false;
      if(!(b.ink[i]&c)&&(!visible(b.ink,i,c)||++misses>2))return false;
    }
    return a.color.every(i=>visible(b.ink,i,BLUE));
  }
  // 方波末端的独立对勾。两笔必须连贯，先向右下、再向右上，不接触其他数字或运算符。
  function endCheck(f){
    if(f.tick!==undefined)return f.tick;
    f.tick=false;
    const w=f.wave;
    if(!w)return false;
    const y=new Uint16Array(W);
    let left=W,right=0,bottom=0,turn=0,n=0;
    for(const k of f.important){
      const p=k>>4;
      if(p<head||(k&15)!==RED)continue;
      const x=p%W,row=p/W|0;
      if(row<w.top-4||row>w.end+30||x<w.right-47||x>w.right+18)return false;
      left=Math.min(x,left);right=Math.max(x,right);y[x]=Math.max(y[x],row);n++;
      if(row>bottom){bottom=row;turn=x;}
    }
    if(n<32||n>220||right-left<15||turn-left<4||right-turn<10||
       bottom<y[left]+4||bottom<y[right]+12||bottom<=w.end||right<w.right-14)return false;
    for(let x=left+1;x<=right;x++){
      if(!y[x]||Math.abs(y[x]-y[x-1])>4||(x<=turn?y[x]<y[x-1]-1:y[x]>y[x-1]+1))return false;
    }
    return f.tick={x:right,y:y[right]};
  }
  // 非设备图的渐进时序线。旧字和旧笔迹须还在，并逐项检查新增部分是否都属于同一波形。
  function extended(a,b){
    if(!b.wave||!unchanged(a,b))return false;
    let notes=0;
    for(const code of b.important){
      const i=code>>4,c=code&15;
      if(i<head||a.ink[i]&c)continue;
      if(c!==RED||!endCheck(b))return false;
      notes++;
    }
    if(!a.wave){
      // 第一小段只有一条竖边，尚不足以单独识别方波。在完整图上验证原有段和新延伸。
      const w=b.wave;
      let old=0,gain=0,left=W,right=0;
      for(const i of a.color)if(i>=W*(w.top-2)&&i<W*(w.end+3)&&i%W>=w.left&&i%W<=w.right){
        old++;left=Math.min(left,i%W);right=Math.max(right,i%W);
      }
      if(old<12||w.x.length<3||w.x.filter(x=>x>left+2&&x<right-2).length>1)return false;
      for(const i of b.color)if(i>=head&&!visible(a.ink,i,BLUE)){
        if(i<W*(w.top-2)||i>=W*(w.end+3)||i%W<w.left-2||i%W>w.right+2)return false;
        if(i%W>left+2&&i%W<right-2)return false;
        gain++;
      }
      return gain>=40;
    }
    if(!plotted(a,b))return false;
    const u=a.wave,v=b.wave;
    let extra=0;
    for(const i of b.color){
      if(i<head||visible(a.ink,i,BLUE))continue;
      const y=i/W|0,x=i%W;
      if(y<v.top-2||y>v.end+2||x>=u.left+2&&x<=u.right-2)return false;
      extra++;
    }
    return !notes||extra>=5||v.right-u.right>=5||u.left-v.left>=5;
  }
  // 两个空心设备框，框间一根串行线或多根并行线。先找同高的两段上边，再核对四根竖线。
  function frames(line){
    function wall(x,y){
      for(let k=x-2;k<=x+2;k++){
        let count=0;
        for(let row=y+2;row<y+49;row++)if(line[row*W+k])count++;
        if(count>=39)return k;
      }
    }
    for(let top=56;top<H-72;top++){
      const strip=line.subarray(top*W,(top+1)*W);
      let run=0,first=false;
      for(let x=0;x<W;x++){
        if(strip[x]){if(++run>=23){first=true;break;}}
        else run=0;
      }
      if(!first)continue;
      const tops=spans(strip,1,2).filter(t=>t.r-t.l>34&&t.r-t.l<194);
      if(tops.length!==2||tops[1].l-tops[0].r<80)continue;
      const [left,l,r,right]=[tops[0].l,tops[0].r,tops[1].l,tops[1].r].map(x=>wall(x,top));
      if(!left||!l||!r||!right)continue;
      let bottom=top;
      for(let j=top+1;j<H&&j-bottom<9;j++)if(line[j*W+right])bottom=j;
      if(bottom-top<68)continue;
      const counts=new Uint16Array(H);
      for(let y=top+3;y<bottom-3;y++)for(let x=l+3;x<r-2;x++)counts[y]+=line[y*W+x];
      const rails=spans(counts,(r-l-5)*.52,1);
      if(rails.length===1&&rails[0].r-rails[0].l<=4||rails.length>=4&&rails.length<=24&&
        rails[0].r-rails[0].l>=3&&rails[1].r-rails[1].l>=2)
        return {left,l,r,right,top,bottom,rails};
    }
  }
  function sameBoard(a,b){
    for(const k of ['left','l','r','right','top'])if(Math.abs(a[k]-b[k])>2)return false;
    if((a.rails.length===1)!==(b.rails.length===1))return false;
    return a.rails.slice(0,2).every((q,i)=>Math.abs(q.l-b.rails[i].l)<=2&&Math.abs(q.r-b.rails[i].r)<=2);
  }
  function classify(f){
    const d=f.devices,{top,bottom,left,l,r,rails}=d;
    const track=q=>Math.round((q.l+q.r)/2);
    const address=track(rails[0]),serial=rails.length===1;
    const control=serial?0:track(rails[1]);
    const rows=new Uint16Array(H);
    const cargo=[],dot=[],addr=[],flight=[],origin=[];
    for(const v of f.important){
      if((v&15)!==BLACK)continue;
      const i=v>>4,y=i/W|0,x=i%W;
      if(y<top||y>=bottom)continue;
      if(serial){
        if(Math.abs(y-address)<=7&&x>=l-2&&x<d.right+24)cargo.push(i);
      }else if(Math.abs(y-address)<=8){
        if(x>=r+2&&x<=r+20)addr.push(i);
        else if(x>=l-13&&x<r+2)origin.push(i);
      }else if(Math.abs(y-control)<=6&&x>=l-9&&x<=r+11)dot.push(i);
      else if(y>control+7){
        if(x>left+2&&x<l-1)rows[y]++;
        if(x>=l+4&&x<r-3&&y<=rails.at(-1).r+4)flight.push(i);
      }
    }
    function bounds(points){
      let x0=W,x1=0,y0=H,y1=0;
      for(const i of points){const x=i%W,y=i/W|0;x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);}
      return {x0,x1,y0,y1,w:x1-x0+1,h:y1-y0+1,n:points.length};
    }
    const data=spans(rows,2,1).filter(q=>{
      let a=W,b=0,count=0;
      if(q.r-q.l<4||q.r-q.l>13)return false;
      for(let y=q.l;y<=q.r;y++)for(let x=left+1;x<l-1;x++){
        if(!(f.ink[y*W+x]&BLACK))continue;
        count++;a=Math.min(a,x);b=Math.max(b,x);
      }
      return b-a>(l-left)*.6&&count>50;
    });
    const packet=bounds(cargo),signal=bounds(dot),destination=bounds(addr),depart=bounds(origin),moving=bounds(flight);
    const small=(box,w,h)=>!box.n||box.w<=w&&box.h<=h;
    if(serial){
      // 串行演示在连线起点可能只露出一个位。保留轨迹，直到整段里确实看到
      // 负载的淡出、平移和完整时钟。孤立短数字不能触发折叠。
      if(!f.wave||packet.n&&(packet.w<4||packet.w>2*(d.right-r)||packet.h<5||packet.h>12||packet.n<9))return;
    }else if(!small(signal,12,12)||!small(destination,13,14)||!small(depart,13,14)||!small(moving,l-left+14,14))return;
    f.carrier={serial,packet,signal,destination,depart,moving,data,address,control};
  }
  // 位串被复制进另一设备时，原表中那一行可能先被浮动副本遮住。只有接收端与恢复后的
  // 原表存在成对的同形行，才把对应的出发位置和移动路径视为动画。改写别的行仍会中断。
  function deliveries(f){
    const c=f.carrier,d=f.devices;
    if(c.pairs)return c.pairs;
    const pairs=c.pairs=[];
    if(!c.data.length||c.moving.n||d.right-d.r<d.l-d.left)return pairs;
    const rows=new Uint16Array(H);
    const from=d.r+4,to=d.right-Math.max(15,Math.round((d.right-d.r)*.18));
    for(const k of f.important){
      const i=k>>4,x=i%W,y=i/W|0;
      if((k&15)===BLACK&&x>=from&&x<=to&&y>c.control+7&&y<=d.rails.at(-1).r+6)rows[y]++;
    }
    const lines=spans(rows,2,1).filter(t=>t.r-t.l>=5&&t.r-t.l<=13);
    if(lines.length<2||lines.length>20)return pairs;
    const points=(l,r,t)=>f.important.filter(k=>{
      const i=k>>4,x=i%W,y=i/W|0;
      return (k&15)===BLACK&&x>=l&&x<=r&&y>=t.l&&y<=t.r;
    }).map(k=>k>>4);
    const right=lines.map(t=>({t,src:points(from,to,t)})).filter(q=>q.src.length>=60);
    for(const t of c.data){
      const src=points(d.left+2,d.l-2,t);
      if(src.length<60)continue;
      let min=1,best;
      const lowest=arr=>arr.reduce((v,i)=>Math.min(v,i%W),W);
      for(const q of right){
        if(Math.abs(q.src.length-src.length)>src.length*.38)continue;
        const x=lowest(q.src)-lowest(src),y=q.t.l-t.l;
        for(let dx=x-4;dx<=x+4;dx++)for(let dy=y-2;dy<=y+2;dy++){
          let misses=0;const delta=dx+dy*W;
          for(const i of src)if(!(f.ink[i+delta]&BLACK))misses++;
          for(const i of q.src)if(!(f.ink[i-delta]&BLACK))misses++;
          const rate=misses/(src.length+q.src.length);
          if(rate<min){min=rate;best=q.t;}
        }
      }
      if(best&&min<.23)pairs.push({send:best,receive:t});
    }
    return pairs;
  }
  function inside(q,x,y,margin=0){
    return q.n&&x>=q.x0-margin&&x<=q.x1+margin&&y>=q.y0-margin&&y<=q.y1+margin;
  }
  // 只放行明确落在轨道上的运动。接收框内的数据按行核对；同一个格子换数字不能放行。
  function contents(a,b,reverse,travel){
    const d=a.devices,A=a.carrier,B=b.carrier;
    let noise=0;
    for(const q of a.important){
      const i=q>>4,c=q&15;
      if(i<head||b.ink[i]&c)continue;
      const x=i%W,y=i/W|0;
      if(c===RED&&reverse)continue;
      if(c!==BLACK){if(!visible(b.ink,i,c))return false;continue;}
      if(A.serial&&inside(A.packet,x,y))continue;
      if(!A.serial){
        if(inside(A.signal,x,y)||inside(A.depart,x,y))continue;
        if(inside(A.destination,x,y)){
          if(!B.destination.n&&reverse)continue;
          if(!visible(b.ink,i,c)||!B.destination.n)return false;
          continue;
        }
        if(reverse&&A.data.some(t=>y>=t.l-6&&y<=t.r+6)&&x>=d.left-5&&x<=d.l+3)continue;
        if(!reverse&&A.data.length<B.data.length&&B.data.some(t=>y>=t.l-3&&y<=t.r+3)&&
            x>d.left+2&&x<d.l-2&&!A.data.some(t=>y>=t.l-2&&y<=t.r+2))continue;
        if(travel&&onPath(travel,x,y,d,0))continue;
      }
      if(visible(b.ink,i,c)&&++noise<=8)continue;
      return false;
    }
    for(const i of a.color){
      if(i<head||visible(b.ink,i,BLUE))continue;
      const x=i%W,y=i/W|0;
      if(reverse&&a.wave&&y>=a.wave.top-3&&y<=a.wave.end+3&&x>=a.wave.left-2&&x<=a.wave.right+2)continue;
      if(A.serial&&(inside(B.packet,x,y,1)||inside(A.packet,x,y,1)))continue;
      if(!A.serial){
        if(inside(B.signal,x,y,2)||inside(B.depart,x,y,2))continue;
        if(x>=d.left-8&&x<=d.l+3&&B.data.concat(A.data).some(t=>y>=t.l-8&&y<=t.r+8))continue;
        if(travel&&onPath(travel,x,y,d,7))continue;
      }
      return false;
    }
    return true;
  }
  function onPath(travel,x,y,d,pad){
    if(x<travel.left-pad||x>d.right-14)return false;
    if(x>=d.r+4-pad&&y>=travel.send.l-pad-4&&y<=travel.send.r+pad+4)return true;
    return travel.flying&&x<=travel.left+(d.l-d.left)+pad&&y>=travel.top-pad&&y<=travel.bottom+pad;
  }
  function bus(a,b){
    const A=a.carrier,B=b.carrier;
    if(!A||!B||!sameBoard(a.devices,b.devices)||!b.wave)return false;
    if(a.wave&&!plotted(a,b))return false;
    if(!A.serial){
      if(A.data.length>B.data.length||A.destination.n&&!B.destination.n)return false;
      if(A.data.some(t=>!B.data.some(u=>Math.abs(t.l-u.l)<3&&Math.abs(t.r-u.r)<3)))return false;
      if(B.moving.n)return false;
    }
    if(!A.moving.n&&contents(a,b,false)&&contents(b,a,true))return true;
    // 只在接收端确实出现更多数据、且发送方有对应行时复核单行的平移。
    if(A.serial||!A.destination.n||!B.destination.n||A.data.length>=B.data.length&&!A.moving.n)return false;
    for(const {send,receive} of deliveries(b)){
      if(A.data.some(t=>Math.abs(t.l-receive.l)<3)&&!A.moving.n)continue;
      const m=A.moving;
      if(m.n&&(m.y0<Math.min(send.l,receive.l)-3||m.y1>Math.max(send.r,receive.r)+3))continue;
      const flight={send,flying:!!m.n,left:m.n?m.x0-6:a.devices.r+2,top:m.y0-2,bottom:m.y1+2};
      if(contents(a,b,false,flight)&&contents(b,a,true,flight))return true;
    }
    return false;
  }
  // 末尾浅色格子随列一同展开。检验开头的空白、原表多条竖线和格内新字。
  // 不能仅凭“增加一笔”合并两个公式，更不能把换底色的已有格子合并。
  function finalCell(a,b,marks){
    if(!marks.length||marks.length>10||marks.some(r=>r.lost>0||r.top<44))return false;
    const left=Math.min(...marks.map(r=>r.left)),right=Math.max(...marks.map(r=>r.right));
    const top=Math.min(...marks.map(r=>r.top)),end=Math.max(...marks.map(r=>r.bottom));
    const w=right-left+1,h=end-top+1;
    if(w<10||w>42||h<10||h>36||left<3*w||w<h*.55||w>h*1.7)return false;
    let blank=0,fill=0,glyph=0;
    for(let y=top+2;y<end-1;y++)for(let x=left+2;x<right-1;x++){
      const k=(y*W+x)*4,u=a.rgba,v=b.rgba;
      if(Math.min(u[k],u[k+1],u[k+2])<220)return false;
      blank++;
      if(Math.min(v[k],v[k+1],v[k+2])>152&&Math.max(v[k],v[k+1],v[k+2])-Math.min(v[k],v[k+1],v[k+2])>=14)fill++;
      if(Math.max(v[k],v[k+1],v[k+2])<160)glyph++;
    }
    if(fill<blank*.55||glyph<5)return false;
    const cols=new Uint16Array(W);
    for(let x=left-3*w;x<=left+1;x++)for(let y=top;y<=end;y++){
      const k=(y*W+x)*4;
      if(a.rgba[k+2]-a.rgba[k]>12)cols[x]++;
    }
    const rails=spans(cols,h*.5,1).filter(t=>t.r-t.l<=4);
    return rails.length>=3&&rails.slice(-2).every((r,i)=>Math.abs(r.l-rails[rails.length-3+i].l-w)<=3);
  }
  // 题干和各行原式都在，只移动了强调笔，另在下面完整展开一行答案。
  function answer(a,b,marks){
    if(a.diagram||b.diagram||a.straight>350||b.straight>350||b.printed<a.printed+250)return false;
    const S=SheetChoice,upper=marks.filter(r=>r.lost);
    if(!upper.length||upper.length>6||!upper.some(r=>S.underlined(a,b,r))||
       !upper.every(r=>!r.added&&(S.underlined(a,b,r)||S.checkStroke(r))))return false;
    const lower=marks.filter(r=>!r.lost);
    if(lower.length<7)return false;
    const t=Math.min(...lower.map(r=>r.top)),l=Math.min(...lower.map(r=>r.left)),r=Math.max(...lower.map(r=>r.right));
    if(r-l<110||Math.max(...upper.map(r=>r.bottom))>t-10)return false;
    for(let i=W*(t-3);i<N;i++)if(a.tones.lum[i]<185||a.tones.chroma[i]>58)return false;
    return true;
  }
  function penExtension(a,b,marks){
    if(!a.wave||!b.wave||!plotted(a,b)||!plotted(b,a)||!marks.length||marks.length>3)return false;
    const u=a.word.tones.red,v=b.word.tones.red;
    if(marks.some(r=>r.lost||r.red<r.n*.65))return false;
    let base=0,touch=0;
    for(let i=head;i<N;i++){
      if(u[i]>46)base++;
      if(v[i]<=46||u[i]>28)continue;
      if(u[i-1]>40||u[i+1]>40||u[i-W]>40||u[i+W]>40||
         u[i-W-1]>40||u[i-W+1]>40||u[i+W-1]>40||u[i+W+1]>40)touch++;
    }
    if(base<35)return false;
    // 一段红圈继续画完或在原有完整下划线上补出圈选。分开出现的独立短符号保留。
    const onArc=r=>{
      if(r.n>5||r.w>3||r.h>3||r.top<=a.wave.end)return false;
      // 只接收横跨较长距离的原有弧线末端，拒绝数字旁的独立小红点。
      let count=0;
      for(let x=Math.max(0,r.left-24);x<=Math.min(W-1,r.right+24);x++){
        for(let y=r.top-4;y<=Math.min(r.bottom+4,H-1);y++)if(u[y*W+x]>40){count++;break;}
      }
      return count>=19&&touch>0;
    };
    return marks.every(r=>r.n>40&&SheetChoice.checkStroke(r)||onArc(r))&&marks.some(r=>r.n>40)||
      touch>=1&&marks.length===1&&marks[0].n>25&&marks[0].h>=18;
  }
  // 演示文字按横条逐步显现。只处理被两道断带截断、上下都有笔画的孤立标签。
  // 单一横线、负号、小数点、指数、在原式旁增加的内容都不满足此条件。
  function shutter(a,b,m){
    if(m.length>8||a.straight<160||m.some(r=>r.lost||r.h>3||r.w>27||r.color>0))return false;
    const left=Math.min(...m.map(r=>r.left)),right=Math.max(...m.map(r=>r.right));
    if(right-left<7||right-left>28)return false;
    const r=m.find(r=>r.n>=15&&r.h>=2&&r.w>=8);
    if(!r)return false;
    let above=0,below=0,side=0,bar=0;
    for(let y=r.top-8;y<=Math.min(H-1,r.bottom+8);y++){
      for(let x=Math.max(0,left-21);x<=Math.min(W-1,right+21);x++){
        const i=y*W+x;
        if(a.tones.lum[i]>173)continue;
        if(x<left-2||x>right+2){side++;continue;}
        if(y<r.top)above++;
        else if(y>r.bottom)below++;
      }
    }
    for(let y=Math.max(44,r.top-43);y<=r.top-6;y++){
      let n=0;
      for(let x=left-39;x<=right+39;x++){
        const i=y*W+x;
        if(x>=0&&x<W&&a.tones.chroma[i]>=14&&a.tones.red[i]<10)n++;
      }
      bar=Math.max(bar,n);
    }
    return above>=14&&below>=5&&side===0&&bar>=45&&b.printed>a.printed;
  }
  function tinyTail(a,b,marks){
    if(marks.length!==1||!a.wave||!b.wave||!plotted(a,b)||!plotted(b,a)||!unchanged(a,b))return false;
    const r=marks[0];
    if(r.n>6||r.w>3||r.h>4||r.red<r.n*.66||r.lost||r.top<=a.wave.top)return false;
    const check=endCheck(a);
    if(!check||!endCheck(b)||Math.abs(check.x-r.left)>2||Math.abs(check.y-r.bottom)>2)return false;
    let red=0;
    for(let y=r.top-3;y<=Math.min(H-1,r.bottom+3);y++)for(let x=Math.max(0,r.left-3);x<=Math.min(W-1,r.right+3);x++)
      if(a.word.tones.red[y*W+x]>40)red++;
    return red>=3;
  }
  function detail(a,b){
    if(!a.word||!b.word)return 0;
    const A=a.word,B=b.word;
    if(!a.redBody&&!b.redBody&&!a.wave&&A.straight<90)return 0;
    if((a.redBody||b.redBody)&&Emphasis.sameText(A,B))return 1;
    const m=SheetChoice.changes(A,B);
    if(!m||!m.length||m.length>250)return 0;
    if(tinyTail(a,b,m))return -1;
    return finalCell(A,B,m)||answer(A,B,m)||penExtension(a,b,m)||shutter(A,B,m)?1:0;
  }
  function fading(a,b){
    if(!a?.carrier?.serial||!b?.carrier?.serial)return false;
    const r=a.carrier.packet,s=b.carrier.packet;
    if(!s.n||Math.abs(r.x0-s.x0)>2||Math.abs(r.w-s.w)>3||r.n<s.n*1.25||
       Math.abs(a.wave.right-b.wave.right)>3)return false;
    // 同一位置的有效字形变淡，不能是新的一组数字。
    let unknown=0;
    for(const k of b.important){
      const i=k>>4;
      if((k&15)===BLACK&&inside(s,i%W,i/W|0)&&!visible(a.ink,i,BLACK))unknown++;
    }
    return unknown<=3;
  }
  function begin(){
    const recent=[],links=new Map(),serial=[],tails=[];let prev=null,train=null;
    function reset(){recent.length=0;prev=train=null;}
    function link(id,to,why){
      let dest=links.get(id);
      if(!dest){dest=[];links.set(id,dest);}
      dest.push({to,why});
    }
    function add(p,px,measured,known){
      if(boundary(prev,p))reset();
      if(p.manual||p.learningExcluded)return;
      const f=known||describe(px);
      if(!f){reset();return;}
      if(recent.length&&!headerMatch(recent.at(-1).f,f))reset();
      // 只保留最近三张非设备图的精细笔迹特征。其余历史只需轻量二值特征。
      if(measured?.clean&&measured.tones&&!f.devices){
        const {clean,diagram,outline,straight,printed,tones,ink,edge,coloredText}=measured;
        f.word={clean,diagram,outline,straight,printed,tones,ink,edge,coloredText,rgba:px};
      }
      links.set(p.id,[]);
      if(f.carrier?.serial){
        const a=recent.at(-1)?.f;
        if(!train||!a||!bus(a,f)){train=[];serial.push(train);}
        const {packet:q}=f.carrier;
        const offset=q.n?Math.max(0,f.devices.r-q.x0):0;
        train.push({id:p.id,ink:q.n,offset,width:q.w,span:f.wave.right-f.wave.left,fade:fading(a,f)});
      }else train=null;
      for(const item of recent){
        const a=item.f;
        if(a.body>900&&!a.word&&!a.devices&&!f.wave)continue;
        if(!headerMatch(a,f))continue;
        if(a.devices&&f.devices){
          if(bus(a,f))link(item.id,p.id,'animation');
        }else if(!a.devices&&!f.devices&&f.wave&&extended(a,f))link(item.id,p.id,'progress');
        else if(opening(a,f))link(item.id,p.id,'progress');
        else if(a.word&&f.word){
          const result=detail(a,f);
          if(result>0)link(item.id,p.id,'animation');
          if(result<0)tails.push([item.id,p.id]);
        }
      }
      prev=p;
      recent.push({id:p.id,f});
      if(recent.length>3)recent.at(-4).f.word=null;
      // 保留片头半透明状态，及尚未出现第二根竖边的第一小段波形，直到有完整图能直接核对。
      while(recent.length>3&&!f.wave&&recent[0].f.body>900&&!recent[0].f.devices&&!recent[0].f.wave)recent.shift();
      if(recent.length>24)recent.shift();
    }
    function finish(removed){
      reset();
      for(const [original,tail] of tails){
        if(removed.has(original)||removed.has(tail))continue;
        removed.set(tail,'animation');
        links.delete(original);
      }
      // 倒序选择，必须有一张终稿真正入选。不以 A 像 B、B 像 C 推导 A 被 C 覆盖。
      for(const train of serial){
        const visible=train.filter(q=>!removed.has(q.id));
        const moving=visible.filter(q=>q.ink);
        const last=visible.at(-1);
        if(!moving.length)continue;
        // 只有同一根线上看见负载平移并且时钟持续前进，才能把数字变化当作串行演示。
        const faded=new Set(train.filter(q=>q.fade).map(q=>Math.floor(q.span/8)));
        const whole=moving.filter(q=>q.width>=18&&q.ink>=24&&!q.fade);
        if(last.ink||faded.size<2||moving.length<4||whole.length<2||!moving.some(q=>q.offset>=8)||last.span-visible[0].span<26){
          for(const q of visible)links.delete(q.id);
          continue;
        }
        const best=whole.reduce((a,b)=>b.offset+b.ink*.05>a.offset+a.ink*.05?b:a);
        links.delete(best.id);
      }
      for(const [id,targets] of Array.from(links).reverse()){
        if(removed.has(id))continue;
        const hit=targets.find(q=>!removed.has(q.to));
        if(hit)removed.set(id,hit.why);
      }
      serial.length=tails.length=0;links.clear();
    }
    return {add,finish,reset};
  }
  // 画完的一行彩色字开始被擦掉。只有跨过多个字符、连续截断整行且没有新笔迹
  // 才用前一张清晰图。小数点、负号和独立改字不满足这些条件。
  function clippedLabel(a,b){
    const u=a.f,v=b.f;
    if(!u.devices||!v.devices||!sameBoard(u.devices,v.devices)||!u.wave||!v.wave||
       !plotted(u,v)||!plotted(v,u)||u.redBody<90||v.redBody>=u.redBody)return false;
    let left=W,right=0,low=H,high=0,total=0;
    const cols=new Uint16Array(W);
    for(let i=0,k=0;i<N;i++,k+=4){
      const p=a.px,q=b.px;
      if(Math.max(Math.abs(p[k]-q[k]),Math.abs(p[k+1]-q[k+1]),Math.abs(p[k+2]-q[k+2]))<49)continue;
      const x=i%W,y=i/W|0;
      if(y<H*.68||p[k]-p[k+1]<16||q[k+1]-p[k+1]<30)return false;
      left=Math.min(left,x);right=Math.max(right,x);low=Math.min(low,y);high=Math.max(high,y);
      if(high-low>4||++total>400)return false;
      cols[x]++;
    }
    if(total<42||right-left<48)return false;
    const stems=spans(cols,1,2);
    return stems.length>=4&&stems.every(({l,r})=>{
      for(let y=high+1;y<Math.min(H,high+8);y++)for(let x=l-1;x<=r+1;x++)
        if(x>=0&&x<W&&(v.ink[y*W+x]&RED))return true;
      return false;
    });
  }
  // 并行读取结束时，信号、地址及收到的那一行会同时淡出。用前一张的实际接收行
  // 和后一张同波形的稳定底板限定范围。任意一端不完整或后来增加了独立笔迹就不动。
  function clearing(a,b,c){
    const u=a.f,v=b.f,w=c.f,A=u.carrier,B=v.carrier,C=w.carrier;
    if(!A||!B||!C||A.serial||B.serial||C.serial||!u.wave||!v.wave||!w.wave||
       !sameBoard(u.devices,v.devices)||!sameBoard(v.devices,w.devices)||
       A.data.length!==1||A.destination.n<8||A.signal.n<14||B.destination.n||B.signal.n||
       C.data.length||C.destination.n||C.signal.n||A.moving.n||B.moving.n||C.moving.n||
       !plotted(u,v)||!plotted(v,w)||!plotted(w,v)||!deliveries(u).length)return false;
    const d=u.devices,t=A.data[0];
    let address=0,signal=0,load=0;
    const x=a.px,y=b.px,z=c.px;
    for(let i=0,k=0;i<N;i++,k+=4){
      const diff=Math.max(Math.abs(y[k]-z[k]),Math.abs(y[k+1]-z[k+1]),Math.abs(y[k+2]-z[k+2]));
      if(diff<46)continue;
      const j=i%W,row=i/W|0;
      if(row>H*.68&&z[k]-z[k+1]>=12&&Math.min(y[k],y[k+1],y[k+2])>=218&&visible(w.ink,i,RED))continue;
      if(diff<68&&Math.abs(row-v.wave.end)<=1&&Math.abs(j-v.wave.right)<=1&&
         z[k+2]>z[k]+18&&y[k+2]>y[k]+12)continue;
      if(inside(A.destination,j,row,1))address++;
      else if(inside(A.signal,j,row,1))signal++;
      else if(j>=d.left-7&&j<=d.l+5&&row>=t.l-7&&row<=t.r+7)load++;
      else return false;
      for(let ch=0;ch<3;ch++){
        const q=k+ch;
        if(y[q]<Math.min(x[q],z[q])-35||y[q]>Math.max(x[q],z[q])+35)return false;
      }
    }
    return address+signal>=4&&load>=4&&load<150;
  }
  return {begin,highlights,boundary,describe,headerMatch,opening,clippedLabel,clearing,
    sameBoard,plotted,visible,deliveries,bus};
})();

'use strict';
// 原图先进入历史，精选只追加可恢复的折叠建议。原先自动精简与旧课次不运行这一轮。
const HandSelection=(()=>{
  const {W,H}=SheetChoice,M=MotionSteps;
  const black=1,blue=2,red=4;
  // 投影到缩小图后，鼠标和小数点大小相近。只有原图上能看到完整指针才收起。
  // 指针叠在标红格子里时，白色内芯比黑色边线更清楚。等待图标还须有圆环和斜边。
  function pointer(before,after){
    const L=48;
    let x=L,y=L,right=0,end=0,n=0,onRed=0;
    let l=L,r=0,t=L,b=0,ring=0;
    for(let i=0;i<L*L;i++){
      const k=4*i,X=i%L,Y=i/L|0;
      if(Math.max(Math.abs(before[k]-after[k]),Math.abs(before[k+1]-after[k+1]),Math.abs(before[k+2]-after[k+2]))<48)continue;
      if(after[k+2]-after[k]>42&&after[k+2]-after[k+1]>16&&before[k]>204){
        l=Math.min(l,X);t=Math.min(t,Y);r=Math.max(r,X);b=Math.max(b,Y);ring++;
      }
      if(before[k]-Math.max(before[k+1],before[k+2])>90)onRed++;
      x=Math.min(x,X);right=Math.max(right,X);y=Math.min(y,Y);end=Math.max(end,Y);n++;
    }
    const w=right-x+1,h=end-y+1;
    if(w<8||w>29||h<12||h>32||n<22)return false;
    if(w<=18&&h<=24&&SheetChoice.arrow(before,after))return true;
    if(onRed>=n*.58&&w<=17&&h<=23&&h>w*1.15){
      // 红底上的白箭头应有黑色竖边、连续斜边、渐宽的白心和下端尾巴。
      let stem=0,slant=0,core=0,tail=0;
      for(let j=0;j<h;j++){
        let vertical=false,diagonal=false;
        for(let i=0;i<w;i++){
          const k=4*((y+j)*L+x+i),dark=after[k]<148&&after[k+1]<118;
          if(i<3&&dark)vertical=true;
          if(Math.abs(i-j)<=2&&dark)diagonal=true;
          if(j>=4&&j<w-1&&i>=2&&i<j-1&&after[k+1]>174&&after[k+2]>174)core++;
          if(j>=w&&i>w*.34&&i<w-1&&dark)tail++;
        }
        if(vertical)stem++;
        if(j<=w&&diagonal)slant++;
      }
      if(stem>=h*.64&&slant>=w*.75&&core>=12&&tail>=5)return true;
    }
    if(ring<64||r-l<10||r-l>19||Math.abs((r-l)-(b-t))>3||l-x<3||t>y+4||end-b<4)return false;
    const cx=(l+r)/2,cy=(t+b)/2;
    if(after[4*(Math.round(cy)*L+Math.round(cx))]<184)return false;
    let slant=0,tail=0;
    for(let j=y;j<=end;j++)for(let i=x;i<Math.min(x+14,L);i++){
      const k=4*(j*L+i);
      if(after[k+1]>=181||before[k+1]<201||Math.abs(after[k]-after[k+2])>34)continue;
      if(Math.abs((i-x)-(j-y-7))<=3&&j<=b+6)slant++;
      if(j>end-7&&i>=x+2)tail++;
    }
    return slant>=7&&tail>=5;
  }
  async function cursor(a,b,ctx){
    const u=a.f,v=b.f;
    if(!ctx||a.p.w<960||a.p.h<540||u.wave||v.wave||u.devices||v.devices||
       Math.min(u.redBody,v.redBody)<55||Math.abs(u.redBody-v.redBody)>45||
       Math.abs(u.body-v.body)>85||!M.headerMatch(u,v))return 0;
    const x=a.px,y=b.px;
    let l=W,r=0,t=H,d=0,n=0;
    for(let k=0;k<x.length;k+=4){
      if(Math.max(Math.abs(x[k]-y[k]),Math.abs(x[k+1]-y[k+1]),Math.abs(x[k+2]-y[k+2]))<39)continue;
      const i=k/4,j=i%W,row=i/W|0;
      l=Math.min(l,j);r=Math.max(r,j);t=Math.min(t,row);d=Math.max(d,row);
      if(++n>112||row<38||r-l>11||d-t>13)return 0;
    }
    if(n<5||r-l<2||d-t<3)return 0;
    const left=((l+r)>>1)-8,top=((t+d)>>1)-8;
    if(left<0||top<0||left+16>W||top+16>H)return 0;
    const read=async q=>{
      const w=q.p.w/W,h=q.p.h/H;
      const bitmap=await createImageBitmap(q.image,Math.round(left*w),Math.round(top*h),Math.round(16*w),Math.round(16*h),
        {resizeWidth:48,resizeHeight:48,resizeQuality:'high'});
      try{ctx.drawImage(bitmap,0,0);return ctx.getImageData(0,0,48,48).data;}finally{bitmap.close();}
    };
    try{
      const before=await read(a),after=await read(b);
      if(pointer(before,after))return 1;
      if(pointer(after,before))return -1;
    }catch{/* 局部原图不可用时不改变选择。 */}
    return 0;
  }
  // 在原候选还齐全时登记稀疏的圈、括线、勾等。常规选页有时把擦掉笔记的
  // 干净画面当成终稿。若最终没有一张保住整组笔迹，找回原先最完整的一张。
  function annotations(){
    const list=[];
    const marked=new Uint8Array(W*H),steps=[-W-1,-W,-W+1,-1,1,W-1,W,W+1];
    let segment=0,last;
    function add(p,px){
      if(M.boundary(last,p))segment++;
      last=p;
      if(p.manual||p.learningExcluded)return;
      const points=[],seeds=[];
      let left=W,right=0,top=H,bottom=0;
      marked.fill(0);
      for(let i=38*W,k=38*W*4;i<W*H;i++,k+=4){
        if(px[k]-Math.max(px[k+1],px[k+2])<57)continue;
        if(seeds.push(i)>5000)return;
        marked[i]=1;
      }
      // 按实际相连的每一笔量粗细。跨很远的两个实心红点合起来也很稀疏，
      // 却只是在不同轨道上移动的动画，不能用整页外接框的密度判断。
      for(const seed of seeds){
        if(marked[seed]!==1)continue;
        const stroke=[seed];marked[seed]=2;
        let l=W,r=0,t=H,b=0,solid=0;
        for(let j=0;j<stroke.length;j++){
          const pos=stroke[j],x=pos%W,y=pos/W|0;
          l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
          let around=0;
          for(const delta of steps){
            const k=pos+delta;
            if(!marked[k]||Math.abs(k%W-x)>1)continue;
            around++;
            if(marked[k]===1){stroke.push(k);marked[k]=2;}
          }
          if(around===8)solid++;
        }
        const n=stroke.length,w=r-l+1,h=b-t+1;
        if(n<26||n>960||w<9||h<6||w<26&&h<16||n>w*h*.40||solid>n*.09)continue;
        if(w>W*.78||h>H*.76||n<Math.max(w,h)*.78)continue;
        points.push(...stroke);
        left=Math.min(l,left);right=Math.max(r,right);top=Math.min(t,top);bottom=Math.max(b,bottom);
      }
      const n=points.length;
      if(!n) return;
      list.push({p,segment,points:Uint32Array.from(points),n,left,right,top,bottom});
    }
    function finish(choices){
      const ink=new Uint8Array(W*H);
      const covers=(a,b)=>{
        if(a.segment!==b.segment||a.left<b.left-2||a.right>b.right+2||a.top<b.top-2||
           a.bottom>b.bottom+2||a.n>b.n*1.12||Math.abs(a.p.sourceTime-b.p.sourceTime)>45)return false;
        for(const i of b.points)ink[i]=1;
        let misses=0;
        for(const i of a.points)if(!M.visible(ink,i,1)&&++misses>2)break;
        for(const i of b.points)ink[i]=0;
        return misses<=2;
      };
      const bySize=list.map((_,k)=>k).sort((i,j)=>list[j].n-list[i].n||j-i);
      for(const i of bySize){
        const a=list[i];
        if(!choices.has(a.p.id))continue;
        let found=false;
        for(let j=Math.max(0,i-36);j<=Math.min(list.length-1,i+36);j++){
          const b=list[j];
          if(!choices.has(b.p.id)&&covers(a,b)){found=true;break;}
        }
        if(!found)choices.delete(a.p.id);
      }
      list.length=0;
    }
    return {add,finish};
  }
  function preserved(a,b){
    // 旧行的每一笔都要还在原位置且颜色相符。不能仅用“相像”合并公式、上下标和笔记。
    for(const code of a.important)if(!(b.ink[code>>4]&(code&15)))return false;
    for(const i of a.color)if(!(b.ink[i]&blue))return false;
    return true;
  }
  function stronger(a,b){
    // 逐行展开的文字。只接受画面下方新增一整段，不能借下面的新段落掩盖上面公式的改动。
    const u=a.f,v=b.f;
    if(u.wave||v.wave||u.devices||v.devices||u.redBody||u.body<220||v.body<u.body+200||!preserved(u,v))return false;
    let end=0,left=W,right=0,from=H,to=0,total=0;
    for(let i=0;i<W*H;i++)if(u.ink[i]&black)end=i/W|0;
    for(let k=0;k<a.px.length;k+=4){
      const i=k/4,y=i/W|0,x=i%W;
      const A=a.px,B=b.px;
      const d=Math.max(Math.abs(A[k]-B[k]),Math.abs(A[k+1]-B[k+1]),Math.abs(A[k+2]-B[k+2]));
      if(d<34)continue;
      if(y<end+4||Math.min(A[k],A[k+1],A[k+2])<225||Math.max(B[k],B[k+1],B[k+2])>216)return false;
      left=Math.min(x,left);right=Math.max(x,right);from=Math.min(from,y);to=Math.max(to,y);total++;
    }
    return total>=200&&right-left>70&&to-from>14;
  }
  // 题干上多处横线随讲解换位置。仅在题干一个字没变、下面已有解答时收起。
  // 手写括号、负号、角标和跨过文字的短勾不能按下划线处理。
  function answered(u,v){
    if(u.wave||v.wave||u.devices||v.devices||u.redBody<36||u.redBody>1200)return false;
    let last=0,gain=0;
    const strokes=new Set();
    for(const k of u.important){
      const i=k>>4,c=k&15;
      if(c===red&&i>=W*38){strokes.add(i);continue;}
      if(!(v.ink[i]&c))return false;
      if(c===black)last=i/W|0;
    }
    for(const i of u.color)if(!(v.ink[i]&blue))return false;
    for(const k of v.important){
      const i=k>>4,c=k&15;
      if(u.ink[i]&c||c===red)continue;
      if(c!==black||(i/W|0)<=last+5)return false;
      gain++;
    }
    if(gain<175)return false;
    let lines=0;
    while(strokes.size){
      const first=strokes.values().next().value;
      let left=W,right=0,top=H,bottom=0;
      const pending=[first];strokes.delete(first);
      for(let j=0;j<pending.length;j++){
        const i=pending[j],x=i%W,y=i/W|0;
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(const delta of [-W-1,-W,-W+1,-1,1,W-1,W,W+1])
          if(strokes.delete(i+delta))pending.push(i+delta);
      }
      const w=right-left+1,h=bottom-top+1;
      if(w<6||w<3*h||h>8||pending.length>w*2.65||top>last+10)return false;
      let above=0;
      for(let x=left;x<=right;x++){
        for(let y=top-14;y<top;y++)if(u.ink[y*W+x]&black){above++;break;}
        for(let y=top;y<=bottom+2;y++)if(u.ink[y*W+x]&black)return false;
      }
      if(above<w*.32)return false;
      lines++;
    }
    return lines>=3;
  }
  // 以同一位置的完整黑字为参照，容忍压缩或末段淡入引起的字内深浅变化。
  // 变动必须分散在多个字中，着色、白纸上新增的独立笔画和小数点都会中断。
  function typeSettled(a,b){
    const u=a.f,v=b.f;
    if(u.devices||v.devices||u.wave||v.wave||u.body<500||v.body<u.body||v.body-u.body>75||
       Math.abs(u.redBody-v.redBody)>3||!preserved(u,v))return false;
    let t=H,end=0,l=W,r=0,changed=0,ink=0;
    for(const code of v.important){
      const i=code>>4,c=code&15;
      if(!(u.ink[i]&c)&&(c!==black||!M.visible(u.ink,i,c)||++ink>2))return false;
    }
    for(const i of v.color)if(!(u.ink[i]&blue))return false;
    const x=a.px,y=b.px;
    for(let i=0,k=0;i<W*H;i++,k+=4){
      const d=Math.max(Math.abs(x[k]-y[k]),Math.abs(x[k+1]-y[k+1]),Math.abs(x[k+2]-y[k+2]));
      if(d<35)continue;
      if(i<38*W||d>=98||!M.visible(u.ink,i,black)||!M.visible(v.ink,i,black)||
         (u.ink[i]|v.ink[i])&~black)return false;
      const j=i%W,row=i/W|0;
      t=Math.min(t,row);end=Math.max(end,row);l=Math.min(l,j);r=Math.max(r,j);changed++;
    }
    return end-t<=16&&end-t>=5&&r-l>=38&&changed>=26;
  }
  function sheet(a,b){
    const u=a.f,v=b.f,x=a.px,y=b.px;
    // 只有页眉或角标、正文尚未飞入的空壳。页眉的每一笔必须仍在。
    if(!u.body&&v.body>600&&preserved(u,v))return 'progress';
    if(Math.abs(u.body-v.body)<16&&Math.abs(u.redBody-v.redBody)<6&&preserved(u,v)&&preserved(v,u)){
      let peak=0;
      for(let k=0;k<x.length;k+=4){
        const d=Math.max(Math.abs(x[k]-y[k]),Math.abs(x[k+1]-y[k+1]),Math.abs(x[k+2]-y[k+2]));
        if(d>43){peak=d;break;}
      }
      if(!peak)return 'duplicate';
    }
    if(stronger(a,b)||answered(u,v))return 'progress';
    if(typeSettled(a,b))return 'duplicate';
    // 同一笔尚未画完或又加了一个圈。先核对旧红笔，再验证其他变化只能来自新红笔本身。
    if(u.redBody<45||v.redBody<u.redBody+22||v.redBody>u.redBody+650)return '';
    if(u.wave&&(!v.wave||!M.plotted(u,v)||!M.plotted(v,u)))return '';
    if(u.devices&&(!v.devices||!M.sameBoard(u.devices,v.devices)))return '';
    let extra=0,left=W,right=0,top=H,end=0,edge=0;
    for(const code of u.important){
      const i=code>>4,c=code&15;
      if(!(v.ink[i]&c)&&(c===red||!(v.ink[i]&red)))return '';
    }
    for(const i of u.color)if(!M.visible(v.ink,i,blue)&&!(v.ink[i]&red))return '';
    for(let k=0;k<x.length;k+=4){
      if(Math.max(Math.abs(x[k]-y[k]),Math.abs(x[k+1]-y[k+1]),Math.abs(x[k+2]-y[k+2]))<42)continue;
      const r=y[k]-Math.max(y[k+1],y[k+2]);
      if(r<26||r<x[k]-Math.max(x[k+1],x[k+2])+14){
        if(M.visible(v.ink,k/4,red)&&++edge<=2)continue;
        return '';
      }
      const j=k/4%W,t=Math.floor(k/4/W);
      left=Math.min(left,j);right=Math.max(right,j);top=Math.min(top,t);end=Math.max(end,t);extra++;
    }
    return extra>=22&&right-left>=8&&end-top>=7&&extra<(right-left+1)*(end-top+1)*.57?'progress':'';
  }
  // 把地址小字与右侧表格中同一行的行标逐点叠合。单独一个近似框不构成证据。
  function addressCopied(u,v,t){
    const c=u.carrier,q=c.destination,d=v.devices;
    if(!q.n||q.n<9||q.h<5||q.w<3)return false;
    const marks=(f,l,r,top,end)=>{
      const pts=[];
      for(let y=top;y<=end;y++)for(let x=l;x<=r;x++)if(f.ink[y*W+x]&black)pts.push(y*W+x);
      return pts;
    };
    const src=marks(u,q.x0-1,q.x1+1,q.y0-1,q.y1+1);
    const dst=marks(v,d.right-Math.floor((d.right-d.r)*.24),d.right-4,t.l-2,t.r+2);
    if(dst.length<10||Math.abs(src.length-dst.length)>.4*src.length)return false;
    const min=arr=>arr.reduce((j,i)=>Math.min(j,i%W),W);
    const delta=min(dst)-min(src)+(Math.floor(dst[0]/W)-Math.floor(src[0]/W))*W;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const off=delta+dx+dy*W;
      let lost=0;
      for(const i of src)if(!(v.ink[i+off]&black))lost++;
      for(const i of dst)if(!(u.ink[i-off]&black))lost++;
      if(lost<=(src.length+dst.length)*.24)return true;
    }
    return false;
  }
  // 数据块尚在轨道上时，只允许整行平移。先把它与终稿的原表逐像素对齐，
  // 再验证终稿的接收框也有这一行。途中另写的数值不能被归入动画。
  function movingRow(u,v,pairs){
    const d=u.devices,m=u.carrier.moving;
    // 移动的一半字形可能已进入左框。核对整行，而不是只量框外可见的宽度。
    if(m.n<18||m.w<5||m.h<5)return;
    const segment=(f,l,r,top,end)=>{
      const a=[];
      for(const k of f.important){
        const i=k>>4,x=i%W,y=i/W|0;
        if((k&15)===black&&x>=l&&x<=r&&y>=top&&y<=end)a.push(i);
      }
      return a;
    };
    const line=segment(u,Math.max(d.left,m.x1-(d.l-d.left)),m.x1,m.y0,m.y1);
    const start=pts=>pts.reduce((x,i)=>Math.min(x,i%W),W);
    const end=pts=>pts.reduce((x,i)=>Math.max(x,i%W),0);
    if(end(line)-start(line)<(d.l-d.left)*.56)return;
    for(const {send,receive} of pairs){
      if(m.y0<Math.min(send.l,receive.l)-3||m.y1>Math.max(send.r,receive.r)+3)continue;
      const src=segment(v,d.r+3,d.right-Math.round((d.right-d.r)*.27),send.l,send.r);
      if(src.length<65||Math.abs(src.length-line.length)>src.length*.36)continue;
      const shift=end(src)-end(line),delta=shift+(send.l-m.y0)*W;
      for(let dy=-2;dy<=2;dy++)for(let dx=-6;dx<=6;dx++){
        const offset=delta+dy*W+dx;
        let n=0;
        for(const i of line)if(!(v.ink[i+offset]&black))n++;
        for(const i of src)if(!(u.ink[i-offset]&black))n++;
        const allowed=m.w<(d.l-d.left)*.28 ? .05 : .10;
        if(n<allowed*(line.length+src.length))return {left:start(src)-dx-shift-11,right:m.x1+12,top:m.y0-7,end:m.y1+7};
      }
    }
  }
  function conclusion(u,v){
    const a=u.carrier,b=v.carrier,d=u.devices;
    if(!a||!b||a.serial||b.serial||!M.sameBoard(d,v.devices)||!v.wave||b.signal.n||b.destination.n||
      b.depart.n||b.moving.n||a.depart.n||u.wave&&!M.plotted(u,v))return false;
    // 结束时钟与本次传输的每个跳变相容。保留红色结论及所有独有的标题、圈注和标记。
    let caption=0;
    for(const k of v.important)if((k&15)===red&&(k>>4)>W*H*.68)caption++;
    const highlighted=u.redBody>=40&&v.redBody>=40&&a.data.length===1&&!b.data.length&&
       v.wave.x.length>=6&&u.wave&&u.wave.right+12<v.wave.right;
    if(caption<65&&!highlighted)return false;
    const pairs=M.deliveries(v);
    if(b.data.length&&pairs.length!==b.data.length)return false;
    const ordinary=!b.data.length;
    const flight=a.moving.n&&movingRow(u,v,pairs);
    if(a.moving.n&&!flight)return false;
    let row=null;
    if(ordinary&&a.data.length){
      if(a.data.length!==1||a.signal.n<10)return false;
      const copies=M.deliveries(u);
      if(copies.length!==1||!addressCopied(u,v,copies[0].send))return false;
      row=copies[0].receive;
    }else if(a.destination.n||a.signal.n){
      if(!pairs.length||a.data.length!==b.data.length&&!flight||!pairs.some(p=>addressCopied(u,v,p.send)))return false;
      if(!a.data.every(t=>pairs.some(p=>Math.abs(t.l-p.receive.l)<3)||
        flight&&Math.abs(t.l-a.moving.y0)<=1&&Math.abs(t.r-a.moving.y1)<=1))return false;
    }
    const covers=(q,x,y)=>q.n&&x>=q.x0-1&&x<=q.x1+1&&y>=q.y0-1&&y<=q.y1+1;
    const copied=(x,y)=>flight&&x>=flight.left&&x<=flight.right&&y>=flight.top&&y<=flight.end||
      x>=d.left-8&&x<=d.l+4&&(row&&y>=row.l-7&&y<=row.r+7||
      !ordinary&&pairs.some(p=>y>=p.receive.l-8&&y<=p.receive.r+8&&
         !a.data.some(t=>Math.abs(t.l-p.receive.l)<3)));
    for(const code of u.important){
      const i=code>>4,c=code&15;
      if(v.ink[i]&c)continue;
      const x=i%W,y=i/W|0;
      if(c!==black||!covers(a.destination,x,y)&&!covers(a.signal,x,y)&&!copied(x,y))return false;
    }
    for(const i of u.color){
      if(M.visible(v.ink,i,blue))continue;
      const x=i%W,y=i/W|0;
      if(!copied(x,y)&&!covers(a.signal,x,y))return false;
    }
    return true;
  }
  // 同一个读数刚从表格滑出，下一页已经抵达。核对源与目的地的行标、数据字形、
  // 地址和时序图，其余区域只能有栅格本身。变化落在正文、笔迹时退回保留。
  function launch(a,b,final){
    const u=a.f,v=b.f,A=u.carrier,B=v.carrier,d=u.devices;
    if(!A||!B||A.serial||B.serial||A.data.length||B.data.length!==1||!M.sameBoard(d,v.devices)||
       A.destination.n<10||A.signal.n<15||B.signal.n<15||A.depart.n||A.moving.n||B.moving.n||
       !M.plotted(u,v))return false;
    const pairs=M.deliveries(v);
    if(pairs.length!==1||!addressCopied(u,v,pairs[0].send))return false;
    const {send,receive}=pairs[0],x=a.px,y=b.px;
    let left=W,right=0,n=0;
    const points=[];
    for(let i=0,k=0;i<W*H;i++,k+=4){
      if(Math.max(Math.abs(x[k]-y[k]),Math.abs(x[k+1]-y[k+1]),Math.abs(x[k+2]-y[k+2]))<44)continue;
      const j=i%W,t=i/W|0;
      if((u.ink[i]|v.ink[i])&(red|8))return false;
      if(j>=v.wave.left-2&&j<=v.wave.right+2&&t>=v.wave.top-2&&t<=v.wave.end+2&&
         (!(u.ink[i]&black)||u.ink[i]&blue))continue;
      if(j>=d.left-9&&j<=d.l+5&&t>=receive.l-8&&t<=receive.r+8&&
         (!(u.ink[i]&black)||u.ink[i]&blue||j>d.left&&j<d.l&&t>=receive.l-14&&t<=receive.r+14))continue;
      if(j<d.r-15||j>d.right-(d.right-d.r)*.24||t<send.l-8||t>send.r+8)return false;
      left=Math.min(left,j);right=Math.max(right,j);n++;
    }
    if(n<100||right-left<d.l-d.left-8)return false;
    for(const k of u.important){
      const i=k>>4,c=k&15,t=i/W|0,j=i%W;
      if(c===black&&t>=send.l-2&&t<=send.r+2&&j>=left&&j<=right)points.push(i);
      else if(!(v.ink[i]&c)&&!(final.f.ink[i]&c)&&(!M.visible(v.ink,i,c)||c!==black))return false;
    }
    if(points.length<60)return false;
    for(let dx=3;dx<d.l-d.left;dx++)for(let dy=-2;dy<=2;dy++){
      let missed=0;
      for(const i of points)if(!(v.ink[i+dy*W+dx]&black))missed++;
      if(missed<=points.length*.08)return true;
    }
    return false;
  }
  // 一次读数结束时，字、控制点和已接收的数据一起淡出。仅当原行已经在终稿中查到，
  // 且中间每个变化像素都落在清晰图与终稿之间时才把它与清晰图一起收起。
  function fading(a,b,c){
    const u=a.f,v=b.f,w=c.f,A=u.carrier,B=v.carrier,d=u.devices;
    if(!A||!B||A.serial||B.serial||A.data.length!==1||B.data.length>1||!A.destination.n||
      B.moving.n||B.depart.n||B.destination.n>=A.destination.n||B.signal.n>=A.signal.n||
      !M.sameBoard(d,v.devices)||!M.headerMatch(u,v)||!M.plotted(u,v)||!M.plotted(v,w))return false;
    const t=A.data[0],x=a.px,y=b.px,z=c.px;
    let faded=0,noise=0;
    for(let i=0,k=0;i<W*H;i++,k+=4){
      const j=i%W,r=i/W|0;
      if(r>=v.wave.top-2&&r<=v.wave.end+2&&j>=v.wave.left-2&&j<=v.wave.right+2&&
         !(v.ink[i]&red)&&(v.ink[i]&blue||!(v.ink[i]&black))&&M.visible(w.ink,i,blue))continue;
      const active=j>=d.left-9&&j<=d.l+6&&r>=t.l-8&&r<=t.r+8||
        j>=d.r-6&&j<=d.r+20&&(Math.abs(r-A.address)<=9||Math.abs(r-A.control)<=8);
      for(let h=k;h<k+3;h++){
        if(Math.abs(y[h]-x[h])<37)continue;
        if(!active)return false;
        const outside=Math.max(Math.min(x[h],z[h])-y[h],y[h]-Math.max(x[h],z[h]));
        if(outside>45||outside>30&&++noise>22)return false;
        faded++;
      }
    }
    return faded>=40;
  }
  function compare(a,b){
    const u=a.f,v=b.f;
    if(!M.headerMatch(u,v))return '';
    if(u.carrier&&v.carrier&&conclusion(u,v))return 'animation';
    return sheet(a,b);
  }
  function begin(choices){
    // 暂存小图窗口。只记候选编号和替代关系，第二遍从后向前确认替代图被实际留下。
    const recent=[],links=new Map(),openings=[],serial=M.begin();
    let blank=null;
    function reset(hard=true){
      recent.length=0;serial.reset();
      if(hard){blank=null;openings.length=0;}
    }
    // 原片中老师可能对着只有页眉的画面讲一分钟。仅让真正的空标题等到正文，
    // 与正文逐笔核对整幅页眉。出现不同标题、正文、手选、改画质或回退即结束等待。
    function completeOpening(p,f){
      const titleOnly=!f.body&&!f.wave&&!f.devices;
      for(let j=openings.length-1;j>=0;j--){
        const {p:q,f:old}=openings[j];
        if(p.part!==q.part||p.w!==q.w||p.h!==q.h||p.sourceTime<q.sourceTime||
           p.sourceTime-q.sourceTime>180||!M.headerMatch(old,f)){
          openings.splice(j,1);continue;
        }
        if(f.body>=600&&preserved(old,f))links.get(q.id).push({to:p.id,reason:'progress'});
      }
      if(!titleOnly){openings.length=0;return;}
      openings.push({p,f});
      if(openings.length>8)openings.shift();
    }
    function add(item){
      const {p,f}=item,prev=recent.at(-1);
      if(M.boundary(prev?.p,p))reset(false);
      if(p.manual||p.learningExcluded||!f){reset();return;}
      // 第一次扫描可能被回退带来的半成形页打断。在已入选的真实画面间再验证
      // 一遍连续的串行轨迹，复用现成特征，不增加原图读取。必须同时有平移、
      // 多次同形淡出和最后空线，不得仅凭位串位置、相似度或时钟长度收起。
      if(f.carrier?.serial)serial.add(p,item.px,null,f);
      else serial.reset();
      completeOpening(p,f);
      // 空设备框有时在两种模式的演示之前先露面。只跨过同一对设备且没有改题的
      // 连续讲解，直至找到题名相同、原表对应、时钟完整、带结论的原图。
      if(blank){
        const q=blank.p;
        if(q.part!==p.part||q.w!==p.w||q.h!==p.h||p.sourceTime<q.sourceTime||p.sourceTime-q.sourceTime>180||
          !f.devices||!M.sameBoard(blank.f.devices,f.devices))blank=null;
        else if(f.wave&&M.headerMatch(blank.f,f)&&M.bus(blank.f,f)&&conclusion(blank.f,f))
          links.get(q.id).push({to:p.id,reason:'progress'});
      }
      for(const [i,a] of recent.entries()){
        if(choices.has(a.p.id)||M.boundary(a.p,p))continue;
        const reason=compare(a,item);
        if(!reason)continue;
        links.get(a.p.id).push({to:p.id,reason});
        const mid=recent[i+1];
        if(reason==='animation'&&mid&&f.carrier&&f.wave&&f.redBody>=90&&fading(a,mid,item))
          links.get(mid.p.id).push({to:p.id,reason});
        const earlier=recent[i-1];
        if(reason==='animation'&&earlier&&!M.boundary(earlier.p,p)&&M.headerMatch(earlier.f,a.f)&&
           launch(earlier,a,item))links.get(earlier.p.id).push({to:p.id,reason});
      }
      links.set(p.id,[]);
      const c=f.carrier;
      if(c&&!c.serial&&!f.redBody&&!f.wave&&!c.signal.n&&!c.destination.n&&!c.depart.n&&!c.moving.n&&!c.data.length)blank={p,f};
      recent.push({p,px:item.px,f});
      // 设备动画里一条数据可能分多步传完。其他讲义只比较短窗口。
      if(recent.length>(f.carrier?16:4))recent.splice(0,recent.length-(f.carrier?16:4));
    }
    function finish(){
      reset();
      serial.finish(choices);
      for(const [from,targets] of [...links].reverse()){
        const hit=targets.find(q=>!choices.has(q.to));
        if(hit&&!choices.has(from))choices.set(from,hit.reason);
      }
      links.clear();
    }
    return {add,reset,finish};
  }
  return {begin,annotations,cursor};
})();

'use strict';
const PadOrganize=(()=>{
  const {W,H}=SheetChoice;
  function sameTitle(a,b){
    if(SheetChoice.sameHeading(a,b))return true;
    if(Math.min(a.header,b.header)<125||Math.min(a.header,b.header)/Math.max(a.header,b.header)<.92)return false;
    let outside=0;
    for(let i=1;i<a.head.length-1;i++){
      if(a.head[i]===b.head[i])continue;
      const other=a.head[i]?b.head:a.head;
      if(!other[i-1]&&!other[i+1]&&!other[i-W]&&!other[i+W]&&++outside>4)return false;
    }
    return true;
  }
  // 横向一整行同时补字，或三根以上等高的图例连线一起展开。
  // 画面其他行有改写时仍逐块复核，不能用文字展开掩盖单独的符号增减。
  function revealing(r,marks){
    if(r.lost>2||r.color>r.n*.28)return false;
    let left=W,right=0,count=0,area=0,lines=0;
    const y=(r.top+r.bottom)/2;
    for(const q of marks){
      if(q.lost>2||q.added<1||q.color>q.n*.28)continue;
      if(r.w<=4&&r.h>=16&&q.w<=4&&Math.abs(q.top-r.top)<=2&&Math.abs(q.h-r.h)<=3)lines++;
      if(q.h>20||Math.abs(y-(q.top+q.bottom)/2)>6)continue;
      left=Math.min(left,q.left);right=Math.max(right,q.right);
      count++;area+=q.added;
    }
    return lines>=3||r.h<=15&&count>=7&&right-left>=93&&area>=75||
      r.h<=2&&count>=6&&area>=32&&right-left>=32&&marks.filter(q=>!q.lost&&q.h<=2&&Math.abs(q.top-r.top)<7).length>=6;
  }
  // 彩笔短勾出现在一行正文下方。严格排除行内符号、数字角标、时序线与红字的改写。
  function penTail(a,b,r,marks){
    if(r.red<r.n*.75||r.lost>2||r.n<8||r.h>16||r.w<6||r.w>48)return false;
    // 已有红色短勾的末端继续向右上穿到数字下沿，同一行还有明确的长下划线。
    // 需要在原图上找到连续的左下笔迹，不能单凭红色就合并行内数字。
    if(r.w<=16&&r.h>=5&&r.h<=13&&r.over>0&&r.n<r.w*r.h*.46&&!r.lost&&
       marks.some(q=>q!==r&&q.w>=32&&Math.abs(q.top-r.bottom)<9&&SheetChoice.underlined(a,b,q))){
      let columns=0,connected=false;
      for(let x=Math.max(0,r.left-13);x<=r.left+2;x++){
        for(let y=r.bottom-3;y<=Math.min(H-1,r.bottom+7);y++){
          if(a.tones.red[y*W+x]<48)continue;
          if(x>=r.left-2&&y<=r.bottom+2)connected=true;
          columns++;break;
        }
      }
      if(connected&&columns>=9)return true;
    }
    if(SheetChoice.inline(a,r)||SheetChoice.localDetail(a,b,r))return false;
    let above=0,under=0,pen=0;
    for(let x=Math.max(0,r.left-16);x<=Math.min(W-1,r.right+6);x++){
      for(let y=Math.max(44,r.top-15);y<=Math.min(H-1,r.bottom+4);y++){
        const j=y*W+x;
        if(y<r.top&&a.edge[j])above++;
        if(y>=r.top&&a.edge[j])under++;
        if(a.tones.red[j]>48)pen++;
      }
    }
    return above>12&&(r.w>=12&&r.h>=4&&r.w>r.h&&under<=1||pen>5&&under<=above*.55);
  }
  function synchronizedLabels(a,b,marks){
    if(!a.diagram||!b.diagram||a.printed<460||b.printed<a.printed*1.28)return false;
    const replaced=marks.filter(r=>r.lost>=10);
    if(replaced.length<2||replaced.length>4||!marks.some(r=>r.top>replaced[0].bottom+16&&r.added>60))return false;
    return replaced.every(r=>{
      if(r.w<22||r.w>80||r.h<6||r.h>22||r.added<r.n*.38||Math.abs(r.top-replaced[0].top)>3||
         Math.abs(r.w-replaced[0].w)>5||Math.abs(r.h-replaced[0].h)>4)return false;
      let fill=0;
      for(let y=r.top-4;y<=r.bottom+4;y++)for(let x=r.left;x<=r.right;x++){
        const j=y*W+x;
        if(a.tones.chroma[j]<35&&b.tones.chroma[j]>a.tones.chroma[j]+22&&b.tones.lum[j]>150)fill++;
      }
      return fill>r.w*2;
    });
  }
  // 在第一次整理后再比较相邻幸存图，避免中间一张半成形的动画把整组拆碎。
  // 只有前图的有效笔迹被实体保留时才收起。左右文字、上标和时钟边沿使用原判据单独保护。
  function contained(a,b,marks){
    const S=SheetChoice;
    if(!sameTitle(a,b)||a.outline||b.outline||!a.tones||!b.tones)return '';
    // 白底文字先出现、整幅示意图随后进入。旧版像素差上限会提前退出，单独核对原有字的完整性。
    if(!marks&&!a.diagram&&b.diagram&&a.strong<50&&a.printed>=240&&b.printed>a.printed+240&&
       b.straight>2200&&a.straight<100&&b.strong>a.strong+1600&&a.bands>=2&&S.sameHeading(a,b)){
      const x=a.tones,y=b.tones;let gone=0;
      for(let i=W*44;i<W*H;i++){
        if((x.lum[i]<186&&y.lum[i]>x.lum[i]+60||x.chroma[i]>60&&x.chroma[i]>y.chroma[i]+46||
           a.edge[i]&&y.chroma[i]>x.chroma[i]+42)&&++gone>2)break;
      }
      if(gone<=2)return 'progress';
    }
    if(!marks||marks.length>550||marks.some(r=>r.top<44))return '';
    if(!marks.length)return 'duplicate';
    const waves=a.diagram&&b.diagram;
    // 清掉一组手写勾时，优先干净时序图。变化必须全部是稀疏的红色笔迹，且底图完整。
    if(waves&&marks.length>=3&&marks.length<=18&&
       marks.every(r=>r.added<=3&&r.lost>=r.added&&r.red>=r.n*.60&&
         (r.n<=6||r.w>=5&&r.w<=42&&r.h>=7&&r.h<=50&&r.n<r.w*r.h*.47))&&
       marks.filter(r=>r.over>=2&&r.h>=12).length>=3&&
       S.distance(a,b).common>.97&&b.printed>=a.printed*.985)return 'animation';
    const withoutPen=marks.filter(r=>!S.underlined(a,b,r)&&!(waves&&S.checkStroke(r))&&!penTail(a,b,r,marks));
    if(!withoutPen.length)return 'animation';
    if(waves&&marks.length>=3&&marks.every(r=>S.dot(r)||r.w<13&&r.h<12&&r.over>=r.n*.25&&r.color>r.n*.4)&&marks.filter(r=>r.color>.65*r.n).length>=3&&
       marks.some(r=>r.lost>5)&&marks.some(r=>r.added>5)&&!S.revised(a,b,marks))return 'animation';
    if(waves&&marks.length>=2&&marks.length<=4&&marks.every(r=>r.color>=r.n*.5&&r.over>r.n*.27&&
      r.lost>r.added&&r.w<=13&&r.h<=9&&r.n>=9)&&!S.revised(a,b,marks))return 'animation';
    // 部分文字从有空行的浅灰中间态变为黑色，用新增像素的行跨度排除扫描线。
    let darkLoss=0,redLoss=0,otherLoss=0,add=0;
    let minY=H,maxY=0,minX=W,maxX=0;
    const X=a.tones,Y=b.tones;
    for(let i=44*W;i<W*H;i++){
      if(X.lum[i]<147&&Y.lum[i]>X.lum[i]+72&&Y.lum[i]>186&&X.chroma[i]<70)darkLoss++;
      if(X.red[i]>82&&Y.red[i]<X.red[i]-64)redLoss++;
      if(X.chroma[i]>85&&X.red[i]<40&&Y.chroma[i]<X.chroma[i]-60)otherLoss++;
      if(Y.lum[i]+60<X.lum[i]&&Y.lum[i]<184){
        add++;
        const x=i%W,y=i/W|0;
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      }
    }
    if(darkLoss>2||redLoss>5||otherLoss>4){
      const onlyUnderlines=marks.every(r=>r.lost<3||S.underlined(a,b,r)||
        (r.red>=r.n*.7&&r.w>32&&r.w>8*r.h&&r.h<=6&&r.added<4&&r.lost>10));
      const labels=darkLoss<=180&&redLoss<=3&&otherLoss<=5&&synchronizedLabels(a,b,marks);
      if(!labels&&!(darkLoss<=2&&otherLoss<=4&&add>580&&onlyUnderlines))return '';
    }
    if(add<80||maxX-minX<40)return '';
    const protectedChanges=withoutPen.filter(r=>!revealing(r,withoutPen));
    if(S.revised(a,b,protectedChanges)){
      // 一行多处同步补全的水平扫描纹，不会单独改动一处字符。
      const intervals=new Map();
      for(const item of withoutPen){
        if(item.lost>1||item.h>3||item.color>2)continue;
        for(let y=item.top-1;y<=item.bottom+1;y++){
          const v=intervals.get(y)||{count:0,left:W,right:0};
          v.count++;v.left=Math.min(v.left,item.left);v.right=Math.max(v.right,item.right);
          intervals.set(y,v);
        }
      }
      const single=protectedChanges.filter(r=>{
        const v=intervals.get(r.top);
        return !(v&&r.h<=3&&v.count>=6&&v.right-v.left>=70&&!r.lost&&r.color<=2);
      });
      if(S.revised(a,b,single))return '';
    }
    // 另一行、整句或图形逐步出现。少量孤立变化仍保留两个版本。
    return maxY-minY>5||maxX-minX>112?'progress':'';
  }
  async function refine(pages,read,ignore,choices,tick,motion){
    const S=SheetChoice;
    const small=document.createElement('canvas'),crop=document.createElement('canvas');
    small.width=W;small.height=H;crop.width=crop.height=48;
    const ctx=small.getContext('2d',{alpha:false,willReadFrequently:true}),local=crop.getContext('2d',{alpha:false,willReadFrequently:true});
    const rest=pages.filter(p=>!choices.has(p.id));
    const diagrams=ignore?null:DiagramSteps.begin(choices);
    let prior=null;
    const trail=[];
    let opening=null;
    try{
      for(let i=0;i<rest.length;i++){
        const p=rest[i];tick?.(i+1,rest.length);
        if(p.manual||p.learningExcluded){diagrams?.finish();motion?.reset();prior=null;opening=null;trail.length=0;continue;}
        const img=await read(p.id);
        const bitmap=await createImageBitmap(img,{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
        try{ctx.drawImage(bitmap,0,0,W,H);}finally{bitmap.close();}
        const pixels=ctx.getImageData(0,0,W,H).data;
        diagrams?.add(p,pixels);
        if(choices.has(p.id))continue;
        const f=S.measure(pixels,ignore);
        motion?.add(p,pixels,f);
        Object.assign(f,{w:p.w,h:p.h,image:img});
        // 片头的带标记上级目录，后续出现同一栅格的下级目录。保留没有遮挡的下级清单。
        if(i===0&&p.firstTime<3&&f.outline&&f.guide?.row===f.bands-1&&f.bands>=4&&f.guide.g>f.guide.r+40)
          opening={p,f};
        if(opening&&i>=2&&i<=10&&p.part===opening.p.part&&p.sourceTime<110&&
           f.outline&&!f.guide&&f.bands===opening.f.bands&&Math.abs(f.margin-opening.f.margin)<13&&
           !sameTitle(opening.f,f)&&prior?.f.clean&&!prior.f.outline&&prior.f.width>f.width*2){
          const centers=[];
          for(let y=44;y<H;y++){
            let n=0;for(let x=0;x<W;x++)n+=f.edge[y*W+x];
            if(n<6)continue;
            if(!centers.length||y-centers.at(-1).end>3)centers.push({start:y,end:y});
            else centers.at(-1).end=y;
          }
          if(centers.length===f.bands&&centers.every((row,k)=>Math.abs((row.start+row.end)/2-opening.f.guide.rows[k])<10))
            choices.set(opening.p.id,'navigation');
        }
        if(prior&&p.part===prior.p.part&&p.w===prior.p.w&&p.h===prior.p.h&&sameTitle(prior.f,f)&&prior.f.tones&&f.tones){
          const m={};if(local)await S.cursorCheck(prior.f,f,m,local);
          const marks=m.blocks??S.changes(prior.f,f);
          if(m.cursorIn&&marks?.length===0){choices.set(p.id,'duplicate');continue;}
          const reason=contained(prior.f,f,marks);
          if(reason)choices.set(prior.p.id,reason);
          // 反复回看时，同一幅图可能夹着几张半成品。对最近几个仍在的版本直接验证包含关系。
          // 只移出有充分新增内容的下游完整版已覆盖的图，不能靠隔页相似跳过独立改写。
          for(const older of trail){
            if(older===prior||choices.has(older.p.id)||!older.f.tones||!sameTitle(older.f,f))continue;
            if(f.printed<older.f.printed+85&&f.straight<older.f.straight+115)continue;
            if(contained(older.f,f,S.changes(older.f,f))==='progress')choices.set(older.p.id,'progress');
          }
        }else{
          trail.length=0;
        }
        prior={p,f};
        trail.push(prior);
        if(trail.length>5)trail.shift();
      }
    }finally{small.width=small.height=crop.width=crop.height=0;}
  }
  function inspect(a,b,ignore){
    let added=0,lost=0,other=0,peak=0,changed=0;
    // 先确认旧字仍在。颜色替换、标题消失和暗底板书的擦除都不当成简单补全。
    const white=a.white;
    if(white!==b.white)return '';
    for(let i=0,k=0;i<W*H;i++,k+=4){
      if(ignore){
        const x=(i%W)/W,y=Math.floor(i/W)/H;
        if(x>=ignore.x&&x<ignore.x+ignore.w&&y>=ignore.y&&y<ignore.y+ignore.h)continue;
      }
      const u=a.pixels,v=b.pixels;
      const d=Math.max(Math.abs(u[k]-v[k]),Math.abs(u[k+1]-v[k+1]),Math.abs(u[k+2]-v[k+2]));
      if(d>peak)peak=d;
      if(d<48)continue;
      changed++;
      const da=white?255-Math.min(u[k],u[k+1],u[k+2]):Math.max(u[k],u[k+1],u[k+2]);
      const db=white?255-Math.min(v[k],v[k+1],v[k+2]):Math.max(v[k],v[k+1],v[k+2]);
      if(db-da>=36)added++;else if(da-db>=36)lost++;else other++;
    }
    if(!changed&&peak<28)return 'duplicate';
    if(!a.related||lost>1||other>2||added<55)return '';
    const p=SheetChoice.measure(a.pixels,ignore),q=SheetChoice.measure(b.pixels,ignore);
    if(p.tones&&q.tones){
      const changes=SheetChoice.changes(p,q);
      if(!changes||SheetChoice.revised(p,q,changes))return '';
    }
    return 'progress';
  }
  // 一次只回读少量入选原图。相邻两页只有局部鼠标变化时，先在原尺寸验证箭头。
  // 临时比较副本不写入历史，课件仍使用完全未经改动的 JPEG。
  async function resolveCell(a,b,prior,crop,refine){
    if(CellWipe.covered(a.px,b.px,prior?.px,refine))return true;
    const S=SheetChoice;
    const measure=q=>q.match??=Object.assign(S.measure(q.px),{image:q.image,w:q.p.w,h:q.p.h});
    const A=measure(a),B=measure(b),m={};
    if(!A.tones||!B.tones||!sameTitle(A,B))return false;
    const marks=S.changes(A,B);
    if(!marks||marks.length>9||!marks.some(r=>r.n<=38&&r.w<=8&&r.h<=10))return false;
    await S.cursorCheck(A,B,m,crop);
    if(!m.cursorIn||!m.blocks)return false;
    if(!m.blocks.length)return 'pointer';
    const arrow=marks.filter(r=>!m.blocks.some(s=>s.left===r.left&&s.top===r.top&&s.n===r.n));
    if(arrow.length!==1)return false;
    const r=arrow[0],pixels=b.px.slice();
    for(let y=r.top-3;y<=r.bottom+3;y++)for(let x=r.left-3;x<=r.right+3;x++){
      const k=4*(y*W+x);
      pixels.set(a.px.subarray(k,k+4),k);
    }
    return CellWipe.covered(a.px,pixels,prior?.px,refine);
  }
  async function identical(a,b){
    if(!(a?.size>0&&a.size===b?.size&&a.arrayBuffer&&b.arrayBuffer))return false;
    const x=new Uint8Array(await a.arrayBuffer()),y=new Uint8Array(await b.arrayBuffer());
    for(let k=0;k<x.length;k++)if(x[k]!==y[k])return false;
    return true;
  }
  async function settle(pages,read,choices,tick,curated){
    const M=MotionSteps,rest=pages.filter(p=>!choices.has(p.id));
    if(rest.length<2)return;
    const small=document.createElement('canvas'),crop=document.createElement('canvas');
    small.width=W;small.height=H;crop.width=crop.height=48;
    const ctx=small.getContext('2d',{alpha:false,willReadFrequently:true}),local=crop.getContext('2d',{alpha:false,willReadFrequently:true});
    const recent=[];
    const hand=curated?HandSelection.begin(choices):null;
    try{
      for(const [i,p] of rest.entries()){
        if(!(i%4))tick?.(i+1,rest.length);
        if(M.boundary(recent.at(-1)?.p,p)){recent.length=0;hand?.reset(false);}
        if(p.manual||p.learningExcluded)continue;
        const image=await read(p.id),last=recent.at(-1);
        if(last&&await identical(last.image,image)){choices.set(p.id,'duplicate');continue;}
        const bitmap=await createImageBitmap(image,{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
        try{ctx.drawImage(bitmap,0,0,W,H);}finally{bitmap.close();}
        const px=ctx.getImageData(0,0,W,H).data,f=M.describe(px);
        if(!f){recent.length=0;hand?.reset();continue;}
        const current={p,image,px,f};
        if(last&&!M.headerMatch(last.f,f))recent.length=0;
        if(hand&&recent.length&&!choices.has(last.p.id)){
          const cursor=await HandSelection.cursor(last,current,local);
          if(cursor>0){choices.set(p.id,'duplicate');continue;}
          if(cursor<0)choices.set(last.p.id,'duplicate');
        }
        if(recent.length&&M.clippedLabel(last,current)){
          choices.set(p.id,'animation');continue;
        }
        if(f.carrier&&!f.carrier.serial){
          for(let j=1;j<recent.length;j++){
            const a=recent[j-1],b=recent[j];
            if(!choices.has(a.p.id)&&!choices.has(b.p.id)&&M.headerMatch(a.f,f)&&M.headerMatch(b.f,f)&&
               M.clearing(a,b,current))choices.set(b.p.id,'animation');
          }
        }
        // 同一格的多次扫描可能夹着手动回看。仅与最终留下的清晰快照直接比对。
        let skip=false;
        if(!f.devices&&!f.wave&&f.body){
          for(let j=recent.length-1;j>=Math.max(0,recent.length-3);j--){
            const a=recent[j];
            if(a.f.devices||a.f.wave||choices.has(a.p.id)||!M.headerMatch(a.f,f))break;
            const older=recent[j-1];
            const take=await resolveCell(a,current,older&&!choices.has(older.p.id)&&M.headerMatch(older.f,f)?older:null,local,curated);
            if(take==='pointer'){
              if(j===recent.length-1){choices.set(p.id,'duplicate');skip=true;}
              break;
            }
            if(!take)break;
            choices.set(a.p.id,'animation');
          }
        }
        if(skip)continue;
        if(f.body>=650)for(const a of recent){
          if(!a.f.body&&M.headerMatch(a.f,f)&&M.opening(a.f,f))choices.set(a.p.id,'progress');
        }
        hand?.add(current);
        recent.push(current);
        if(recent.length>3)recent.at(-4).match=null;
        if(recent.length>9)recent.shift();
      }
      hand?.finish();
    }finally{small.width=small.height=crop.width=crop.height=0;}
  }
  const wantsHand=stats=>stats?.pageChoice===1&&stats.curated===1;
  function chooseFor(stats,pages,read,ignore,tick){
    return choose(pages,read,ignore,tick,wantsHand(stats));
  }
  async function choose(pages,read,ignore,tick,curated=false){
    // 不同画质间同一原图也可能多出小字或缺少细线。所有阶段都按连续尺寸段划分，
    // 仅给内部比较使用临时分组，不改原分集、时间、存储键及手选状态。
    let part=0;
    pages=pages.map((p,i)=>{
      const last=pages[i-1];
      if(!last||last.part!==p.part||last.w!==p.w||last.h!==p.h||last.manual||last.learningExcluded||
         p.manual||p.learningExcluded||p.sourceTime<last.sourceTime)part++;
      return {...p,part};
    });
    // 不给没有候选标记的旧课件推断新的动画分组。
    if(!pages.some(p=>p.family))return SheetChoice.choose(pages,read,ignore,tick);
    const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    const pre=new Map(),network=new Map(),networkIds=new Set();
    const routes=ignore?null:DiagramSteps.begin(network,DiagramSteps.routes,networkIds);
    const labels=ignore?null:DiagramSteps.sideLabels();
    const highlights=ignore?null:MotionSteps.highlights();
    const notes=curated&&!ignore?HandSelection.annotations():null;
    const motion=ignore?null:MotionSteps.begin();
    let last=null;
    try{
      for(const [i,p] of pages.entries()){
        if(i%4===0)tick?.(i+1,pages.length*2.5);
        if(p.manual||p.learningExcluded){routes?.finish();labels?.reset();highlights?.reset();last=null;continue;}
        const bmp=await createImageBitmap(await read(p.id),{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
        try{ctx.drawImage(bmp,0,0,W,H);}finally{bmp.close();}
        const pixels=ctx.getImageData(0,0,W,H).data;
        routes?.add(p,pixels);
        labels?.add(p,pixels);
        highlights?.add(p,pixels);
        notes?.add(p,pixels);
        let light=0;
        for(let k=0;k<pixels.length;k+=32)light+=pixels[k+1];
        const now={p,pixels,white:light>125*pixels.length/32};
        if(last&&p.part===last.p.part&&p.w===last.p.w&&p.h===last.p.h){
          last.related=p.family===last.p.family&&Number.isInteger(p.family);
          const reason=inspect(last,now,ignore);
          if(reason)pre.set(last.p.id,reason);
        }
        last=now;
      }
    }finally{canvas.width=canvas.height=0;}
    for(const [id,why] of network)pre.set(id,why);
    const reduced=pages.filter(p=>!pre.has(p.id));
    const final=await SheetChoice.choose(reduced,read,ignore,(n,t)=>tick?.(40+35*n/t,100));
    const result=new Map([...pre,...final]);
    await refine(pages,read,ignore,result,(n,t)=>tick?.(75+15*n/t,100),motion);
    const rest=pages.filter(p=>!result.has(p.id));
    if(rest.length>1&&rest.length<reduced.length){
      const revisit=await SheetChoice.choose(rest,read,ignore,(n,t)=>tick?.(90+6*n/t,100));
      for(const [id,why] of revisit)result.set(id,why);
    }
    motion?.finish(result);
    highlights?.finish(result);
    // 总线主干、支路和返回路径已经单独比较。红圈被擦掉后，优先保留擦除前信息完整的版本。
    for(const id of networkIds)if(!network.has(id))result.delete(id);
    labels?.finish(result);
    notes?.finish(result);
    if(!ignore)await settle(pages,read,result,(n,t)=>tick?.(96+4*n/t,100),curated);
    tick?.(100,100);
    return result;
  }
  return {choose,chooseFor,wantsHand,inspect};
})();
