'use strict';
// 所有可执行代码、图标、样式与许可证随包内置。更新件只保存到下载目录。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const sources={get:n=>fs.readFileSync(path.join(root,'extension',n))};
const file=n=>String(sources.get(n)).replaceAll('\r\n','\n');
const version=JSON.parse(file('manifest.json')).version;
const read=n=>fs.readFileSync(path.join(root,'pad',n),'utf8').replaceAll('\r\n','\n');
function replace(source,from,to){
  if(source.split(from).length!==2)throw Error('接口有变化 '+from);
  return source.replace(from,()=>to);
}
function between(source,start,end,value=''){
  const x=source.indexOf(start),y=source.indexOf(end,x+1);
  if(x<0||y<=x)throw Error('缺少适配边界 '+start);
  return source.slice(0,x)+value+source.slice(y);
}
// 编译的是本仓库固定模板，动态标题只通过 textContent 设置，不在网页内解析 HTML。
function template(){
  let html=file('review.html').split('<body class="library">')[1].split('<script')[0];
  html=replace(html,'  </header>','    <button class="soft" id="exit-book">返回课程</button>\n  </header>');
  html=html.replaceAll('src="icons/mark.svg"','src="data:image/png;base64,'+sources.get('icons/128.png').toString('base64')+'"');
  const nodes=[],stack=[['root',{},nodes]];
  for(const row of html.match(/<[^>]+>|[^<]+/g)){
    const children=stack.at(-1)[2];
    if(!row.startsWith('<')){if(row.trim())children.push(row);continue;}
    if(row.startsWith('</')){assert.equal(stack.pop()[0],row.slice(2,-1));continue;}
    const name=row.match(/^<([a-zA-Z0-9-]+)/)[1],attrs={};
    assert(!/^(script|iframe| object|embed|style|link)$/.test(name));
    for(const [,k,v] of row.matchAll(/\s+([a-zA-Z_:][-A-Za-z0-9_:.]*)(?:="([^"]*)")?/g)){
      assert(!/^on/.test(k));attrs[k]=v??'';
    }
    const n=[name,attrs,[]];children.push(n);
    if(!['br','img','input'].includes(name)&&!row.endsWith('/>'))stack.push(n);
  }
  assert.equal(stack.length,1);return nodes;
}
function review(){
  let s=file('src/review.js').replace(/^'use strict';\s*/,'').trim().replace(/;$/,'');
  s=between(s,'  const link=new URL','  let current=null');
  s=replace(s,'new PadFiles(','new PadDownloads(');
  s=between(s,'  const channel=','  const urls=','  const channel=null;\n');
  s=between(s,'    document.title=','    const p=pages[0]');
  s=between(s,'  async function resolveActive','  async function select','  async function resolveActive(item){return item;}\n');
  s=between(s,"      link.searchParams.set('lesson'","      show('lesson',true);");
  s=replace(s,"link.searchParams.delete('lesson');history.replaceState(null,'',link);",'');
  s=replace(s,"$('remove').disabled=busy||current.active;$('change').disabled=busy||current.active;",
    "$('remove').disabled=busy||current.active||!!current.snapshot;$('change').disabled=busy||current.active||!!current.snapshot;");
  s=replace(s,'action.disabled=busy||current.active;', 'action.disabled=busy||current.active||!!current.snapshot;');
  s=replace(s,"$('restore-all').disabled=busy||current.active;","$('restore-all').disabled=busy||current.active||!!current.snapshot;");
  s=replace(s,"$('export').disabled=!kept.length||busy||current.active;","$('exit-book').disabled=busy;$('export').disabled=!kept.length||busy||current.active;");
  s=replace(s,"if(!current?.active||busy","if(!book.open||!current?.active||busy");
  s=between(s,"  window.addEventListener('pageshow'","  setInterval(async()=>");
  s=replace(s,"  init(requested,auto).catch(failure);",
   "  closeBook=()=>{release();clearViewer();if(!busy)files.clear();};\n  book.addEventListener('cancel',e=>{if(busy||loading)e.preventDefault();});\n  return (id,run)=>init(id,run).catch(failure);");
  s=replace(s,"else if(state==='pending')setStatus('已发起下载，'+details+'请在下载列表核对，未保存时可手动重试。');",
    "else if(state==='pending')setStatus('PDF 已生成，'+details+(files.shareable?'可分享给笔记应用。':'可从下载列表打开。')+'若下载未开始，点「保存到本机」。','success');");
  return s;
}
function sourcesForScript(){
  const css=file('style.css').replaceAll(':root',':host')+'\n'+read('book.css');
  let lib=replace(read('library.js'),'__BOOK_STYLE__',JSON.stringify(css));
  lib=replace(lib,'__KEYE_VERSION__',JSON.stringify(version));
  lib=replace(lib,'__BOOK_DOM__',JSON.stringify(template()));
  lib=replace(lib,'__BOOK_CONTROLLER__',review());
  let live=between(file('src/record.js'),'  const msg=','  const jpeg=','  const msg=padAction;\n');
  live=between(live,'  chrome.runtime.onMessage.addListener','  PadDock.mount');
  let dock=replace(file('src/dock.js'),"        if(!chrome.runtime.id){suspend();return;}\n",'');
  dock=replace(dock,'chrome.storage.local.set({dockPosition:{side,level}})','Local.remember({side,level})');
  dock=between(dock,'    chrome.storage.onChanged.addListener','    addEventListener(\'pagehide\'',
    '    Local.position().then(preferences).catch(()=>{}).finally(resume);\n');
  let common=between(file('src/common.js'),'  async function call','  function error');
  common=replace(common,'document.getElementById(id)','PadLibrary.byId(id)');
  common=replace(common,'fileName,call,error','fileName,error');
  // 浏览器页面的 OPFS 与网页同源，因此脚本版只在内存中渐进构建 PDF。
  let out=between(file('src/export.js'),'  async function clearOldFiles','    if(size>96*1024*1024)','  async function target(size){\n');
  out=replace(out,'本机暂存空间不可用，请释放磁盘空间后重试。','选中课件超过 96 MB，请按章节分批导出。原图仍保留在历史课件里。');
  out=replace(out,'优先流式写入浏览器临时区。','仅在内存中组装用户要导出的文件。');
  return [file('src/bili.js'),file('src/media.js'),file('src/picker.js'),file('src/candidates.js'),
    file('src/updates.js'),file('src/update-ui.js'),replace(read('updates.js'),'__KEYE_VERSION__',JSON.stringify(version)),
    file('src/selection.js'),file('src/organize.js'),file('src/pdf.js'),read('vault.js'),read('storage.js'),common,out,lib,dock,live];
}
function generate(){
  const body=sourcesForScript().join('\n');
  const meta=[
    '// ==UserScript==','// @name         课页 Pad','// @namespace    https://github.com/Mknecar/KeYe','// @version      '+JSON.parse(file('manifest.json')).version,
    '// @description  在 B 站看课时多留候选图，课后自动去重并导出原图 PDF。',
    ...JSON.parse(file('manifest.json')).content_scripts[0].matches.map(x=>'// @match        '+x),
    '// @noframes','// @run-at       document-idle','// @sandbox      DOM','// @downloadURL  none','// @updateURL    none',
    ...['GM.getValue','GM.setValue','GM.deleteValue','GM.listValues','GM.xmlHttpRequest'].map(x=>'// @grant        '+x),
    '// @connect      api.github.com','// @connect      raw.githubusercontent.com',
    '// ==/UserScript==',''
  ].join('\n');
  const notices=['THIRD_PARTY_NOTICES.txt','licenses/MeowSaint-MIT.txt','licenses/xzynet-MIT.txt'].map(n=>file(n).replaceAll('*/','* /')).join('\n').replace(/\r\n?/g,'\n');
  // 将高频函数所在的内建对象绑定到局部变量，避免每个像素反复经过脚本沙箱的全局代理。
  const locals='Math,Number,Array,Object,String,Date,Promise,Map,Set,Uint8Array,Uint16Array,Int8Array,Int32Array,performance';
  const code=meta+"/*\n"+notices+"\n*/\n(("+locals+")=>{\n'use strict';\nif(window.top!==window.self)return;\n"+body+"\n})("+locals+");\n";
  new vm.Script(code,{filename:'课页Pad.user.js'});
  assert(!/(?:chrome\.runtime|chrome\.storage|chrome\.tabs|chrome\.downloads|nativeMessaging|GM_xmlhttpRequest|unsafeWindow|\.playbackRate\s*=(?!=)|\.currentTime\s*=(?!=)|\bfetch\s*\(|navigator\.clipboard|\.innerHTML\s*=|eval\()/.test(code));
  return code;
}
if(require.main===module){
  const output=path.join(root,'userscript','KeYe.user.js');
  fs.mkdirSync(path.dirname(output),{recursive:true});
  const code=generate();
  if(process.argv.includes('--check'))assert.equal(fs.readFileSync(output,'utf8').replaceAll('\r\n','\n'),code);
  else fs.writeFileSync(output,code);
  console.log('KeYe.user.js',Buffer.byteLength(code),'bytes');
}
module.exports={generate};
