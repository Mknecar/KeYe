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
