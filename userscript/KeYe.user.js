// ==UserScript==
// @name         课页 Pad
// @namespace    https://github.com/Mknecar/KeYe
// @version      3.10.0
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
// @grant        GM.xmlHttpRequest
// @connect      api.github.com
// @connect      raw.githubusercontent.com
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

'use strict';
// 两端共用更新规则。只读取固定仓库的正式 Release，下载的字节只交给文件保存接口。
const KeYeUpdates=(()=>{
  const repo='https://github.com/Mknecar/KeYe';
  const base='https://api.github.com/repos/Mknecar/KeYe/releases/';
  const raw='https://raw.githubusercontent.com/Mknecar/KeYe/';
  const limit=1024*1024;
  function valid(version){
    return typeof version==='string'&&/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(version)
      &&version.split('.').every(n=>Number(n)<=65535);
  }
  function newer(a,b){
    if(!valid(a)||!valid(b))return false;
    const x=a.split('.').map(Number),y=b.split('.').map(Number);
    for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];
    return false;
  }
  function install(version){
    if(!valid(version))throw Error('version');
    return raw+'v'+version+'/userscript/KeYe.user.js';
  }
  function release(info,tablet){
    const tag=info?.tag_name,v=typeof tag==='string'&&tag.startsWith('v')?tag.slice(1):'';
    if(!valid(v)||info.draft!==false||info.prerelease!==false||
       info.html_url!==repo+'/releases/tag/'+tag||!Array.isArray(info.assets))throw Error('invalid');
    const name=tablet?'KeYe.user.js':'KeYe-'+v+'.zip';
    const matches=info.assets.filter(a=>a?.name===name);
    const a=matches[0];
    if(matches.length!==1||a.state!=='uploaded'||!Number.isSafeInteger(a.id)||a.id<=0||
      a.url!==base+'assets/'+a.id||a.browser_download_url!==repo+'/releases/download/'+tag+'/'+name||
      !Number.isSafeInteger(a.size)||a.size<=0||a.size>limit||
      typeof a.digest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(a.digest))throw Error('invalid');
    // 脚本只读取对应标签下的文件，并与 Release 附件的长度和摘要逐一核对。
    return {version:v,name,size:a.size,digest:a.digest,url:tablet?install(v):base+'assets/'+a.id};
  }
  async function verify(asset,bytes,tablet){
    if(bytes?.byteLength!==asset.size)throw Error('invalid');
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hex=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
    if('sha256:'+hex!==asset.digest)throw Error('invalid');
    const b=new Uint8Array(bytes);
    if(tablet){
      const meta=new TextDecoder().decode(b.subarray(0,3072)).split('// ==/UserScript==')[0];
      if(!meta.startsWith('// ==UserScript==')||!/^\/\/ @name\s+课页 Pad\r?$/m.test(meta)
        ||!/^\/\/ @namespace\s+https:\/\/github\.com\/Mknecar\/KeYe\r?$/m.test(meta)
        ||meta.match(/^\/\/ @version\s+(\S+)/m)?.[1]!==asset.version)throw Error('invalid');
    }else if(b[0]!==80||b[1]!==75||b[2]!==3||b[3]!==4)throw Error('invalid');
  }
  function localDay(time){
    const d=new Date(time);
    return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');
  }
  function create({version,tablet=false,read,write,request,save,now=Date.now,pause}){
    if(!valid(version))throw Error('version');
    let running;
    const info=s=>({
      current:version,latest:valid(s.latest)?s.latest:'',status:s.status||'idle',
      automatic:s.automatic!==false
    });
    async function perform(action){
      const old=await read()||{},day=localDay(now());
      if(action==='enable'||action==='disable'){
        const next={...old,automatic:action==='enable'};
        await write(next);
        return info(next);
      }
      if(action==='daily'){
        if(old.automatic===false||old.current===version&&old.day===day){
          return info(old.current===version?old:{automatic:old.automatic});
        }
      }
      // 先登记今天的检查。离线、限流或中途关闭不会在每次翻开课页时反复请求。
      const marker=crypto.randomUUID();
      const state={day,marker,current:version,automatic:old.automatic!==false,status:'checking',
        saved:valid(old.saved)?old.saved:'',receipt:old.receipt==='saved'?'saved':'requested'};
      await write(state);
      // 脚本可能同时跑在多个标签里。短暂让出后，只有最后一个登记者可以下载。
      if(pause)await pause();
      const owned=async()=>{const current=await read();return current?.marker===marker;};
      if(!await owned())return info(await read()||{});
      try{
        const releaseBytes=await request(base+'latest',false,256*1024);
        let body;
        try{body=JSON.parse(new TextDecoder().decode(releaseBytes));}catch{throw Error('invalid');}
        const asset=release(body,tablet);
        state.latest=asset.version;
        if(!newer(asset.version,version))state.status='current';
        else if(state.saved===asset.version&&action!=='again')state.status=state.receipt;
        else{
          const bytes=await request(asset.url,true,asset.size);
          await verify(asset,bytes,tablet);
          if(!await owned())return info(await read()||{});
          const result=await save(asset.name,bytes);
          if(!['requested','saved'].includes(result))throw Error('download');
          state.saved=asset.version;state.status=state.receipt=result;
        }
      }catch(e){
        state.status=['invalid','rate','download'].includes(e?.message)?e.message:'network';
      }
      const latest=await read()||{};
      if(latest.marker!==marker)return info(latest);
      state.automatic=latest.automatic!==false;
      await write(state);
      return info(state);
    }
    return function check(action='daily'){
      if(!['daily','manual','again','enable','disable'].includes(action))return Promise.reject(Error('action'));
      if(running){
        if(action==='enable'||action==='disable')return running.then(()=>check(action));
        return running;
      }
      running=perform(action).finally(()=>{running=null;});
      return running;
    };
  }
  return {create,valid,newer,release,verify,install,repo,base,limit};
})();

'use strict';
// 与课件的导出状态相互独立。检查失败、限流或用户拒绝下载都不影响录制。
function mountUpdates(root,check,version,tablet=false){
  const button=root.getElementById('check-update');
  const header=button.closest('header');
  const element=(tag,text)=>{
    const el=document.createElement(tag);
    if(text)el.textContent=text;
    return el;
  };
  const area=element('section'),row=element('div'),status=element('span'),links=element('div');
  const close=element('button','×'),again=element('button','重新下载');
  const pref=element('label'),auto=element('input'),source=element('a','发行页');
  auto.type='checkbox';auto.checked=true;
  pref.append(auto,document.createTextNode('每天自动检查并下载'));
  for(const a of [again,close])a.type='button';
  close.setAttribute('aria-label','收起更新信息');
  area.className='update-area';area.hidden=true;
  area.setAttribute('aria-label','课页更新');row.className='update-row';links.className='update-links';
  again.className='link';close.className='update-close';source.className='link';
  status.setAttribute('role','status');
  source.target='_blank';source.rel='noopener noreferrer';source.referrerPolicy='no-referrer';
  row.append(status,close);links.append(pref,again,source);area.append(row,links);header.after(area);
  const normal='检查更新';
  button.title='课页 '+version+' · 从 GitHub 检查更新';
  let busy=false;
  function show(result,manual){
    const s=result||{status:'network'};
    const ready=['saved','requested'].includes(s.status)&&KeYeUpdates.newer(s.latest,version);
    const failed=['rate','invalid','network','download'].includes(s.status);
    const text={
      idle:s.automatic?'已打开自动检查。':'自动检查已关闭。',checking:'另一个页面正在检查，稍后可重试。',current:'无需更新。',
      network:'暂时连不上 GitHub，稍后可重试。',rate:'GitHub 暂时限制请求，请稍后重试。',
      invalid:'版本或文件校验未通过，未保存。',download:'下载未完成，请重试或到发行页下载。'
    };
    button.dataset.ready=String(ready);
    button.title=failed?'上次检查未完成，点按重试':'课页 '+version+' · 从 GitHub 检查更新';
    auto.checked=s.automatic!==false;
    again.hidden=!ready;
    source.href=KeYeUpdates.repo+'/releases/latest';source.textContent='发行页';
    if(ready&&tablet){
      source.href=KeYeUpdates.install(s.latest);
      source.textContent='安装脚本';
    }else if(ready){
      source.href=KeYeUpdates.repo+'/blob/v'+s.latest+'/docs/guide.md';
      source.textContent='升级指南';
    }
    if(!manual&&!ready&&area.hidden)return;
    area.hidden=false;
    area.classList.toggle('failed',failed);
    if(ready){
      const saved=s.status==='saved'?'已下载 ':'已请求下载 ';
      status.textContent=saved+'v'+s.latest+'。'+(tablet?'请查看下载列表，或点「安装脚本」确认更新。':
        '请查看下载列表，备份后解压到原目录，再重新加载。');
    }else status.textContent='v'+version+' · '+(text[s.status]||text.network);
  }
  async function run(action){
    if(busy)return;
    busy=true;
    const manual=action!=='daily';
    if(manual){
      button.textContent='检查中…';
      button.disabled=again.disabled=auto.disabled=true;
      if(action==='manual'||action==='again'){
        area.hidden=false;area.classList.remove('failed');
        status.textContent=action==='again'?'正在重新核对并下载…':'正在检查 GitHub…';
      }
    }
    try{show(await check(action),manual);}
    catch{show({status:'network',automatic:auto.checked},manual);}
    finally{
      busy=false;button.textContent=normal;
      button.disabled=again.disabled=auto.disabled=false;
    }
  }
  button.onclick=e=>{
    if(!e.isTrusted)return;
    if(busy){area.hidden=false;auto.disabled=again.disabled=true;status.textContent='正在检查 GitHub…';return;}
    run('manual');
  };
  close.onclick=()=>{area.hidden=true;button.focus();};
  again.onclick=e=>{if(e.isTrusted)run('again');};
  auto.onchange=e=>{if(e.isTrusted)run(auto.checked?'enable':'disable');};
  return ()=>run('daily');
}

'use strict';
// 下载件和 PDF 都由浏览器保存。更新代码没有执行入口，安装仍交由用户和脚本管理器确认。
const tabletUpdates=(()=>{
  const key='keyeReleaseV1';
  async function request(url,binary,max){
    if(typeof GM.xmlHttpRequest!=='function')throw Error('network');
    const ref=GM.xmlHttpRequest({
      method:'GET',url,anonymous:true,redirect:'error',nocache:true,responseType:'arraybuffer',
      headers:{Accept:binary?'application/octet-stream':'application/vnd.github+json'},
      timeout:binary?16000:8000
    });
    let timer;
    try{
      const timeout=new Promise((_,reject)=>{
        timer=setTimeout(()=>{reject(Error('network'));try{ref.abort?.();}catch{}},binary?17000:9000);
      });
      const res=await Promise.race([ref,timeout]);
      if(res.status===403||res.status===429)throw Error('rate');
      if(res.status!==200)throw Error('network');
      if(res.finalUrl&&res.finalUrl!==url||!res.response?.byteLength||res.response.byteLength>max)
        throw Error('invalid');
      return res.response;
    }finally{clearTimeout(timer);}
  }
  async function save(name,bytes){
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    try{
      const link=document.createElement('a');
      link.download=name;link.href=url;link.rel='noreferrer';link.click();
      // 浏览器不回传保存结果。保留手动安装链接，避免误报保存成功。
      return 'requested';
    }catch{throw Error('download');}
    finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }
  return KeYeUpdates.create({
    version:"3.10.0",tablet:true,request,save,
    read:()=>GM.getValue(key,null),write:v=>GM.setValue(key,v),
    pause:()=>new Promise(ok=>setTimeout(ok,120))
  });
})();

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
    // 已选页面属于原课次。升级后查看历史也不重排或重置用户以前的取舍。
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
  let book,root,init,closeBook,checkRelease;
  function create(){
    const host=document.createElement('div');
    host.style.cssText='display:block!important;height:0!important;width:0!important;margin:0!important;padding:0!important;position:fixed!important;inset:0 auto auto 0!important;';
    document.documentElement.append(host);
    root=host.attachShadow({mode:'closed'});
    const sheet=new CSSStyleSheet();sheet.replaceSync(":host {\n  color-scheme: light dark;\n  --base: #f3f6f7; --paper: #fff; --ink: #162e46; --muted:#536779;\n  --line: #d9e1e5; --teal:#006f69; --pale:#dcf4ee; --hover:#00635e;\n  --action:#006f69; --onaction:white; --danger:#a43d27; --alert:#fff1e9;\n  --hint:#6a530c; --focus:#2076c3;\n  font-family:\"Microsoft YaHei UI\",\"PingFang SC\",system-ui,sans-serif;\n  font-size:14px; color:var(--ink); background:var(--paper);\n  font-synthesis:none;\n}\n* {box-sizing:border-box;}\nbody,h1,h2,p {margin:0}\nbutton, select {font:inherit;color:inherit;cursor:pointer;background:none;border:0;line-height:1.45;padding:0}\nbutton {display:inline-flex;align-items:center;justify-content:center;gap:6px}\nbutton:disabled,select:disabled {cursor:default;opacity:.53}\n:focus-visible {outline:3px solid var(--focus);outline-offset:2px}\nbutton,select {transition:background-color .14s,color .14s,border-color .14s}\nbutton svg, #local svg {width:17px;height:17px;stroke:currentColor;stroke-width:1.85;fill:none;stroke-linecap:round;stroke-linejoin:round;flex:none}\n[hidden] {display:none!important}\n.primary,.soft,.delete {padding:10px 17px;font-weight:600;border-radius:9px;min-height:42px}\n.primary {background:var(--action);color:var(--onaction);font-size:15px}\n.primary:hover:not(:disabled) {background:var(--hover)}\n.primary:active:not(:disabled) {filter:brightness(.9)}\n.soft {background:var(--base);border:1px solid var(--line)}\n.soft:hover:not(:disabled),.icon:hover {border-color:var(--teal);background:var(--pale);color:var(--teal)}\n.delete {background:#a43d27;color:#fff}\n.delete:hover {background:#873320}\n.link {color:var(--teal);min-height:32px;font-size:13px}\n.link:not(:disabled):hover {text-decoration:underline;text-underline-offset:4px}\n.link.danger {color:var(--muted)}\n.link.danger:hover {color:var(--danger)}\n.brand {display:flex;align-items:center;gap:9px;font-weight:700;font-size:19px;letter-spacing:.04em;white-space:nowrap}\n.brand img {flex:none}\n.bar,.top {display:flex;align-items:center}\n.popup {width:380px;background:var(--paper);padding:0 19px 14px}\n.bar {height:60px;border-bottom:1px solid var(--line);justify-content:space-between}\n.bar .link {color:var(--muted)}\n#check-update{white-space:nowrap;flex:none;min-height:40px;color:var(--teal);font-weight:550}\n#check-update[data-ready=\"true\"]::before{content:\"\";width:7px;height:7px;background:var(--teal);border-radius:50%}\n.bar #check-update{margin-left:auto;margin-right:16px}\n.update-area{padding:10px var(--pad,0px);background:var(--pale);font-size:13px;line-height:1.6;color:var(--ink);border-bottom:1px solid var(--line)}\n.update-area.failed{background:var(--alert)}\n.popup .update-area{margin:10px 0 0;padding:7px 11px;border:0;border-radius:9px}\n.update-row,.update-links,.update-links label{display:flex;align-items:center;gap:8px}\n.update-row{justify-content:space-between}\n.update-close{font-size:20px;min-width:32px;min-height:32px;color:var(--muted)}\n.update-links{flex-wrap:wrap;column-gap:16px;row-gap:0}\n.update-links .link{display:inline-flex;align-items:center;white-space:nowrap;font-weight:550;min-height:36px}\n.update-links .link[hidden]{display:none}\n.update-links label{cursor:pointer;font-size:12px;min-height:36px}\n.update-links input{width:16px;height:16px;accent-color:var(--teal);margin:0}\n@media(max-width:850px){.top #check-update{margin-left:auto}}\n@media(max-width:400px){.update-links{column-gap:10px}.update-links label{gap:4px}}\n.popup h1 {font-size:17px;font-weight:650;line-height:25px;margin-top:14px}\n.popup h1,.subtitle {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.subtitle {color:var(--muted);font-size:13px;line-height:21px;margin-top:2px;height:21px}\n.screen {position:relative;aspect-ratio:16/9;border:0;border-radius:8px;background:var(--base);margin:12px 0 10px;overflow:hidden;isolation:isolate;user-select:none}\n.screen:after {position:absolute;content:'';inset:0;border:1px solid var(--line);border-radius:inherit;pointer-events:none}\n#live {width:100%;height:100%;display:block;object-fit:contain;pointer-events:none}\n.screen.picking {cursor:crosshair;touch-action:none;outline:2px solid var(--teal)}\n#mask {position:absolute;overflow:hidden;background:#006f6930;border:2px dashed #008178;pointer-events:none}\n#mask span {font-size:11px;color:white;background:#005e59;white-space:nowrap}\n.empty {height:100%;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;color:var(--muted);font-size:13px}\n.empty img {margin-bottom:4px}\n.empty b {font-size:15px;color:var(--ink)}\n.readout {display:flex;align-items:center;justify-content:space-between;gap:5px;line-height:22px;font-size:12px}\n.numbers,#info,.timestamp,.order,#position,#view-time {font-family:\"Segoe UI\",system-ui,sans-serif;font-variant-numeric:tabular-nums}\n#info {white-space:pre;color:var(--muted);font-size:12.5px}\n#signal {display:flex;align-items:center;gap:6px;font-weight:600}\n#signal i {width:7px;height:7px;border-radius:50%;background:var(--muted)}\n#signal.ok,#signal.on {color:var(--teal)}\n#signal.ok i,#signal.on i {background:var(--teal)}\n#signal.on i {outline:3px solid var(--pale)}\n#signal.held i {background:#d18b25}\n.hint,.foot {color:var(--muted);font-size:12px;line-height:19px}\n.hint {min-height:21px;margin:3px 0 6px}\n.hint.issue {color:var(--hint)}\n.controls {margin:4px 0 12px}\n.settings-row {display:flex;align-items:center;gap:8px;white-space:nowrap}\n.settings-row label {font-size:13px}\n.settings-row select {font-size:12.5px;padding:6px 5px 6px 8px;border:1px solid var(--line);border-radius:7px;background:var(--paper);max-width:144px}\n.settings-row button {margin-left:auto}\n.live-actions {display:flex;gap:10px;margin-top:9px}\n.live-actions button {flex:1;font-weight:500;font-size:13px;min-height:36px;padding:6px 10px}\n.pad-option {display:flex;align-items:center;gap:8px;min-height:36px;margin:-4px 0 8px;cursor:pointer;font-size:13px}\n.pad-option input {margin:0;width:16px;height:16px;accent-color:var(--action);cursor:pointer}\n.pad-option small {font-size:12px;color:var(--muted);margin-left:auto}\n.pad-option:has(input:checked) {color:var(--teal);font-weight:600}\n.pad-option:has(input:checked) small {color:var(--teal);font-weight:500}\n#main {width:100%;height:44px}\n.foot {margin-top:9px;text-align:center}\n.library {--pad:clamp(22px,3.2vw,60px);background:var(--base);min-height:100vh}\n.top {background:var(--paper);border-bottom:1px solid var(--line);height:70px;gap:21px;padding-inline:var(--pad)}\n.section-name {border-left:1px solid var(--line);padding-left:20px;font-size:15px;font-weight:500}\n#local {display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--muted);margin-left:auto}\n.layout {display:grid;grid-template-columns:clamp(238px,20vw,322px) minmax(0,1fr);min-height:calc(100vh - 70px)}\n#sidebar {background:var(--paper);border-right:1px solid var(--line);padding:28px 14px;position:sticky;top:0;align-self:start;height:calc(100vh - 70px);min-height:460px;overflow-y:auto}\n.side-head {display:flex;align-items:center;gap:9px;padding:0 13px 17px}\n.side-head h2 {font-size:14px;font-weight:600}\n#session-count {font-family:\"Segoe UI\",sans-serif;font-size:13px;color:var(--muted)}\n#sessions {display:flex;flex-direction:column;gap:6px}\n.lesson-button {display:grid;justify-content:stretch;position:relative;text-align:left;padding:14px;border-radius:8px;gap:4px;border:1px solid transparent}\n.lesson-button[aria-current=true] {background:var(--pale);color:var(--teal)}\n.lesson-button:not([aria-current=true]):hover {background:var(--base)}\n.lesson-button b,.topic,.when {white-space:nowrap;text-overflow:ellipsis;overflow:hidden;min-width:0}\n.topic,.when {font-size:12.5px;color:var(--muted)}\n.when {margin-top:6px;font-variant-numeric:tabular-nums}\n.library main {padding:36px var(--pad);min-width:0;width:100%;max-width:1860px;margin:0 auto}\n.lesson-title,.filter,.pagebar,.viewer-bar,.viewer-buttons,.confirm-row,#banner {display:flex;align-items:center;justify-content:space-between;gap:12px}\n.course {min-width:0;overflow-wrap:anywhere}\n.lesson-title h1 {font-size:clamp(23px,2.05vw,33px);line-height:1.4;font-weight:650}\n#section {font-size:15px;color:var(--muted);margin-top:6px;line-height:1.55}\n#export {min-width:164px;flex:none;white-space:nowrap}\n#export svg {width:19px;height:19px}\n.paper-actions {display:flex;align-items:stretch;flex-shrink:0;gap:10px}\n#send-pad {font-size:14px;color:var(--teal);border-color:var(--line);background:var(--paper);white-space:nowrap}\n#send-pad:hover:not(:disabled) {background:var(--pale);border-color:var(--teal)}\n#reopen-pad,#locate {flex-shrink:0;white-space:nowrap}\n#notice {flex:1;min-width:0}\n#meta {margin-top:17px;color:var(--muted);font-size:13px;line-height:1.8;font-variant-numeric:tabular-nums;display:flex;gap:3px 12px;flex-wrap:wrap}\n#meta span {white-space:nowrap}\n#meta span+span::before {content:\"/\";margin-right:12px;color:var(--muted)}\n#banner,#error {font-size:14px;background:var(--paper);border-left:3px solid var(--teal);color:var(--ink);padding:11px 16px;min-height:48px;margin:20px 0 8px;overflow-wrap:anywhere}\n#banner.success {background:var(--pale);color:var(--teal)}\n#banner.problem,#error {color:var(--danger);border-color:var(--danger);background:var(--alert)}\n#locate {white-space:nowrap}\n.filter {border-bottom:1px solid var(--line);margin:28px 0 22px;min-height:43px}\n.tabs {display:flex;align-items:center;gap:26px}\n.tabs button {font-size:14px;color:var(--muted);min-height:43px;margin-bottom:-1px;border-bottom:3px solid transparent;white-space:nowrap}\n.tabs button[aria-pressed=true] {border-color:var(--teal);color:var(--teal);font-weight:600}\n.tabs span {font-family:\"Segoe UI\",system-ui,sans-serif;font-size:13px;font-variant-numeric:tabular-nums}\n#remove {margin-left:auto}\n#grid {display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:20px 22px;align-items:start}\n.sheet {min-width:0}\n.shot {width:100%;aspect-ratio:16/9;display:block;background:var(--paper);border:1px solid var(--line);border-radius:8px;cursor:zoom-in;overflow:hidden}\n.shot:hover {border-color:var(--teal);box-shadow:0 0 0 2px var(--pale)}\n.shot img {width:100%;height:100%;display:block;object-fit:contain}\n.pagebar {font-size:13px;padding:3px 2px;color:var(--muted);gap:10px;min-height:38px}\n.order {color:var(--ink);font-weight:600;font-size:14px}\n.change {margin-left:auto;padding:0 3px}\n.note {color:var(--muted);font-size:13px;line-height:1.7;padding:16px 0}\n#gaps {font-size:13px;line-height:1.65;padding:10px 14px;background:var(--alert);border-radius:8px;color:var(--hint);margin:0 0 14px}\n#gaps summary {cursor:pointer;font-weight:600}\n#gap-times {margin:6px 0 0;color:var(--ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}\n.intro {min-height:52vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:13px;text-align:center}\n.intro h1 {font-size:25px}\n.intro p,.intro.small {color:var(--muted);line-height:1.8}\n.intro.small {min-height:26vh}\ndialog {padding:0;border:none;border-radius:15px;background:var(--paper);color:var(--ink);box-shadow:0 15px 64px #1127423d}\ndialog::backdrop {background:#0c223bb3}\n#viewer {max-width:94vw;width:min(90vw,145vh);max-height:96vh}\n.viewer-bar,.viewer-buttons {padding:10px 18px;min-height:54px}\n#change {margin-left:auto}\n.icon {width:34px;height:34px;border-radius:50%}\n.full {display:flex;align-items:center;justify-content:center;background:var(--base)}\n.full img {display:block;max-height:calc(93vh - 114px);object-fit:contain;width:100%;height:auto}\n#confirm {max-width:min(420px,94vw);padding:24px}\n#confirm h2 {font-size:19px}\n#impact {color:var(--muted);line-height:1.8;margin:12px 0 18px;overflow-wrap:anywhere}\n.confirm-row {justify-content:flex-end}\n@media(min-width:1650px){#grid{grid-template-columns:repeat(auto-fill,minmax(345px,1fr))}}\n@media(max-width:1040px){#grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,244px),1fr));gap:16px}}\n@media(min-width:851px) and (max-width:1010px), (max-width:720px){\n  .lesson-title {align-items:stretch;flex-direction:column}\n  .paper-actions {flex-wrap:wrap}\n  .paper-actions button {flex:1 1 auto}\n  #banner {flex-wrap:wrap}\n  #notice {flex:1 0 100%}\n}\n@media(max-width:850px){\n  .layout{display:block}\n  #sidebar{position:relative;border-bottom:1px solid var(--line);border-right:0;height:auto;min-height:0;padding:12px var(--pad)}\n  .side-head{display:none}\n  #sessions{flex-direction:row;overflow-x:auto}\n  .lesson-button{max-width:248px;min-width:178px;padding:10px 12px;gap:1px}\n  .lesson-button .when{margin-top:2px}\n  .library main{padding-top:24px}\n}\n@media(max-width:590px){\n  .library{--pad:16px}\n  .top{height:58px;gap:14px}\n  #local{display:none}\n  .lesson-title{align-items:stretch;flex-direction:column}\n  #grid{grid-template-columns:1fr}\n  .tabs{gap:14px}\n  #meta{font-size:12px;margin-top:12px;gap:2px 8px}\n  #meta span+span::before{margin-right:8px}\n  .filter{flex-wrap:wrap;margin-top:16px;gap:8px}\n  .viewer-buttons,.viewer-bar{padding:7px 9px;gap:4px;font-size:12px}\n  #banner{flex-wrap:wrap}\n}\n@media(max-width:420px){\n  .paper-actions {gap:8px}\n  .paper-actions button {padding-inline:9px;font-size:13px}\n  #export {min-width:0;flex:1 1 auto}\n}\n@media(prefers-color-scheme:dark){\n  :host{--paper:#172839;--base:#0e1d2c;--ink:#e7f1f5;--muted:#aebfcd;--teal:#76e0c8;--line:#33485b;--pale:#163e42;--action:#8fe9d3;--onaction:#083932;--hover:#abf8e5;--alert:#422a22;--danger:#ffb39a;--hint:#f9d68a;--focus:#81c6fb}\n  .screen:after{border-color:#61707c90}\n}\n@media(prefers-reduced-motion:reduce){button,select{transition:none}}\n\n/* 只覆盖触控尺寸，沿用课页历史课件与原图预览。 */\nbutton,a,summary,input{touch-action:manipulation}\n.popup{max-width:100vw;margin-inline:auto}\n.popup .bar{min-height:54px}\n.readout,.settings-row,.filter,#banner{flex-wrap:wrap}\n.popup button,.pad-option,.live-actions button,.library .link,.library .primary,.library .soft,.library .delete,.library .tabs button,.icon,.library summary{min-height:44px}\n.library .link,.icon,.library .tabs button{min-width:44px}\n.popup .settings-row{font-size:13px}\n.popup .settings-row button{font-size:13px}\n.pad-option{padding-block:4px;margin:0 0 6px}\n.pad-option input{height:20px;width:20px}\n#share{white-space:nowrap}\n#notice{line-height:1.65;flex:1 1 220px}\n#download-link{align-items:center;display:inline-flex;justify-content:center;color:var(--teal);padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}\n.pagebar{gap:5px;padding:2px}\n.timestamp{font-size:12px}\n#grid .change{font-weight:600}\n#gaps summary{line-height:24px;padding:10px 0}\n#gaps{padding:0 14px}\n#gap-times{padding-bottom:12px}\n.viewer-bar,.viewer-buttons{padding-block:5px}\n#viewer{max-height:96dvh}\n.full img{max-height:calc(94dvh - 114px)}\n#local{white-space:nowrap}\n@media(max-height:565px){.popup .screen{max-height:24vh}.popup h1{margin-top:6px}.popup .hint,.popup .controls{margin-block:3px}}\n@media(max-width:375px){.popup{padding-inline:12px}.readout{font-size:12px}#info{font-size:11px}.paper-actions{gap:6px}.library .tabs{gap:10px}.top{gap:12px}.brand{font-size:17px}}\n@media(max-width:360px){.viewer-buttons{display:grid;grid-template-columns:1fr 1fr;gap:1px}#view-time{grid-column:1/-1;grid-row:1;text-align:center}.full img{max-height:calc(94dvh - 135px)}}\n@media(max-width:590px){.lesson-title h1{font-size:20px}.library main{padding-top:16px}.paper-actions button{min-height:46px}.library .layout{min-height:calc(100vh - 58px)}}\n\ndialog.library{\n  position:fixed;box-sizing:border-box;inset:0;max-width:none;max-height:none;\n  margin:0;padding:0;width:100vw;height:100dvh;min-height:0;\n  overflow:auto;overscroll-behavior:contain;border:0;border-radius:0;\n  color:var(--ink);background:var(--base);font-size:14px;line-height:1.5;\n  font-family:system-ui,\"Microsoft YaHei UI\",sans-serif;letter-spacing:normal;text-align:left;\n  direction:ltr;word-break:normal;-webkit-text-size-adjust:100%;font-weight:400;\n}\n.library:not([open]){display:none!important}\n.library .top{height:auto;min-height:65px;position:sticky;top:0;z-index:3}\n.library .brand,.library .section-name{font-size:16px}\n.library .brand img{border-radius:9px}\n.library #local{margin-left:auto}\n#exit-book{min-height:44px;flex-shrink:0}\n#download-link{color:var(--teal);background:var(--paper);white-space:nowrap;cursor:pointer}\n.top svg,.shot img,.brand img{pointer-events:none}\n@media(max-width:850px){.library .top{gap:14px}.top #local{display:none}#exit-book{margin-left:auto}}\n@media(max-width:530px){.library .section-name{display:none}.library .top{min-height:56px}.library .top .brand{font-size:16px}.library .brand img{width:27px;height:27px}}\n@media(max-width:375px){.library .top{gap:5px}.library .top .brand{gap:5px}.library .top #exit-book{padding-inline:9px}}\n");root.adoptedStyleSheets=[sheet];
    book=document.createElement('dialog');book.className='library';book.setAttribute('aria-label','课页 历史课件');
    root.append(book);
    const tags=[["header",{"class":"top"},[["div",{"class":"brand"},[["img",{"src":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAACXBIWXMAACE4AAAhOAFFljFgAAAHu0lEQVR4nO2dXWwUVRTHj5qA4dNEw0fQF195ML75gAQRgsbwgmIMMaIS2ntW995tayltAioPlhAi8tEKJDR8V3hAQ9EEhFSgrQUpnyV8WUIw4cMKAlXZbbs9ZqYKKdDpzu7M3jsz55+chIcuc+f8f3vvufdMOwAsFovFYvmokpKhEI+9BlJUgBQbQIpmkNgGCm+CxBQopEiGtO/dykGbnROF60FhOSgxzc5ZoJUoGAsKi0FiAyjs1J7s4EUnKHEQZKwIYrExEBjF8RVQ+D0o7DYgiWGJbpBiF6jCSWCsEjgFlGg0IFnhDokNkBCTwbCpfqP2xEQv6qAYn9NrvhTvgBK3DUhGNEPiLVA4M//Gz579JEhcrT0BHNSbA1EF8fjg/Jgfiw0DhXs4+WgWgBLroaxgpL/ml4hRIMUx7TfLQf3k4KjtkS+Kx0eAFC2cfDQbQClOglJP+bHm12u/OQ7KcDnY521NoHANJx+DBaDEVd6YHy98W/vNcFB2EIhZuZlfVDiO9/kY7HMC66Auayncpv0mOCjHHGzJ4WyfDYBQ5CCbJlJvG9eAwXNArjmQ2JRNS5eTr8KUg9jEzAHo7ecbMOjoxNBSRcPnFfl5jboMp/45o0GKLt0JCXs8nojRS8uW0OK9u+nMtav0v6x/z/1mMz2WiHl7TctTy9sMpv9PdCcnrDGoOE7Tvl5JqxsP0JXbt8hJNc1NPkCAKoMZgIs/8DDpI8qKqLh2BR1vqaa7p8rJjWZtrPEYALHf2XzrSdQoP6WrvImxC+bTZzvW0tkTaynZWk7JI+/fCzdquPirxwBgyvlpY+txZAMSGMR4ftEC+qJuHV08XUOp1oo+pmcLQEcy6f1YZeFUh+lfVOhOZJBifOUiWrVnK105t8nR9GwBsOTDuMucANigO6kmxxNFH9GE5Utp04EddPNibcammwWAqHECoNmERJsUQ0oVTV9bTRsPN9Otu//Yprg13SgAHE8FlbikO+EmxDMVpfTe5vVU13qSkl1dD5kScADaHGYAvOFnYl+sWkzzDu+i6t8O0bprLVrCqYhTO7bblXe6p8fRlIAD0O4EgG9bwLe+q9FmeiYAuFGgAVAi6bAE+PfN1208A4D3Pck3ANa0r9t4BgD1AVB9uVm78QwA6gNAt+kMAPb1hAGIchGIDMCjkuJGDAAvAcQzANcAxEsAF4HENQDvAoiLQN4GEu8C+ByAeBvIB0HE5wB8Ekh8EMRHwcQngdwLID4K5mYQcS/AZTdwxaUmeveHzfYTRG7C+oz1We4GYnCbQZaBTy8szfo61mcHgqC/z7oRN4N8AsD6FucKm/V/6AKg6/JWSnecp87zS7gIjBoAnReWEfWk7/1MfyC4lS+zMi8B3gKQOvM5UTr5yJ99EAQGIMMi8PXa1a5CVxGYOjWPerruDPiZ9J2z1HmukgEI0zOBqeMfU8/d+3/dww9FagkIFABH51K64wL5LQbASAA+oPTNXygfYgAMBKD7+m7KlxgAAwHIpxgABoC4COQZgHgXwEsARWIbGIRuYD4VqRogKN3AfCpSAASlGZRPMQAMAEVmBuAlIOIzQFC6gflU5ADwOxgAZAB4BuhPPAMYJ14CeAkgrgG4BiAuArkIJN4F8C6AeBvI20AK9TmAm25gpoc/fA6A4T0KzqQDyABguLuBA3UAGQBkAPgoGM2fAXgJeFiRAsBtN5CLQAwfANwNjPgMwAD0FQMQ4WbQ36kUAxBlABq8fns4LwHBAuCNNVUMQFRngBX76/0xn4tAswE4e/0azand5J/5DIBZAHSn0/ZaX7bzWxpfuchf4xkAM5aA9r86aPuxFvsN5SPLivNjOgOgtwY4ffUKLd67myYsX0qPJ2L5N10nAGF7dWyme/i61pNUsG0LjVtYrtfwjAHw6fXxYXt5dH9q+6Od1jQepOlrq2lwSVy/0a5fHy/xhh8XfWFlZSgB6NZRwOUaEtsdlgBxya8Lz9ixLhQAtOsu4HIHoM2pBvjZz4tbM0HpoV1aa4JsADhtUgGXc4hGhyVAbNA/QD0RmAIudwBqnACo0D9APXH+9+v0Zf0+erXqKxpUbGoB50mUOdUA0wwYIIfyMQcJnNI/AAUFQ/zaCnKg/hxY3loeO0qJg9oHykH+5ED85Gy+DQAWswEYUgiFHBgAOWc0SNGlf7Ac4GUOLE8tbzOSFLvYAAwXhFLszMx8exkonKR9wBzkaQ4S4uXMAbAh4GIQIlX8PaiEmKx/4ByQew56QMUmugfAngWwlk3AoIO4MTvz7VmgYCxIvGXATXCoLHIgxZ8Qi43JHoDeWWAmG4DBBFCKN8ETSazWfjMc5M58XA6eKR4fDBL3sQkYDBAl/gifzhwEnqr0w+EgRYv2m+Mg5xyIE1BWMBJ8UYkYBQqPsgloKohHbI98VSw2DJTYbcDNcqg+0/4+iMdHQF7UWxOsYhPQEAjFCu/X/Ey3iHxOQFr3+QpngFZZBw3WaZN95Kj7mxCpqIN4/FkwRlYHUeIBAxIT7pBif/Zn+/mQNTiLTn6ohDw0vcvu57tu6eqUtR2RqHqJFUnt35zAhUjabVzrMS7ft3Z+y37auHAqSDHf/sUEiU32ryhZv4sY5aeQJab+y4GVi6be3Ij5dq4GfHqXxWKxWCzIRf8CVqGtVKmNo/8AAAAASUVORK5CYII=","alt":"","width":"32","height":"32"},[]],"课页"]],["span",{"class":"section-name"},["历史课件"]],["span",{"id":"local"},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M4 5h16v11H4zM2 20h20m-9-7h4"},[]]]],"课件历史保存在本机"]],["button",{"id":"check-update","type":"button","class":"link"},["检查更新"]],["button",{"class":"soft","id":"exit-book"},["返回课程"]]]],["div",{"class":"layout"},[["aside",{"id":"sidebar"},[["div",{"class":"side-head"},[["h2",{},["我的课程"]],["span",{"id":"session-count"},[]]]],["nav",{"id":"sessions","aria-label":"本地课次"},[]]]],["main",{},[["p",{"class":"note","id":"organize","role":"status","hidden":""},[]],["div",{"id":"intro","class":"intro","hidden":""},[["img",{"src":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAACXBIWXMAACE4AAAhOAFFljFgAAAHu0lEQVR4nO2dXWwUVRTHj5qA4dNEw0fQF195ML75gAQRgsbwgmIMMaIS2ntW995tayltAioPlhAi8tEKJDR8V3hAQ9EEhFSgrQUpnyV8WUIw4cMKAlXZbbs9ZqYKKdDpzu7M3jsz55+chIcuc+f8f3vvufdMOwAsFovFYvmokpKhEI+9BlJUgBQbQIpmkNgGCm+CxBQopEiGtO/dykGbnROF60FhOSgxzc5ZoJUoGAsKi0FiAyjs1J7s4EUnKHEQZKwIYrExEBjF8RVQ+D0o7DYgiWGJbpBiF6jCSWCsEjgFlGg0IFnhDokNkBCTwbCpfqP2xEQv6qAYn9NrvhTvgBK3DUhGNEPiLVA4M//Gz579JEhcrT0BHNSbA1EF8fjg/Jgfiw0DhXs4+WgWgBLroaxgpL/ml4hRIMUx7TfLQf3k4KjtkS+Kx0eAFC2cfDQbQClOglJP+bHm12u/OQ7KcDnY521NoHANJx+DBaDEVd6YHy98W/vNcFB2EIhZuZlfVDiO9/kY7HMC66Auayncpv0mOCjHHGzJ4WyfDYBQ5CCbJlJvG9eAwXNArjmQ2JRNS5eTr8KUg9jEzAHo7ecbMOjoxNBSRcPnFfl5jboMp/45o0GKLt0JCXs8nojRS8uW0OK9u+nMtav0v6x/z/1mMz2WiHl7TctTy9sMpv9PdCcnrDGoOE7Tvl5JqxsP0JXbt8hJNc1NPkCAKoMZgIs/8DDpI8qKqLh2BR1vqaa7p8rJjWZtrPEYALHf2XzrSdQoP6WrvImxC+bTZzvW0tkTaynZWk7JI+/fCzdquPirxwBgyvlpY+txZAMSGMR4ftEC+qJuHV08XUOp1oo+pmcLQEcy6f1YZeFUh+lfVOhOZJBifOUiWrVnK105t8nR9GwBsOTDuMucANigO6kmxxNFH9GE5Utp04EddPNibcammwWAqHECoNmERJsUQ0oVTV9bTRsPN9Otu//Yprg13SgAHE8FlbikO+EmxDMVpfTe5vVU13qSkl1dD5kScADaHGYAvOFnYl+sWkzzDu+i6t8O0bprLVrCqYhTO7bblXe6p8fRlIAD0O4EgG9bwLe+q9FmeiYAuFGgAVAi6bAE+PfN1208A4D3Pck3ANa0r9t4BgD1AVB9uVm78QwA6gNAt+kMAPb1hAGIchGIDMCjkuJGDAAvAcQzANcAxEsAF4HENQDvAoiLQN4GEu8C+ByAeBvIB0HE5wB8Ekh8EMRHwcQngdwLID4K5mYQcS/AZTdwxaUmeveHzfYTRG7C+oz1We4GYnCbQZaBTy8szfo61mcHgqC/z7oRN4N8AsD6FucKm/V/6AKg6/JWSnecp87zS7gIjBoAnReWEfWk7/1MfyC4lS+zMi8B3gKQOvM5UTr5yJ99EAQGIMMi8PXa1a5CVxGYOjWPerruDPiZ9J2z1HmukgEI0zOBqeMfU8/d+3/dww9FagkIFABH51K64wL5LQbASAA+oPTNXygfYgAMBKD7+m7KlxgAAwHIpxgABoC4COQZgHgXwEsARWIbGIRuYD4VqRogKN3AfCpSAASlGZRPMQAMAEVmBuAlIOIzQFC6gflU5ADwOxgAZAB4BuhPPAMYJ14CeAkgrgG4BiAuArkIJN4F8C6AeBvI20AK9TmAm25gpoc/fA6A4T0KzqQDyABguLuBA3UAGQBkAPgoGM2fAXgJeFiRAsBtN5CLQAwfANwNjPgMwAD0FQMQ4WbQ36kUAxBlABq8fns4LwHBAuCNNVUMQFRngBX76/0xn4tAswE4e/0azand5J/5DIBZAHSn0/ZaX7bzWxpfuchf4xkAM5aA9r86aPuxFvsN5SPLivNjOgOgtwY4ffUKLd67myYsX0qPJ2L5N10nAGF7dWyme/i61pNUsG0LjVtYrtfwjAHw6fXxYXt5dH9q+6Od1jQepOlrq2lwSVy/0a5fHy/xhh8XfWFlZSgB6NZRwOUaEtsdlgBxya8Lz9ixLhQAtOsu4HIHoM2pBvjZz4tbM0HpoV1aa4JsADhtUgGXc4hGhyVAbNA/QD0RmAIudwBqnACo0D9APXH+9+v0Zf0+erXqKxpUbGoB50mUOdUA0wwYIIfyMQcJnNI/AAUFQ/zaCnKg/hxY3loeO0qJg9oHykH+5ED85Gy+DQAWswEYUgiFHBgAOWc0SNGlf7Ac4GUOLE8tbzOSFLvYAAwXhFLszMx8exkonKR9wBzkaQ4S4uXMAbAh4GIQIlX8PaiEmKx/4ByQew56QMUmugfAngWwlk3AoIO4MTvz7VmgYCxIvGXATXCoLHIgxZ8Qi43JHoDeWWAmG4DBBFCKN8ETSazWfjMc5M58XA6eKR4fDBL3sQkYDBAl/gifzhwEnqr0w+EgRYv2m+Mg5xyIE1BWMBJ8UYkYBQqPsgloKohHbI98VSw2DJTYbcDNcqg+0/4+iMdHQF7UWxOsYhPQEAjFCu/X/Ey3iHxOQFr3+QpngFZZBw3WaZN95Kj7mxCpqIN4/FkwRlYHUeIBAxIT7pBif/Zn+/mQNTiLTn6ohDw0vcvu57tu6eqUtR2RqHqJFUnt35zAhUjabVzrMS7ft3Z+y37auHAqSDHf/sUEiU32ryhZv4sY5aeQJab+y4GVi6be3Ij5dq4GfHqXxWKxWCzIRf8CVqGtVKmNo/8AAAAASUVORK5CYII=","alt":"","width":"60","height":"60"},[]],["h1",{},["开始第一节课"]],["p",{},["在 B 站网页播放网课，轻点视频边缘的小书本，选择「开始记录」。",["br",{},[]],"听完点「结束导出」，课页会自动整理成 PDF。"]]]],["section",{"id":"lesson","hidden":""},[["div",{"class":"lesson-title"},[["div",{"class":"course"},[["h1",{"id":"name"},[]],["p",{"id":"section"},[]]]],["div",{"class":"paper-actions"},[["button",{"class":"soft","id":"share","hidden":"","disabled":""},[["svg",{"viewBox":"0 0 24 24","aria-hidden":"true"},[["path",{"d":"M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2"},[]]]],["span",{},["分享 PDF"]]]],["button",{"class":"primary","id":"export","disabled":""},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"},[]]]],["span",{},["导出 PDF"]]]]]]]],["div",{"id":"banner","role":"status","hidden":""},[["span",{"id":"notice"},[]],["a",{"class":"link","id":"download-link","hidden":""},["保存到本机"]]]],["div",{"id":"meta"},[]],["details",{"id":"gaps","hidden":""},[["summary",{"id":"gap-count"},[]],["p",{"id":"gap-times"},[]]]],["div",{"class":"filter"},[["div",{"class":"tabs","role":"group","aria-label":"显示页面"},[["button",{"id":"retained","aria-pressed":"true"},["将导出 ",["span",{},[]]]],["button",{"id":"omitted","aria-pressed":"false"},["已移出 ",["span",{},[]]]]]],["button",{"id":"restore-all","class":"link","hidden":""},["全部恢复"]],["button",{"id":"remove","class":"link danger"},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M4 7h16M6 7l1 14h10l1-14m-9 0V3h6v4m-5 4v6m4-6v6"},[]]]],"删除此记录"]]]],["div",{"id":"grid","aria-label":"课件缩略图"},[]],["div",{"id":"empty-grid","class":"intro small","hidden":""},[]],["p",{"class":"note","id":"note"},["按分集和原片时间排列。每页一张完整画面，时间只在这里显示。"]]]],["p",{"id":"error","role":"alert","hidden":""},[]]]]]],["dialog",{"id":"viewer","aria-label":"放大查看"},[["div",{"class":"viewer-bar"},[["span",{"id":"position"},[]],["button",{"class":"link","id":"change"},["移出本页"]],["button",{"id":"close","class":"icon","aria-label":"关闭预览"},[["svg",{"viewBox":"0 0 24 24"},[["path",{"d":"M6 6l12 12M6 18 18 6"},[]]]]]]]],["div",{"class":"full"},[["img",{"alt":"当前课件原图","id":"original"},[]]]],["div",{"class":"viewer-buttons"},[["button",{"class":"link","id":"back"},["← 上一页"]],["span",{"id":"view-time"},[]],["button",{"class":"link","id":"next"},["下一页 →"]]]]]],["dialog",{"id":"confirm","aria-labelledby":"confirm-title"},[["h2",{"id":"confirm-title"},["删除这条本地记录？"]],["p",{"id":"impact"},[]],["div",{"class":"confirm-row"},[["button",{"id":"cancel","class":"soft","autofocus":""},["取消"]],["button",{"id":"accept","class":"delete"},["确认删除"]]]]]]];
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
    const mode=current.stats?.curated===1;
    $('meta').replaceChildren(...[date(current.created),res,(current.bytes?size(current.bytes)+' 本地占用':''),folded?(mode?'手图精选 · 收起 ':'精简 ')+folded+' 张 · 可恢复':mode?'手图精选':'原比例单页'].filter(Boolean).map(t=>element('span','',t)));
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
          const choices=await PadOrganize.chooseFor(s.stats,loaded,id=>Local.image(id),s.stats.ignore,(n,total)=>{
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
    checkRelease=mountUpdates(root,tabletUpdates,"3.10.0",true);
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
    checkRelease();
    book.scrollTop=0;
    await init(id,!!auto);
  }
  return {open,byId:id=>root.getElementById(id)};
})();
async function padAction(cmd,fields={}){
  if(cmd==='dailyUpdate')return tabletUpdates('daily');
  if(cmd==='begin')return Local.begin(fields.course);
  if(cmd==='keep')return Local.keep(fields);
  if(cmd==='finish')return Local.end(fields);
  if(cmd==='openReview')return PadLibrary.open(fields);
  throw Error('未知操作。');
}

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
  PadDock.mount({control,status,msg});
  addEventListener('pagehide',()=>active?.complete('page-exit'));
})();

})(Math,Number,Array,Object,String,Date,Promise,Map,Set,Uint8Array,Uint16Array,Int8Array,Int32Array,performance);
