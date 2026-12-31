'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'../extension/src',n+'.js'),'utf8');
const K=vm.runInThisContext('(()=>{'+read('media')+'\n'+read('picker')+'\nreturn KeYe;})()');
const paper=()=>{
  const p=new Uint8ClampedArray(K.W*K.H*4).fill(255);
  for(let y=52;y<124;y++)for(let x=150;x<245;x++)p.set([56,98,198],4*(y*K.W+x));
  return p;
};
const mark=(pixels,dx=0)=>{
  for(let i=0;i<22;i++)pixels.set([198,56,72],4*((83-Math.abs(i-7))*K.W+i+164+dx));
  return pixels;
};
test('蓝底等明度红笔能形成候选，擦除也可分辨',()=>{
  const a=K.describe(paper()),b=K.describe(mark(paper()));
  for(const [x,y] of [[a,b],[b,a]])assert.equal(K.compare(x,y,null,true).same,false);
});
test('相同笔迹、孤立噪点和忽略区不会添加候选',()=>{
  const x=paper(),a=K.describe(x),b=paper();b.set([198,56,72],4*(70*K.W+160));
  assert(K.compare(a,K.describe(x),null,true).same);
  assert(K.compare(a,K.describe(b),null,true).same);
  const mask=new Uint8Array(K.W*K.H);
  for(let y=52;y<124;y++)mask.fill(1,y*K.W+150,y*K.W+245);
  assert.equal(K.compare(K.describe(x,mask),K.describe(mark(paper()),mask),mask,true).same,true);
});
