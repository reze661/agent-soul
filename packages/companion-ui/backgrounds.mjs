// This self-contained factory is embedded in both the DSH client and the diary.
// No DOM/storage access during module registration. The only saved value is a preset ID.
export function createGallery(images,css) {
  const key='agent-soul.cover.v1'
  const names={chibi:'Q 版',portrait:'拟人版'}
  const allowed=id=>Object.hasOwn(names,id)
  const views=new Set()
  let active='chibi',volatile=false

  return function attach(root,{pick,clear,notify,frame}={}){
    if(!views.size){
      try{const stored=window.localStorage.getItem(key);active=allowed(stored)?stored:'chibi';volatile=false}
      catch{active='chibi';volatile=true}
    }
    const wrap=document.createElement('dialog')
    wrap.className='soul-gallery'
    wrap.setAttribute('aria-label','选择背景')
    const style=document.createElement('style')
    // Use normal CSS declarations. An uncompressed illustration can exceed CSS variable limits.
    const scope=pick?'body.soul-diary':frame?'.as-workspace':'.as148'
    const target=pick?':is(.cover,.avatar)':frame?':is(.ws-cover,.ws-avatar,.as148 .hero,.as148 .logo)':':is(.hero,.logo)'
    style.textContent=css+Object.keys(names).map(id=>
      scope+'[data-bg-current="'+id+'"] '+target+',dialog.soul-gallery [data-bg-id="'+id+'"] .sg-art{background-image:url("'+images[id]+'")}').join('')
    root.append(style,wrap)
    const custom=()=>!!pick&&root.classList.contains('custom')
    function mark(){
      for(const b of wrap.querySelectorAll('[data-bg-id]')){
        const on=!custom()&&b.dataset.bgId===active
        b.setAttribute('aria-pressed',String(on))
        b.querySelector('.sg-flag').textContent=on?'✓  使用中':''
      }
    }
    function paint(){
      root.dataset.bgCurrent=active
      if(frame)frame.dataset.bgCurrent=active
      if(wrap.open)mark()
    }
    views.add(paint)
    paint()
    function open(){
      if(wrap.open)return
      wrap.innerHTML='<div class="sg-header"><div><h2>选择背景</h2><div class="sg-sub">晚霞日记</div></div><button type="button" class="sg-close" aria-label="关闭背景选择">×</button></div>'+
        '<div class="sg-list">'+Object.entries(names).map(([id,label])=>
          '<button type="button" data-bg-id="'+id+'"><span class="sg-art" aria-hidden="true"></span><span class="sg-caption">'+label+'<span class="sg-flag"></span></span></button>').join('')+'</div>'+
        '<div class="sg-footer"><span class="sg-hint">'+(volatile?'本次选择仅在当前页面生效。':'点击图片即可切换，选择保存在此浏览器。')+
        (pick?' 自选图片仅在本页预览。':'')+'</span>'+(pick?'<button type="button" data-bg-upload>选择本机图片</button>':'')+'</div>'
      mark()
      wrap.showModal()
      const focus=wrap.querySelector('[aria-pressed="true"]')||wrap.querySelector('[data-bg-upload]')
      focus?.focus({preventScroll:true})
    }
    function storage(e){
      if(e.key!==key&&e.key!==null)return
      try{if(e.storageArea!==window.localStorage)return}catch{return}
      active=allowed(e.newValue)?e.newValue:'chibi'
      paint()
    }
    window.addEventListener('storage',storage)
    wrap.onclick=e=>{
      const btn=e.target.closest('button')
      if(!btn){
        if(e.target===wrap){
          const r=wrap.getBoundingClientRect()
          if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)wrap.close()
        }
        return
      }
      if(btn.classList.contains('sg-close'))return wrap.close()
      if(btn.hasAttribute('data-bg-upload')){wrap.close();pick?.();return}
      const id=btn.dataset.bgId
      if(!allowed(id))return
      clear?.()
      active=id
      try{window.localStorage.setItem(key,id);volatile=false}catch{volatile=true}
      for(const apply of views)apply()
      wrap.close()
      notify?.('已切换到'+names[id]+(volatile?'，仅本页生效。':'。'))
    }
    function dispose(){
      window.removeEventListener('storage',storage)
      views.delete(paint)
      wrap.close();wrap.remove();style.remove()
      delete root.dataset.bgCurrent
      if(frame)delete frame.dataset.bgCurrent
    }
    return {open,dispose}
  }
}
