'use strict';
// 用内存适配器测试脚本和浏览器存储的边界。真实的导入、加解密和校验使用 Web Crypto。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const test=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto').webcrypto;
const code=['vault.js','storage.js'].map(n=>fs.readFileSync(path.join(__dirname,'../pad',n),'utf8')).join('\n');
const desktop='https://www.bilibili.com';
function harness(){
  const records=new Map(),cache=new Map();
  const GM={
    async setValue(k,v){records.set(k,structuredClone(v));},
    async getValue(k,f){return structuredClone(records.get(k)??f);},
    async deleteValue(k){records.delete(k);},
    async listValues(){return Array.from(records.keys());}
  };
  const db={
    objectStoreNames:{contains:n=>n==='assets'},
    transaction(){
      const tx={objectStore:()=>({
        get:key=>({result:structuredClone(cache.get(key))}),
        add:(v,key)=>{assert(!cache.has(key));cache.set(key,structuredClone(v));},
        delete:key=>cache.delete(key)
      })};
      queueMicrotask(()=>tx.oncomplete());
      return tx;
    }
  };
  const indexedDB={open(){
    const request={result:db};queueMicrotask(()=>request.onsuccess());return request;
  }};
  const load=(origin=desktop)=>vm.runInNewContext(code+'\nPadShelf',{
    indexedDB,GM,crypto,location:{origin},TextEncoder,Blob,atob,isSecureContext:true,setTimeout,clearTimeout,
    setInterval:(fn,ms)=>setInterval(fn,ms).unref()
  });
  return {load,records,cache};
}
const jpeg=k=>'data:image/jpeg;base64,'+Buffer.from([255,216,255,224,k,7,8,9,255,217]).toString('base64');
async function record(shelf){
  const {id}=await shelf.begin({part:1,title:'课堂示例'});
  for(const [seq,sourceTime] of [[1,7],[2,4],[3,11]]){
    await shelf.keep({id,page:{seq,part:1,sourceTime},image:jpeg(seq),thumb:jpeg(seq+50)});
  }
  await shelf.end({id,stats:{closedBy:'ended',pageChoice:1}});
  return id;
}
test('新课跨刷新按原片时间排序，目录里没有图片，按站点显示',async()=>{
  const {load,cache,records}=harness();
  const id=await record(load());
  assert.equal(cache.size,6);
  assert.ok([...cache.keys()].every(k=>!k.includes(id)));
  assert.ok([...cache.values()].every(v=>v.byteLength>10));
  assert.doesNotMatch(JSON.stringify([...records]),/data:image/);
  assert.equal((await load('https://m.bilibili.com').list()).length,0);
  const shelf=load(),rows=await shelf.pages(id);
  assert.deepEqual(Array.from(rows,r=>r.seq),[2,1,3]);
  assert.equal((await shelf.jpeg(rows[0].id))[4],2);
  assert.equal(new Uint8Array(await (await shelf.image(rows[0].id,true)).arrayBuffer())[4],52);
  await shelf.exclude([{id:rows[0].id,excluded:true}]);
  assert.equal((await load().pages(id))[0].learningExcluded,true);
  await shelf.remove(id);
  assert.equal(cache.size,0);
  assert.equal((await load().list()).length,0);
});
test('图片错位或丢失时给出提示，其他课程仍能读取',async()=>{
  const {load,cache}=harness();
  const a=await record(load()),b=await record(load()),s=load();
  const [row,other]=await s.pages(a);
  cache.set(row.slot,cache.get(other.slot));
  await assert.rejects(s.jpeg(row.id),/校验未通过/);
  cache.delete(other.slot);
  await assert.rejects(s.jpeg(other.id),/找不到这张原图/);
  assert.equal((await s.jpeg((await s.pages(b))[0].id))[4],2);
  await s.remove(a);
  assert.equal(cache.size,6);
});
test('更新后打开旧课件，保留当时折叠的页面和手动调整',async()=>{
  for(const adjusted of [false,true]){
    const {load,records}=harness(),s=load(),id=await record(s);
    const [first,second]=await s.pages(id);
    await s.markSelection(id,new Map([[first.id,'animation']]));
    if(adjusted)await s.exclude([{id:first.id,excluded:false},{id:second.id,excluded:true}]);
    const old=records.get('ky1.s.'+id);
    old.selectionRevision=5;
    const before=structuredClone(records),current=load();
    assert.equal((await current.get(id)).selectionDone,true);
    assert.deepEqual(Array.from(await current.pages(id),p=>p.learningExcluded),[!adjusted,adjusted,false]);
    assert.equal((await current.jpeg(first.id))[4],2);
    assert.deepEqual(records,before);
  }
});
