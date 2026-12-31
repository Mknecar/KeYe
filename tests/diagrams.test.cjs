'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=n=>fs.readFileSync(path.join(__dirname,'../extension/src',n+'.js'),'utf8');
const {DiagramSteps}=vm.runInThisContext('(()=>{'+read('selection')+'\n'+read('organize')+'\nreturn {DiagramSteps};})()');
function frame({dot=190,title=0,clock=false,text=false,signal=false,ack=false}={}){
  const px=new Uint8ClampedArray(640*360*4).fill(255);
  const box=(x,y,w,h,c)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)px.set(c,(640*j+i)*4);};
  const ink=[22,30,52],blue=[57,101,202],red=[250,12,16];
  for(let x=212;x<408;x+=16)box(x,12,9,14,blue);
  if(title){box(404,12,9,14,[255,255,255]);box(418,13,7,12,blue);}
  box(100,131,55,129,blue);box(448,131,55,129,blue);
  [151,187,232].forEach(y=>box(155,y,293,8,[215,195,205]));
  for(let y=-7;y<=7;y++)for(let x=-7;x<=7;x++)if(x*x+y*y<=49)box(dot+x,235+y,1,1,red);
  if(text)box(304,308,68,13,ink);
  if(signal)for(let i=0;i<4;i++)box(110+i*7,191,3,8,red);
  if(ack)for(let i=0;i<3;i++)box(512+i*9,183,3,10,ink);
  box(164,70,120,3,blue);box(284,70,3,clock?29:13,blue);
  return px;
}
function choose(rows){
  const folded=new Map(),d=DiagramSteps.begin(folded);
  rows.forEach((options,i)=>d.add({id:i,part:1,w:1920,h:1080,...options},frame(options)));
  d.finish();
  return rows.map((_,i)=>i).filter(i=>!folded.has(i));
}
test('同一连线上的光点合并，保留后出现的结论',()=>{
  assert.deepEqual(choose([{}, {dot:300}, {dot:372,text:true}]),[2]);
});
test('分集、手选和已移出页均为折叠边界',()=>{
  assert.deepEqual(choose([{}, {part:2}, {manual:true}, {}, {learningExcluded:true}, {}]),[0,1,2,3,4,5]);
});
test('标题改动保留两个阶段',()=>assert.deepEqual(choose([{}, {title:1}]),[0,1]));
test('短暂出现的 WAIT 类标注单独保留，设备框里的实心光点仍可折叠',()=>{
  const labels=DiagramSteps.sideLabels();
  const omit=new Map([[0,'progress'],[1,'progress'],[2,'progress'],[3,'progress']]);
  [{dot:126},{signal:true},{signal:true,clock:true},{dot:133,clock:true},{clock:true,text:true}].forEach((q,i)=>
    labels.add({id:i,part:1,w:1920,h:1080},frame(q)));
  labels.finish(omit);
  assert.deepEqual([...omit.keys()],[0,1,3]);
});
test('应答文字消失时，保留含有应答的一步',()=>{
  const labels=DiagramSteps.sideLabels(),omit=new Map([[0,'progress']]);
  [{ack:true},{text:true}].forEach((q,i)=>labels.add({id:i,part:1,w:1280,h:720},frame(q)));
  labels.finish(omit);
  assert.equal(omit.size,0);
});
