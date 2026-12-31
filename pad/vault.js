'use strict';
// 档案和每课一把的密钥保存在脚本管理器。站点数据库只存无语义的随机编号、IV 和密文。
// www 与 m 的站点空间相互独立。缓存被清理或存储不可用时不可恢复，优先导出 PDF。
const PadVault=(()=>{
  const encoder=new TextEncoder(),dbName='keye-capture-v1',table='assets';
  const secret=id=>'ky1.k.'+id;
  const slots=new Map();
  const inactive='本机图片缓存不可用，请在普通窗口中打开课程，并检查站点存储空间。';
  const missing='找不到这张原图。请回到录课时的站点和浏览器，若站点数据已清除，请使用已导出的 PDF。';
  let connection=null;
  const keys=new Map();
  function open(){
    if(connection)return connection;
    const load=new Promise((resolve,reject)=>{
      let ended=false;
      const fail=()=>{if(!ended){ended=true;reject(Error(inactive));}};
      const q=indexedDB.open(dbName,1);
      const limit=setTimeout(fail,7000);
      q.onblocked=q.onerror=()=>{clearTimeout(limit);fail();};
      q.onupgradeneeded=()=>{
        if(ended){q.transaction.abort();return;}
        if(!q.result.objectStoreNames.contains(table))q.result.createObjectStore(table);
      };
      q.onsuccess=()=>{
        clearTimeout(limit);
        const db=q.result;
        if(ended||!db.objectStoreNames.contains(table)){db.close();fail();return;}
        ended=true;
        db.onversionchange=()=>{db.close();connection=null;};
        db.onclose=()=>{connection=null;};
        resolve(db);
      };
    });
    connection=load;load.catch(()=>{if(connection===load)connection=null;});
    return load;
  }
  async function transaction(mode,apply){
    try{
      const db=await open();
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(table,mode);
        tx.onabort=()=>reject(tx.error||Error(inactive));
        tx.onerror=()=>{};
        let result;
        try{result=apply(tx.objectStore(table));}
        catch(e){try{tx.abort();}catch{}reject(e);return;}
        tx.oncomplete=()=>resolve(result?.result);
      });
    }catch(e){
      if(e.name==='QuotaExceededError')throw Error('本机存储已满，刚才保存的画面仍可导出。请先备份 PDF，再清理空间。');
      throw Error(inactive);
    }
  }
  async function keyFor(id){
    if(keys.has(id))return keys.get(id);
    const bytes=await GM.getValue(secret(id),null);
    if(!Array.isArray(bytes)||bytes.length!==32||!bytes.every(b=>Number.isInteger(b)&&b>=0&&b<=255))throw Error(missing);
    const raw=Uint8Array.from(bytes);
    try{
      const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
      keys.set(id,key);if(keys.size>4)keys.delete(keys.keys().next().value);
      return key;
    }finally{raw.fill(0);}
  }
  async function create(id){
    if(!crypto.subtle||typeof indexedDB==='undefined'||!isSecureContext)throw Error(inactive);
    await open();
    const raw=crypto.getRandomValues(new Uint8Array(32));
    try{
      await GM.setValue(secret(id),Array.from(raw));
      await keyFor(id);
    }catch(e){
      await GM.deleteValue(secret(id)).catch(()=>{});
      throw Error('未能在脚本管理器里创建本节密钥，未开始记录。');
    }finally{raw.fill(0);}
    return {version:1,origin:location.origin};
  }
  function params(iv,record,kind){
    return {name:'AES-GCM',iv,tagLength:128,additionalData:encoder.encode(['keye1',location.origin,record.id,record.slot,kind].join('|'))};
  }
  async function seal(key,row,blob,kind){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=new Uint8Array(await crypto.subtle.encrypt(params(iv,row,kind),key,await blob.arrayBuffer()));
    const packet=new Uint8Array(iv.length+data.length);
    packet.set(iv);packet.set(data,iv.length);return packet.buffer;
  }
  async function put(row,image,thumb){
    const key=await keyFor(row.lesson);row.slot=crypto.randomUUID();
    const [full,small]=await Promise.all([seal(key,row,image,'f'),seal(key,row,thumb,'s')]);
    await transaction('readwrite',s=>{s.add(full,row.slot);s.add(small,row.slot+'.s');});
    rememberRow(row);
  }
  function rememberRow(row){
    slots.set(row.id,{id:row.id,lesson:row.lesson,slot:row.slot});
  }
  function remember(doc){
    if(doc?.vault?.version!==1||doc.vault.origin!==location.origin)return;
    for(const row of doc.rows)if(row.slot)rememberRow(row);
  }
  async function read(id,small){
    const row=slots.get(id);if(!row)return null;
    const packet=await transaction('readonly',s=>s.get(row.slot+(small?'.s':'')));
    if(!packet||!Number.isSafeInteger(packet.byteLength)||packet.byteLength<32||packet.byteLength>(small?4000000:32000000))throw Error(missing);
    const key=await keyFor(row.lesson);
    try{
      const body=new Uint8Array(packet);
      const bytes=await crypto.subtle.decrypt(params(body.subarray(0,12),row,small?'s':'f'),key,body.subarray(12));
      const raw=new Uint8Array(bytes);
      if(raw[0]!==255||raw[1]!==216||raw.at(-1)!==217)throw Error();
      return new Blob([bytes],{type:'image/jpeg'});
    }catch{throw Error('这张课件的缓存校验未通过，已停止读取。其他记录不受影响。');}
  }
  async function discard(rows){
    if(!rows.length)return;
    await transaction('readwrite',s=>{
      for(const r of rows){
        if(!r.slot)continue;
        s.delete(r.slot);s.delete(r.slot+'.s');
      }
    });
    for(const row of rows)slots.delete(row.id);
  }
  async function remove(doc){
    if(doc.vault.origin!==location.origin)throw Error('请在录制时的站点管理这节课。');
    await discard(doc.rows);await GM.deleteValue(secret(doc.id));keys.delete(doc.id);
  }
  return {create,put,read,remember,remove,discard};
})();
