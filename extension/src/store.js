'use strict';
/* 内容脚本不访问网页的数据库。课次、页面与 JPEG 只在扩展源的 IndexedDB 内保存。 */
const Local = (()=>{
  let opening;
  function open(){
    if(!opening)opening=new Promise((resolve,reject)=>{
      const req=indexedDB.open('keye-course-pages',1);
      req.onupgradeneeded=()=>{
        const db=req.result;
        const sessions=db.createObjectStore('sessions',{keyPath:'id'});
        sessions.createIndex('tab','tabId');sessions.createIndex('date','updated');
        const pages=db.createObjectStore('pages',{keyPath:'id'});
        pages.createIndex('lesson','lesson');
        db.createObjectStore('assets',{keyPath:'id'});
      };
      req.onsuccess=()=>{
        const db=req.result;
        db.onversionchange=()=>{db.close();opening=null;};
        resolve(db);
      };
      req.onblocked=()=>reject(Error('关闭旧版课页窗口后重试。'));
      req.onerror=()=>reject(req.error);
    }).catch(e=>{opening=null;throw e;});
    return opening;
  }
  async function tx(names,mode,fn){return PPTPageStore.transaction(await open(),names,mode,fn);}
  function get(id){
    return tx(['sessions'],'readonly',t=>{
      const req=t.objectStore('sessions').get(id);
      return ()=>req.result;
    });
  }
  function list(){
    return tx(['sessions'],'readonly',t=>{
      const q=t.objectStore('sessions').index('date').getAll();
      return ()=>q.result.reverse().filter(s=>s.count||s.active);
    });
  }
  function ordered(a,b){
    return a.part-b.part||a.sourceTime-b.sourceTime||a.seq-b.seq;
  }
  function pages(id){
    return tx(['pages'],'readonly',t=>{
      const q=t.objectStore('pages').index('lesson').getAll(id);
      return ()=>q.result.sort(ordered);
    });
  }
  async function start({bvid,title,section,part},tabId,docId) {
    const at=Date.now(), session={id:crypto.randomUUID(),tabId,docId,bvid,title,section,part,firstPart:part,lastPart:part,
      active:true,created:at,updated:at,bytes:0,count:0,lastPage:null,error:''};
    await tx(['sessions'],'readwrite',t=>{
      const store=t.objectStore('sessions'),r=store.index('tab').getAll(tabId);
      r.onsuccess=()=>{
        for(const item of r.result)if(item.active)store.put({...item,active:false,ended:at});
        store.add(session);
      };
    });
    return session;
  }
  function bytesFromURL(url){
    const prefix='data:image/jpeg;base64,';
    if(typeof url!=='string'||!url.startsWith(prefix)||url.length>30*1024*1024)throw Error('截图编码或大小不受支持。');
    const raw=atob(url.slice(prefix.length));
    if(raw.charCodeAt(0)!==255||raw.charCodeAt(1)!==216||raw.charCodeAt(raw.length-1)!==217)
      throw Error('截图数据不完整。');
    const data=new Uint8Array(raw.length);
    for(let k=0;k<raw.length;k++)data[k]=raw.charCodeAt(k);
    return new Blob([data],{type:'image/jpeg'});
  }
  async function commit(id,tabId,docId,p,source,thumb) {
    if(!Number.isSafeInteger(p.seq)||p.seq<1||!Number.isSafeInteger(p.part)||p.part<1||
       !Number.isFinite(p.sourceTime)||p.sourceTime<0||!Number.isInteger(p.w)||!Number.isInteger(p.h)||
       Math.min(p.w,p.h)<1||Math.max(p.w,p.h)>16384)throw Error('这次截图的尺寸或时间无效。');
    const asset={id:id+'-'+p.seq,image:bytesFromURL(source),thumbnail:bytesFromURL(thumb)};
    const size=PPTPageStore.assetSize(asset);
    let result;
    await tx(['sessions','pages','assets'],'readwrite',t=>{
      const sessions=t.objectStore('sessions'),pages=t.objectStore('pages'),assets=t.objectStore('assets');
      const sq=sessions.get(id),pq=pages.get(asset.id);
      pq.onsuccess=()=>{
        const s=sq.result, old=pq.result;
        if(!s||s.tabId!==tabId||s.docId!==docId||!s.active)return;
        const record={...p,id:asset.id,lesson:id,assetBytes:size,learningExcluded:!!old?.learningExcluded};
        pages.put(record);assets.put(asset);
        s.count+=old?0:1;s.bytes+=size-(old?.assetBytes||0);s.updated=Date.now();s.lastPage=asset.id;
        s.firstPart=Math.min(p.part,s.firstPart);s.lastPart=Math.max(p.part,s.lastPart);
        s.lastTime=p.sourceTime;
        sessions.put(s);result=s;
      };
    });
    if(!result)throw Error('本节记录已结束，已保存的页面仍可导出。');
    return result;
  }
  async function end(id,tabId,docId,reason='',stats){
    let record;
    await tx(['sessions'],'readwrite',t=>{
      const store=t.objectStore('sessions'),req=store.get(id);
      req.onsuccess=()=>{
        const s=req.result;
        if(!s||s.tabId!==tabId||(docId&&s.docId!==docId))return;
        if(s.active){
          s.active=false;s.ended=s.updated=Date.now();s.error=reason;s.stats=stats;
          if(s.count)store.put(s);else store.delete(s.id);
        }
        record=s;
      };
    });
    return record;
  }
  async function forTab(tabId){
    return tx(['sessions'],'readonly',t=>{
      const q=t.objectStore('sessions').index('tab').getAll(tabId);
      return ()=>q.result.filter(s=>s.active);
    });
  }
  async function remove(id){
    let done=false;
    await tx(['sessions','pages','assets'],'readwrite',t=>{
      const sessions=t.objectStore('sessions'),pages=t.objectStore('pages'),assets=t.objectStore('assets');
      const q=sessions.get(id);
      q.onsuccess=()=>{
        if(!q.result||q.result.active)return;
        const ids=pages.index('lesson').getAllKeys(id);
        ids.onsuccess=()=>{for(const key of ids.result){pages.delete(key);assets.delete(key);}sessions.delete(id);done=true;};
      };
    });
    if(!done)throw Error('记录还在进行或已移除，请刷新后重试。');
  }
  async function exclude(updates){await PPTPageStore.learning(await open(),updates);}
  // 不改旧课次。只在当前课次首次打开时一次性标记可恢复的候选，跨窗口也只做一次。
  async function markSelection(id,choices){
    await tx(['sessions','pages'],'readwrite',t=>{
      const sessions=t.objectStore('sessions'),pages=t.objectStore('pages');
      const request=sessions.get(id);
      request.onsuccess=()=>{
        const s=request.result;
        if(!s||s.active||s.error||s.selectionDone||s.stats?.pageChoice!==1)return;
        const query=pages.index('lesson').getAll(id);
        query.onsuccess=()=>{
          const rows=query.result;
          if(rows.length!==s.count||rows.some(p=>p.learningExcluded))return;
          const affected=rows.filter(p=>!p.manual&&['navigation','animation','progress','duplicate'].includes(choices.get(p.id)));
          if(affected.length>=rows.length)return;
          for(const p of affected)pages.put({...p,learningExcluded:true,selectionReason:choices.get(p.id)});
          sessions.put({...s,selectionDone:true,initialFolded:affected.length});
        };
      };
    });
  }
  async function image(id,thumb=false){
    const db=await open();return thumb?PPTPageStore.thumbnail(db,id):(await PPTPageStore.asset(db,id)).image;
  }
  async function jpeg(id){return PPTPageStore.imageBytes(await open(),id);}
  return {get,list,pages,start,commit,end,forTab,remove,exclude,markSelection,image,jpeg,ordered};
})();
