'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const sources={get:n=>fs.readFileSync(path.join(__dirname,'../extension',n),'utf8').replaceAll('\r\n','\n')};
const env=vm.runInNewContext('(()=>{'+sources.get('src/selection.js')+'\n'+sources.get('src/organize.js')+
  '\nreturn {O:PadOrganize,H:typeof HandSelection==="undefined"?null:HandSelection,M:MotionSteps};})()');
test('新记录默认手图精选，保留普通精简选项',()=>{
  assert.match(sources.get('popup.html'),/<option value="curated">手图精选<\/option>[\s\S]*value="normal"/);
  assert.match(sources.get('src/dock.js'),/let density='curated'/);
  assert.match(sources.get('src/record.js'),/if\(config\.density!=='normal'\)this\.picker\.stats\.curated=1/);
  assert.match(sources.get('src/review.js'),/PadOrganize.chooseFor\(s.stats,/);
});
test('只给显式标记的新记录做第二轮，不修改旧记录或多留模式',()=>{
  assert.equal(env.O.wantsHand({curated:1,pageChoice:1}),true);
  for(const s of [{},null,{pageChoice:1},{curated:1},{pageChoice:1,curated:'1'}])
    assert.equal(env.O.wantsHand(s),false);
});
function slide(id,lines,options={}){
  const px=new Uint8ClampedArray(640*360*4).fill(255);
  for(const [left,top,w,h,r=12,g=12,b=12] of [[57,12,170,5,23,66,130],[46,80,156,6],[46,94,200,4],...lines]){
    for(let y=top;y<top+h;y++)for(let x=left;x<left+w;x++)px.set([r,g,b,255],4*(640*y+x));
  }
  return {p:{id,w:1920,h:1080,part:1,family:id,sourceTime:id,...options},px,f:env.M.describe(px)};
}
function fold(...items){
  const choices=new Map(),run=env.H.begin(choices);
  for(const t of items)run.add(t);
  run.finish();return [...choices.keys()];
}
function heading(id,time,options={}){
  const t=slide(id,[],{sourceTime:time,...options});
  t.px.fill(255,4*640*38);
  t.f=env.M.describe(t.px);
  return t;
}
test('只有页眉的过渡图可以等待较慢出现的完整正文，不能跨集或越过手选图',()=>{
  const answer=slide(3,[[96,161,155,16]],{sourceTime:89});
  assert.deepEqual(fold(heading(1,10),heading(2,18),answer).sort(),[1,2]);
  for(const opt of [{part:2},{manual:true},{learningExcluded:true},{w:1280}]){
    assert.deepEqual(fold(heading(1,10),slide(2,[[96,161,155,16]],{sourceTime:89,...opt})),[]);
  }
  const other=heading(1,10);other.px.fill(255,0,4*640*16);
  other.px.fill(5,4*640*22,4*640*25);other.f=env.M.describe(other.px);
  assert.deepEqual(fold(other,answer),[]);
});
test('含单独笔迹或条件的图不能当作空标题，间隔大时不跨越换题',()=>{
  const answer=slide(4,[[90,145,147,11]],{sourceTime:120});
  assert.deepEqual(fold(slide(1,[[65,145,18,3,221,4,4]]),answer),[]);
  assert.deepEqual(fold(heading(1,10),slide(2,[[65,145,18,3,221,4,4]],{manual:true}),answer),[]);
  assert.deepEqual(fold(heading(1,140),answer),[]);
});
const block=[[43,185,133,6],[43,200,158,5],[43,220,96,4]];
test('预选阶段就被擦掉的红笔能追回，完整括线不重复保留半截',()=>{
  const red=[213,12,16],base=[52,107,44,2,...red],extra=[94,101,2,8,...red],other=[117,136,2,35,...red];
  const all=[slide(1,[base,[52,102,2,6,...red]]),slide(2,[base,[52,102,2,6,...red],extra]),
    slide(3,[other,[117,136,30,2,...red]]),slide(4,[])];
  const notes=env.H.annotations(),choices=new Map([[1,'progress'],[2,'animation'],[3,'animation']]);
  for(const t of all)notes.add(t.p,t.px);
  notes.finish(choices);
  assert.deepEqual([...choices.keys()],[1]);
});
test('红色动画小球、横向信号线和分离的粗色块不冒充独立笔记',()=>{
  const notes=env.H.annotations(),choices=new Map();
  for(let i=1;i<=8;i++){
    const page=slide(i,[[40+i*23,140,16,16,210,8,9],[92,206,110,2,225,1,14],[405,146,51,8,211,17,23]]);
    notes.add(page.p,page.px);if(i<8)choices.set(i,'animation');
  }
  notes.finish(choices);
  assert.equal(choices.size,7);
});
test('一页逐行揭示，只有整段被后图盖全才折叠',()=>{
  assert.deepEqual(fold(slide(1,[]),slide(2,block)),[1]);
  for(const mark of [[39,116,3,2],[64,112,7,2],[100,104,4,4,217,38,17],[40,168,3,24,42,87,168],[278,191,5,5,38,143,96]])
    assert.deepEqual(fold(slide(1,[mark]),slide(2,block)),[]);
});
test('遇到换集、回退、长间隔、换清晰度、手选、已移出时停止跨图比较',()=>{
  for(const opt of [{part:2},{sourceTime:.5},{sourceTime:60},{w:1280},{manual:true},{learningExcluded:true}])
    assert.deepEqual(fold(slide(1,[]),slide(2,block,opt)),[]);
  assert.deepEqual(fold(slide(1,[],{manual:true}),slide(2,block)),[]);
});
test('独立的红笔、颜色重写、同一行换数字都保留，不能串联抵消',()=>{
  const a=[70,170,8,8,212,0,0],b=[85,170,8,8,212,0,0];
  assert.deepEqual(fold(slide(1,[a]),slide(2,[a,b]),slide(3,[b])),[]);
  assert.deepEqual(fold(slide(1,[[73,101,3,4]]),slide(2,[[73,101,3,4,232,0,0],...block])),[]);
});
test('题目里重复画线在推导补全后可收起，独立的负号、换字、括号和波形仍受保护',()=>{
  const pen=[214,14,12],bars=[[48,88,28,1,...pen],[96,88,38,1,...pen],[67,102,42,1,...pen]];
  const clean=slide(2,block);
  assert.deepEqual(fold(slide(1,bars),clean),[1]);
  for(const extra of [[60,145,12,2,...pen],[37,89,2,13,...pen],[156,86,2,2],[114,94,5,3,249,249,249],[40,105,60,3,27,58,180]]){
    assert.deepEqual(fold(slide(1,[...bars,extra]),clean),[]);
  }
});
test('音视频压缩噪声不能放行变号、增删点、换色与挪动时钟边沿',()=>{
  const from=slide(1,block);
  for(const change of [[99,90,2,2],[62,214,8,2],[97,95,2,2,211,15,10],[28,179,1,19,44,61,184]])
    assert.deepEqual(fold(from,slide(2,[...block,change])),[]);
});
test('两张标红格子图之间的独立数字变化不能被当成指针',async()=>{
  const a=slide(1,[[100,206,18,17,226,25,24],[104,211,2,10]]);
  const b=slide(2,[[100,206,18,17,226,25,24],[107,211,3,9]]);
  assert.equal(await env.H.cursor(a,b,{}),0);
});
