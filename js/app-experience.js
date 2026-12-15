/* Compact home navigation, player visual modes, and memory photo carousel. */

let memoryCarouselIndex=0;
let memoryCarouselTimer=null;
let memoryCoverObserver=null;

function experiencePhotoName(index,key){
  const stored=Array.isArray(appSettings.memoryPhotoImages)?appSettings.memoryPhotoImages[index]:null;
  return typeof stored==='string'&&stored.trim()?stored.trim():`回忆照片 ${index+1}`;
}

function currentMemoryPhotos(){
  return (appSettings.memoryPhotoKeys||[])
    .map((key,index)=>({
      key,
      index,
      name:experiencePhotoName(index,key),
      url:memoryPhotoObjectUrls.get(key)||''
    }))
    .filter(photo=>photo.url);
}

function updateMemoryPhotoLabel(){
  const label=$('memory-photo-label');
  if(!label)return;
  const count=currentMemoryPhotos().length;
  label.textContent=count
    ?`已选择 ${count} 张照片，回忆模式会以黑胶照片框轮播`
    :'未选择照片时放大当前音乐封面';
}

function stopMemoryCarousel(){
  if(memoryCarouselTimer!==null){
    window.clearInterval(memoryCarouselTimer);
    memoryCarouselTimer=null;
  }
}

function setMemorySlide(index,animate=true){
  const gallery=$('memory-gallery');
  if(!gallery)return;
  const cards=Array.from(gallery.querySelectorAll('.memory-photo-card'));
  if(!cards.length)return;
  const count=cards.length;
  memoryCarouselIndex=((Math.round(Number(index)||0)%count)+count)%count;
  cards.forEach((card,cardIndex)=>{
    const active=cardIndex===memoryCarouselIndex;
    card.classList.toggle('is-active',active);
    card.toggleAttribute('aria-hidden',!active);
    if(!animate)card.style.transition='none';
    if(!animate)requestAnimationFrame(()=>card.style.removeProperty('transition'));
  });
  gallery.querySelectorAll('.memory-gallery-dot').forEach((dot,dotIndex)=>{
    dot.classList.toggle('is-active',dotIndex===memoryCarouselIndex);
    dot.setAttribute('aria-current',dotIndex===memoryCarouselIndex?'true':'false');
  });
}

function startMemoryCarousel(){
  stopMemoryCarousel();
  const photos=currentMemoryPhotos();
  if(appSettings.playerVisualMode!=='memory'||photos.length<2)return;
  memoryCarouselTimer=window.setInterval(()=>{
    if(document.body.dataset.view!=='player'||appSettings.playerVisualMode!=='memory')return;
    setMemorySlide(memoryCarouselIndex+1);
  },4800);
}

function appendMemoryCoverFallback(stage){
  const fallback=document.createElement('div');
  fallback.className='memory-cover-fallback';
  const cover=state.currentTrack?.cover||dom.coverImg?.getAttribute('src')||'';
  if(cover){
    const image=document.createElement('img');
    image.alt=state.currentTrack?.title||'当前音乐封面';
    image.src=cover;
    fallback.appendChild(image);
  }else{
    const icon=document.createElement('span');
    icon.className='memory-cover-placeholder';
    icon.innerHTML=iconMarkup('music');
    fallback.appendChild(icon);
  }
  const ring=document.createElement('span');
  ring.className='memory-cover-ring';
  fallback.appendChild(ring);
  stage.appendChild(fallback);
}

function renderMemoryGallery(){
  const gallery=$('memory-gallery');
  if(!gallery)return;
  const memoryMode=appSettings.playerVisualMode==='memory';
  gallery.hidden=!memoryMode;
  document.body.dataset.playerVisualMode=memoryMode?'memory':'vinyl';
  if(!memoryMode){
    stopMemoryCarousel();
    return;
  }

  const stage=$('memory-gallery-stage');
  const dots=$('memory-gallery-dots');
  const title=$('memory-gallery-title');
  const subtitle=$('memory-gallery-subtitle');
  if(!stage||!dots||!title||!subtitle)return;
  const photos=currentMemoryPhotos();
  stage.replaceChildren();
  dots.replaceChildren();
  dots.hidden=photos.length<2;
  memoryCarouselIndex=Math.min(memoryCarouselIndex,Math.max(0,photos.length-1));

  if(!photos.length){
    appendMemoryCoverFallback(stage);
    title.textContent='当前音乐封面';
    subtitle.textContent='回忆模式未选择照片，已放大当前封面';
    updateMemoryPhotoLabel();
    return;
  }

  photos.forEach((photo,index)=>{
    const card=document.createElement('figure');
    card.className='memory-photo-card';
    card.dataset.photoIndex=String(index);
    const disc=document.createElement('div');
    disc.className='memory-photo-disc';
    const image=document.createElement('img');
    image.src=photo.url;
    image.alt=photo.name;
    image.loading=index===0?'eager':'lazy';
    disc.appendChild(image);
    const caption=document.createElement('figcaption');
    caption.textContent=photo.name;
    card.append(disc,caption);
    stage.appendChild(card);

    const dot=document.createElement('button');
    dot.type='button';
    dot.className='memory-gallery-dot';
    dot.title=`查看第 ${index+1} 张回忆照片`;
    dot.setAttribute('aria-label',dot.title);
    dot.addEventListener('click',()=>setMemorySlide(index));
    dots.appendChild(dot);
  });
  title.textContent='回忆模式';
  subtitle.textContent=`${photos.length} 张照片 · 黑胶照片框自动轮播`;
  setMemorySlide(memoryCarouselIndex,false);
  startMemoryCarousel();
  updateMemoryPhotoLabel();
}

function refreshMemoryGalleryCover(){
  if(appSettings.playerVisualMode!=='memory')return;
  if(currentMemoryPhotos().length)return;
  renderMemoryGallery();
}

async function restoreMemoryPhotos(){
  const keys=Array.isArray(appSettings.memoryPhotoKeys)?appSettings.memoryPhotoKeys:[];
  const currentKeys=new Set(keys);
  for(const [key,url] of memoryPhotoObjectUrls){
    if(currentKeys.has(key))continue;
    URL.revokeObjectURL(url);
    memoryPhotoObjectUrls.delete(key);
  }
  for(const key of keys){
    if(memoryPhotoObjectUrls.has(key))continue;
    const blob=await readLocalFile(key);
    if(blob)memoryPhotoObjectUrls.set(key,URL.createObjectURL(blob));
  }
  renderMemoryGallery();
}

function setCompactHome(enabled,save=true){
  appSettings.compactHome=Boolean(enabled);
  document.body.dataset.compactHome=appSettings.compactHome?'true':'false';
  const toggle=$('setting-compact-home');
  if(toggle)toggle.checked=appSettings.compactHome;
  const dock=$('app-dock');
  if(dock)dock.classList.toggle('compact-home',appSettings.compactHome);
  const searchToggle=$('dock-search-toggle');
  if(searchToggle)searchToggle.hidden=!appSettings.compactHome;
  if(!appSettings.compactHome)toggleCompactSearch(false,false);
  else toggleCompactSearch(false,false);
  if(save)saveAppSettings();
}

function moveSearchElements(target){
  const row=document.querySelector('.search-row');
  const sources=document.querySelector('.source-row');
  if(row&&target)target.appendChild(row);
  if(sources&&target)target.appendChild(sources);
}

function toggleCompactSearch(open,save=true){
  const compact=Boolean(appSettings.compactHome);
  const host=$('compact-search-host');
  const dockSlot=$('dock-search-slot');
  const trigger=$('dock-search-toggle');
  const next=Boolean(open)&&compact;
  if(host){
    host.hidden=!next;
    host.classList.remove('sources-open');
  }
  if(dockSlot)dockSlot.hidden=compact;
  if(compact&&next)moveSearchElements(host);
  else if(dockSlot)moveSearchElements(dockSlot);
  if(trigger){
    trigger.setAttribute('aria-expanded',String(next));
    trigger.classList.toggle('active',next);
  }
  document.body.dataset.compactSearchOpen=String(next);
  dom.searchSourcesToggle?.setAttribute('aria-expanded','false');
  if(save)saveAppSettings();
}

function setPlayerVisualMode(mode,save=true){
  const next=mode==='memory'?'memory':'vinyl';
  appSettings.playerVisualMode=next;
  document.body.dataset.playerVisualMode=next;
  if(next==='vinyl'&&dom.lyricsLines){
    dom.lyricsLines.classList.remove('memory-lyrics-layout');
  }
  document.querySelectorAll('[data-player-mode]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.playerMode===next));
  });
  const settings=$('memory-mode-settings');
  if(settings)settings.hidden=next!=='memory';
  renderMemoryGallery();
  if(save)saveAppSettings();
  requestAnimationFrame(()=>{
    if(typeof positionLyricsRing==='function')positionLyricsRing();
  });
}

function applyExperienceSettings(){
  document.body.dataset.compactHome=appSettings.compactHome?'true':'false';
  document.body.dataset.playerVisualMode=appSettings.playerVisualMode==='memory'?'memory':'vinyl';
  const compactToggle=$('setting-compact-home');
  if(compactToggle)compactToggle.checked=Boolean(appSettings.compactHome);
  document.querySelectorAll('[data-player-mode]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.playerMode===appSettings.playerVisualMode));
  });
  const memorySettings=$('memory-mode-settings');
  if(memorySettings)memorySettings.hidden=appSettings.playerVisualMode!=='memory';
  setCompactHome(Boolean(appSettings.compactHome),false);
  setPlayerVisualMode(appSettings.playerVisualMode==='memory'?'memory':'vinyl',false);
  updateMemoryPhotoLabel();
}

async function importMemoryPhotos(fileList){
  const files=Array.from(fileList||[]).filter(file=>file?.type?.startsWith('image/')||/\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(file?.name||''));
  if(!files.length)return;
  const existing=appSettings.memoryPhotoKeys.length;
  const remaining=Math.max(0,24-existing);
  const selected=files.slice(0,remaining);
  if(!selected.length){
    showToast('回忆照片最多保存 24 张');
    return;
  }
  for(const file of selected){
    const key=`memory-${crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2)}`;
    await saveLocalFile(key,file);
    appSettings.memoryPhotoKeys.push(key);
    appSettings.memoryPhotoImages.push(file.name||'回忆照片');
    memoryPhotoObjectUrls.set(key,URL.createObjectURL(file));
  }
  appSettings.memoryPhotoKeys=appSettings.memoryPhotoKeys.slice(-24);
  appSettings.memoryPhotoImages=appSettings.memoryPhotoImages.slice(-24);
  saveAppSettings();
  renderMemoryGallery();
  if(selected.length<files.length)showToast('已达 24 张上限，其余照片未导入');
  else showToast(`已加入 ${selected.length} 张回忆照片`);
}

async function clearMemoryPhotos(){
  const keys=[...appSettings.memoryPhotoKeys];
  appSettings.memoryPhotoKeys=[];
  appSettings.memoryPhotoImages=[];
  for(const [key,url] of memoryPhotoObjectUrls){
    URL.revokeObjectURL(url);
    memoryPhotoObjectUrls.delete(key);
  }
  await Promise.all(keys.map(key=>deleteLocalFile(key).catch(()=>{})));
  saveAppSettings();
  renderMemoryGallery();
  showToast('已清空回忆照片');
}

function positionMemoryLyrics(){
  if(!dom.lyricsInner||!dom.lyricsLines)return;
  dom.lyricsInner.style.removeProperty('--ring-cover-width');
  dom.lyricsInner.style.removeProperty('--ring-perspective-x');
  dom.lyricsInner.style.removeProperty('--ring-perspective-y');
  dom.lyricsLines.classList.remove('is-ring-positioning');
  dom.lyricsLines.style.removeProperty('--ring-line-width');
  dom.lyricsLines.style.removeProperty('--ring-center-y');
  dom.lyricsLines.querySelectorAll('.lyrics-line').forEach(line=>{
    line.classList.remove('ring-visible');
    ['--dist','--cover-distance','--cover-proximity','--ring-x','--ring-y','--ring-z',
      '--ring-tilt-x','--ring-rotate','--ring-tilt-z','--ring-origin-x','--ring-origin-y',
      '--ring-active-font-size','--ring-font-size','--ring-scale','--ring-opacity',
      '--ring-line-width','--ring-center-x'].forEach(property=>line.style.removeProperty(property));
  });
  dom.lyricsLines.classList.add('memory-lyrics-layout');
}

function setupExperienceEvents(){
  $('setting-compact-home')?.addEventListener('change',event=>setCompactHome(event.target.checked));
  $('library-import-toggle')?.addEventListener('click',event=>{
    const button=event.currentTarget;
    const actions=$('library-import-actions');
    if(!actions)return;
    const open=actions.hidden;
    actions.hidden=!open;
    button.setAttribute('aria-expanded',String(open));
  });
  $('dock-search-toggle')?.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    if(!appSettings.compactHome)return;
    toggleCompactSearch(!Boolean(document.body.dataset.compactSearchOpen==='true'));
    const input=$('search-input');
    if(document.body.dataset.compactSearchOpen==='true')requestAnimationFrame(()=>input?.focus());
  });
  document.querySelectorAll('[data-player-mode]').forEach(button=>{
    button.addEventListener('click',()=>setPlayerVisualMode(button.dataset.playerMode));
  });
  $('memory-photo-btn')?.addEventListener('click',()=>$('memory-photo-input')?.click());
  $('memory-photo-input')?.addEventListener('change',async event=>{
    await importMemoryPhotos(event.target.files);
    event.target.value='';
  });
  $('memory-photo-clear')?.addEventListener('click',()=>void clearMemoryPhotos());
  $('gradient-color-count')?.addEventListener('change',event=>{
    appSettings.gradientColorCount=Math.max(1,Math.min(7,Number(event.target.value)||3));
    applyGradientColors(true);
    syncNativeSettings(false);
  });
  $('gradient-direction-select')?.addEventListener('change',event=>{
    const target=normalizeBackgroundTarget(appSettings.backgroundTarget);
    appSettings.gradientDirections[target]=event.target.value==='vertical'?'vertical':'diagonal';
    applyGradientColors(true);
    syncNativeSettings(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&document.body.dataset.compactSearchOpen==='true')toggleCompactSearch(false);
  });
  const cover=document.querySelector('#cover-img');
  if(cover&&!memoryCoverObserver&&typeof MutationObserver==='function'){
    memoryCoverObserver=new MutationObserver(()=>refreshMemoryGalleryCover());
    memoryCoverObserver.observe(cover,{attributes:true,attributeFilter:['src','style']});
  }
}
