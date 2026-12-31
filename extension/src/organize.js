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
  async function refine(pages,read,ignore,choices,tick){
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
        if(p.manual||p.learningExcluded){diagrams?.finish();prior=null;opening=null;trail.length=0;continue;}
        const img=await read(p.id);
        const bitmap=await createImageBitmap(img,{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
        try{ctx.drawImage(bitmap,0,0,W,H);}finally{bitmap.close();}
        const pixels=ctx.getImageData(0,0,W,H).data;
        diagrams?.add(p,pixels);
        if(choices.has(p.id))continue;
        const f=S.measure(pixels,ignore);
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
  async function choose(pages,read,ignore,tick){
    // 旧样本及中断时不推断任何分组。一次只解码相邻两张，内存与时长无关。
    if(!pages.some(p=>p.family))return SheetChoice.choose(pages,read,ignore,tick);
    const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    const pre=new Map(),network=new Map(),networkIds=new Set();
    const routes=ignore?null:DiagramSteps.begin(network,DiagramSteps.routes,networkIds);
    const labels=ignore?null:DiagramSteps.sideLabels();
    let last=null;
    try{
      for(const [i,p] of pages.entries()){
        if(i%4===0)tick?.(i+1,pages.length*2.5);
        if(p.manual||p.learningExcluded){routes?.finish();labels?.reset();last=null;continue;}
        const bmp=await createImageBitmap(await read(p.id),{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
        try{ctx.drawImage(bmp,0,0,W,H);}finally{bmp.close();}
        const pixels=ctx.getImageData(0,0,W,H).data;
        routes?.add(p,pixels);
        labels?.add(p,pixels);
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
    await refine(pages,read,ignore,result,(n,t)=>tick?.(75+15*n/t,100));
    const rest=pages.filter(p=>!result.has(p.id));
    if(rest.length>1&&rest.length<reduced.length){
      const revisit=await SheetChoice.choose(rest,read,ignore,(n,t)=>tick?.(90+10*n/t,100));
      for(const [id,why] of revisit)result.set(id,why);
    }
    // 总线主干、支路和返回路径已经单独比较。红圈被擦掉后，优先保留擦除前信息完整的版本。
    for(const id of networkIds)if(!network.has(id))result.delete(id);
    labels?.finish(result);
    return result;
  }
  return {choose,inspect};
})();
