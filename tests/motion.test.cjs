'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const sources={get:n=>fs.readFileSync(path.join(__dirname,'../extension',n),'utf8').replaceAll('\r\n','\n')};
const {SheetChoice:S,MotionSteps:M}=vm.runInThisContext('(()=>{'+sources.get('src/selection.js')+'\n'+sources.get('src/organize.js')+'\nreturn {SheetChoice,MotionSteps:typeof MotionSteps==="undefined"?null:MotionSteps};})()');
const dark=[20,20,20],blue=[64,107,203],red=[218,26,38],white=[255,255,255];
function box(p,x,y,w,h,c=dark){
 for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)p.set(c,4*(j*640+i));
 return p;
}
function words(p,x,y,n,c){
 for(let i=0;i<n;i++){box(p,x+8*i,y,2,11,c);box(p,x+8*i,y+4,6,2,c);}return p;
}
function wave(n,reverse=false){
 const p=new Uint8ClampedArray(640*360*4).fill(255);
 words(p,164,10,25,blue);words(p,70,90,42);words(p,70,128,28);
 for(let i=0;i<n;i++){
  const x=reverse?510-i*22:120+i*22;
  box(p,x,190,2,26,blue);box(p,reverse?x-22:x,190+24*(i%2),24,2,blue);
 }
 return p;
}
function choose(rows,meta=[],excluded=new Map()){
 const driver=M?.begin();
 if(driver)rows.forEach((p,i)=>{
   const row={id:i+1,part:1,w:1920,h:1080,sourceTime:i+1,...meta[i]};
   driver.add(row,p,S.measure(p));
 });
 driver?.finish(excluded);
 return rows.map((_,i)=>i+1).filter(id=>!excluded.has(id));
}
test('时钟持续往任意方向补全，保留真正画完的那一张',()=>{
 for(const reverse of [false,true])assert.deepEqual(choose([2,3,5,8].map(n=>wave(n,reverse))),[4]);
});
test('半路结束保留当前最完整一页，不能指向已经移出的终点',()=>{
 assert.deepEqual(choose([wave(3),wave(5),wave(7)],[],new Map([[3,'animation']])),[2]);
});
test('独立改动的笔画与方波补全并存，两个结果都留',()=>{
 for(const change of [
   p=>box(p,186,94,3,9),p=>box(p,103,89,3,4,white),p=>box(p,293,138,2,2),
   p=>box(p,100,145,3,3,red),p=>box(p,176,76,3,8,blue),p=>box(p,178,9,5,4,white),
   p=>box(p,164,194,2,10,white),p=>box(p,142,190,2,26,white),
   p=>box(p,440,228,2,17),p=>words(p,220,252,9,red)
 ]){
   const a=change(wave(4)),b=wave(8);
   assert.deepEqual(choose([a,b]),[1,2]);
 }
});
test('分集、手动保留、手动排除和尺寸切换截断历史比较',()=>{
 for(const row of [{part:2},{manual:true},{learningExcluded:true},{w:1280,h:720}]){
   assert.deepEqual(choose([wave(2),wave(5),wave(7)],[{},row]),[1,2,3]);
 }
});
test('画面外暗底和没有时钟的普通文本不凭页数收起',()=>{
 const a=wave(0),b=words(wave(0),289,180,9);
 assert.deepEqual(choose([a,b]),[1,2]);
 assert.deepEqual(choose([wave(3),wave(6)].map(a=>box(a,0,50,640,130))),[1,2]);
});
function withNumber(n){
 return box(box(wave(n),400,260,7,2,red),406,260,2,9,red);
}
test('波形图里，红色数字末尾加小数点不是画勾的笔尾',()=>{
 assert.deepEqual(choose([withNumber(4),box(withNumber(4),410,267,2,2,red)]),[1,2]);
});
test('新增方波同时补上数字前的红负号，原式和新式都保留',()=>{
 assert.deepEqual(choose([withNumber(4),box(withNumber(8),393,264,5,2,red)]),[1,2]);
});
test('画面中的两段批注，只有一个能确认为勾时保留两张',()=>{
 const a=withNumber(5),b=withNumber(5);
 for(let i=0;i<20;i++)box(b,77+i,82+i,2,2,red);
 box(b,410,267,2,2,red);
 assert.deepEqual(choose([a,b]),[1,2]);
});
test('红格的个数与位置是独立状态；相同状态有多张时只补回一张',()=>{
 const blocks=M?.highlights(),pictures=[0,1,1,2].map(n=>{
   const p=wave(0);
   for(let i=0;i<7;i++){box(p,200+20*i,216,20,18,i<n?red:[239,242,255]);box(p,208+20*i,219,2,11);}
   return p;
 });
 const removed=new Map([[2,'animation'],[3,'animation']]);
 pictures.forEach((p,i)=>blocks?.add({id:i+1,part:1,w:1500,h:900},p));
 blocks?.finish(removed);
 assert.equal(Number(removed.has(2))+Number(removed.has(3)),1);
});
test('只有一次取样的单错状态仍先落盘，不能被紧接的双错覆盖',()=>{
 const C=vm.runInThisContext('(()=>{'+['media','picker','candidates'].map(n=>sources.get('src/'+n+'.js')).join('\n')+'\nreturn PadCandidates;})()');
 let frame=0;const saved=[];
 const picker=new C({copy:()=>frame,keep:(p,k)=>saved.push(k),clock:()=>0});
 const grid=n=>{
   const p=wave(0);
   for(let i=0;i<8;i++){
     box(p,133+i*20,172,20,20,[56,93,158]);
     box(p,134+i*20,173,18,18,i<n?red:[244,244,244]);
     box(p,141+i*20,176,4,11,dark);
   }
   const out=new Uint8ClampedArray(320*180*4);
   for(let i=0;i<out.length/4;i++){
     const from=(2*(i%320)+1280*(i/320|0))*4;out.set(p.subarray(from,from+4),i*4);
   }
   return out;
 };
 for(const [n,t] of [[0,0],[0,.26],[1,.43],[2,.58],[2,.86]]){frame=n;picker.observe(grid(n),t,1);}
 picker.flush();
 assert.deepEqual(saved,[0,1,2]);
});
test('表格末格后来补齐，空格过程收起，格内已有符号或原值被改则保留',()=>{
 function table(last){
   const p=wave(0);words(p,70,165,22);
   for(let i=0;i<(last?7:6);i++){
     const x=220+20*i;
     box(p,x,198,21,21,blue);box(p,x+1,199,19,19,i===6?[251,220,232]:[241,244,252]);
     box(p,x+9,203,2,10);
   }
   return p;
 }
 const a=table(false),b=table(true);
 assert.deepEqual(choose([a,b]),[2]);
 assert.deepEqual(choose([box(table(false),350,210,3,2),b]),[1,2]);
 assert.deepEqual(choose([box(table(true),345,206,10,2),b]),[1,2]);
 assert.deepEqual(choose([a,box(table(true),106,129,2,10,white)]),[1,2]);
});
test('同一模板跨清晰度切换，常规选页和二次整理都不能穿过边界',async()=>{
 const src=['selection','organize'].map(n=>sources.get('src/'+n+'.js')).join('\n');
 const px=wave(5),ctx={drawImage(){},getImageData(){return {data:px};}};
 const app=vm.runInNewContext(src+'\nPadOrganize',{
  document:{createElement:()=>({getContext:()=>ctx})},createImageBitmap:async()=>({close(){}})
 });
 const pages=[1920,1280,1920].map((w,i)=>Object.freeze({w,h:w*9/16,id:i+1,family:i+1,part:9}));
 const result=await app.choose(pages,async id=>id);
 assert.equal(result.size,0);
 assert.deepEqual(pages.map(p=>p.part),[9,9,9]);
});
test('倒退和隔了两分钟的画面不合并',()=>{
 for(const time of [2,135])assert.deepEqual(choose([wave(3),wave(5)],[{sourceTime:7},{sourceTime:time}]),[1,2]);
});
function serial(n,x,bits){
 const p=wave(0);
 for(let i=0;i<n;i++){
   box(p,123+i*24,46,2,26,blue);box(p,123+i*24,46+24*(i%2),26,2,blue);
 }
 for(const start of [140,394]){
   box(p,start,135,66,125,blue);box(p,start+2,137,62,121,white);
 }
 box(p,205,193,189,2,blue);
 for(const [j,c] of [...bits].entries()){
  box(p,x+j*9,190,6,9);
  if(c==='0')box(p,x+j*9+2,192,2,5,white);
 }
 return p;
}
test('串行线上仅仅出现三组不同数字不算运动证据',()=>{
 const p=[serial(3,360,'1010'),serial(5,337,'0110'),serial(8,309,'0011')];
 assert.deepEqual(choose(p),[1,2,3]);
 assert.deepEqual(choose([...p,serial(9,0,'')]),[1,2,3,4]);
});
test('百叶窗着色跨越两次错误示例，自动收起条纹而保留真正的单错版',()=>{
 function draw(fill){
   const p=wave(0);words(p,90,130,19);
   for(let j=0;j<6;j++){
     const x=183+20*j;
     box(p,x,218,21,21,blue);box(p,x+1,219,19,19,j===4?red:[244,245,249]);
     if(!j&&fill)for(let y=219;y<238;y++)if(!fill.partial||!(y%3))box(p,x+1,y,19,1,red);
     box(p,x+9,223,3,10,dark);
   }
   return p;
 }
 const d=M.highlights(),excluded=new Map([[1,'animation']]);
 [draw(null),draw({partial:true}),draw({})].forEach((px,i)=>d.add({id:i+1,part:1,w:1920,h:1080},px));
 d.finish(excluded);
 assert.deepEqual([...excluded.keys()],[2]);
 const short=M.highlights(),partial=new Map([[1,'animation']]);
 [draw(null),draw({partial:true})].forEach((px,i)=>short.add({id:i+1,part:1,w:1920,h:1080},px));
 short.finish(partial);assert.equal(partial.has(1),false);
});
test('条纹着色与独立文字同步变化时，文字所在原图不丢',()=>{
 const d=M.highlights(),excluded=new Map();
 const a=wave(0);
 box(a,289,219,19,19,red);box(a,297,223,3,10);
 const b=words(a.slice(),125,275,23),c=a.slice();
 for(let y=219;y<238;y+=3)box(b,180,y,19,1,red);
 box(c,180,219,19,19,red);box(c,188,223,3,10);
 [a,b,c].forEach((px,i)=>d.add({id:i+1,part:1,w:1920,h:1080},px));d.finish(excluded);
 assert.equal(excluded.size,0);
});
test('一组颜色相同的格子应优先保护字形完全展开的版本',()=>{
 const a=wave(0),b=wave(0);
 box(a,260,180,20,20,red);box(b,260,180,20,20,red);
 for(let y=181;y<200;y+=4)box(a,260,y,20,1,white);
 for(const p of [a,b])box(p,267,184,4,12);
 const state=M.highlights(),gone=new Map([[2,'animation']]);
 [a,b].forEach((px,i)=>state.add({id:i+1,part:1,w:1920,h:1080},px));
 state.finish(gone);assert.equal(gone.has(2),false);
});
test('短位串和小数点附近的笔画本身不足以证明发生了串行动画',()=>{
 const short=[serial(3,303,'1'),serial(4,308,'10'),serial(7,351,'11'),serial(9,0,'')];
 assert.deepEqual(choose(short),[1,2,3,4]);
 const extra=box(short[2].slice(),89,123,2,2,red);
 assert.deepEqual(choose([short[0],short[1],extra,short[3]]),[1,2,3,4]);
});
