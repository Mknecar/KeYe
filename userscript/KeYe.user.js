// ==UserScript==
// @name         课页 Pad
// @namespace    https://github.com/Mknecar/KeYe
// @version      3.7.0
// @description  在 B 站看课时多留候选图，课后自动去重并导出原图 PDF。
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/*
// @match        https://m.bilibili.com/video/*
// @noframes
// @run-at       document-idle
// @sandbox      DOM
// @downloadURL  none
// @updateURL    none
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.listValues
// ==/UserScript==
/*
课页 KeYe · B 站课件随记

课页独立发布，以下项目的 MIT 许可证随源码及安装包提供。

MeowSaint/XJTU-PPT-Capture-Extension v3.2.4
https://github.com/MeowSaint/XJTU-PPT-Capture-Extension/tree/5d9e29623b0ddb9453e75c2dc0d9b41415eb880e
Copyright (c) 2026 MeowSaint and contributors
MIT，原文见 licenses/MeowSaint-MIT.txt
复用源文件 src/media.js、src/page-store.js、src/pdf.js 的相关部分。
保留图片比较、局部忽略、IndexedDB 事务和 PDF 写入，单页宽度调整为 960 点。
移除平台抓取、网络请求与视频缓存功能。使用本地课程管理和实时抓帧界面。

xzynet/xzynotes
https://github.com/xzynet/xzynotes/tree/f19931eda81f1f11a8df3f69c60bd320770b3a78
Copyright (c) 2026 criusxu
MIT，原文见 licenses/xzynet-MIT.txt
src/bili.js 根据 adapters/platforms/bilibili.ts 与 adapters/platforms/capture.ts 改编。
保留 B 站视频定位、分 P、标题提取和画布取帧。全尺寸输出，未接入音频、账号、字幕或下载代码。

版权声明只适用于代码。仅整理有权用于学习记录的内容，勿公开传播课程截图和讲义。

MIT License

Copyright (c) 2026 MeowSaint and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

MIT License

Copyright (c) 2026 criusxu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
((Math,Number,Array,Object,String,Date,Promise,Map,Set,Uint8Array,Uint16Array,Int8Array,Int32Array,performance)=>{
'use strict';
if(window.top!==window.self)return;
/* Adapted from xzynet/xzynotes, adapters/platforms/{bilibili,capture}.ts.
 * Copyright (c) 2026 criusxu, MIT. See licenses/xzynet-MIT.txt.
 * 只读播放元素。无需视频地址、字幕、账号接口和音频。 */
'use strict';
const Bili = (() => {
  const SELECTORS = {
    video: 'video', title: 'h1.video-title, .video-info h1, .video-info-title, h1.video-title-text', ogTitle: 'meta[property="og:title"]'
  };
  function identity() {
    const url = new URL(location.href);
    const bvid = /\/video\/([A-Za-z0-9]+)/.exec(location.pathname)?.[1] ||
      (url.pathname.startsWith('/list/') ? url.searchParams.get('bvid') : null);
    if(!['https://www.bilibili.com','https://m.bilibili.com'].includes(url.origin) || !/^(?:BV[a-zA-Z0-9]+|av[0-9]+)$/i.test(bvid||'')) return null;
    const p = Number(url.searchParams.get('p') ?? '1');
    const part = Number.isInteger(p) && p >= 1 && p <= 100000 ? p : 1;
    return {bvid,part,courseId:'bilibili:'+bvid+':p'+part};
  }
  function course() {
    const id = identity();
    if(!id)return null;
    const titleEl = document.querySelector(SELECTORS.title);
    const rawTitle = titleEl?.getAttribute('title') ?? titleEl?.textContent ??
      document.querySelector(SELECTORS.ogTitle)?.getAttribute('content') ?? document.title;
    const title = rawTitle.replace(/_哔哩哔哩.*$/, '').trim().slice(0,150) || id.bvid;
    const active = document.querySelector('.video-pod__item.active,.list-box .on,.video-pod__item.on');
    const part = active?.querySelector('.title, .title-txt, .part, [title]');
    const section = (part?.getAttribute('title') || part?.textContent || active?.textContent || '')
      .replace(/\s*\d{1,3}:\d\d(?::\d\d)?\s*$/,'').replace(/\s+/g,' ').trim().slice(0,130);
    return {...id,title,section:section===title?'':section};
  }
  function player() {
    // 兼顾新版播放器里同时存在预载、广告或小窗视频的情况。
    const all=[...document.querySelectorAll(SELECTORS.video)];
    let best, score=-1;
    for(const el of all){
      const r=el.getBoundingClientRect();
      if(r.width<60 || r.height<35 || getComputedStyle(el).visibility==='hidden')continue;
      const s=r.width*r.height*(el.closest('#bilibili-player,.bpx-player-video-wrap,.bpx-player-container,#playerWrap')?8:1)*
        (el.readyState>=2?2:1)*(el.paused?1:1.5);
      if(s>score){best=el;score=s;}
    }
    return best||null;
  }
  function ready(v) {return !!v && v.videoWidth>0 && v.videoHeight>0 && v.readyState>=2 && !v.seeking;}
  function canvas() { return document.createElement('canvas'); }
  function draw(video, target=canvas(), maxWidth=Infinity) {
    if(video.mediaKeys) throw Error('该画面受保护，已停止抓取。');
    const {videoWidth:vw,videoHeight:vh}=video;
    if(!vw||!vh)throw Error('请先播放课程，等画面出现后重试。');
    const scale=Math.min(1,maxWidth/vw);
    const width=Math.round(vw*scale),height=Math.round(vh*scale);
    if(target.width!==width)target.width=width;
    if(target.height!==height)target.height=height;
    const ctx=target.getContext('2d',{alpha:false});
    if(!ctx)throw Error('无法创建画布。请关闭多余标签页后重试。');
    ctx.drawImage(video, 0, 0, width, height);
    return target;
  }
  function preview(video) {
    return draw(video,canvas(),660).toDataURL('image/jpeg',0.88);
  }
  function errorText(error){
    if(error?.name==='SecurityError'||/tainted/i.test(error?.message||'')){
      return '浏览器不允许读取这个视频的画面。请换用可正常截图的普通 B 站视频。';
    }
    if(/context invalidated|message port|receiving end/i.test(error?.message||''))return '插件已重新加载。请刷新课程页后再开始。';
    return error?.message?.slice(0,170)||'这次没有取得画面，请刷新课程页后重试。';
  }
  return {identity,course,player,ready,draw,preview,canvas,errorText};
})();

/* Derived from MeowSaint/XJTU-PPT-Capture-Extension v3.2.4 · MIT
 * Copyright (c) 2026 MeowSaint and contributors. See licenses/MeowSaint-MIT.txt. */
'use strict';
const PPTCore = (()=>{
  function ignoreMask(rect, width = 192, height = 108) {
    if (rect == null) return null;
    const {x, y, w, h} = rect;
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 || y + h > 1 || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw Error('忽略区范围无效');
    const left = Math.floor(x * width), top = Math.floor(y * height), right = Math.min(width, Math.ceil((x + w) * width)), bottom = Math.min(height, Math.ceil((y + h) * height));
    if ((right - left) * (bottom - top) >= width * height) throw Error('忽略区不能覆盖整个 PPT 区域');
    const mask = new Uint8Array(width * height);
    for (let row = top; row < bottom; row++) mask.fill(1, row * width + left, row * width + right);
    return mask;
  }
  function comparisonMetrics(a, b, mask, checkDetails = false) {
    if (!a || !b || !a.length || a.length % 4 || a.length !== b.length || (mask && mask.length !== a.length / 4)) return {changed: 100, mean: 100, local: true};
    let total = 0, changed = 0, biasR = 0, biasG = 0, biasB = 0, pixels = 0, local = false;
    const checkLocal = checkDetails && a.length === 192 * 108 * 4;
    for (let i = 0; i < a.length; i += 4) {
      if (mask?.[i / 4]) continue;
      pixels++; biasR += a[i] - b[i]; biasG += a[i + 1] - b[i + 1]; biasB += a[i + 2] - b[i + 2];
    }
    if (!pixels) return {changed: 100, mean: 100, local: true};
    biasR = Math.abs(biasR / pixels) <= 8 ? biasR / pixels : 0;
    biasG = Math.abs(biasG / pixels) <= 8 ? biasG / pixels : 0;
    biasB = Math.abs(biasB / pixels) <= 8 ? biasB / pixels : 0;
    for (let i = 0; i < a.length; i += 4) {
      if (mask?.[i / 4]) continue;
      const dr = Math.abs(a[i] - b[i] - biasR), dg = Math.abs(a[i + 1] - b[i + 1] - biasG), db = Math.abs(a[i + 2] - b[i + 2] - biasB);
      total += dr + dg + db;
      const maximum = Math.max(dr, dg, db);
      if (maximum >= 24) changed++;
      // A single strong pixel can be a small glyph; this deliberately also retains noise.
      if (checkLocal && maximum >= 48) local = true;
    }
    return {changed: changed * 100 / pixels, mean: total * 100 / (pixels * 765), local};
  }
  function frameDistance(a, b, mask = null) {
    const {changed, mean} = comparisonMetrics(a, b, mask);
    return {changed, mean};
  }
  function hasLocalChange(a, b, mask = null) {
    return comparisonMetrics(a, b, mask, true).local;
  }
  function withinThresholds(distance, threshold) {
    return distance.changed < threshold && distance.mean < Math.max(0.25, threshold / 2);
  }
  // v2.4.0 page detection uses the two whole-frame thresholds.
  function similar(a, b, threshold = 1.2, mask = null) {
    return withinThresholds(comparisonMetrics(a, b, mask), threshold);
  }
  // Protect small annotations when suggesting removal of already-saved pages.
  function similarForReview(a, b, threshold = 1.2, mask = null) {
    const distance = comparisonMetrics(a, b, mask, true);
    return !distance.local && withinThresholds(distance, threshold);
  }
  return {ignoreMask,comparisonMetrics,frameDistance,similar,similarForReview};
})();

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
  return {measure,Select,choose,continuous,distance,sameHeading,W,H,changes,revised,checkStroke,underlined,cursorCheck,onWire,dot,inline,localDetail};
})();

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

/* Derived from MeowSaint/XJTU-PPT-Capture-Extension v3.2.4 · MIT
 * Copyright (c) 2026 MeowSaint and contributors. See licenses/MeowSaint-MIT.txt. */
'use strict';
async function writePDF(pages, {layout = 'single', timestamps = false, bookmarks = false, readImage, write}) {
  await writeExport(pdfParts(pages, {layout, timestamps, bookmarks}), readImage, write);
}

// Parts are byte chunks or requests for one image; the generator never caches JPEGs.
async function writeExport(parts, readImage, write) {
  try {
    for (let step = parts.next(); !step.done;) {
      if (step.value instanceof Uint8Array) {
        await write(step.value);
        step = parts.next();
      } else {
        step = parts.next(await readImage(step.value.page));
      }
    }
  } finally {
    parts.return();
  }
}

function pdfTime(sourceTime) {
  if (!Number.isFinite(sourceTime) || sourceTime < 0) return '';
  const seconds = BigInt(Math.floor(sourceTime));
  return [seconds / 3600n, seconds / 60n % 60n, seconds % 60n].map(n => String(n).padStart(2, '0')).join(':');
}

// PDF outline strings use UTF-16BE; replace historical titles truncated inside a surrogate pair.
function pdfUnicode(value) {
  let hex = 'FEFF';
  for (let char of String(value)) {
    const code = char.charCodeAt(0);
    if (char.length === 1 && code >= 0xd800 && code <= 0xdfff) char = '\ufffd';
    for (let i = 0; i < char.length; i++) hex += char.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return `<${hex}>`;
}

function* pdfParts(pages, {layout, timestamps = false, bookmarks = false, course} = {}) {
  const enc = new TextEncoder(), offsets = [0], handout = layout === 'handout';
  const hasFont = handout || timestamps === true;
  let length = 0, next = hasFont ? 4 : 3;
  function* put(value) {
    const bytes = typeof value === 'string' ? enc.encode(value) : value;
    length += bytes.length;
    yield bytes;
  }
  function* obj(n, body) {
    offsets[n] = length;
    yield* put(`${n} 0 obj\n`); yield* put(body); yield* put('\nendobj\n');
  }
  const perSheet = handout ? 2 : 1;
  const sheets = [], groups = [];
  let slideNumber = 0;
  // Course lessons start on a new physical sheet, even after an odd handout row.
  for (const lesson of course ? course.lessons : [{pages}]) {
    const positions = [];
    for (let i = 0; i < lesson.pages.length; i += perSheet) {
      const slides = lesson.pages.slice(i, i + perSheet), n = next++;
      const sheet = {n, slides, images: slides.map(() => next++), content: next++, firstNumber: slideNumber + 1};
      sheets.push(sheet);
      for (const [row, page] of slides.entries()) {
        const time = pdfTime(page.sourceTime), top = handout ? row ? 364 : 758 : 960 * page.h / page.w + (timestamps === true && time ? 28 : 0);
        if (course) positions.push({title: `第 ${i + row + 1} 页${time ? ' · ' + time : ''}`, dest: `[${n} 0 R /XYZ 0 ${top} null]`});
        slideNumber++;
      }
    }
    if (course && positions.length) groups.push({title: lesson.title, children: positions, dest: positions[0].dest, count: positions.length});
  }
  const outline = (course || bookmarks === true) && sheets.length ? next++ : null;
  const items = outline && !course ? pages.map(() => next++) : [];
  const courseItem = outline && course ? {n: next++, title: course.title || '未命名课程', children: groups,
    dest: groups[0].dest, count: groups.length + slideNumber} : null;
  if (courseItem) for (const group of groups) {
    group.n = next++;
    for (const position of group.children) position.n = next++;
  }
  yield* put('%PDF-1.4\n');
  yield* obj(1, `<< /Type /Catalog /Pages 2 0 R${outline ? ` /Outlines ${outline} 0 R${course ? ' /PageMode /UseOutlines' : ''}` : ''} >>`);
  yield* obj(2, `<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map(sheet => `${sheet.n} 0 R`).join(' ')}] >>`);
  if (hasFont) yield* obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (const [i, sheet] of sheets.entries()) {
    const footer = !handout && timestamps === true && pdfTime(sheet.slides[0].sourceTime) ? 28 : 0;
    const w = handout ? 595 : 960, h = handout ? 842 : 960 * sheet.slides[0].h / sheet.slides[0].w + footer;
    const font = hasFont ? '/Font << /F1 3 0 R >> ' : '';
    yield* obj(sheet.n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << ${font}/XObject << ${sheet.images.map((n, row) => `/Im${row} ${n} 0 R`).join(' ')} >> >> /Contents ${sheet.content} 0 R >>`);
    let commands = '';
    for (const [row, p] of sheet.slides.entries()) {
      let bytes = yield {page: p};
      const n = sheet.images[row];
      offsets[n] = length;
      yield* put(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
      yield* put(bytes); bytes = null;
      yield* put('\nendstream\nendobj\n');
      if (handout) {
        const scale = Math.min(310 / p.w, 210 / p.h), w = p.w * scale, h = p.h * scale;
        const bottom = row === 0 ? 526 : 132, x = 40 + (310 - w) / 2, y = bottom + (210 - h) / 2;
        commands += `q ${w} 0 0 ${h} ${x} ${y} cm /Im${row} Do Q\n0.75 G 0.5 w\n`;
        for (let line = 0; line < 8; line++) {
          const y = bottom + 196 - line * 28;
          commands += `360 ${y} m 555 ${y} l S\n`;
        }
        const time = timestamps === true ? pdfTime(p.sourceTime) : '';
        commands += `BT /F1 10 Tf 40 ${bottom - 22} Td (${course ? sheet.firstNumber + row : i * 2 + row + 1}${time ? ' - ' + time : ''}) Tj ET\n`;
      } else {
        commands = `q ${w} 0 0 ${h - footer} 0 ${footer} cm /Im0 Do Q\n`;
        if (footer) commands += `BT /F1 10 Tf 24 10 Td (${pdfTime(p.sourceTime)}) Tj ET\n`;
      }
    }
    if (handout) commands += `BT /F1 10 Tf 280 24 Td (${i + 1} / ${sheets.length}) Tj ET\n`;
    yield* obj(sheet.content, `<< /Length ${enc.encode(commands).length} >>\nstream\n${commands}endstream`);
  }
  if (courseItem) {
    function* nodes(children, parent) {
      for (const [i, node] of children.entries()) {
        const links = `${i ? ` /Prev ${children[i - 1].n} 0 R` : ''}${i + 1 < children.length ? ` /Next ${children[i + 1].n} 0 R` : ''}`;
        const nested = node.children ? ` /First ${node.children[0].n} 0 R /Last ${node.children.at(-1).n} 0 R /Count ${node.count}` : '';
        yield* obj(node.n, `<< /Title ${pdfUnicode(node.title)} /Parent ${parent} 0 R${links}${nested} /Dest ${node.dest} >>`);
        if (node.children) yield* nodes(node.children, node.n);
      }
    }
    yield* obj(outline, `<< /Type /Outlines /First ${courseItem.n} 0 R /Last ${courseItem.n} 0 R /Count ${courseItem.count + 1} >>`);
    yield* nodes([courseItem], outline);
  } else if (outline) {
    yield* obj(outline, `<< /Type /Outlines /First ${items[0]} 0 R /Last ${items.at(-1)} 0 R /Count ${items.length} >>`);
    for (const [i, n] of items.entries()) {
      const p = pages[i], time = pdfTime(p.sourceTime), sheet = sheets[Math.floor(i / perSheet)];
      const top = handout ? (i % 2 === 0 ? 758 : 364) : 960 * p.h / p.w + (timestamps === true && time ? 28 : 0);
      yield* obj(n, `<< /Title (Page ${i + 1}${time ? ' - ' + time : ''}) /Parent ${outline} 0 R${i ? ` /Prev ${items[i - 1]} 0 R` : ''}${i + 1 < items.length ? ` /Next ${items[i + 1]} 0 R` : ''} /Dest [${sheet.n} 0 R /XYZ 0 ${top} null] >>`);
    }
  }
  const start = length;
  yield* put(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let n = 1; n < next; n++) yield* put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  yield* put(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
}

'use strict';
// 档案和每课一把的密钥保存在脚本管理器。站点数据库只存无语义的随机编号、IV 和密文。
// www 与 m 的站点空间相互独立。缓存被清理或存储不可用时不可恢复，优先导出 PDF。
const PadVault=(()=>{
  const encoder=new TextEncoder(),dbName='keye-capture-v1',table='assets';
  const secret=id=>'ky1.k.'+id;
  const slots=new Map();
  const inactive='本机图片缓存不可用，请在普通窗口中打开课程，并检查站点存储空间。';
  const missing='找不到这张原图。请回到录课时的站点和浏览器，若站点数据已清除，请使用已导出的 PDF。';
  let connection=null;
  const keys=new Map();
  function open(){
    if(connection)return connection;
    const load=new Promise((resolve,reject)=>{
      let ended=false;
      const fail=()=>{if(!ended){ended=true;reject(Error(inactive));}};
      const q=indexedDB.open(dbName,1);
      const limit=setTimeout(fail,7000);
      q.onblocked=q.onerror=()=>{clearTimeout(limit);fail();};
      q.onupgradeneeded=()=>{
        if(ended){q.transaction.abort();return;}
        if(!q.result.objectStoreNames.contains(table))q.result.createObjectStore(table);
      };
      q.onsuccess=()=>{
        clearTimeout(limit);
        const db=q.result;
        if(ended||!db.objectStoreNames.contains(table)){db.close();fail();return;}
        ended=true;
        db.onversionchange=()=>{db.close();connection=null;};
        db.onclose=()=>{connection=null;};
        resolve(db);
      };
    });
    connection=load;load.catch(()=>{if(connection===load)connection=null;});
    return load;
  }
  async function transaction(mode,apply){
    try{
      const db=await open();
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(table,mode);
        tx.onabort=()=>reject(tx.error||Error(inactive));
        tx.onerror=()=>{};
        let result;
        try{result=apply(tx.objectStore(table));}
        catch(e){try{tx.abort();}catch{}reject(e);return;}
        tx.oncomplete=()=>resolve(result?.result);
      });
    }catch(e){
      if(e.name==='QuotaExceededError')throw Error('本机存储已满，刚才保存的画面仍可导出。请先备份 PDF，再清理空间。');
      throw Error(inactive);
    }
  }
  async function keyFor(id){
    if(keys.has(id))return keys.get(id);
    const bytes=await GM.getValue(secret(id),null);
    if(!Array.isArray(bytes)||bytes.length!==32||!bytes.every(b=>Number.isInteger(b)&&b>=0&&b<=255))throw Error(missing);
    const raw=Uint8Array.from(bytes);
    try{
      const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
      keys.set(id,key);if(keys.size>4)keys.delete(keys.keys().next().value);
      return key;
    }finally{raw.fill(0);}
  }
  async function create(id){
    if(!crypto.subtle||typeof indexedDB==='undefined'||!isSecureContext)throw Error(inactive);
    await open();
    const raw=crypto.getRandomValues(new Uint8Array(32));
    try{
      await GM.setValue(secret(id),Array.from(raw));
      await keyFor(id);
    }catch(e){
      await GM.deleteValue(secret(id)).catch(()=>{});
      throw Error('未能在脚本管理器里创建本节密钥，未开始记录。');
    }finally{raw.fill(0);}
    return {version:1,origin:location.origin};
  }
  function params(iv,record,kind){
    return {name:'AES-GCM',iv,tagLength:128,additionalData:encoder.encode(['keye1',location.origin,record.id,record.slot,kind].join('|'))};
  }
  async function seal(key,row,blob,kind){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=new Uint8Array(await crypto.subtle.encrypt(params(iv,row,kind),key,await blob.arrayBuffer()));
    const packet=new Uint8Array(iv.length+data.length);
    packet.set(iv);packet.set(data,iv.length);return packet.buffer;
  }
  async function put(row,image,thumb){
    const key=await keyFor(row.lesson);row.slot=crypto.randomUUID();
    const [full,small]=await Promise.all([seal(key,row,image,'f'),seal(key,row,thumb,'s')]);
    await transaction('readwrite',s=>{s.add(full,row.slot);s.add(small,row.slot+'.s');});
    rememberRow(row);
  }
  function rememberRow(row){
    slots.set(row.id,{id:row.id,lesson:row.lesson,slot:row.slot});
  }
  function remember(doc){
    if(doc?.vault?.version!==1||doc.vault.origin!==location.origin)return;
    for(const row of doc.rows)if(row.slot)rememberRow(row);
  }
  async function read(id,small){
    const row=slots.get(id);if(!row)return null;
    const packet=await transaction('readonly',s=>s.get(row.slot+(small?'.s':'')));
    if(!packet||!Number.isSafeInteger(packet.byteLength)||packet.byteLength<32||packet.byteLength>(small?4000000:32000000))throw Error(missing);
    const key=await keyFor(row.lesson);
    try{
      const body=new Uint8Array(packet);
      const bytes=await crypto.subtle.decrypt(params(body.subarray(0,12),row,small?'s':'f'),key,body.subarray(12));
      const raw=new Uint8Array(bytes);
      if(raw[0]!==255||raw[1]!==216||raw.at(-1)!==217)throw Error();
      return new Blob([bytes],{type:'image/jpeg'});
    }catch{throw Error('这张课件的缓存校验未通过，已停止读取。其他记录不受影响。');}
  }
  async function discard(rows){
    if(!rows.length)return;
    await transaction('readwrite',s=>{
      for(const r of rows){
        if(!r.slot)continue;
        s.delete(r.slot);s.delete(r.slot+'.s');
      }
    });
    for(const row of rows)slots.delete(row.id);
  }
  async function remove(doc){
    if(doc.vault.origin!==location.origin)throw Error('请在录制时的站点管理这节课。');
    await discard(doc.rows);await GM.deleteValue(secret(doc.id));keys.delete(doc.id);
  }
  return {create,put,read,remember,remove,discard};
})();

'use strict';
// 旧记录原地读取。新记录的目录在脚本管理器中，原图和缩略图交给 PadVault 加密后保存在本机。
const PadShelf=(()=>{
  const prefix='ky1.',tab=crypto.randomUUID(),own=new Set();
  const key=id=>prefix+'s.'+id,asset=id=>prefix+'i.'+id;
  const put=(k,v)=>GM.setValue(k,v);
  const getDoc=async id=>{
    const d=await GM.getValue(key(id),null);
    if(d?.vault&&d.vault.origin!==location.origin)return null;
    // 首版会把正常连播记成错误。仅识别两条明确的切课提示，不改写现场、不操作用户已经调整过的页。
    if(d&&!d.active&&d.stats?.padCandidates===1&&d.stats.pageChoice===1&&
       ['课程已切换，上一节课已保留。','已切换到其他视频，记录已停止。'].includes(d.error)){
      d.stats.closedBy='switched';d.error='';
    }
    // 仅为首轮自动建议重算一次。已手动调整过的原图保持原有状态，不影响已导出的文件。
    if(d?.selectionDone&&(d.selectionRevision||0)<6&&!d.adjusted&&!d.active&&!d.error&&
       d.rows.filter(r=>r.learningExcluded).length===d.initialFolded&&
       d.rows.every(r=>!!r.learningExcluded===!!r.selectionReason)){
      d.selectionDone=false;
      for(const row of d.rows){row.learningExcluded=false;delete row.selectionReason;}
    }
    return d;
  };
  const publicDoc=d=>{
    if(!d)return null;
    const {rows,...s}=d;
    return {...s,count:rows.length};
  };
  function jpegBlob(url){
    if(!url?.startsWith('data:image/jpeg;base64,'))throw Error('这张候选图读取失败，其他课件仍可打开。');
    let bytes;
    if(typeof Uint8Array.fromBase64==='function')bytes=Uint8Array.fromBase64(url.slice(23));
    else{
      const raw=atob(url.slice(23));bytes=new Uint8Array(raw.length);
      for(let k=0;k<raw.length;k++)bytes[k]=raw.charCodeAt(k);
    }
    if(bytes[0]!==255||bytes[1]!==216||bytes.at(-1)!==217)throw Error('课件图像不完整。');
    return new Blob([bytes],{type:'image/jpeg'});
  }
  async function begin(course){
    const id=crypto.randomUUID(),created=Date.now();
    const vault=await PadVault.create(id);
    const s={...course,id,created,updated:created,active:true,bytes:0,rows:[],error:'',firstPart:course.part,lastPart:course.part,owner:tab,vault};
    try{await put(key(id),s);}catch(e){await PadVault.remove(s).catch(()=>{});throw e;}
    own.add(id);
    return {id};
  }
  async function keep({id,page,image,thumb}){
    const d=await getDoc(id);
    if(!own.has(id)||!d?.active||d.owner!==tab)throw Error('该课次已结束，已保存的画面仍在。');
    if(!Number.isSafeInteger(page.seq)||page.seq<=0||page.seq<=d.rows.at(-1)?.seq)throw Error('截图顺序异常，已停止写入。');
    if(!image.startsWith('data:image/jpeg;base64,')||!thumb.startsWith('data:image/jpeg;base64,'))throw Error('图片编码失败。');
    const rid=id+'-'+page.seq,bytes=Math.round(.75*(image.length+thumb.length-46));
    const row={...page,id:rid,lesson:id,assetBytes:bytes,learningExcluded:false};
    // 每张候选单独存。图像写完再登记，不让半张图片进入 PDF 目录。
    if(d.vault?.version!==1)throw Error('请刷新后重新开始记录。');
    await PadVault.put(row,jpegBlob(image),jpegBlob(thumb));
    d.rows.push(row);d.updated=Date.now();d.bytes+=bytes;
    d.firstPart=Math.min(d.firstPart,row.part);d.lastPart=Math.max(d.lastPart,row.part);
    try{await put(key(id),d);}catch(e){await PadVault.discard([row]).catch(()=>{});throw e;}
    return {count:d.rows.length,bytes:d.bytes};
  }
  async function end({id,reason,stats}){
    const d=await getDoc(id);
    if(!own.has(id)||d?.owner!==tab)throw Error('该记录不在当前页面。');
    d.active=false;d.updated=Date.now();d.error=reason||'';d.stats=stats;
    if(d.rows.length)await put(key(id),d);
    else{if(d.vault)await PadVault.remove(d);await GM.deleteValue(key(id));}
    own.delete(id);await GM.deleteValue(prefix+'live.'+id);
    return {id,count:d.rows.length};
  }
  async function heartbeat(){
    for(const id of own)await put(prefix+'live.'+id,Date.now());
  }
  setInterval(()=>{if(own.size)heartbeat().catch(()=>{});},15000);
  async function get(id){
    const d=await getDoc(id);
    if(!d)return null;
    const s=publicDoc(d);
    // 失联课次仅以只读快照开放导出。其他标签页即便在后台被挂起，也不会被改写或删除。
    if(s.active&&s.owner!==tab&&Date.now()-Math.max(s.updated,await GM.getValue(prefix+'live.'+id,0))>65000){
      s.active=false;s.snapshot=true;s.error='原标签页暂时没有应答，当前仅可导出已保存的原图。';
    }
    return s;
  }
  async function list(){
    const items=[];
    for(const k of await GM.listValues()){
      if(!k.startsWith(prefix+'s.'))continue;
      const item=await get(k.slice((prefix+'s.').length));
      if(item&&(item.count||item.active))items.push(item);
    }
    return items.sort((a,b)=>b.updated-a.updated);
  }
  async function pages(id){
    const d=await getDoc(id);
    PadVault.remember(d);
    return (d?.rows||[]).slice().sort((a,b)=>a.part-b.part||a.sourceTime-b.sourceTime||a.seq-b.seq);
  }
  async function image(id,small=false){
    const cached=await PadVault.read(id,small);
    if(cached)return cached;
    const courseId=id.replace(/-\d+$/,'');
    const doc=await getDoc(courseId);
    if(doc?.vault){
      PadVault.remember(doc);
      const sealed=await PadVault.read(id,small);if(sealed)return sealed;
      throw Error('这张课件不在本节目录里。');
    }
    const assetData=await GM.getValue(asset(id),null);
    return jpegBlob(small?assetData?.thumb:assetData?.image);
  }
  async function jpeg(id){return new Uint8Array(await (await image(id)).arrayBuffer());}
  async function markSelection(id,choices){
    const d=await getDoc(id);
    if(!d||d.active||d.selectionDone||d.error||d.stats?.pageChoice!==1||d.rows.some(p=>p.learningExcluded))return;
    const chosen=d.rows.filter(p=>!p.manual&&choices.has(p.id));
    if(chosen.length>=d.rows.length)return;
    for(const row of chosen){row.learningExcluded=true;row.selectionReason=choices.get(row.id);}
    d.selectionDone=true;d.selectionRevision=6;d.initialFolded=chosen.length;
    await put(key(id),d);
  }
  async function exclude(updates){
    if(!updates.length)return;
    const id=updates[0].id.replace(/-\d+$/,'');
    const doc=await getDoc(id);
    if(!doc||doc.active)throw Error('记录还在进行，暂时无法改动原图。');
    const lookup=new Map(doc.rows.map(r=>[r.id,r]));
    for(const p of updates){
      const row=lookup.get(p.id);
      if(!row||typeof p.excluded!=='boolean')throw Error('选页记录已变化，请重新打开。');
      row.learningExcluded=p.excluded;
    }
    doc.adjusted=true;await put(key(id),doc);
  }
  async function remove(id){
    const d=await getDoc(id);
    if(!d||d.active)throw Error('请先结束记录。');
    if(d.vault)await PadVault.remove(d);
    else for(const r of d.rows)await GM.deleteValue(asset(r.id));
    await GM.deleteValue(key(id));
    await GM.deleteValue(prefix+'live.'+id);
  }
  async function position(){return {dockPosition:await GM.getValue(prefix+'pos',null)};}
  return {begin,keep,end,get,list,pages,image,jpeg,markSelection,exclude,remove,position,
    remember:v=>put(prefix+'pos',v)};
})();

'use strict';
const UI=(()=>{
  const $=id=>PadLibrary.byId(id);
  const two=n=>String(n).padStart(2,'0');
  function time(t=0){
    const sec=Math.max(0,Math.floor(Number(t)||0));
    return (sec>=3600?Math.floor(sec/3600)+':':'')+two(Math.floor(sec/60)%60)+':'+two(sec%60);
  }
  const size=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(bytes/1024))+' KB';
  function title(s){
    const title=s.title.replace(/【[^】]*】/g,'').trim();
    return title||s.title||'课程课件';
  }
  function part(s){
    const from=s.firstPart??s.part,to=s.lastPart??s.part;
    return from===to?'P'+from:'P'+from+'–P'+to;
  }
  function caption(s){
    const name=s.firstPart===s.lastPart||s.firstPart===undefined?s.section:'';
    return [part(s),name&&name!==title(s)?name:''].filter(Boolean).join('  ');
  }
  function fileName(s){
    const base=[title(s),caption(s)].join(' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
      .replace(/\s+/g,' ').trim();
    return Array.from(base).slice(0,95).join('').replace(/[. ]+$/,'')+'.pdf';
  }
  function error(e){
    const str=e?.message||'操作未完成。';
    if(/receiving end|not establish connection|port closed|No tab/i.test(str))return '请打开 B 站课程。刚加载插件时，先刷新一下视频页。';
    return str.slice(0,165);
  }
  return {$,time,size,title,part,caption,fileName,error};
})();

'use strict';
/* 沿用 XJTU 的逐页 PDF 写入器，源 JPEG 不重编码。仅在内存中组装用户要导出的文件。 */
const CoursePDF=(()=>{
  async function target(size){
    if(size>96*1024*1024)throw Error('选中课件超过 96 MB，请按章节分批导出。原图仍保留在历史课件里。');
    const chunks=[];
    return {put:b=>chunks.push(b),finish:()=>new Blob(chunks,{type:'application/pdf'}),clear:()=>{chunks.length=0;}};
  }
  async function check(blob){
    const tail=await blob.slice(-96).text();
    if(blob.size<150||await blob.slice(0,5).text()!=='%PDF-'||!tail.endsWith('%%EOF'))throw Error('导出文件不完整，课件仍在本机。');
    const start=Number(/startxref\s+(\d+)/.exec(tail)?.[1]);
    if(!(start>0&&start<blob.size)||await blob.slice(start,start+4).text()!=='xref')throw Error('PDF 文件索引不完整，课件仍在本机。');
  }
  async function prepare(pages,onProgress,read=page=>Local.jpeg(page.id)){
    if(!pages.length)throw Error('还没有可导出的页面。');
    if(pages.some(p=>!(p.w>0&&p.h>0)))throw Error('部分页面尺寸异常，请检查后重试。');
    let targetFile;
    try{
      targetFile=await target(pages.reduce((n,p)=>n+(p.assetBytes||0),0));
      let count=0;
      await writePDF(pages,{layout:'single',timestamps:false,bookmarks:false,
        readImage:async page=>{
          const bytes=await read(page);
          if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('第 '+(count+1)+' 张图片不完整，请移出后重试。');
          onProgress?.(++count,pages.length);return bytes;
        },
        write:targetFile.put
      });
      const blob=await targetFile.finish();
      await check(blob);
      return {blob,clear:targetFile.clear};
    }catch(e){await targetFile?.clear();throw e;}
  }
  return {prepare};
})();

'use strict';
class PadDownloads {
  constructor(link){this.link=link;this.clear();}
  clear(){
    if(this.url)URL.revokeObjectURL(this.url);
    Promise.resolve(this.ready?.clear()).catch(()=>{});
    this.ready=this.url=this.file=null;this.fallback=this.shareable=false;
    this.link.removeAttribute('href');this.link.removeAttribute('download');this.link.hidden=true;
  }
  prepare(ready,name){
    this.clear();this.ready=ready;
    const title=Array.from(name.replace(/\.pdf$/i,'')).slice(0,52).join('').replace(/[. ]+$/,'');
    this.file=new File([ready.blob],'课页_'+title+'.pdf',{type:'application/pdf'});
    this.url=URL.createObjectURL(this.file);
    this.link.href=this.url;this.link.download=this.file.name;
    this.fallback=true;
    try{this.shareable=typeof navigator.share==='function'&&!!navigator.canShare?.({files:[this.file]});}catch{}
  }
  share(){
    if(!this.shareable)throw Error('系统不支持分享 PDF。');
    return navigator.share({files:[this.file]});
  }
  async save(){
    this.link.hidden=false;
    try{this.link.click();return 'pending';}catch{return 'manual';}
  }
}
const Local=PadShelf;
const PadLibrary=(()=>{
  let book,root,init,closeBook;
  function create(){
    const host=document.createElement('div');
    host.style.cssText='display:block!important;height:0!important;width:0!important;margin:0!important;padding:0!important;position:fixed!important;inset:0 auto auto 0!important;';
    document.documentElement.append(host);
    root=host.attachShadow({mode:'closed'});
    const sheet=new CSSStyleSheet();sheet.replaceSync(":host {\n  color-scheme: light dark;\n  --base: #f3f6f7; --paper: #fff; --ink: #162e46; --muted:#536779;\n  --line: #d9e1e5; --teal:#006f69; --pale:#dcf4ee; --hover:#00635e;\n  --action:#006f69; --onaction:white; --danger:#a43d27; --alert:#fff1e9;\n  --hint:#6a530c; --focus:#2076c3;\n  font-family:\"Microsoft YaHei UI\",\"PingFang SC\",system-ui,sans-serif;\n  font-size:14px; color:var(--ink); background:var(--paper);\n  font-synthesis:none;\n}\n* {box-sizing:border-box;}\nbody,h1,h2,p {margin:0}\nbutton, select {font:inherit;color:inherit;cursor:pointer;background:none;border:0;line-height:1.45;padding:0}\nbutton {display:inline-flex;align-items:center;justify-content:center;gap:6px}\nbutton:disabled,select:disabled {cursor:default;opacity:.53}\n:focus-visible {outline:3px solid var(--focus);outline-offset:2px}\nbutton,select {transition:background-color .14s,color .14s,border-color .14s}\nbutton svg, #local svg {width:17px;height:17px;stroke:currentColor;stroke-width:1.85;fill:none;stroke-linecap:round;stroke-linejoin:round;flex:none}\n[hidden] {display:none!important}\n.primary,.soft,.delete {padding:10px 17px;font-weight:600;border-radius:9px;min-height:42px}\n.primary {background:var(--action);color:var(--onaction);font-size:15px}\n.primary:hover:not(:disabled) {background:var(--hover)}\n.primary:active:not(:disabled) {filter:brightness(.9)}\n.soft {background:var(--base);border:1px solid var(--line)}\n.soft:hover:not(:disabled),.icon:hover {border-color:var(--teal);background:var(--pale);color:var(--teal)}\n.delete {background:#a43d27;color:#fff}\n.delete:hover {background:#873320}\n.link {color:var(--teal);min-height:32px;font-size:13px}\n.link:not(:disabled):hover {text-decoration:underline;text-underline-offset:4px}\n.link.danger {color:var(--muted)}\n.link.danger:hover {color:var(--danger)}\n.brand {display:flex;align-items:center;gap:9px;font-weight:700;font-size:19px;letter-spacing:.04em;white-space:nowrap}\n.brand img {flex:none}\n.bar,.top {display:flex;align-items:center}\n.popup {width:380px;background:var(--paper);padding:0 19px 14px}\n.bar {height:60px;border-bottom:1px solid var(--line);justify-content:space-between}\n.bar .link {color:var(--muted)}\n.popup h1 {font-size:17px;font-weight:650;line-height:25px;margin-top:14px}\n.popup h1,.subtitle {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.subtitle {color:var(--muted);font-size:13px;line-height:21px;margin-top:2px;height:21px}\n.screen {position:relative;aspect-ratio:16/9;border:0;border-radius:8px;background:var(--base);margin:12px 0 10px;overflow:hidden;isolation:isolate;user-select:none}\n.screen:after {position:absolute;content:'';inset:0;border:1px solid var(--line);border-radius:inherit;pointer-events:none}\n#live {width:100%;height:100%;display:block;object-fit:contain;pointer-events:none}\n.screen.picking {cursor:crosshair;touch-action:none;outline:2px solid var(--teal)}\n#mask {position:absolute;overflow:hidden;background:#006f6930;border:2px dashed #008178;pointer-events:none}\n#mask span {font-size:11px;color:white;background:#005e59;white-space:nowrap}\n.empty {height:100%;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;color:var(--muted);font-size:13px}\n.empty img {margin-bottom:4px}\n.empty b {font-size:15px;color:var(--ink)}\n.readout {display:flex;align-items:center;justify-content:space-between;gap:5px;line-height:22px;font-size:12px}\n.numbers,#info,.timestamp,.order,#position,#view-time {font-family:\"Segoe UI\",system-ui,sans-serif;font-variant-numeric:tabular-nums}\n#info {white-space:pre;color:var(--muted);font-size:12.5px}\n#signal {display:flex;align-items:center;gap:6px;font-weight:600}\n#signal i {width:7px;height:7px;border-radius:50%;background:var(--muted)}\n#signal.ok,#signal.on {color:var(--teal)}\n#signal.ok i,#signal.on i {background:var(--teal)}\n#signal.on i {outline:3px solid var(--pale)}\n#signal.held i {background:#d18b25}\n.hint,.foot {color:var(--muted);font-size:12px;line-height:19px}\n.hint {min-height:21px;margin:3px 0 6px}\n.hint.issue {color:var(--hint)}\n.controls {margin:4px 0 12px}\n.settings-row {display:flex;align-items:center;gap:8px;white-space:nowrap}\n.settings-row label {font-size:13px}\n.settings-row select {font-size:12.5px;padding:6px 5px 6px 8px;border:1px solid var(--line);border-radius:7px;background:var(--paper);max-width:144px}\n.settings-row button {margin-left:auto}\n.live-actions {display:flex;gap:10px;margin-top:9px}\n.live-actions button {flex:1;font-weight:500;font-size:13px;min-height:36px;padding:6px 10px}\n.pad-option {display:flex;align-items:center;gap:8px;min-height:36px;margin:-4px 0 8px;cursor:pointer;font-size:13px}\n.pad-option input {margin:0;width:16px;height:16px;accent-color:var(--action);cursor:pointer}\n.pad-option small {font-size:12px;color:var(--muted);margin-left:auto}\n.pad-option:has(input:checked) {color:var(--teal);font-weight:600}\n.pad-option:has(input:checked) small {color:var(--teal);font-weight:500}\n#main {width:100%;height:44px}\n.foot {margin-top:9px;text-align:center}\n.library {--pad:clamp(22px,3.2vw,60px);background:var(--base);min-height:100vh}\n.top {background:var(--paper);border-bottom:1px solid var(--line);height:70px;gap:21px;padding-inline:var(--pad)}\n.section-name {border-left:1px solid var(--line);padding-left:20px;font-size:15px;font-weight:500}\n#local {display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--muted);margin-left:auto}\n.layout {display:grid;grid-template-columns:clamp(238px,20vw,322px) minmax(0,1fr);min-height:calc(100vh - 70px)}\n#sidebar {background:var(--paper);border-right:1px solid var(--line);padding:28px 14px;position:sticky;top:0;align-self:start;height:calc(100vh - 70px);min-height:460px;overflow-y:auto}\n.side-head {display:flex;align-items:center;gap:9px;padding:0 13px 17px}\n.side-head h2 {font-size:14px;font-weight:600}\n#session-count {font-family:\"Segoe UI\",sans-serif;font-size:13px;color:var(--muted)}\n#sessions {display:flex;flex-direction:column;gap:6px}\n.lesson-button {display:grid;justify-content:stretch;position:relative;text-align:left;padding:14px;border-radius:8px;gap:4px;border:1px solid transparent}\n.lesson-button[aria-current=true] {background:var(--pale);color:var(--teal)}\n.lesson-button:not([aria-current=true]):hover {background:var(--base)}\n.lesson-button b,.topic,.when {white-space:nowrap;text-overflow:ellipsis;overflow:hidden;min-width:0}\n.topic,.when {font-size:12.5px;color:var(--muted)}\n.when {margin-top:6px;font-variant-numeric:tabular-nums}\n.library main {padding:36px var(--pad);min-width:0;width:100%;max-width:1860px;margin:0 auto}\n.lesson-title,.filter,.pagebar,.viewer-bar,.viewer-buttons,.confirm-row,#banner {display:flex;align-items:center;justify-content:space-between;gap:12px}\n.course {min-width:0;overflow-wrap:anywhere}\n.lesson-title h1 {font-size:clamp(23px,2.05vw,33px);line-height:1.4;font-weight:650}\n#section {font-size:15px;color:var(--muted);margin-top:6px;line-height:1.55}\n#export {min-width:164px;flex:none;white-space:nowrap}\n#export svg {width:19px;height:19px}\n.paper-actions {display:flex;align-items:stretch;flex-shrink:0;gap:10px}\n#send-pad {font-size:14px;color:var(--teal);border-color:var(--line);background:var(--paper);white-space:nowrap}\n#send-pad:hover:not(:disabled) {background:var(--pale);border-color:var(--teal)}\n#reopen-pad,#locate {flex-shrink:0;white-space:nowrap}\n#notice {flex:1;min-width:0}\n#meta {margin-top:17px;color:var(--muted);font-size:13px;line-height:1.8;font-variant-numeric:tabular-nums;display:flex;gap:3px 12px;flex-wrap:wrap}\n#meta span {white-space:nowrap}\n#meta span+span::before {content:\"/\";margin-right:12px;color:var(--muted)}\n#banner,#error {font-size:14px;background:var(--paper);border-left:3px solid var(--teal);color:var(--ink);padding:11px 16px;min-height:48px;margin:20px 0 8px;overflow-wrap:anywhere}\n#banner.success {background:var(--pale);color:var(--teal)}\n#banner.problem,#error {color:var(--danger);border-color:var(--danger);background:var(--alert)}\n#locate {white-space:nowrap}\n.filter {border-bottom:1px solid var(--line);margin:28px 0 22px;min-height:43px}\n.tabs {display:flex;align-items:center;gap:26px}\n.tabs button {font-size:14px;color:var(--muted);min-height:43px;margin-bottom:-1px;border-bottom:3px solid transparent;white-space:nowrap}\n.tabs button[aria-pressed=true] {border-color:var(--teal);color:var(--teal);font-weight:600}\n.tabs span {font-family:\"Segoe UI\",system-ui,sans-serif;font-size:13px;font-variant-numeric:tabular-nums}\n#remove {margin-left:auto}\n#grid {display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:20px 22px;align-items:start}\n.sheet {min-width:0}\n.shot {width:100%;aspect-ratio:16/9;display:block;background:var(--paper);border:1px solid var(--line);border-radius:8px;cursor:zoom-in;overflow:hidden}\n.shot:hover {border-color:var(--teal);box-shadow:0 0 0 2px var(--pale)}\n.shot img {width:100%;height:100%;display:block;object-fit:contain}\n.pagebar {font-size:13px;padding:3px 2px;color:var(--muted);gap:10px;min-height:38px}\n.order {color:var(--ink);font-weight:600;font-size:14px}\n.change {margin-left:auto;padding:0 3px}\n.note {color:var(--muted);font-size:13px;line-height:1.7;padding:16px 0}\n#gaps {font-size:13px;line-height:1.65;padding:10px 14px;background:var(--alert);border-radius:8px;color:var(--hint);margin:0 0 14px}\n#gaps summary {cursor:pointer;font-weight:600}\n#gap-times {margin:6px 0 0;color:var(--ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}\n.intro {min-height:52vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:13px;text-align:center}\n.intro h1 {font-size:25px}\n.intro p,.intro.small {color:var(--muted);line-height:1.8}\n.intro.small {min-height:26vh}\ndialog {padding:0;border:none;border-radius:15px;background:var(--paper);color:var(--ink);box-shadow:0 15px 64px #1127423d}\ndialog::backdrop {background:#0c223bb3}\n#viewer {max-width:94vw;width:min(90vw,145vh);max-height:96vh}\n.viewer-bar,.viewer-buttons {padding:10px 18px;min-height:54px}\n#change {margin-left:auto}\n.icon {width:34px;height:34px;border-radius:50%}\n.full {display:flex;align-items:center;justify-content:center;background:var(--base)}\n.full img {display:block;max-height:calc(93vh - 114px);object-fit:contain;width:100%;height:auto}\n#confirm {max-width:min(420px,94vw);padding:24px}\n#confirm h2 {font-size:19px}\n#impact {color:var(--muted);line-height:1.8;margin:12px 0 18px;overflow-wrap:anywhere}\n.confirm-row {justify-content:flex-end}\n@media(min-width:1650px){#grid{grid-template-columns:repeat(auto-fill,minmax(345px,1fr))}}\n@media(max-width:1040px){#grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,244px),1fr));gap:16px}}\n@media(min-width:851px) and (max-width:1010px), (max-width:720px){\n  .lesson-title {align-items:stretch;flex-direction:column}\n  .paper-actions {flex-wrap:wrap}\n  .paper-actions button {flex:1 1 auto}\n  #banner {flex-wrap:wrap}\n  #notice {flex:1 0 100%}\n}\n@media(max-width:850px){\n  .layout{display:block}\n  #sidebar{position:relative;border-bottom:1px solid var(--line);border-right:0;height:auto;min-height:0;padding:12px var(--pad)}\n  .side-head{display:none}\n  #sessions{flex-direction:row;overflow-x:auto}\n  .lesson-button{max-width:248px;min-width:178px;padding:10px 12px;gap:1px}\n  .lesson-button .when{margin-top:2px}\n  .library main{padding-top:24px}\n}\n@media(max-width:590px){\n  .library{--pad:16px}\n  .top{height:58px;gap:14px}\n  #local{display:none}\n  .lesson-title{align-items:stretch;flex-direction:column}\n  #grid{grid-template-columns:1fr}\n  .tabs{gap:14px}\n  #meta{font-size:12px;margin-top:12px;gap:2px 8px}\n  #meta span+span::before{margin-right:8px}\n  .filter{flex-wrap:wrap;margin-top:16px;gap:8px}\n  .viewer-buttons,.viewer-bar{padding:7px 9px;gap:4px;font-size:12px}\n  #banner{flex-wrap:wrap}\n}\n@media(max-width:420px){\n  .paper-actions {gap:8px}\n  .paper-actions button {padding-inline:9px;font-size:13px}\n  #export {min-width:0;flex:1 1 auto}\n}\n@media(prefers-color-scheme:dark){\n  :host{--paper:#172839;--base:#0e1d2c;--ink:#e7f1f5;--muted:#aebfcd;--teal:#76e0c8;--line:#33485b;--pale:#163e42;--action:#8fe9d3;--onaction:#083932;--hover:#abf8e5;--alert:#422a22;--danger:#ffb39a;--hint:#f9d68a;--focus:#81c6fb}\n  .screen:after{border-color:#61707c90}\n}\n@media(prefers-reduced-motion:reduce){button,select{transition:none}}\n\n/* 只覆盖触控尺寸，沿用课页历史课件与原图预览。 */\nbutton,a,summary,input{touch-action:manipulation}\n.popup{max-width:100vw;margin-inline:auto}\n.popup .bar{min-height:54px}\n.readout,.settings-row,.filter,#banner{flex-wrap:wrap}\n.popup button,.pad-option,.live-actions button,.library .link,.library .primary,.library .soft,.library .delete,.library .tabs button,.icon,.library summary{min-height:44px}\n.library .link,.icon,.library .tabs button{min-width:44px}\n.popup .settings-row{font-size:13px}\n.popup .settings-row button{font-size:13px}\n.pad-option{padding-block:4px;margin:0 0 6px}\n.pad-option input{height:20px;width:20px}\n#share{white-space:nowrap}\n#notice{line-height:1.65;flex:1 1 220px}\n#download-link{align-items:center;display:inline-flex;justify-content:center;color:var(--teal);padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}\n.pagebar{gap:5px;padding:2px}\n.timestamp{font-size:12px}\n#grid .change{font-weight:600}\n#gaps summary{line-height:24px;padding:10px 0}\n#gaps{padding:0 14px}\n#gap-times{padding-bottom:12px}\n.viewer-bar,.viewer-buttons{padding-block:5px}\n#viewer{max-height:96dvh}\n.full img{max-height:calc(94dvh - 114px)}\n#local{white-space:nowrap}\n@media(max-height:565px){.popup .screen{max-height:24vh}.popup h1{margin-top:6px}.popup .hint,.popup .controls{margin-block:3px}}\n@media(max-width:375px){.popup{padding-inline:12px}.readout{font-size:12px}#info{font-size:11px}.paper-actions{gap:6px}.library .tabs{gap:10px}.top{gap:12px}.brand{font-size:17px}}\n@media(max-width:360px){.viewer-buttons{display:grid;grid-template-columns:1fr 1fr;gap:1px}#view-time{grid-column:1/-1;grid-row:1;text-align:center}.full img{max-height:calc(94dvh - 135px)}}\n@media(max-width:590px){.lesson-title h1{font-size:20px}.library main{padding-top:16px}.paper-actions button{min-height:46px}.library .layout{min-height:calc(100vh - 58px)}}\n\ndialog.library{\n  position:fixed;box-sizing:border-box;inset:0;max-width:none;max-height:none;\n  margin:0;padding:0;width:100vw;height:100dvh;min-height:0;\n  overflow:auto;overscroll-behavior:contain;border:0;border-radius:0;\n  color:var(--ink);background:var(--base);font-size:14px;line-height:1.5;\n  font-family:system-ui,\"Microsoft YaHei UI\",sans-serif;letter-spacing:normal;text-align:left;\n  direction:ltr;word-break:normal;-webkit-text-size-adjust:100%;font-weight:400;\n}\n.library:not([open]){display:none!important}\n.library .top{height:auto;min-height:65px;position:sticky;top:0;z-index:3}\n.library .brand,.library .section-name{font-size:16px}\n.library .brand img{border-radius:9px}\n.library #local{margin-left:auto}\n#exit-book{min-height:44px;flex-shrink:0}\n#download-link{color:var(--teal);background:var(--paper);white-space:nowrap;cursor:pointer}\n.top svg,.shot img,.brand img{pointer-events:none}\n@media(max-width:850px){.library .top{gap:14px}.top #local{display:none}#exit-book{margin-left:auto}}\n@media(max-width:530px){.library .section-name{display:none}.library .top{min-height:56px}.library .top .brand{font-size:16px}.library .brand img{width:27px;height:27px}}\n@media(max-width:375px){.library .top{gap:5px}.library .top .brand{gap:5px}.library .top #exit-book{padding-inline:9px}}\n");root.adoptedStyleSheets=[sheet];
    book=document.createElement('dialog');book.className='library';book.setAttribute('aria-label','课页 历史课件');
    root.append(book);
    const tags=[["header",{"class":"top"},[["div",{"class":"brand"},[["img",{"src":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAACXBIWXMAACE4AAAhOAFFljFgAAAHu0lEQVR4nO2dXWwUVRTHj5qA4dNEw0fQF195ML75gAQRgsbwgmIMMaIS2ntW995tayltAioPlhAi8tEKJDR8V3hAQ9EEhFSgrQUpnyV8WUIw4cMKAlXZbbs9ZqYKKdDpzu7M3jsz55+chIcuc+f8f3vvufdMOwAsFovFYvmokpKhEI+9BlJUgBQbQIpmkNgGCm+CxBQopEiGtO/dykGbnROF60FhOSgxzc5ZoJUoGAsKi0FiAyjs1J7s4EUnKHEQZKwIYrExEBjF8RVQ+D0o7DYgiWGJbpBiF6jCSWCsEjgFlGg0IFnhDokNkBCTwbCpfqP2xEQv6qAYn9NrvhTvgBK3DUhGNEPiLVA4M//Gz579JEhcrT0BHNSbA1EF8fjg/Jgfiw0DhXs4+WgWgBLroaxgpL/ml4hRIMUx7TfLQf3k4KjtkS+Kx0eAFC2cfDQbQClOglJP+bHm12u/OQ7KcDnY521NoHANJx+DBaDEVd6YHy98W/vNcFB2EIhZuZlfVDiO9/kY7HMC66Auayncpv0mOCjHHGzJ4WyfDYBQ5CCbJlJvG9eAwXNArjmQ2JRNS5eTr8KUg9jEzAHo7ecbMOjoxNBSRcPnFfl5jboMp/45o0GKLt0JCXs8nojRS8uW0OK9u+nMtav0v6x/z/1mMz2WiHl7TctTy9sMpv9PdCcnrDGoOE7Tvl5JqxsP0JXbt8hJNc1NPkCAKoMZgIs/8DDpI8qKqLh2BR1vqaa7p8rJjWZtrPEYALHf2XzrSdQoP6WrvImxC+bTZzvW0tkTaynZWk7JI+/fCzdquPirxwBgyvlpY+txZAMSGMR4ftEC+qJuHV08XUOp1oo+pmcLQEcy6f1YZeFUh+lfVOhOZJBifOUiWrVnK105t8nR9GwBsOTDuMucANigO6kmxxNFH9GE5Utp04EddPNibcammwWAqHECoNmERJsUQ0oVTV9bTRsPN9Otu//Yprg13SgAHE8FlbikO+EmxDMVpfTe5vVU13qSkl1dD5kScADaHGYAvOFnYl+sWkzzDu+i6t8O0bprLVrCqYhTO7bblXe6p8fRlIAD0O4EgG9bwLe+q9FmeiYAuFGgAVAi6bAE+PfN1208A4D3Pck3ANa0r9t4BgD1AVB9uVm78QwA6gNAt+kMAPb1hAGIchGIDMCjkuJGDAAvAcQzANcAxEsAF4HENQDvAoiLQN4GEu8C+ByAeBvIB0HE5wB8Ekh8EMRHwcQngdwLID4K5mYQcS/AZTdwxaUmeveHzfYTRG7C+oz1We4GYnCbQZaBTy8szfo61mcHgqC/z7oRN4N8AsD6FucKm/V/6AKg6/JWSnecp87zS7gIjBoAnReWEfWk7/1MfyC4lS+zMi8B3gKQOvM5UTr5yJ99EAQGIMMi8PXa1a5CVxGYOjWPerruDPiZ9J2z1HmukgEI0zOBqeMfU8/d+3/dww9FagkIFABH51K64wL5LQbASAA+oPTNXygfYgAMBKD7+m7KlxgAAwHIpxgABoC4COQZgHgXwEsARWIbGIRuYD4VqRogKN3AfCpSAASlGZRPMQAMAEVmBuAlIOIzQFC6gflU5ADwOxgAZAB4BuhPPAMYJ14CeAkgrgG4BiAuArkIJN4F8C6AeBvI20AK9TmAm25gpoc/fA6A4T0KzqQDyABguLuBA3UAGQBkAPgoGM2fAXgJeFiRAsBtN5CLQAwfANwNjPgMwAD0FQMQ4WbQ36kUAxBlABq8fns4LwHBAuCNNVUMQFRngBX76/0xn4tAswE4e/0azand5J/5DIBZAHSn0/ZaX7bzWxpfuchf4xkAM5aA9r86aPuxFvsN5SPLivNjOgOgtwY4ffUKLd67myYsX0qPJ2L5N10nAGF7dWyme/i61pNUsG0LjVtYrtfwjAHw6fXxYXt5dH9q+6Od1jQepOlrq2lwSVy/0a5fHy/xhh8XfWFlZSgB6NZRwOUaEtsdlgBxya8Lz9ixLhQAtOsu4HIHoM2pBvjZz4tbM0HpoV1aa4JsADhtUgGXc4hGhyVAbNA/QD0RmAIudwBqnACo0D9APXH+9+v0Zf0+erXqKxpUbGoB50mUOdUA0wwYIIfyMQcJnNI/AAUFQ/zaCnKg/hxY3loeO0qJg9oHykH+5ED85Gy+DQAWswEYUgiFHBgAOWc0SNGlf7Ac4GUOLE8tbzOSFLvYAAwXhFLszMx8exkonKR9wBzkaQ4S4uXMAbAh4GIQIlX8PaiEmKx/4ByQew56QMUmugfAngWwlk3AoIO4MTvz7VmgYCxIvGXATXCoLHIgxZ8Qi43JHoDeWWAmG4DBBFCKN8ETSazWfjMc5M58XA6eKR4fDBL3sQkYDBAl/gifzhwEnqr0w+EgRYv2m+Mg5xyIE1BWMBJ8UYkYBQqPsgloKohHbI98VSw2DJTYbcDNcqg+0/4+iMdHQF7UWxOsYhPQEAjFCu/X/Ey3iHxOQFr3+QpngFZZBw3WaZN95Kj7mxCpqIN4/FkwRlYHUeIBAxIT7pBif/Zn+/mQNTiLTn6ohDw0vcvu57tu6eqUtR2RqHqJFUnt35zAhUjabVzrMS7ft3Z+y37auHAqSDHf/sUEiU32ryhZv4sY5aeQJab+y4GVi6be3Ij5dq4GfHqXxWKxWCzIRf8CVqGtVKmNo/8AAAAASUVORK5CYII=","alt":"","width":"32","height":"32"},[]],"课页"]],["span",{"class":"section-name"},["历史课件"]],["span",{"id":"local"},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M4 5h16v11H4zM2 20h20m-9-7h4"},[]]]],"课件历史保存在本机"]],["button",{"class":"soft","id":"exit-book"},["返回课程"]]]],["div",{"class":"layout"},[["aside",{"id":"sidebar"},[["div",{"class":"side-head"},[["h2",{},["我的课程"]],["span",{"id":"session-count"},[]]]],["nav",{"id":"sessions","aria-label":"本地课次"},[]]]],["main",{},[["p",{"class":"note","id":"organize","role":"status","hidden":""},[]],["div",{"id":"intro","class":"intro","hidden":""},[["img",{"src":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAACXBIWXMAACE4AAAhOAFFljFgAAAHu0lEQVR4nO2dXWwUVRTHj5qA4dNEw0fQF195ML75gAQRgsbwgmIMMaIS2ntW995tayltAioPlhAi8tEKJDR8V3hAQ9EEhFSgrQUpnyV8WUIw4cMKAlXZbbs9ZqYKKdDpzu7M3jsz55+chIcuc+f8f3vvufdMOwAsFovFYvmokpKhEI+9BlJUgBQbQIpmkNgGCm+CxBQopEiGtO/dykGbnROF60FhOSgxzc5ZoJUoGAsKi0FiAyjs1J7s4EUnKHEQZKwIYrExEBjF8RVQ+D0o7DYgiWGJbpBiF6jCSWCsEjgFlGg0IFnhDokNkBCTwbCpfqP2xEQv6qAYn9NrvhTvgBK3DUhGNEPiLVA4M//Gz579JEhcrT0BHNSbA1EF8fjg/Jgfiw0DhXs4+WgWgBLroaxgpL/ml4hRIMUx7TfLQf3k4KjtkS+Kx0eAFC2cfDQbQClOglJP+bHm12u/OQ7KcDnY521NoHANJx+DBaDEVd6YHy98W/vNcFB2EIhZuZlfVDiO9/kY7HMC66Auayncpv0mOCjHHGzJ4WyfDYBQ5CCbJlJvG9eAwXNArjmQ2JRNS5eTr8KUg9jEzAHo7ecbMOjoxNBSRcPnFfl5jboMp/45o0GKLt0JCXs8nojRS8uW0OK9u+nMtav0v6x/z/1mMz2WiHl7TctTy9sMpv9PdCcnrDGoOE7Tvl5JqxsP0JXbt8hJNc1NPkCAKoMZgIs/8DDpI8qKqLh2BR1vqaa7p8rJjWZtrPEYALHf2XzrSdQoP6WrvImxC+bTZzvW0tkTaynZWk7JI+/fCzdquPirxwBgyvlpY+txZAMSGMR4ftEC+qJuHV08XUOp1oo+pmcLQEcy6f1YZeFUh+lfVOhOZJBifOUiWrVnK105t8nR9GwBsOTDuMucANigO6kmxxNFH9GE5Utp04EddPNibcammwWAqHECoNmERJsUQ0oVTV9bTRsPN9Otu//Yprg13SgAHE8FlbikO+EmxDMVpfTe5vVU13qSkl1dD5kScADaHGYAvOFnYl+sWkzzDu+i6t8O0bprLVrCqYhTO7bblXe6p8fRlIAD0O4EgG9bwLe+q9FmeiYAuFGgAVAi6bAE+PfN1208A4D3Pck3ANa0r9t4BgD1AVB9uVm78QwA6gNAt+kMAPb1hAGIchGIDMCjkuJGDAAvAcQzANcAxEsAF4HENQDvAoiLQN4GEu8C+ByAeBvIB0HE5wB8Ekh8EMRHwcQngdwLID4K5mYQcS/AZTdwxaUmeveHzfYTRG7C+oz1We4GYnCbQZaBTy8szfo61mcHgqC/z7oRN4N8AsD6FucKm/V/6AKg6/JWSnecp87zS7gIjBoAnReWEfWk7/1MfyC4lS+zMi8B3gKQOvM5UTr5yJ99EAQGIMMi8PXa1a5CVxGYOjWPerruDPiZ9J2z1HmukgEI0zOBqeMfU8/d+3/dww9FagkIFABH51K64wL5LQbASAA+oPTNXygfYgAMBKD7+m7KlxgAAwHIpxgABoC4COQZgHgXwEsARWIbGIRuYD4VqRogKN3AfCpSAASlGZRPMQAMAEVmBuAlIOIzQFC6gflU5ADwOxgAZAB4BuhPPAMYJ14CeAkgrgG4BiAuArkIJN4F8C6AeBvI20AK9TmAm25gpoc/fA6A4T0KzqQDyABguLuBA3UAGQBkAPgoGM2fAXgJeFiRAsBtN5CLQAwfANwNjPgMwAD0FQMQ4WbQ36kUAxBlABq8fns4LwHBAuCNNVUMQFRngBX76/0xn4tAswE4e/0azand5J/5DIBZAHSn0/ZaX7bzWxpfuchf4xkAM5aA9r86aPuxFvsN5SPLivNjOgOgtwY4ffUKLd67myYsX0qPJ2L5N10nAGF7dWyme/i61pNUsG0LjVtYrtfwjAHw6fXxYXt5dH9q+6Od1jQepOlrq2lwSVy/0a5fHy/xhh8XfWFlZSgB6NZRwOUaEtsdlgBxya8Lz9ixLhQAtOsu4HIHoM2pBvjZz4tbM0HpoV1aa4JsADhtUgGXc4hGhyVAbNA/QD0RmAIudwBqnACo0D9APXH+9+v0Zf0+erXqKxpUbGoB50mUOdUA0wwYIIfyMQcJnNI/AAUFQ/zaCnKg/hxY3loeO0qJg9oHykH+5ED85Gy+DQAWswEYUgiFHBgAOWc0SNGlf7Ac4GUOLE8tbzOSFLvYAAwXhFLszMx8exkonKR9wBzkaQ4S4uXMAbAh4GIQIlX8PaiEmKx/4ByQew56QMUmugfAngWwlk3AoIO4MTvz7VmgYCxIvGXATXCoLHIgxZ8Qi43JHoDeWWAmG4DBBFCKN8ETSazWfjMc5M58XA6eKR4fDBL3sQkYDBAl/gifzhwEnqr0w+EgRYv2m+Mg5xyIE1BWMBJ8UYkYBQqPsgloKohHbI98VSw2DJTYbcDNcqg+0/4+iMdHQF7UWxOsYhPQEAjFCu/X/Ey3iHxOQFr3+QpngFZZBw3WaZN95Kj7mxCpqIN4/FkwRlYHUeIBAxIT7pBif/Zn+/mQNTiLTn6ohDw0vcvu57tu6eqUtR2RqHqJFUnt35zAhUjabVzrMS7ft3Z+y37auHAqSDHf/sUEiU32ryhZv4sY5aeQJab+y4GVi6be3Ij5dq4GfHqXxWKxWCzIRf8CVqGtVKmNo/8AAAAASUVORK5CYII=","alt":"","width":"60","height":"60"},[]],["h1",{},["开始第一节课"]],["p",{},["在 B 站网页播放网课，轻点视频边缘的小书本，选择「开始记录」。",["br",{},[]],"听完点「结束导出」，课页会自动整理成 PDF。"]]]],["section",{"id":"lesson","hidden":""},[["div",{"class":"lesson-title"},[["div",{"class":"course"},[["h1",{"id":"name"},[]],["p",{"id":"section"},[]]]],["div",{"class":"paper-actions"},[["button",{"class":"soft","id":"share","hidden":"","disabled":""},[["svg",{"viewBox":"0 0 24 24","aria-hidden":"true"},[["path",{"d":"M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2"},[]]]],["span",{},["分享 PDF"]]]],["button",{"class":"primary","id":"export","disabled":""},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"},[]]]],["span",{},["导出 PDF"]]]]]]]],["div",{"id":"banner","role":"status","hidden":""},[["span",{"id":"notice"},[]],["a",{"class":"link","id":"download-link","hidden":""},["保存到本机"]]]],["div",{"id":"meta"},[]],["details",{"id":"gaps","hidden":""},[["summary",{"id":"gap-count"},[]],["p",{"id":"gap-times"},[]]]],["div",{"class":"filter"},[["div",{"class":"tabs","role":"group","aria-label":"显示页面"},[["button",{"id":"retained","aria-pressed":"true"},["将导出 ",["span",{},[]]]],["button",{"id":"omitted","aria-pressed":"false"},["已移出 ",["span",{},[]]]]]],["button",{"id":"restore-all","class":"link","hidden":""},["全部恢复"]],["button",{"id":"remove","class":"link danger"},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M4 7h16M6 7l1 14h10l1-14m-9 0V3h6v4m-5 4v6m4-6v6"},[]]]],"删除此记录"]]]],["div",{"id":"grid","aria-label":"课件缩略图"},[]],["div",{"id":"empty-grid","class":"intro small","hidden":""},[]],["p",{"class":"note","id":"note"},["按分集和原片时间排列。每页一张完整画面，时间只在这里显示。"]]]],["p",{"id":"error","role":"alert","hidden":""},[]]]]]],["dialog",{"id":"viewer","aria-label":"放大查看"},[["div",{"class":"viewer-bar"},[["span",{"id":"position"},[]],["button",{"class":"link","id":"change"},["移出本页"]],["button",{"id":"close","class":"icon","aria-label":"关闭预览"},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M6 6l12 12M6 18 18 6"},[]]]]]]]],["div",{"class":"full"},[["img",{"alt":"当前课件原图","id":"original"},[]]]],["div",{"class":"viewer-buttons"},[["button",{"class":"link","id":"back"},["← 上一页"]],["span",{"id":"view-time"},[]],["button",{"class":"link","id":"next"},["下一页 →"]]]]]],["dialog",{"id":"confirm","aria-labelledby":"confirm-title"},[["h2",{"id":"confirm-title"},["删除这条本地记录？"]],["p",{"id":"impact"},[]],["div",{"class":"confirm-row"},[["button",{"id":"cancel","class":"soft","autofocus":""},["取消"]],["button",{"id":"accept","class":"delete"},["确认删除"]]]]]]];
    function createElement(item,svg=false){
      if(typeof item==='string')return document.createTextNode(item);
      const [name,attrs,nodes]=item;
      svg=svg||name==='svg';
      const el=svg?document.createElementNS('http://www.w3.org/2000/svg',name):document.createElement(name);
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      for(const child of nodes)el.append(createElement(child,svg));
      return el;
    }
    for(const node of tags)book.append(createElement(node));
    init=(()=>{
  const {$,time,part,caption,size}=UI;
  let current=null,records=[],pages=[],visible=[],excluded=false,busy=false,job=0,viewIndex=0,viewURL,viewRound=0,loading=false;
  const files=new PadDownloads($('download-link'));
  const channel=null;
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
      action.disabled=busy||current.active||!!current.snapshot;action.onclick=()=>change([p]);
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
    const p=pages[0],res=p?(pages.every(x=>x.w===p.w&&x.h===p.h)?p.w+' × '+p.h:'多种原始尺寸'):'';
    $('meta').replaceChildren(...[date(current.created),res,(current.bytes?size(current.bytes)+' 本地占用':''),folded?'精简 '+folded+' 张 · 可恢复':'原比例单页'].filter(Boolean).map(t=>element('span','',t)));
    $('exit-book').disabled=busy;$('export').disabled=!kept.length||busy||current.active;
    $('export').querySelector('span').textContent=busy?'处理中…':'导出 PDF'+(kept.length?'（'+kept.length+' 页）':'');
    show('share',files.shareable);
    $('share').disabled=$('export').disabled;
    $('remove').disabled=busy||current.active||!!current.snapshot;$('change').disabled=busy||current.active||!!current.snapshot;
    $('restore-all').disabled=busy||current.active||!!current.snapshot;show('restore-all',excluded&&removed>0);
    $('empty-grid').textContent=excluded?'这里没有移出的页面。':removed?'所有页面已移出。可以到「已移出」里恢复。':'正在等待第一张课件…';
    show('empty-grid',!visible.length);show('note',!!visible.length);
    thumbnails();
  }
  async function resolveActive(item){return item;}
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
          const choices=await PadOrganize.choose(loaded,id=>Local.image(id),s.stats.ignore,(n,total)=>{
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
      else if(state==='pending')setStatus('PDF 已生成，'+details+(files.shareable?'可分享给笔记应用。':'可从下载列表打开。')+'若下载未开始，点「保存到本机」。','success');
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
    try{await Local.remove(current.id);channel?.postMessage(current.id);files.clear();await init();}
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
  setInterval(async()=>{
    if(!book.open||!current?.active||busy||loading||document.hidden||$('viewer').open)return;
    const sid=current.id;
    try{
      const s=await resolveActive(await Local.get(sid));
      if(current?.id!==sid||loading||busy)return;
      if(!s||!s.count&&!s.active){await init();return;}
      if(s.updated!==current.updated||!s.active)await select(sid);
    }catch(e){failure(e);}
  },2300);
  closeBook=()=>{release();clearViewer();if(!busy)files.clear();};
  book.addEventListener('cancel',e=>{if(busy||loading)e.preventDefault();});
  return (id,run)=>init(id,run).catch(failure);
})();
    const exit=root.getElementById('exit-book');
    exit.onclick=()=>book.close();
    book.addEventListener('close',()=>closeBook?.());
    for(const type of ['click','dblclick','pointerdown','pointerup','keydown','keyup','touchend']){
      book.addEventListener(type,e=>e.stopPropagation());
    }
  }
  async function open({id,auto}){
    if(!book)create();
    if(!book.isConnected)document.documentElement.append(root.host);
    if(!book.open)book.showModal();
    book.scrollTop=0;
    await init(id,!!auto);
  }
  return {open,byId:id=>root.getElementById(id)};
})();
async function padAction(cmd,fields={}){
  if(cmd==='begin')return Local.begin(fields.course);
  if(cmd==='keep')return Local.keep(fields);
  if(cmd==='finish')return Local.end(fields);
  if(cmd==='openReview')return PadLibrary.open(fields);
  throw Error('未知操作。');
}

'use strict';
// 只在当前扩展隔离环境调用记录器。页面不能通过合成事件、消息桥或自定义 URL 控制课件。
const PadDock=(()=>{
  const css="*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}\n[hidden]{display:none!important}\n.dock{\n  --fg:#f4fffc;--light:#adf1d9;--faint:#bdd4d5;--panel:#102f36;\n  position:relative;display:flex;align-items:center;gap:3px;padding:5px;\n  background:var(--panel);color:var(--fg);border-radius:22px;\n  box-shadow:0 2px 5px #00161724,0 9px 24px #00181d36,inset 0 0 0 1px #d2fff929;\n  pointer-events:auto;user-select:none;-webkit-user-select:none;\n  font:500 15px/1.32 \"Microsoft YaHei UI\",\"PingFang SC\",system-ui,sans-serif;\n  -webkit-text-size-adjust:100%;font-variant-numeric:tabular-nums;direction:ltr;\n  white-space:nowrap;color-scheme:dark;letter-spacing:0;\n}\n.dock.right{flex-direction:row-reverse}\nbutton{\n  appearance:none;display:flex;position:relative;align-items:center;justify-content:center;\n  gap:6px;font:inherit;line-height:1.2;background:transparent;border:0;color:inherit;\n  margin:0;border-radius:15px;height:46px;min-width:46px;cursor:pointer;touch-action:manipulation;\n  padding:0 13px;white-space:nowrap;\n}\nbutton:focus-visible{outline:3px solid #ffd472;outline-offset:-3px}\nbutton:disabled{opacity:.58;cursor:wait}\nsvg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linejoin:round;stroke-linecap:round;flex:none}\n.grip{padding:0;touch-action:none;cursor:grab;border-radius:17px}\n.grip svg{width:28px;height:28px;stroke:none}\n.grip:active{cursor:grabbing}\n.light{width:11px;height:11px;background:#ff786b;box-shadow:0 0 0 2px var(--panel);border-radius:50%;position:absolute;right:3px;top:3px}\n.hold .light,.warn .light{background:#ffd06b}\n.done .light{background:var(--light)}\n.dock:not(.open){padding:2px;border-radius:19px}\n.dock:not(.open) .body{display:none}\n.body{display:flex;gap:5px;align-items:center}\n.reading{display:flex;flex-direction:column;gap:1px;min-width:87px;padding:0 12px 0 9px;position:relative}\n.reading::after{content:\"\";position:absolute;top:3px;bottom:3px;right:0;border-right:1px solid #d2fff930}\n.reading strong{font-size:14px;font-weight:650;color:var(--fg);display:flex;align-items:center;gap:6px}\n.reading small{color:var(--faint);font-size:12px;font-weight:450;line-height:17px}\n.primary{background:var(--light);color:#062f2d;font-weight:650;padding:0 16px}\n.open .grip{background:#20444b}\n.open .grip .light{display:none}\n.recording .reading strong::before{content:\"\";width:7px;height:7px;border-radius:50%;background:#ff786b}\n.recording.hold .reading strong::before,.recording.warn .reading strong::before{background:#ffd06b}\n.dock.narrow .body{gap:2px}\n.narrow .reading{min-width:0;padding-inline:5px 9px}\n.narrow .reading strong{font-size:13px}\n.narrow button:not(.grip){padding-inline:10px;font-size:14px}\n.narrow button:not(.grip) svg{display:none}\n.dock.stack .body{display:grid;grid-template-columns:auto auto;gap:3px}\n.stack .reading{grid-column:1/-1;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;min-height:30px}\n.stack .reading::after{display:none}\n.stack .reading[hidden]~button{grid-row:1}\n.dock.stack{align-items:flex-start}\n.tip{position:absolute;top:calc(100% + 8px);left:0;white-space:normal;min-width:165px;\n  background:#102f36;color:#fff6d7;box-shadow:0 3px 12px #00161736;border-radius:13px;\n  line-height:1.55;font-size:13px;padding:9px 13px;pointer-events:none}\n.right .tip{right:0;left:auto}\n.above .tip{bottom:calc(100% + 8px);top:auto}\n@media(hover:hover){button:enabled:hover{background:#27515a}.primary:enabled:hover{background:#c0ffe6}}\nbutton:enabled:active{filter:brightness(.86)}\n@media(prefers-reduced-motion:no-preference){.open .body{animation:enter .14s ease-out}@keyframes enter{from{opacity:.25;transform:translateY(2px)}}}\n";
  const glyphs={
    book:[['M2 5.5Q2 4 3.5 4H11V21H3.5Q2 21 2 19.5Z','#9de8cd'],['M12.5 4.5 20.5 2.5Q22 2 22 3.7V17Q22 18.5 21 18.8L12.5 21Z','#f6ffff'],['M15 3.8 18.5 3V10L16.7 9 15 10.7Z','#f9ca5d'],['M4.5 9H9V10.3H4.5ZM4.5 12H9V13.3H4.5ZM4.5 15H8V16.3H4.5Z','#006d66']],
    start:'M12 3a9 9 0 1 0 .001 0M12 9a3 3 0 1 0 .001 0',
    pause:'M8 5v14M16 5v14',resume:'M6.5 4 19 12 6.5 20Z',
    finish:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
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
    dock.setAttribute('role','group');dock.setAttribute('aria-label','课页');
    grip.title='点按展开或收起，拖动换边';
    grip.append(icon('book'),light);
    tip.setAttribute('role','status');tip.hidden=true;
    readout.append(title,count);body.append(readout,secondary,primary);dock.append(grip,body,tip);root.append(dock);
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
      const key=JSON.stringify([s.id,s.active,s.closing,s.hold,s.ready,s.playing,s.ended,s.count,s.warn,finished,expanded,busy]);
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
      const cmd=state.active?(main?'stop':'toggle'):state.finished&&openedId!==state.id?(main?'export':'start'):(main?'start':'history');
      const id=state.id;
      clearTimeout(foldTimer);message('');busy=true;refresh();
      try{
        if(cmd==='history'){await msg('openReview',{});setOpen(false);return;}
        if(cmd==='export'){await msg('openReview',{id,auto:true});openedId=id;setOpen(false);return;}
        const s=await control({cmd,id});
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
    bind(secondary,false);bind(primary,true);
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
        Local.remember({side,level}).catch(()=>{});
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
    Local.position().then(preferences).catch(()=>{}).finally(resume);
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

'use strict';
// 为每个候选分配独立原图，单节自动收尾。
(()=>{
  const msg=padAction;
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
  PadDock.mount({control,status,msg});
  addEventListener('pagehide',()=>active?.complete('page-exit'));
})();

})(Math,Number,Array,Object,String,Date,Promise,Map,Set,Uint8Array,Uint16Array,Int8Array,Int32Array,performance);
