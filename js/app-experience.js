/* Compact home navigation, dock search placement, and shared experience settings. */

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

function applyExperienceSettings(){
  setCompactHome(Boolean(appSettings.compactHome),false);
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
  $('gradient-direction-select')?.addEventListener('change',event=>{
    const target=normalizeBackgroundTarget(appSettings.backgroundTarget);
    appSettings.gradientDirections[target]=event.target.value==='vertical'?'vertical':'diagonal';
    applyGradientColors(true);
    syncNativeSettings(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&document.body.dataset.compactSearchOpen==='true')toggleCompactSearch(false);
  });
}
