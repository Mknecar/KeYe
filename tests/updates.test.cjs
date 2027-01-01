'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const code=fs.readFileSync(path.join(__dirname,'../extension/src/updates.js'),'utf8');
const U=vm.runInNewContext(code+'\nKeYeUpdates',{crypto:crypto.webcrypto,URL,TextDecoder});
const sha=bytes=>'sha256:'+crypto.createHash('sha256').update(bytes).digest('hex');
function fixture({version='3.9.4',next='3.10.0',tablet=false}={}){
  const bytes=tablet?Buffer.from('// ==UserScript==\n// @name         课页 Pad\n// @namespace    '+U.repo+
    '\n// @version      '+next+'\n// ==/UserScript==\n'):Buffer.from([80,75,3,4,16,32]);
  const name=tablet?'KeYe.user.js':'KeYe-'+next+'.zip',tag='v'+next;
  const asset={name,id:63,url:U.base+'assets/63',state:'uploaded',size:bytes.length,digest:sha(bytes),
    browser_download_url:U.repo+'/releases/download/'+tag+'/'+name};
  const body={tag_name:tag,draft:false,prerelease:false,html_url:U.repo+'/releases/tag/'+tag,assets:[asset]};
  const t={bytes,asset,body,downloads:[],calls:[],date:new Date(2027,0,1,23,59).getTime()};
  t.config={version,tablet,now:()=>t.date,read:async()=>structuredClone(t.data),write:async v=>{t.data=structuredClone(v);},
    request:async(url,binary,max)=>{
      t.calls.push(url);
      if(t.error)throw Error(t.error);
      const data=binary?t.bytes:Buffer.from(JSON.stringify(body));
      if(data.length>max)throw Error('invalid');
      return Uint8Array.from(data).buffer;
    },
    save:async(n,b)=>{t.downloads.push([n,sha(new Uint8Array(b))]);return tablet?'requested':'saved';}};
  t.check=U.create(t.config);
  return t;
}
test('按数字比较版本，拒绝预览标签、非标准数字和目录字符',()=>{
  assert.equal(U.newer('3.10.0','3.9.99'),true);
  assert.equal(U.newer('3.10.0','3.10.0'),false);
  assert.equal(U.newer('3.9.9','4.0.0'),false);
  for(const v of ['3.10.0-beta.1','3.0.00','3.4','4.1.3/other','65536.0.0','3.1.3.1','3.0.-1'])
    assert.equal(U.valid(v),false);
});
for(const tablet of [false,true])test((tablet?'脚本':'扩展')+'按本地自然日检查，同版只下载一次，支持手动检查和重下',async()=>{
  const t=fixture({tablet});
  const first=await Promise.all([t.check(),t.check(),t.check('manual')]);
  assert.equal(first[0].status,tablet?'requested':'saved');
  assert.deepEqual(t.calls,[U.base+'latest',tablet?U.install('3.10.0'):t.asset.url]);
  assert.deepEqual(t.downloads,[[t.asset.name,t.asset.digest]]);
  const fresh=U.create(t.config);
  await fresh('daily');assert.equal(t.calls.length,2);
  await fresh('manual');assert.equal(t.calls.length,3);assert.equal(t.downloads.length,1);
  t.date+=120000;
  await fresh('daily');assert.equal(t.calls.length,4);assert.equal(t.downloads.length,1);
  await fresh('again');assert.equal(t.downloads.length,2);
});
test('关闭自动检查后没有日常请求，手动仍可使用，重新启用后跨日生效',async()=>{
  const t=fixture();
  await t.check('disable');await t.check();assert.equal(t.calls.length,0);
  assert.equal((await t.check('manual')).automatic,false);
  await t.check('enable');t.date+=86400000;await t.check();
  assert.equal(t.calls.length,3);assert.equal(t.downloads.length,1);
});
test('当前版本及较旧版本都不会下载，也不接受未知动作',async()=>{
  for(const next of ['3.9.4','3.7.0']){
    const t=fixture({next});assert.equal((await t.check()).status,'current');
    await t.check('again');assert.equal(t.downloads.length,0);assert.equal(t.calls.length,2);
    await assert.rejects(t.check('other'),/action/);
  }
});
test('离线、限流后当天不自动重试，可以手动恢复',async()=>{
  for(const [reason,expected] of [['offline','network'],['rate','rate']]){
    const t=fixture();t.error=reason;assert.equal((await t.check()).status,expected);
    await t.check();assert.equal(t.calls.length,1);t.error=false;
    assert.equal((await t.check('manual')).status,'saved');
  }
});
test('只信任固定仓库、正式标签及唯一的对应附件',async()=>{
  for(const change of [
    t=>t.body.prerelease=true,t=>t.body.draft=true,t=>t.body.tag_name='v4.0.0-beta',
    t=>t.body.html_url+='/untrusted',t=>t.asset.state='new',t=>t.asset.size=0,
    t=>t.asset.size=U.limit+1,t=>t.asset.id=-1,t=>t.asset.digest=null,t=>t.asset.name='../inject.zip',
    t=>t.asset.url+='?other',t=>t.asset.browser_download_url+='/redirect',
    t=>t.body.assets.push({...t.asset}),t=>t.body.assets=[]
  ]){
    const t=fixture();change(t);assert.equal((await t.check()).status,'invalid');
    assert.equal(t.downloads.length,0);assert.equal(t.calls.length,1);
  }
});
test('长度、摘要、文件签名或脚本版本不一致时禁止保存',async()=>{
  for(const tablet of [false,true])for(const failure of ['size','digest','format']){
    const t=fixture({tablet});
    if(failure==='size')t.asset.size++;
    if(failure==='digest')t.bytes[t.bytes.length-1]^=1;
    if(failure==='format'){t.bytes[0]=0;t.asset.digest=sha(t.bytes);}
    assert.equal((await t.check()).status,'invalid');assert.equal(t.downloads.length,0);
  }
  const t=fixture({tablet:true});
  t.bytes=Buffer.from(t.bytes.toString().replace('3.10.0','3.90.0'));
  t.asset.digest=sha(t.bytes);assert.equal((await t.check()).status,'invalid');
});
test('两个标签页同时打开，只发起一次下载',async()=>{
  const t=fixture({tablet:true});
  const other=U.create({...t.config,pause:()=>new Promise(ok=>setTimeout(ok,20))});
  await Promise.all([other(),t.check()]);
  assert.equal(t.downloads.length,1);assert.equal(t.data.status,'requested');
});
test('下载中断保留重试机会，不把失败显示为已保存',async()=>{
  const t=fixture(),fail=U.create({...t.config,save:async()=>{throw Error('download');}});
  assert.equal((await fail()).status,'download');
  assert.equal(t.data.saved,'');
  assert.equal((await t.check('manual')).status,'saved');
});
