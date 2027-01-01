'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'extension');
const read=name=>fs.readFileSync(path.join(folder,name),'utf8');
const manifest=JSON.parse(read('manifest.json')),script=fs.readFileSync(path.join(root,'userscript/KeYe.user.js'),'utf8');
test('两个入口只在课程页运行',()=>{
  assert.match(script,/^\/\/ @name\s+课页 Pad\r?$/m);
  assert.match(script,/^\/\/ @namespace\s+https:\/\/github\.com\/Mknecar\/KeYe\r?$/m);
  assert.equal(manifest.version,require('../package.json').version);
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(manifest.permissions.toSorted(),['downloads','storage']);
  assert.deepEqual(manifest.host_permissions,['https://api.github.com/*','https://release-assets.githubusercontent.com/*']);
  assert.match(manifest.content_security_policy.extension_pages,/script-src 'self'; object-src 'none'; connect-src https:\/\/api\.github\.com https:\/\/release-assets\.githubusercontent\.com;/);
  const matches=['https://m.bilibili.com/video/*','https://www.bilibili.com/list/*','https://www.bilibili.com/video/*'];
  assert.equal(manifest.content_scripts.length,1);
  assert.deepEqual(manifest.content_scripts[0].matches.toSorted(),matches);
  assert.deepEqual([...script.matchAll(/^\/\/ @match\s+(\S+)/gm)].map(m=>m[1]).sort(),matches);
  assert.deepEqual([...script.matchAll(/^\/\/ @grant\s+(\S+)/gm)].map(m=>m[1]).sort(),
    ['GM.deleteValue','GM.getValue','GM.listValues','GM.setValue','GM.xmlHttpRequest']);
  assert.deepEqual([...script.matchAll(/^\/\/ @connect\s+(\S+)/gm)].map(m=>m[1]).sort(),
    ['api.github.com','raw.githubusercontent.com']);
  assert.doesNotMatch(script,/@require\b|unsafeWindow|GM_xmlhttpRequest|document\.cookie|\bfetch\s*\(|XMLHttpRequest|WebSocket|\beval\s*\(|new Function\b|__KEYE_VERSION__/);
  assert.equal((script.match(/\bGM\.xmlHttpRequest\(\{/g)||[]).length,1);
  assert.match(script,/method:'GET',url,anonymous:true,redirect:'error'/);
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
test('更新只在固定的下载模块访问网络',()=>{
  const adapter=read('src/update-worker.js');
  new vm.Script(adapter);
  assert.match(adapter,/credentials:'omit',referrerPolicy:'no-referrer'/);
  assert.equal((adapter.match(/fetch\(/g)||[]).length,1);
  assert.doesNotMatch(adapter,/eval\(|new Function|executeScript|\.cookie|\.tabs\b/);
  assert.match(read('worker.js'),/importScripts\(.*'src\/update-worker.js'/);
  for(const name of ['src/updates.js','src/update-ui.js'])
    assert.ok(script.includes(read(name).replaceAll('\r\n','\n')));
});
test('用户脚本包含两份上游许可和共同的选页代码',()=>{
  for(const name of ['licenses/MeowSaint-MIT.txt','licenses/xzynet-MIT.txt','src/organize.js','src/selection.js','src/candidates.js','src/picker.js'])
    assert.ok(script.replaceAll('\r\n','\n').includes(read(name).replaceAll('\r\n','\n').trim()),name);
});
