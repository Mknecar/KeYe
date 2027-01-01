'use strict';
class PadDownloads {
  constructor(link){this.link=link;this.clear();}
  clear(){
    if(this.url)URL.revokeObjectURL(this.url);
    Promise.resolve(this.ready?.clear()).catch(()=>{});
    this.ready=this.url=this.file=null;this.fallback=this.shareable=false;
    this.link.removeAttribute('href');this.link.removeAttribute('download');this.link.hidden=true;
  }
  prepare(ready,name){
    this.clear();this.ready=ready;
    const title=Array.from(name.replace(/\.pdf$/i,'')).slice(0,52).join('').replace(/[. ]+$/,'');
    this.file=new File([ready.blob],'课页_'+title+'.pdf',{type:'application/pdf'});
    this.url=URL.createObjectURL(this.file);
    this.link.href=this.url;this.link.download=this.file.name;
    this.fallback=true;
    try{this.shareable=typeof navigator.share==='function'&&!!navigator.canShare?.({files:[this.file]});}catch{}
  }
  share(){
    if(!this.shareable)throw Error('系统不支持分享 PDF。');
    return navigator.share({files:[this.file]});
  }
  async save(){
    this.link.hidden=false;
    try{this.link.click();return 'pending';}catch{return 'manual';}
  }
}
const Local=PadShelf;
const PadLibrary=(()=>{
  let book,root,init,closeBook,checkRelease;
  function create(){
    const host=document.createElement('div');
    host.style.cssText='display:block!important;height:0!important;width:0!important;margin:0!important;padding:0!important;position:fixed!important;inset:0 auto auto 0!important;';
    document.documentElement.append(host);
    root=host.attachShadow({mode:'closed'});
    const sheet=new CSSStyleSheet();sheet.replaceSync(__BOOK_STYLE__);root.adoptedStyleSheets=[sheet];
    book=document.createElement('dialog');book.className='library';book.setAttribute('aria-label','课页 历史课件');
    root.append(book);
    const tags=__BOOK_DOM__;
    function createElement(item,svg=false){
      if(typeof item==='string')return document.createTextNode(item);
      const [name,attrs,nodes]=item;
      svg=svg||name==='svg';
      const el=svg?document.createElementNS('http://www.w3.org/2000/svg',name):document.createElement(name);
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      for(const child of nodes)el.append(createElement(child,svg));
      return el;
    }
    for(const node of tags)book.append(createElement(node));
    init=__BOOK_CONTROLLER__;
    checkRelease=mountUpdates(root,tabletUpdates,__KEYE_VERSION__,true);
    const exit=root.getElementById('exit-book');
    exit.onclick=()=>book.close();
    book.addEventListener('close',()=>closeBook?.());
    for(const type of ['click','dblclick','pointerdown','pointerup','keydown','keyup','touchend']){
      book.addEventListener(type,e=>e.stopPropagation());
    }
  }
  async function open({id,auto}){
    if(!book)create();
    if(!book.isConnected)document.documentElement.append(root.host);
    if(!book.open)book.showModal();
    checkRelease();
    book.scrollTop=0;
    await init(id,!!auto);
  }
  return {open,byId:id=>root.getElementById(id)};
})();
async function padAction(cmd,fields={}){
  if(cmd==='dailyUpdate')return tabletUpdates('daily');
  if(cmd==='begin')return Local.begin(fields.course);
  if(cmd==='keep')return Local.keep(fields);
  if(cmd==='finish')return Local.end(fields);
  if(cmd==='openReview')return PadLibrary.open(fields);
  throw Error('未知操作。');
}
