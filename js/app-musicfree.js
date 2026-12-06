/* IndexedDB persistence and MusicFree source runtime. */
function openLocalTrackDB(){
  if(localDbPromise)return localDbPromise;
  localDbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open('musicsquare-local-tracks',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('tracks');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return localDbPromise;
}

async function saveLocalFile(key,file){
  const db=await openLocalTrackDB();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('tracks','readwrite');
    tx.objectStore('tracks').put(file,key);
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(tx.error);
  });
}

async function readLocalFile(key){
  try{
    const db=await openLocalTrackDB();
    return await new Promise((resolve,reject)=>{
      const request=db.transaction('tracks','readonly').objectStore('tracks').get(key);
      request.onsuccess=()=>resolve(request.result||null);
      request.onerror=()=>reject(request.error);
    });
  }catch(e){
    console.warn('local audio restore failed',e);
    return null;
  }
}

async function deleteLocalFile(key){
  if(!key)return;
  const db=await openLocalTrackDB();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('tracks','readwrite');
    tx.objectStore('tracks').delete(key);
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(tx.error);
  });
}

function openMusicFreeDB(){
  if(musicFreeDbPromise)return musicFreeDbPromise;
  musicFreeDbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open('musicsquare-musicfree-plugins',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('plugins',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return musicFreeDbPromise;
}

async function writeMusicFreePlugin(id,code,meta){
  const record={id,code,meta};
  musicFreeMemoryPlugins.set(id,record);
  try{
    const db=await openMusicFreeDB();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('plugins','readwrite');
      tx.objectStore('plugins').put(record);
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error);
    });
  }catch(error){
    console.warn('MusicFree plugin stored for this session only',error);
  }
}

async function readMusicFreePluginCode(id){
  const inMemory=musicFreeMemoryPlugins.get(id)?.code;
  if(inMemory)return inMemory;
  try{
    const db=await openMusicFreeDB();
    return await new Promise((resolve,reject)=>{
      const request=db.transaction('plugins','readonly').objectStore('plugins').get(id);
      request.onsuccess=()=>resolve(request.result?.code||'');
      request.onerror=()=>reject(request.error);
    });
  }catch(error){
    console.warn('MusicFree plugin database is unavailable',error);
    return '';
  }
}

async function deleteMusicFreePlugin(id){
  musicFreeMemoryPlugins.delete(id);
  try{
    const db=await openMusicFreeDB();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('plugins','readwrite');
      tx.objectStore('plugins').delete(id);
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error);
    });
  }catch(error){
    console.warn('MusicFree plugin database cleanup failed',error);
  }
}

function installedMusicFreePlugins(){
  return appSettings.musicFreePlugins.filter(plugin=>plugin.status==='installed');
}

function searchableMusicFreePlugins(){
  return installedMusicFreePlugins().filter(plugin=>plugin.capabilities?.search!==false);
}

function musicFreeLegacyKey(value){
  return String(value||'')
    .replace(/\.js$/i,'')
    .replace(/\.v\d+(?:\.\d+)*$/i,'');
}

function findMusicFreeCatalogEntry(plugin){
  if(!plugin)return null;
  const direct=MUSICFREE_CATALOG.find(item=>item.id===plugin.id);
  if(direct)return direct;
  const legacyKey=musicFreeLegacyKey(plugin.id||plugin.fileName||'');
  return MUSICFREE_CATALOG.find(item=>
    musicFreeLegacyKey(item.id)===legacyKey||
    musicFreeLegacyKey(item.fileName)===legacyKey
  )||null;
}

function isLinkedMusicFreePlugin(plugin){
  return Boolean(plugin&&(
    plugin.source==='link'||
    String(plugin.id||'').startsWith('musicfree-link-')
  ));
}

function normalizeSavedMusicFreePlugin(plugin){
  if(!plugin||typeof plugin!=='object')return null;
  const current=findMusicFreeCatalogEntry(plugin);
  if(current){
    return {
      ...plugin,
      id:current.id,
      name:current.name||plugin.name,
      fileName:current.fileName,
      registryUrl:current.registryUrl,
      downloadUrl:current.downloadUrl,
      source:current.source,
      sourceLabel:current.sourceLabel,
      category:current.category,
      catalogVersion:current.version,
      catalogSha256:current.sha256,
      version:plugin.version||current.version,
      status:plugin.status||'installed'
    };
  }
  if(isLinkedMusicFreePlugin(plugin)){
    const linkUrl=String(plugin.linkUrl||plugin.downloadUrl||'');
    if(typeof plugin.id!=='string'||!linkUrl||!/^https?:\/\//i.test(linkUrl))return null;
    return {
      ...plugin,
      linkUrl,
      downloadUrl:linkUrl,
      source:'link',
      sourceLabel:'插件链接',
      category:'link',
      name:typeof plugin.name==='string'&&plugin.name?plugin.name:'网页音源',
      version:typeof plugin.version==='string'&&plugin.version?plugin.version:'待识别',
      status:plugin.status||'installed'
    };
  }
  if(typeof plugin.id!=='string'||typeof plugin.name!=='string'||
    typeof plugin.version!=='string'||typeof plugin.downloadUrl!=='string'||
    !/^https:\/\/(raw\.githubusercontent\.com|cdn\.jsdelivr\.net|hebijunge\.github\.io)\//i
      .test(plugin.downloadUrl))return null;
  return {...plugin};
}

function musicFreeHasUpdate(plugin){
  const current=findMusicFreeCatalogEntry(plugin);
  return Boolean(current&&(
    (plugin.sha256&&plugin.sha256!==current.sha256)||
    (plugin.version&&plugin.version!==current.version)
  ));
}

function musicFreePluginCandidates(){
  return appSettings.musicFreePlugins.filter(plugin=>
    plugin.status==='installed'||
    (['pending','downloading','error'].includes(plugin.status)&&
      (Boolean(findMusicFreeCatalogEntry(plugin))||
        (isLinkedMusicFreePlugin(plugin)&&Boolean(plugin.linkUrl))))
  );
}

function saveMusicFreeMeta(){
  appSettings.musicFreePlugins=appSettings.musicFreePlugins.map(plugin=>({...plugin}));
  saveAppSettings();
  renderMusicFreeSources();
  renderMusicFreeInstalled();
}

function upsertMusicFreeMeta(plugin){
  const index=appSettings.musicFreePlugins.findIndex(item=>item.id===plugin.id);
  if(index<0)appSettings.musicFreePlugins.push(plugin);
  else appSettings.musicFreePlugins[index]={...appSettings.musicFreePlugins[index],...plugin};
  saveMusicFreeMeta();
}

async function loadMusicFreeCatalog(){
  if(musicFreeCatalogPromise)return musicFreeCatalogPromise;
  musicFreeCatalogPromise=Promise.resolve(MUSICFREE_CATALOG);
  return musicFreeCatalogPromise;
}

function renderMusicFreeSources(){
  const enabled=$('musicfree-source-enabled');
  if(!enabled)return;
  const candidates=musicFreePluginCandidates();
  const hasCandidates=candidates.length>0;
  const hasSearchable=candidates.some(plugin=>plugin.capabilities?.search!==false);
  enabled.checked=hasSearchable&&Boolean(appSettings.musicFreeEnabled);
  enabled.disabled=!hasSearchable;
  if(!hasSearchable&&appSettings.musicFreeEnabled){
    appSettings.musicFreeEnabled=false;
    saveAppSettings();
  }
  $('musicfree-source-chip').title=hasSearchable
    ?`${candidates.length} 个已导入音源${candidates.some(plugin=>plugin.searchError)?'，存在搜索异常':''}`
    :hasCandidates
      ?'已导入的音源仅支持榜单或链接导入'
    :'请先导入 MusicFree 音源';
}

function renderMusicFreeInstalled(){
  const wrap=$('musicfree-installed-list');
  if(!wrap)return;
  wrap.replaceChildren();
  if(!appSettings.musicFreePlugins.length){
    const empty=document.createElement('div');
    empty.className='musicfree-status';
    empty.textContent='尚未导入音源';
    wrap.appendChild(empty);
    return;
  }
  appSettings.musicFreePlugins.forEach(plugin=>{
    const row=document.createElement('div');
    row.className='musicfree-plugin-row';
    const main=document.createElement('div');
    main.className='musicfree-plugin-main';
    const name=document.createElement('div');
    name.textContent=plugin.name;
    const meta=document.createElement('small');
    meta.className='musicfree-plugin-meta';
    const stateText=plugin.status==='installed'
      ?(plugin.capabilities?.search===false?'仅榜单/导入':'已就绪')
      :plugin.error||'等待导入';
    const update=musicFreeHasUpdate(plugin)?findMusicFreeCatalogEntry(plugin):null;
    meta.textContent=[
      plugin.version||'未知版本',
      stateText,
      update?`可更新至 ${update.version}`:'',
      plugin.searchError?'搜索异常':''
    ].filter(Boolean).join(' · ');
    meta.title=plugin.searchError||plugin.errorDetails||plugin.error||'';
    main.append(name,meta);
    row.appendChild(main);
    if(plugin.status!=='installed'||plugin.searchError||update){
      const retry=document.createElement('button');
      retry.className='musicfree-row-action';
      retry.type='button';
      retry.title=update?'更新音源':'重试导入';
      retry.setAttribute('aria-label',`${retry.title} ${plugin.name}`);
      retry.dataset.musicfreeRetry=plugin.id;
      retry.innerHTML=iconMarkup('import');
      row.appendChild(retry);
    }
    const remove=document.createElement('button');
    remove.className='musicfree-row-action';
    remove.type='button';
    remove.title='移除音源';
    remove.setAttribute('aria-label',`移除 ${plugin.name}`);
    remove.dataset.musicfreeRemove=plugin.id;
    remove.innerHTML=iconMarkup('trash');
    row.appendChild(remove);
    wrap.appendChild(row);
  });
}

function renderMusicFreeCatalog(catalog){
  const wrap=$('musicfree-catalog-list');
  if(!wrap)return;
  wrap.replaceChildren();
  const installed=new Set(appSettings.musicFreePlugins.map(plugin=>plugin.id));
  const category=MUSICFREE_CATEGORIES.find(item=>item.key===musicFreeCatalogCategory)||
    MUSICFREE_CATEGORIES[MUSICFREE_CATEGORIES.length-1];
  const visible=category?.key==='all'
    ?catalog
    :catalog.filter(plugin=>plugin.category===category?.key);
  const heading=$('musicfree-catalog-title');
  if(heading)heading.textContent=`${category?.label||'音源目录'} · ${visible.length}`;
  visible.forEach(plugin=>{
    const row=document.createElement('label');
    row.className='musicfree-plugin-row';
    const checkbox=document.createElement('input');
    checkbox.type='checkbox';
    checkbox.value=plugin.id;
    checkbox.dataset.musicfreeSelect=plugin.id;
    checkbox.checked=installed.has(plugin.id);
    const main=document.createElement('span');
    main.className='musicfree-plugin-main';
    const name=document.createElement('span');
    name.textContent=plugin.name;
    const meta=document.createElement('small');
    meta.className='musicfree-plugin-meta';
    const imported=installed.has(plugin.id);
    meta.textContent=[
      `v${plugin.version}`,
      plugin.sourceLabel||'GitHub 插件库',
      imported?'已导入':'SHA-256 已发布'
    ].join(' · ');
    main.append(name,meta);
    row.append(checkbox,main);
    wrap.appendChild(row);
  });
}

function renderMusicFreeCategoryOptions(){
  const select=$('musicfree-category-select');
  if(!select)return;
  select.replaceChildren();
  MUSICFREE_CATEGORIES.forEach(category=>{
    const option=document.createElement('option');
    option.value=category.key;
    option.textContent=`${category.label} (${category.count??MUSICFREE_CATALOG.length})`;
    select.appendChild(option);
  });
  if(!MUSICFREE_CATEGORIES.some(item=>item.key===musicFreeCatalogCategory)){
    musicFreeCatalogCategory=MUSICFREE_CATEGORIES[0]?.key||'all';
  }
  select.value=musicFreeCatalogCategory;
}

async function openMusicFreeManager(){
  $('musicfree-modal').classList.add('show');
  $('musicfree-import-status').textContent='正在读取订阅清单…';
  const updateAll=$('musicfree-update-all');
  if(updateAll)updateAll.disabled=false;
  renderMusicFreeCategoryOptions();
  renderMusicFreeInstalled();
  try{
    const catalog=await loadMusicFreeCatalog();
    renderMusicFreeCatalog(catalog);
    const githubCommit=MUSICFREE_BUNDLE_META.githubCommit?.slice(0,8)||'最新';
    $('musicfree-import-status').textContent=
      `目录 ${catalog.length} 个音源 · GitHub ${githubCommit} · 脚本哈希已校验`;
  }catch(error){
    $('musicfree-import-status').textContent=error.message||'读取 MusicFree 清单失败';
  }
}

async function downloadVerifiedMusicFreePlugin(plugin){
  const bundled=MUSICFREE_PLUGIN_SOURCES[plugin.fileName];
  if(bundled){
    const bytes=new TextEncoder().encode(bundled);
    if(await musicFreeSha256Base64(bytes)!==plugin.sha256)throw new Error('内置插件 SHA-256 校验不匹配');
    return bundled;
  }
  const urls=[...new Set([
    plugin.downloadUrl,
    plugin.registryUrl,
    `${MUSICFREE_CDN_BASE}${plugin.fileName}`,
    `https://fastly.jsdelivr.net/gh/hebijunge/musicfree-plugins@${MUSICFREE_COMMIT}/plugins/${plugin.fileName}`,
    `${MUSICFREE_RAW_BASE}${plugin.fileName}`
  ].filter(Boolean))];
  const failures=[];
  for(const url of urls){
    try{
      const response=await musicFreeHostRequest({url,method:'GET',headers:{}});
      if(response.status<200||response.status>=300){
        throw new Error(`HTTP ${response.status}`);
      }
      const code=String(response.body||'');
      const bytes=new TextEncoder().encode(code);
      if(!bytes.byteLength||bytes.byteLength>5_000_000)throw new Error('脚本为空或超过 5 MB');
      if(await musicFreeSha256Base64(bytes)!==plugin.sha256)throw new Error('SHA-256 校验不匹配');
      return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    }catch(error){
      failures.push(`${new URL(url).hostname}: ${error.message||'网络错误'}`);
    }
  }
  throw new Error(`脚本下载或校验失败：${failures.join('；')}`);
}

function normalizeMusicFreePluginLink(value){
  let url;
  try{
    url=new URL(String(value||'').trim());
  }catch(error){
    throw new Error('请输入完整的 HTTP(S) 插件链接');
  }
  if(!/^https?:$/.test(url.protocol))throw new Error('插件链接只支持 HTTP(S)');
  if(url.username||url.password)throw new Error('插件链接不能包含账号密码');
  if(url.href.length>4096)throw new Error('插件链接过长');
  url.hash='';
  const parts=url.pathname.split('/').filter(Boolean);
  if(url.hostname==='github.com'&&parts[2]==='blob'&&parts.length>4){
    url=new URL(`https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${
      parts.slice(3).map(part=>encodeURIComponent(decodeURIComponent(part))).join('/')
    }`);
  }else if(url.hostname==='gitee.com'&&parts[2]==='blob'&&parts.length>4){
    url=new URL(`https://gitee.com/${parts[0]}/${parts[1]}/raw/${
      parts.slice(3).map(part=>encodeURIComponent(decodeURIComponent(part))).join('/')
    }`);
  }else if(parts.includes('-')&&parts[parts.indexOf('-')+1]==='blob'){
    url.pathname=url.pathname.replace(/\/-\/blob\//,'/-/raw/');
  }
  return url.href;
}

function musicFreePluginNameFromUrl(url){
  try{
    const file=decodeURIComponent(new URL(url).pathname.split('/').pop()||'')
      .replace(/\.js$/i,'')
      .replace(/[._-]+/g,' ')
      .trim();
    return file||'网页音源';
  }catch(error){
    return '网页音源';
  }
}

async function downloadMusicFreePluginFromLink(url){
  const response=await musicFreeHostRequest({
    url,
    method:'GET',
    headers:{Accept:'application/javascript, text/javascript, text/plain, */*'}
  });
  if(response.status<200||response.status>=300){
    throw new Error(`插件下载失败：HTTP ${response.status}`);
  }
  const code=String(response.body||'');
  const bytes=new TextEncoder().encode(code);
  if(!bytes.byteLength)throw new Error('插件链接返回了空文件');
  if(bytes.byteLength>5_000_000)throw new Error('插件脚本超过 5 MB');
  const head=code.trimStart().slice(0,160).toLowerCase();
  if(head.startsWith('<!doctype')||head.startsWith('<html')||head.startsWith('<?xml')){
    throw new Error('链接返回的是网页而不是 JavaScript 源文件');
  }
  new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  return {code,sha256:await musicFreeSha256Base64(bytes)};
}

async function importMusicFreePluginFromLink(value,{quiet=false}={}){
  const linkUrl=normalizeMusicFreePluginLink(value);
  const urlHash=await musicFreeSha256Base64(new TextEncoder().encode(linkUrl));
  const id=`musicfree-link-${urlHash.replace(/[^a-z0-9]/gi,'').slice(0,20)}`;
  const existing=appSettings.musicFreePlugins.find(plugin=>plugin.id===id);
  const plugin={
    ...(existing||{}),
    id,
    name:existing?.name||musicFreePluginNameFromUrl(linkUrl),
    version:existing?.version||'待识别',
    status:'downloading',
    source:'link',
    sourceLabel:'插件链接',
    category:'link',
    platform:'web',
    fileName:`${id}.js`,
    linkUrl,
    downloadUrl:linkUrl,
    error:'',
    errorDetails:'',
    searchError:'',
    searchErrorAt:0
  };
  upsertMusicFreeMeta(plugin);
  const status=$('musicfree-import-status');
  const button=$('musicfree-link-import');
  if(status)status.textContent=`正在下载 ${plugin.name}…`;
  if(button)button.disabled=true;
  try{
    const downloaded=await downloadMusicFreePluginFromLink(linkUrl);
    plugin.sha256=downloaded.sha256;
    await writeMusicFreePlugin(id,downloaded.code,{...plugin,status:'installed'});
    upsertMusicFreeMeta({...plugin,status:'installed'});
    if(status)status.textContent='正在加载链接音源…';
    const loadedProviders=await ensureMusicFreeWorker();
    const loaded=loadedProviders.find(item=>item.id===id);
    const installed=appSettings.musicFreePlugins.find(item=>item.id===id);
    if(!loaded||installed?.status==='error'){
      throw new Error(installed?.error||'链接音源未进入 MusicFree 运行环境');
    }
    const fallbackName=musicFreePluginNameFromUrl(linkUrl);
    const loadedName=String(loaded.name||'').trim();
    const complete={
      ...plugin,
      name:loadedName&&loadedName!==fallbackName
        ?loadedName
        :(loaded.platform||plugin.name||fallbackName),
      version:loaded.version||plugin.version,
      platform:loaded.platform||plugin.platform,
      capabilities:loaded.capabilities||plugin.capabilities,
      status:'installed',
      error:'',
      errorDetails:''
    };
    upsertMusicFreeMeta(complete);
    appSettings.musicFreeEnabled=true;
    saveMusicFreeMeta();
    if(status)status.textContent=`${complete.name} v${complete.version} 已导入`;
    if(!quiet)showToast(`${complete.name} 已导入`);
    const input=$('musicfree-link-input');
    if(input&&input.value.trim())input.value='';
    return complete;
  }catch(error){
    upsertMusicFreeMeta({
      ...plugin,
      status:'error',
      error:error.message||'链接导入失败',
      errorDetails:error.stack||''
    });
    if(status)status.textContent=`链接导入失败：${error.message||'未知错误'}`;
    throw error;
  }finally{
    if(button)button.disabled=false;
    renderMusicFreeSources();
    renderMusicFreeInstalled();
  }
}

async function installMusicFreePlugin(source,{reloadRuntime=true}={}){
  const plugin={
    ...source,
    status:'downloading',
    error:'',
    errorDetails:'',
    searchError:'',
    searchErrorAt:0
  };
  upsertMusicFreeMeta(plugin);
  $('musicfree-import-status').textContent=`正在导入 ${plugin.name}…`;
  try{
    if(!plugin.sha256)throw new Error('上游未提供 SHA-256，无法验证脚本');
    const code=await downloadVerifiedMusicFreePlugin(plugin);
    await writeMusicFreePlugin(plugin.id,code,{...plugin,status:'installed'});
    upsertMusicFreeMeta({...plugin,status:'installed',error:'',searchError:'',searchErrorAt:0});
    if(!reloadRuntime)return;
    const loadedProviders=await ensureMusicFreeWorker();
    const loadedProvider=loadedProviders.find(item=>item.id===plugin.id);
    if(!loadedProvider)throw new Error('插件未进入 MusicFree 运行环境');
    const installed=appSettings.musicFreePlugins.find(item=>item.id===plugin.id);
    if(installed?.status==='error'){
      const error=new Error(installed.error||'插件加载失败');
      if(installed.errorDetails)error.stack=installed.errorDetails;
      throw error;
    }
    if(loadedProvider){
      upsertMusicFreeMeta({
        ...plugin,
        name:loadedProvider.name||plugin.name,
        version:loadedProvider.version||plugin.version,
        platform:loadedProvider.platform||plugin.platform,
        capabilities:loadedProvider.capabilities||plugin.capabilities,
        status:'installed'
      });
    }
    appSettings.musicFreeEnabled=true;
    saveMusicFreeMeta();
    renderMusicFreeSources();
    $('musicfree-import-status').textContent=`${plugin.name} 已导入`;
  }catch(error){
    upsertMusicFreeMeta({
      ...plugin,
      status:'error',
      error:error.message||'导入失败',
      errorDetails:error.stack||''
    });
    $('musicfree-import-status').textContent=`${plugin.name}：${error.message||'导入失败'}`;
    throw error;
  }
}

async function importSelectedMusicFreePlugins(){
  const catalog=await loadMusicFreeCatalog();
  const selectedIds=new Set(
    Array.from(document.querySelectorAll('[data-musicfree-select]:checked')).map(input=>input.value)
  );
  const selected=catalog.filter(plugin=>selectedIds.has(plugin.id));
  if(!selected.length){
    $('musicfree-import-status').textContent='请选择至少一个音源';
    return;
  }
  const button=$('musicfree-import-selected');
  button.disabled=true;
  const updateAllButton=$('musicfree-update-all');
  if(updateAllButton)updateAllButton.disabled=true;
  musicFreeCatalogBusy=true;
  let success=0;
  for(let index=0;index<selected.length;index++){
    const plugin=selected[index];
    try{
      $('musicfree-import-status').textContent=
        `正在导入 ${index+1}/${selected.length}：${plugin.name}`;
      await installMusicFreePlugin(plugin,{reloadRuntime:false});
      success++;
    }catch(error){
      console.error(`MusicFree install failed (${plugin.name})`,error);
    }
  }
  if(success){
    try{
      $('musicfree-import-status').textContent='正在加载已导入音源…';
      await ensureMusicFreeWorker();
      appSettings.musicFreeEnabled=true;
      saveMusicFreeMeta();
      $('musicfree-import-status').textContent=
        `已导入或更新 ${success} 个音源 · ${catalog.length} 个项目可用`;
    }catch(error){
      $('musicfree-import-status').textContent=`音源运行时加载失败：${error.message||error}`;
    }
  }
  musicFreeCatalogBusy=false;
  button.disabled=false;
  if(updateAllButton)updateAllButton.disabled=false;
  renderMusicFreeSources();
  renderMusicFreeCatalog(catalog);
  renderMusicFreeInstalled();
  if(success)showToast(`已导入或更新 ${success} 个 MusicFree 音源`);
}

async function updateAllMusicFreePlugins(){
  if(musicFreeCatalogBusy)return;
  const catalog=await loadMusicFreeCatalog();
  const installed=appSettings.musicFreePlugins.filter(plugin=>
    findMusicFreeCatalogEntry(plugin)
  );
  if(!installed.length){
    $('musicfree-import-status').textContent='尚未导入可更新的音源';
    return;
  }
  const button=$('musicfree-update-all');
  const importButton=$('musicfree-import-selected');
  button.disabled=true;
  importButton.disabled=true;
  musicFreeCatalogBusy=true;
  let updated=0;
  try{
    for(let index=0;index<installed.length;index++){
      const plugin=installed[index];
      const current=findMusicFreeCatalogEntry(plugin);
      if(!current)continue;
      $('musicfree-import-status').textContent=
        `正在更新 ${index+1}/${installed.length}：${current.name}`;
      try{
        await installMusicFreePlugin(current,{reloadRuntime:false});
        updated++;
      }catch(error){
        console.error(`MusicFree update failed (${current.name})`,error);
      }
    }
    $('musicfree-import-status').textContent='正在重新加载音源…';
    await ensureMusicFreeWorker();
    appSettings.musicFreeEnabled=true;
    saveMusicFreeMeta();
    showToast(`已更新 ${updated}/${installed.length} 个 MusicFree 音源`);
    $('musicfree-import-status').textContent=
      `已更新 ${updated}/${installed.length} 个音源 · ${catalog.length} 个项目可用`;
  }catch(error){
    $('musicfree-import-status').textContent=`更新失败：${error.message||error}`;
  }finally{
    musicFreeCatalogBusy=false;
    button.disabled=false;
    importButton.disabled=false;
    renderMusicFreeSources();
    renderMusicFreeInstalled();
    renderMusicFreeCatalog(catalog);
  }
}

async function removeMusicFreePlugin(id){
  const plugin=appSettings.musicFreePlugins.find(item=>item.id===id);
  if(!plugin)return;
  await deleteMusicFreePlugin(id);
  appSettings.musicFreePlugins=appSettings.musicFreePlugins.filter(item=>item.id!==id);
  if(!installedMusicFreePlugins().length)appSettings.musicFreeEnabled=false;
  saveMusicFreeMeta();
  if(musicFreeWorker||musicFreeRuntimeMode==='main'){
    musicFreeWorkerFingerprint='';
    try{await ensureMusicFreeWorker();}catch(error){console.warn(error);}
  }
}

async function retryMusicFreePlugin(id){
  const plugin=appSettings.musicFreePlugins.find(item=>item.id===id);
  if(!plugin)return;
  try{
    if(isLinkedMusicFreePlugin(plugin)&&plugin.linkUrl){
      await importMusicFreePluginFromLink(plugin.linkUrl);
      return;
    }
    musicFreeCatalogPromise=null;
    const refreshed=findMusicFreeCatalogEntry(plugin)||
      (await loadMusicFreeCatalog()).find(item=>item.id===id);
    await installMusicFreePlugin(refreshed||plugin);
  }
  catch(error){console.error(`MusicFree retry failed (${plugin.name})`,error);}
}

function sendMusicFreeWorker(type,payload={},timeoutMs=90000){
  return new Promise((resolve,reject)=>{
    const requestId=`mf-${++musicFreeWorkerSequence}`;
    const timer=setTimeout(()=>{
      musicFreeWorkerCalls.delete(requestId);
      reject(new Error('MusicFree 插件响应超时'));
    },timeoutMs);
    musicFreeWorkerCalls.set(requestId,{resolve,reject,timer});
    const message={type,requestId,...payload};
    if(musicFreeRuntimeMode==='main')window.musicFreeRuntimeHandleMessage(message);
    else musicFreeWorker.postMessage(message);
  });
}

async function ensureMusicFreeMainThreadRuntime(){
  window.musicFreeRuntimeBaseUrl=new URL('./',document.baseURI).href;
  if(!musicFreeRuntimeMessageListener){
    window.addEventListener('musicfree-runtime-message',event=>
      handleMusicFreeWorkerMessage({data:event.detail})
    );
    musicFreeRuntimeMessageListener=true;
  }
  if(typeof window.musicFreeRuntimeHandleMessage==='function')return;
  if(musicFreeRuntimeScriptPromise)return musicFreeRuntimeScriptPromise;
  musicFreeRuntimeScriptPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL('./musicfree-worker.js',document.baseURI).href;
    script.onload=()=>{
      if(typeof window.musicFreeRuntimeHandleMessage==='function')resolve();
      else reject(new Error('MusicFree 主线程运行环境未就绪'));
    };
    script.onerror=()=>{
      musicFreeRuntimeScriptPromise=null;
      reject(new Error('本地 MusicFree 运行脚本无法加载'));
    };
    document.head.appendChild(script);
  }).catch(error=>{
    musicFreeRuntimeScriptPromise=null;
    throw error;
  });
  return musicFreeRuntimeScriptPromise;
}

let musicFreeJsonpSequence=0;

function musicFreeQqJsonpConfig(config,method){
  if(method!=='POST'||!config?.body)return null;
  try{
    const requestUrl=new URL(config.url);
    if(requestUrl.protocol!=='https:'||requestUrl.hostname!=='u.y.qq.com'||
      requestUrl.pathname!=='/cgi-bin/musicu.fcg')return null;
    const payload=typeof config.body==='string'?JSON.parse(config.body):config.body;
    if(!payload||typeof payload!=='object')return null;
    requestUrl.searchParams.set('data',JSON.stringify(payload));
    requestUrl.searchParams.set('format','jsonp');
    return requestUrl;
  }catch(error){
    return null;
  }
}

function requestMusicFreeJsonp(requestUrl,timeoutMs=12000){
  const callbackName=`__musicsquare_musicfree_jsonp_${Date.now()}_${++musicFreeJsonpSequence}`;
  requestUrl.searchParams.set('callback',callbackName);
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    let timer=null;
    let settled=false;
    const cleanup=()=>{
      if(timer)clearTimeout(timer);
      try{delete window[callbackName];}catch(error){window[callbackName]=undefined;}
      script.remove();
    };
    window[callbackName]=data=>{
      if(settled)return;
      settled=true;
      cleanup();
      resolve({
        status:200,
        statusText:'OK',
        headers:{'content-type':'application/json; charset=utf-8'},
        body:JSON.stringify(data)
      });
    };
    script.async=true;
    script.onerror=()=>{
      if(settled)return;
      settled=true;
      cleanup();
      reject(new Error('QQ 音乐搜索接口连接失败'));
    };
    timer=setTimeout(()=>{
      if(settled)return;
      settled=true;
      cleanup();
      reject(new Error('QQ 音乐搜索接口超时'));
    },timeoutMs);
    script.src=requestUrl.toString();
    document.head.appendChild(script);
  });
}

function musicFreeLocalProxyBase(){
  const configured=typeof window.MUSICFREE_LOCAL_PROXY==='string'
    ?window.MUSICFREE_LOCAL_PROXY.trim()
    :'';
  try{
    const url=new URL(configured||'http://127.0.0.1:4173');
    return /^https?:$/.test(url.protocol)?url.origin:url.origin;
  }catch(error){
    return 'http://127.0.0.1:4173';
  }
}

async function musicFreeHostRequest(config){
  if(nativeMusicSquare?.musicFreeRequest){
    return await nativeMusicSquare.musicFreeRequest(config);
  }
  const method=String(config.method||'GET').toUpperCase();
  const qqJsonpUrl=musicFreeQqJsonpConfig(config,method);
  if(qqJsonpUrl)return await requestMusicFreeJsonp(qqJsonpUrl);
  const requestInit={
    method,
    headers:config.headers||{},
    body:config.body||undefined,
    redirect:'follow'
  };
  const readResponse=async(url,init=requestInit,timeoutMs=12000)=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      const response=await fetch(url,{...init,signal:controller.signal});
      const body=await response.text();
      if(body.length>5_000_000)throw new Error('音源响应内容过大');
      return {
        status:response.status,
        statusText:response.statusText,
        headers:Object.fromEntries(response.headers.entries()),
        body
      };
    }catch(error){
      if(error?.name==='AbortError')throw new Error('音源请求超时');
      throw error;
    }finally{
      clearTimeout(timer);
    }
  };
  const isExternalHttp=/^https?:/i.test(String(config.url||''));
  let directError=null;
  if(isExternalHttp){
    const proxyBases=[];
    if(/^https?:$/.test(location.protocol)&&new URL(config.url).origin!==location.origin){
      proxyBases.push(location.origin);
    }else if(location.protocol==='file:'){
      proxyBases.push(musicFreeLocalProxyBase());
    }
    for(const base of proxyBases){
      try{
        const response=await readResponse(
          new URL('/api/musicfree-proxy',base).href,
          {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({
              url:config.url,
              method,
              headers:config.headers||{},
              body:config.body??null
            })
          },
          30000
        );
        if(response.headers['x-musicfree-proxy']==='1'&&
          response.headers['x-musicfree-proxy-error']!=='1')return response;
        if(response.headers['x-musicfree-proxy-error']==='1'){
          let detail='本地 MusicFree 中转请求失败';
          try{detail=JSON.parse(response.body)?.error||detail;}catch(error){}
          throw new Error(detail);
        }
      }catch(error){
        directError=error;
      }
    }
  }
  try{return await readResponse(config.url);}
  catch(error){directError=error;}
  if(method!=='GET'){
    throw directError||new Error(
      'MusicFree 请求直连失败，本地同源中转不可用；请使用 npm run web:serve 或 Android APK'
    );
  }
  const configuredTemplates=[
    window.MUSICFREE_CORS_PROXY,
    ...(Array.isArray(window.MUSICFREE_CORS_PROXIES)
      ?window.MUSICFREE_CORS_PROXIES
      :[])
  ].filter(value=>typeof value==='string'&&value.trim());
  const templates=[...configuredTemplates,...(
    Array.isArray(window.MUSICFREE_CORS_PROXY_TEMPLATES)
      ?window.MUSICFREE_CORS_PROXY_TEMPLATES
      :[]
  ).filter(value=>typeof value==='string'&&value.trim())];
  let proxyError=directError;
  for(const template of templates){
    const proxyUrl=template.includes('{url}')||template.includes('{rawUrl}')
      ?template.split('{url}').join(encodeURIComponent(config.url))
        .split('{rawUrl}').join(config.url)
      :`${template}${template.includes('?')?'&':'?'}url=${encodeURIComponent(config.url)}`;
    try{
      return await readResponse(proxyUrl,{
        method:'GET',
        headers:{Accept:'*/*'},
        redirect:'follow'
      });
    }catch(error){proxyError=error;}
  }
  throw proxyError||new Error('在线音源请求失败');
}

function createTextResponse(response,url){
  const headers=new Map(Object.entries(response.headers||{}).map(([key,value])=>[
    key.toLowerCase(),String(value)
  ]));
  const body=String(response.body||'');
  return {
    ok:response.status>=200&&response.status<300,
    status:Number(response.status)||0,
    statusText:response.statusText||'',
    url,
    redirected:false,
    headers:{get:name=>headers.get(String(name||'').toLowerCase())||null},
    text:async()=>body,
    json:async()=>JSON.parse(body),
    arrayBuffer:async()=>new TextEncoder().encode(body).buffer,
    blob:async()=>new Blob([body],{type:headers.get('content-type')||'text/plain'})
  };
}

async function appFetch(input,options={}){
  const url=typeof input==='string'?input:input.url;
  if(nativeMusicSquare?.musicFreeRequest&&/^https?:/i.test(url)&&
    new URL(url).origin!==location.origin){
    const headers=Object.fromEntries(new Headers(options.headers||{}).entries());
    const request=nativeMusicSquare.musicFreeRequest({
      url,
      method:options.method||input.method||'GET',
      headers,
      body:options.body==null?null:String(options.body)
    });
    let response;
    if(options.signal){
      if(options.signal.aborted)throw new Error('请求已取消');
      response=await Promise.race([
        request,
        new Promise((_,reject)=>options.signal.addEventListener(
          'abort',()=>reject(new Error('请求已取消')),{once:true}
        ))
      ]);
    }else{
      response=await request;
    }
    return createTextResponse(response,url);
  }
  return await window.fetch(input,options);
}

function handleMusicFreeWorkerMessage(event){
  const message=event.data||{};
  const respond=payload=>{
    if(musicFreeRuntimeMode==='main')window.musicFreeRuntimeHandleMessage(payload);
    else musicFreeWorker?.postMessage(payload);
  };
  if(message.type==='http'){
    musicFreeHostRequest(message.config||{})
      .then(response=>respond({
        type:'http-result',requestId:message.requestId,response
      }))
      .catch(error=>respond({
        type:'http-result',requestId:message.requestId,error:error.message||String(error)
      }));
    return;
  }
  const pending=musicFreeWorkerCalls.get(message.requestId);
  if(!pending)return;
  clearTimeout(pending.timer);
  musicFreeWorkerCalls.delete(message.requestId);
  if(message.type==='result'&&message.error){
    const error=new Error(message.error.message||'MusicFree 插件运行失败');
    if(message.error.stack)error.stack=message.error.stack;
    pending.reject(error);
  }
  else if(message.type==='loaded')pending.resolve(message.results||[]);
  else pending.resolve(message.result);
}

async function ensureMusicFreeWorker(){
  if(musicFreeWorkerPromise)return musicFreeWorkerPromise;
  musicFreeWorkerPromise=(async()=>{
    const installed=musicFreePluginCandidates();
    const fingerprint=installed.map(plugin=>{
      const current=findMusicFreeCatalogEntry(plugin);
      return `${plugin.id}:${current?.sha256||plugin.sha256||''}`;
    }).join('|');
    if(fingerprint&&musicFreeWorkerFingerprint===fingerprint&&
      ((musicFreeRuntimeMode==='worker'&&musicFreeWorker)||
        (musicFreeRuntimeMode==='main'&&typeof window.musicFreeRuntimeHandleMessage==='function'))){
      return musicFreeRuntimeProviders;
    }
    if(!musicFreeRuntimeMode){
      if(location.protocol==='file:'){
        await ensureMusicFreeMainThreadRuntime();
        musicFreeRuntimeMode='main';
      }else{
        try{
          musicFreeWorker=new Worker(new URL('./musicfree-worker.js',document.baseURI));
          musicFreeRuntimeMode='worker';
          musicFreeWorker.addEventListener('message',handleMusicFreeWorkerMessage);
          musicFreeWorker.addEventListener('error',event=>{
            console.error('MusicFree worker failed',event.message);
            const error=new Error(event.message||'MusicFree 插件运行环境启动失败');
            if(event.error?.stack)error.stack=event.error.stack;
            musicFreeWorkerCalls.forEach(call=>{
              clearTimeout(call.timer);
              call.reject(error);
            });
            musicFreeWorkerCalls.clear();
            musicFreeWorker?.terminate();
            musicFreeWorker=null;
            musicFreeRuntimeMode='';
            musicFreeWorkerFingerprint='';
            musicFreeRuntimeProviders=[];
          });
        }catch(error){
          console.warn('MusicFree worker unavailable; using main thread',error);
          await ensureMusicFreeMainThreadRuntime();
          musicFreeRuntimeMode='main';
        }
      }
    }
    musicFreeWorkerFingerprint='';
    const plugins=[];
    let missingCode=false;
    let metadataChanged=false;
    for(const meta of installed){
      const catalogEntry=findMusicFreeCatalogEntry(meta);
      if(catalogEntry){
        const nextName=catalogEntry.name||meta.name;
        const nextVersion=catalogEntry.version||meta.version;
        if(meta.fileName!==catalogEntry.fileName||meta.name!==nextName||
          meta.version!==nextVersion||meta.downloadUrl!==catalogEntry.downloadUrl){
          metadataChanged=true;
        }
        meta.fileName=catalogEntry.fileName;
        meta.name=nextName;
        meta.version=nextVersion;
        meta.registryUrl=catalogEntry.registryUrl;
        meta.downloadUrl=catalogEntry.downloadUrl;
        meta.source=catalogEntry.source;
        meta.sourceLabel=catalogEntry.sourceLabel;
        meta.category=catalogEntry.category;
      }
      let code=await readMusicFreePluginCode(meta.id);
      const expectedHash=catalogEntry?.sha256||meta.sha256;
      if(!code||(expectedHash&&await musicFreeSha256Base64(new TextEncoder().encode(code))!==expectedHash)){
        const bundled=catalogEntry&&MUSICFREE_PLUGIN_SOURCES[catalogEntry.fileName];
        if(bundled&&await musicFreeSha256Base64(new TextEncoder().encode(bundled))===catalogEntry.sha256){
          code=bundled;
          meta.sha256=catalogEntry.sha256;
          meta.status='installed';
          meta.error='';
          meta.errorDetails='';
          metadataChanged=true;
          await writeMusicFreePlugin(meta.id,code,{...meta,status:'installed'});
        }else{
          meta.status='error';
          meta.error=code?'插件文件校验失败，请重新导入':'插件文件丢失，请重新导入';
          meta.errorDetails='';
          missingCode=true;
          continue;
        }
      }
      plugins.push({
        id:meta.id,
        name:meta.name,
        version:meta.version,
        platform:meta.platform,
        userVariables:meta.userVariables||{},
        code
      });
    }
    if(missingCode||metadataChanged)saveMusicFreeMeta();
    if(!plugins.length)throw new Error('请先导入 MusicFree 音源');
    const workerWasActive=musicFreeRuntimeMode==='worker';
    let results;
    let workerLoadError=null;
    try{
      results=await sendMusicFreeWorker('load',{plugins},120000);
    }catch(error){
      workerLoadError=error;
    }
    if(workerWasActive&&(workerLoadError||results?.some(item=>!item.ok))){
      const workerResults=results;
      const workerInstance=musicFreeWorker;
      try{
        musicFreeRuntimeMode='';
        musicFreeWorkerFingerprint='';
        await ensureMusicFreeMainThreadRuntime();
        musicFreeRuntimeMode='main';
        const mainResults=await sendMusicFreeWorker('load',{plugins},120000);
        const workerSuccessCount=(workerResults||[]).filter(item=>item.ok).length;
        const mainSuccessCount=mainResults.filter(item=>item.ok).length;
        if(workerResults&&mainSuccessCount<workerSuccessCount&&workerInstance===musicFreeWorker){
          musicFreeRuntimeMode='worker';
          results=workerResults;
        }else{
          musicFreeWorker?.terminate();
          musicFreeWorker=null;
          results=mainResults;
        }
      }catch(fallbackError){
        console.warn('MusicFree main-thread fallback failed',fallbackError);
        if(workerInstance===musicFreeWorker&&workerResults){
          musicFreeRuntimeMode='worker';
          results=workerResults;
        }
        if(!results){
          throw new Error(
            `MusicFree Worker 加载失败：${workerLoadError?.message||'未知错误'}；主线程回退失败：${fallbackError.message||'未知错误'}`
          );
        }
      }
    }
    if(!results){
      const error=workerLoadError||new Error('MusicFree 插件运行环境未返回加载结果');
      installed.forEach(meta=>{
        meta.status='error';
        meta.error=error.message||'MusicFree 插件运行环境未启动';
        meta.errorDetails=error.stack||'';
      });
      saveMusicFreeMeta();
      throw error;
    }
    let runtimeMetadataChanged=false;
    const failed=results.filter(item=>!item.ok);
    failed.forEach(item=>{
      const meta=appSettings.musicFreePlugins.find(plugin=>plugin.id===item.id);
      if(meta){
        runtimeMetadataChanged=runtimeMetadataChanged||
          meta.status!=='error'||
          meta.error!==(item.error?.message||'插件加载失败')||
          meta.errorDetails!==(item.error?.stack||'');
        meta.status='error';
        meta.error=item.error?.message||'插件加载失败';
        meta.errorDetails=item.error?.stack||'';
      }
    });
    results.filter(item=>item.ok).forEach(item=>{
      const meta=appSettings.musicFreePlugins.find(plugin=>plugin.id===item.plugin.id);
      if(meta){
        runtimeMetadataChanged=runtimeMetadataChanged||
          meta.status!=='installed'||
          Boolean(meta.error)||
          Boolean(meta.errorDetails);
        meta.status='installed';
        meta.name=item.plugin.name||meta.name;
        meta.version=item.plugin.version||meta.version;
        meta.platform=item.plugin.platform||meta.platform;
        if(item.plugin.capabilities)meta.capabilities=item.plugin.capabilities;
        if(item.plugin.sha256)meta.sha256=item.plugin.sha256;
        meta.error='';
        meta.errorDetails='';
      }
    });
    if(runtimeMetadataChanged)saveMusicFreeMeta();
    const loaded=results.filter(item=>item.ok).map(item=>item.plugin);
    if(!loaded.length)throw new Error(failed[0]?.error?.message||'MusicFree 插件加载失败');
    musicFreeWorkerFingerprint=fingerprint;
    musicFreeRuntimeProviders=loaded;
    return musicFreeRuntimeProviders;
  })().finally(()=>{musicFreeWorkerPromise=null;});
  return musicFreeWorkerPromise;
}

async function callMusicFreePlugin(action,pluginId,payload={}){
  await ensureMusicFreeWorker();
  return await sendMusicFreeWorker('call',{action,pluginId,...payload});
}

async function musicFreeSha256Base64(buffer){
  const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
  if(globalThis.crypto?.subtle){
    const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
    return btoa(String.fromCharCode(...new Uint8Array(digest)));
  }
  await ensureMusicFreeMainThreadRuntime();
  await window.musicFreeEnsureCryptoJs();
  const words=[];
  for(let index=0;index<bytes.length;index++){
    words[index>>>2]|=bytes[index]<<(24-(index%4)*8);
  }
  const wordArray=window.CryptoJS.lib.WordArray.create(words,bytes.length);
  return window.CryptoJS.SHA256(wordArray).toString(window.CryptoJS.enc.Base64);
}

function normalizeMusicFreeHeaders(headers){
  if(!headers||typeof headers!=='object')return {};
  return Object.fromEntries(Object.entries(headers)
    .filter(([key,value])=>key&&value!=null)
    .map(([key,value])=>[String(key),String(value)]));
}

function musicFreeBase64UrlJson(value){
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  let binary='';
  for(const byte of bytes)binary+=String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

function musicFreeTemplateUrl(template,url){
  if(template.includes('{url}')||template.includes('{rawUrl}')){
    return template.split('{url}').join(encodeURIComponent(url))
      .split('{rawUrl}').join(url);
  }
  return `${template}${template.includes('?')?'&':'?'}url=${encodeURIComponent(url)}`;
}

function musicFreeMediaProxyUrl(base,url,headers){
  const proxy=new URL('/api/musicfree-media',base);
  proxy.searchParams.set('url',url);
  const normalized=normalizeMusicFreeHeaders(headers);
  if(Object.keys(normalized).length){
    proxy.searchParams.set('headers',musicFreeBase64UrlJson(normalized));
  }
  return proxy.href;
}

function musicFreePlaybackTarget(url,headers){
  const originalUrl=String(url||'');
  const normalizedHeaders=normalizeMusicFreeHeaders(headers);
  if(!/^https?:/i.test(originalUrl))return {
    url:originalUrl,
    headers:normalizedHeaders,
    candidates:[{url:originalUrl,headers:normalizedHeaders,source:'original'}],
    fallbackUrl:''
  };
  if(nativeMusicSquare?.play){
    return {
      url:originalUrl,
      headers:normalizedHeaders,
      candidates:[{url:originalUrl,headers:normalizedHeaders,source:'native'}],
      fallbackUrl:''
    };
  }
  const candidates=[];
  const add=(candidate)=>{
    if(!candidate?.url||candidates.some(item=>item.url===candidate.url))return;
    candidates.push(candidate);
  };
  if(/^https?:$/.test(location.protocol)){
    add({
      url:musicFreeMediaProxyUrl(location.origin,originalUrl,normalizedHeaders),
      headers:{},
      source:'media-proxy'
    });
  }else if(location.protocol==='file:'){
    add({
      url:musicFreeMediaProxyUrl(musicFreeLocalProxyBase(),originalUrl,normalizedHeaders),
      headers:{},
      source:'local-media-proxy'
    });
  }
  const configuredTemplates=[
    window.MUSICFREE_CORS_PROXY,
    ...(Array.isArray(window.MUSICFREE_CORS_PROXIES)
      ?window.MUSICFREE_CORS_PROXIES
      :[]),
    ...(Array.isArray(window.MUSICFREE_CORS_PROXY_TEMPLATES)
      ?window.MUSICFREE_CORS_PROXY_TEMPLATES
      :[])
  ].filter(value=>typeof value==='string'&&value.trim());
  for(const template of configuredTemplates){
    add({
      url:musicFreeTemplateUrl(template,originalUrl),
      headers:{},
      source:'cors-template'
    });
  }
  add({url:originalUrl,headers:{},source:'original'});
  const active=candidates[0]||{
    url:originalUrl,
    headers:{},
    source:'original'
  };
  return {
    ...active,
    candidates,
    fallbackUrl:candidates[1]?.url||''
  };
}

async function searchMusicFree(keyword,page,limit){
  if(!musicFreePluginCandidates().length)return 0;
  if(!navigator.onLine){
    searchableMusicFreePlugins().forEach(plugin=>
      recordMusicFreeSearchFailure(plugin,new Error('设备当前处于离线状态'))
    );
    return 0;
  }
  let plugins;
  try{
    await ensureMusicFreeWorker();
    plugins=searchableMusicFreePlugins();
  }catch(error){
    musicFreeSearchFailures.push(formatMusicFreeSearchFailure('MusicFree 运行环境',error));
    return 0;
  }
  if(!plugins.length)return 0;
  const outcomes=await Promise.allSettled(plugins.map(plugin=>
    sendMusicFreeWorker('call',{
      action:'search',
      pluginId:plugin.id,
      keyword,
      page,
      limit
    })
  ));
  let added=0;
  let metadataChanged=false;
  outcomes.forEach((outcome,pluginIndex)=>{
    const plugin=plugins[pluginIndex];
    if(outcome.status==='rejected'){
      console.warn(`MusicFree search failed (${plugin.name})`,outcome.reason);
      recordMusicFreeSearchFailure(plugin,outcome.reason);
      return;
    }
    const raw=outcome.value;
    const songs=Array.isArray(raw)?raw:
      Array.isArray(raw?.data)?raw.data:
      Array.isArray(raw?.data?.data)?raw.data.data:
      Array.isArray(raw?.data?.list)?raw.data.list:
      Array.isArray(raw?.list)?raw.list:[];
    const hasSupportedShape=Array.isArray(raw)||Array.isArray(raw?.data)||
      Array.isArray(raw?.data?.data)||Array.isArray(raw?.data?.list)||Array.isArray(raw?.list);
    if(!hasSupportedShape){
      recordMusicFreeSearchFailure(plugin,new Error('搜索结果格式无法识别'));
      console.warn(`MusicFree search returned an unsupported result (${plugin.name})`,raw);
      return;
    }
    const pluginMeta=appSettings.musicFreePlugins.find(item=>item.id===plugin.id);
    if(pluginMeta?.searchError){
      pluginMeta.searchError='';
      pluginMeta.searchErrorAt=0;
      metadataChanged=true;
    }
    songs.forEach((item,index)=>{
      if(!item||typeof item!=='object')return;
      const sourceId=String(item.id??item.songmid??item.songId??item.mid??index);
      const uid=`musicfree-${plugin.id}-${sourceId}`;
      if(state.trackMap.has(uid))return;
      const artists=item.artist??item.artists??item.singer??item.author??'';
      const artist=Array.isArray(artists)
        ?artists.map(value=>typeof value==='string'?value:(value?.name||'')).filter(Boolean).join(' / ')
        :typeof artists==='object'?(artists?.name||''):String(artists||'');
      const track={
        uid,
        source:'musicfree',
        displayIndex:(page-1)*Math.max(1,limit||PAGE_SIZE)+index+1,
        keyword,
        songid:sourceId,
        title:item.title||item.name||item.songName||item.musicName||'',
        artist,
        album:typeof item.album==='string'?item.album:(item.album?.name||''),
        cover:item.artwork||item.cover||item.pic||item.albumArt||null,
        audioUrl:null,
        audioHeaders:null,
        lrc:null,
        lrcUrl:null,
        detailsLoaded:false,
        quality:null,
        qualityLabel:null,
        musicFreePluginId:plugin.id,
        musicFreeSourceName:plugin.name,
        musicFreeItem:item
      };
      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });
  });
  if(metadataChanged)saveMusicFreeMeta();
  return added;
}

function formatMusicFreeSearchFailure(source,error){
  const message=String(error?.message||error||'未知错误').trim();
  const normalized=message.toLowerCase();
  let category='音源状态异常';
  if(!navigator.onLine||/offline|离线|network is unreachable/.test(normalized)){
    category='网络连接不可用';
  }else if(/timeout|timed out|超时/.test(normalized)){
    category='网络请求超时';
  }else if(location.protocol==='file:'&&!nativeMusicSquare?.musicFreeRequest&&
    /failed to fetch|networkerror|load failed|cors|中转/.test(normalized)){
    category='浏览器在线中转失败';
  }else if(/failed to fetch|networkerror|load failed|network request failed|网络请求失败/.test(normalized)){
    category='网络连接失败';
  }else if(/not installed|未安装|已移除|文件丢失|sha-256|校验失败/.test(normalized)){
    category='音源未安装或文件失效';
  }else if(/worker|plugin|script|runtime|插件|运行环境/.test(normalized)){
    category='音源运行状态异常';
  }else if(/格式|返回|result|response|json/.test(normalized)){
    category='音源返回数据异常';
  }
  const detail=message&&message!=='未知错误'?`；详情：${message}`:'';
  return `${source}: ${category}。请检查网络连接或音源状态${detail}`;
}

function recordMusicFreeSearchFailure(plugin,error){
  const source=typeof plugin==='string'?plugin:(plugin?.name||'MusicFree');
  const message=formatMusicFreeSearchFailure(source,error);
  musicFreeSearchFailures.push(message);
  if(plugin?.id){
    const meta=appSettings.musicFreePlugins.find(item=>item.id===plugin.id);
    if(meta){
      meta.searchError=message;
      meta.searchErrorAt=Date.now();
      saveMusicFreeMeta();
    }
  }
  return message;
}
