/* Derived from MeowSaint/XJTU-PPT-Capture-Extension v3.2.4 · MIT
 * Copyright (c) 2026 MeowSaint and contributors. See licenses/MeowSaint-MIT.txt. */
'use strict';
const PPTPageStore = (()=>{
  function transaction(db, stores, mode, action) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
      tx.onerror = tx.onabort = () => reject(tx.error || Error('本地保存已取消'));
      try { result = action(tx); } catch (error) { tx.abort(); reject(error); }
    });
  }
  function assetSize(asset) {
    return (asset?.image?.size || 0) + (asset?.thumbnail?.size || 0) + (asset?.sig?.byteLength || 0);
  }
  function assets(db, ids) {
    return transaction(db, ['assets'], 'readonly', tx => {
      const requests = ids.map(id => tx.objectStore('assets').get(id));
      return () => requests.map(request => request.result);
    });
  }
  async function asset(db, id) {
    const [result] = await assets(db, [id]);
    if (!result?.image) throw Error('这张截图的图片不可用，请重新提取');
    return result;
  }
  function blob(canvas, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(Error('图片编码失败，请重试')), 'image/jpeg', quality));
  }
  async function makeThumbnail(source, width, height) {
    const canvas = document.createElement('canvas'), ratio = Math.min(1, 320 / width);
    canvas.width = Math.max(1, Math.round(width * ratio)); canvas.height = Math.max(1, Math.round(height * ratio));
    try { canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height); return await blob(canvas, 0.8); }
    finally { canvas.width = canvas.height = 0; }
  }
  async function encode(canvas) {
    const [image, thumbnail] = await Promise.all([blob(canvas, 0.95), makeThumbnail(canvas, canvas.width, canvas.height)]);
    return {image, thumbnail};
  }
  async function thumbnail(db, id) {
    const record = await asset(db, id);
    if (record.thumbnail) return record.thumbnail;
    const bitmap = await createImageBitmap(record.image);
    let small;
    try { small = await makeThumbnail(bitmap, bitmap.width, bitmap.height); }
    finally { bitmap.close(); }
    await transaction(db, ['assets', 'pages'], 'readwrite', tx => {
      const request = tx.objectStore('assets').get(id), page = tx.objectStore('pages').get(id);
      page.onsuccess = () => {
        if (!request.result) return;
        const next = {...request.result, thumbnail: small};
        tx.objectStore('assets').put(next);
        if (Number.isFinite(page.result?.assetBytes)) tx.objectStore('pages').put({...page.result, assetBytes: assetSize(next)});
      };
    });
    return small;
  }
  async function imageBytes(db, id) {
    let image = (await asset(db, id)).image;
    if (image.type !== 'image/jpeg') {
      const bitmap = await createImageBitmap(image), canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      try { canvas.getContext('2d').drawImage(bitmap, 0, 0); image = await blob(canvas, 0.95); }
      finally { bitmap.close(); canvas.width = canvas.height = 0; }
    }
    return new Uint8Array(await image.arrayBuffer());
  }
  function learning(db, updates) {
    return new Promise((resolve, reject) => {
      if (!Array.isArray(updates) || updates.some(item => !item || item.id == null || typeof item.excluded !== 'boolean')
        || new Set(updates.map(item => item.id)).size !== updates.length) { reject(Error('页面排除设置无效')); return; }
      const snapshot = updates.map(item => ({id: item.id, excluded: item.excluded}));
      const tx = db.transaction(['pages'], 'readwrite'), store = tx.objectStore('pages'), oldFlags = []; let failure;
      tx.oncomplete = () => resolve(oldFlags);
      tx.onerror = tx.onabort = () => reject(failure || tx.error || Error('页面排除设置未能保存'));
      const abort = error => { failure = error; tx.abort(); };
      try {
        snapshot.forEach((item, index) => {
          const read = store.get(item.id);
          read.onsuccess = () => {
            try {
              if (!read.result) throw Error('页面已不存在，请刷新后重试');
              oldFlags[index] = {id: item.id, excluded: read.result.learningExcluded === true};
              store.put({...read.result, learningExcluded: item.excluded});
            } catch (error) { abort(error); }
          };
        });
      } catch (error) { abort(error); }
    });
  }
  return {transaction,assetSize,asset,thumbnail,imageBytes,learning};
})();
