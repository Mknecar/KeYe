'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'extension');
const read=name=>fs.readFileSync(path.join(folder,name),'utf8');
const manifest=JSON.parse(read('manifest.json')),script=fs.readFileSync(path.join(root,'userscript/KeYe.user.js'),'utf8');
test('两个入口只在课程页运行',()=>{
  assert.equal(manifest.version,require('../package.json').version);
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(manifest.permissions.toSorted(),['downloads','storage']);
  assert.equal(manifest.host_permissions,undefined);
  const matches=['https://m.bilibili.com/video/*','https://www.bilibili.com/list/*','https://www.bilibili.com/video/*'];
  assert.equal(manifest.content_scripts.length,1);
  assert.deepEqual(manifest.content_scripts[0].matches.toSorted(),matches);
  assert.deepEqual([...script.matchAll(/^\/\/ @match\s+(\S+)/gm)].map(m=>m[1]).sort(),matches);
  assert.deepEqual([...script.matchAll(/^\/\/ @grant\s+(\S+)/gm)].map(m=>m[1]).sort(),
    ['GM.deleteValue','GM.getValue','GM.listValues','GM.setValue']);
  assert.doesNotMatch(script,/@require\b|@connect\b|unsafeWindow|GM_xmlhttpRequest|document\.cookie|\bfetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.equal(/@version\s+(\S+)/.exec(script)[1],manifest.version);
});
test('资源路径完整，脚本可解析，取帧不会改播放器',()=>{
  const js=new Set([manifest.background.service_worker,...manifest.content_scripts[0].js]);
  for(const name of [manifest.action.default_popup,manifest.options_ui.page]){
    const html=read(name);
    for(const [,asset] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
      if(asset.endsWith('.js'))js.add(asset);
      else if(!asset.startsWith('#'))assert.ok(fs.existsSync(path.join(folder,asset)),asset);
    }
  }
  for(const icon of Object.values(manifest.icons))assert.ok(fs.statSync(path.join(folder,icon)).size>0);
  for(const n of js){
    new vm.Script(read(n),{filename:n});
    assert.doesNotMatch(read(n),/\.playbackRate\s*=(?!=)|\.currentTime\s*=(?!=)|\bfetch\s*\(|document\.cookie|XMLHttpRequest|\bWebSocket\b/);
  }
  new vm.Script(script);
});
test('用户脚本包含两份上游许可和共同的选页代码',()=>{
  for(const name of ['licenses/MeowSaint-MIT.txt','licenses/xzynet-MIT.txt','src/organize.js','src/selection.js','src/candidates.js','src/picker.js'])
    assert.ok(script.replaceAll('\r\n','\n').includes(read(name).replaceAll('\r\n','\n').trim()),name);
});
