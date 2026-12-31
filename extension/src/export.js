'use strict';
/* 沿用 XJTU 的逐页 PDF 写入器，源 JPEG 不重编码。优先流式写入浏览器临时区。 */
const CoursePDF=(()=>{
  async function clearOldFiles(dir){
    // 页面意外关闭可能留下未完成的临时输出，只清理插件自己的旧暂存文件。
    for await (const [name,entry] of dir.entries()){
      if(entry.kind!=='file'||!/^paper-[0-9a-f-]+\.tmp$/.test(name))continue;
      const file=await entry.getFile();
      if(Date.now()-file.lastModified>86400000)await dir.removeEntry(name).catch(()=>{});
    }
  }
  async function target(size){
    if(navigator.storage?.getDirectory)try{
      const root=await navigator.storage.getDirectory();
      const dir=await root.getDirectoryHandle('pdf-staging',{create:true});
      await clearOldFiles(dir);
      const name='paper-'+crypto.randomUUID()+'.tmp';
      const handle=await dir.getFileHandle(name,{create:true});
      let writer=await handle.createWritable();
      let chunks=[],held=0;
      async function flush(){
        if(held){await writer.write(new Blob(chunks));chunks=[];held=0;}
      }
      return {
        async put(chunk){chunks.push(chunk);held+=chunk.length;if(held>2*1024*1024)await flush();},
        async finish(){await flush();await writer.close();writer=null;const file=await handle.getFile();return file.slice(0,file.size,'application/pdf');},
        async clear(){if(writer)await writer.abort().catch(()=>{});await dir.removeEntry(name).catch(()=>{});}
      };
    }catch(e){if(e.name==="QuotaExceededError")throw e;}
    if(size>96*1024*1024)throw Error('本机暂存空间不可用，请释放磁盘空间后重试。');
    const chunks=[];
    return {put:b=>chunks.push(b),finish:()=>new Blob(chunks,{type:'application/pdf'}),clear:()=>{chunks.length=0;}};
  }
  async function check(blob){
    const tail=await blob.slice(-96).text();
    if(blob.size<150||await blob.slice(0,5).text()!=='%PDF-'||!tail.endsWith('%%EOF'))throw Error('导出文件不完整，课件仍在本机。');
    const start=Number(/startxref\s+(\d+)/.exec(tail)?.[1]);
    if(!(start>0&&start<blob.size)||await blob.slice(start,start+4).text()!=='xref')throw Error('PDF 文件索引不完整，课件仍在本机。');
  }
  async function prepare(pages,onProgress,read=page=>Local.jpeg(page.id)){
    if(!pages.length)throw Error('还没有可导出的页面。');
    if(pages.some(p=>!(p.w>0&&p.h>0)))throw Error('部分页面尺寸异常，请检查后重试。');
    let targetFile;
    try{
      targetFile=await target(pages.reduce((n,p)=>n+(p.assetBytes||0),0));
      let count=0;
      await writePDF(pages,{layout:'single',timestamps:false,bookmarks:false,
        readImage:async page=>{
          const bytes=await read(page);
          if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('第 '+(count+1)+' 张图片不完整，请移出后重试。');
          onProgress?.(++count,pages.length);return bytes;
        },
        write:targetFile.put
      });
      const blob=await targetFile.finish();
      await check(blob);
      return {blob,clear:targetFile.clear};
    }catch(e){await targetFile?.clear();throw e;}
  }
  return {prepare};
})();
