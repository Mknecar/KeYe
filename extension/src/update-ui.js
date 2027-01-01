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
