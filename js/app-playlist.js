/* Playlist rendering, selection, source unification, and downloads. */
function handleDownloadCurrent(){
  return openDownloadQualityPicker(state.currentTrack);
}

function addCurrentToPlaylist(){
  const plId=state.selectedPlaylistId;
  if(!plId){showToast(t('toastNeedPlaylistSelected'));return;}
  const track=state.currentTrack;
  if(!track){showToast(t('toastNoCurrentTrack'));return;}
  const pl=state.playlists.find(p=>p.id===plId);
  if(!pl){showToast(t('toastNeedPlaylistSelected'));return;}
  if(pl.tracks.some(tk=>tk.uid===track.uid)){
    showToast(t('toastAlreadyInList'));
    return;
  }
  pl.tracks.push(cloneTrackForPlaylist(track));
  state.selectedPlaylistId=pl.id;
  saveLibraryToStorage();
  renderPlaylistList();
  showToast(t('toastAddedToPlaylist'));
}

function deleteSelectedPlaylist(){
  const plId=state.selectedPlaylistId;
  if(!plId){showToast(t('toastNeedPlaylistSelected'));return;}
  const idx=state.playlists.findIndex(p=>p.id===plId);
  if(idx<0){showToast(t('toastNeedPlaylistSelected'));return;}
  if(!window.confirm(t('confirmDeletePlaylist')))return;

  state.playlists.splice(idx,1);
  const next=state.playlists[Math.min(idx,state.playlists.length-1)]||state.playlists[0]||null;
  state.playContext.playlistId=next?next.id:null;
  state.selectedPlaylistId=next?.id||'';
  if(state.playContext.type==='playlist' && !next){
    state.playContext.index=-1;
  }
  renderPlaylistOptions();
  if(next)dom.playlistHeaderSelect.value=next.id;
  saveLibraryToStorage();
  renderPlaylistList();
  showToast(t('toastPlaylistDeleted'));
}

function removeTrackFromCurrentPlaylist(trackUid,ask=true){
  const plId=state.selectedPlaylistId;
  const pl=state.playlists.find(p=>p.id===plId);
  if(!pl)return;
  const idx=pl.tracks.findIndex(tk=>tk.uid===trackUid);
  if(idx<0)return;
  const track=pl.tracks[idx];
  if(ask&&track?.source==='local'){
    openLocalDeleteDialog(track,'playlists');
    return;
  }
  if(ask&&!window.confirm(t('confirmRemoveTrack')))return;

  const removed=pl.tracks.splice(idx,1)[0];
  if(state.playContext.type==='playlist' && state.playContext.playlistId===plId){
    if(state.currentTrack && removed && state.currentTrack.uid===removed.uid){
      state.playContext.index=pl.tracks.length ? Math.min(idx,pl.tracks.length-1) : -1;
    }else if(idx<state.playContext.index){
      state.playContext.index-=1;
    }else if(state.playContext.index>=pl.tracks.length){
      state.playContext.index=pl.tracks.length-1;
    }
  }
  saveLibraryToStorage();
  renderPlaylistList();
  showToast(t('toastTrackRemovedFromPlaylist'));
}

// ===================== 搜索结果 / 播放列表渲染 =====================

function changePlaylistPage(direction){
  const totalPages=Number($('playlist-pagination').dataset.totalPages)||1;
  const activeTab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  if(state.searchInProgress)return;
  if(direction<0){
    if(state.libraryPage<=1)return;
    state.libraryPage--;
    renderPlaylistList();
    return;
  }
  if(state.libraryPage<totalPages){
    state.libraryPage++;
    renderPlaylistList();
    return;
  }
  if(activeTab==='results'&&state.searchKeyword&&!state.noMoreResults){
    if(!enabledSearchSources().length){
      showToast(t('searchStatusNoSource'));
      return;
    }
    state.libraryPage++;
    $('playlist-page-next').disabled=true;
    requestMoreResults();
  }
}

function renderMiniSearchList(){
  const wrap=dom.searchMiniList;
  wrap.innerHTML='';
  const query=state.searchKeyword.trim().toLocaleLowerCase();
  state.playlists.filter(pl=>query&&pl.name.toLocaleLowerCase().includes(query)).forEach(playlist=>{
    const item=document.createElement('div');
    item.className='search-mini-item ripple-target';
    const meta=document.createElement('div');
    meta.className='mini-meta-main';
    const title=document.createElement('div');
    title.className='mini-title';
    title.textContent=playlist.name;
    const sub=document.createElement('div');
    sub.className='mini-artist';
    sub.textContent='歌单';
    meta.append(title,sub);
    item.appendChild(meta);
    item.addEventListener('click',()=>{
      selectLibrary('playlist',playlist.id);
      document.querySelector('#app-dock').classList.remove('search-open');
    });
    wrap.appendChild(item);
  });
  const out=getInterleavedSearchList();
  out.forEach((track,i)=>{
    const item=document.createElement('div');
    item.className='search-mini-item ripple-target';
    const meta=document.createElement('div');
    meta.className='mini-meta-main';
    const tt=document.createElement('div');
    tt.className='mini-title'; tt.textContent=track.title||'Unknown';
    const ar=document.createElement('div');
    ar.className='mini-artist'; ar.textContent=track.artist||'';
    meta.appendChild(tt);meta.appendChild(ar);
    const right=document.createElement('div');
    right.className='mini-right';
    const badge=document.createElement('div');
    badge.className='mini-badge'; badge.textContent='#'+(i+1);
    const src=document.createElement('div');
    src.className='mini-source';
    const dot=document.createElement('span');
    dot.className='source-dot '+track.source;
    const txt=document.createElement('span');
    txt.textContent=sourceLabel(track);
    src.appendChild(dot);src.appendChild(txt);
    right.appendChild(badge);right.appendChild(src);
    item.appendChild(meta);item.appendChild(right);
    item.addEventListener('click',()=>{
      const visible=getInterleavedSearchList();
      const idx=visible.findIndex(x=>x.uid===track.uid);
      playFromList('results',idx);
      document.body.dataset.view='player';
      updateDockNavigation();
      document.querySelector('#app-dock').classList.remove('search-open');
    });
    wrap.appendChild(item);
  });
  document.querySelector('#app-dock').classList.remove('search-open');
}

function updatePlaylistInfoLabel(){
  const tab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  if(dom.playlistInfo){
    if(tab==='results') dom.playlistInfo.textContent = t('playlistInfoResults');
    else if(tab==='favorites') dom.playlistInfo.textContent = t('playlistInfoFavorites');
    else {
      const pl=state.playlists.find(p=>p.id===state.selectedPlaylistId);
      const base=t('playlistInfoPlaylist');
      dom.playlistInfo.textContent = pl? (base+' · '+pl.name) : base;
    }
  }
  if(typeof syncPlaylistHeaderSelectWidth==='function')syncPlaylistHeaderSelectWidth();
  if(typeof saveLibraryViewState==='function')saveLibraryViewState();
}

function currentLibraryTracks(tab){
  if(tab==='favorites')return state.favorites;
  if(tab==='playlists'){
    return state.playlists.find(playlist=>playlist.id===state.selectedPlaylistId)?.tracks||[];
  }
  const results=getInterleavedSearchList();
  return results.length?results:state.searchResults;
}

function updateSearchResultsLayout(activeTab){
  const layout=document.querySelector('.layout');
  const hasSearchResults=activeTab==='results'&&state.searchResults.length>0;
  layout.classList.toggle('has-search-results',hasSearchResults);
  updateLibraryToggleButton();
}

function updateBulkSelectionUI(activeTab,list){
  const toolbar=$('bulk-selection-toolbar');
  toolbar.hidden=false;
  const active=state.selectionMode;
  $('selection-toggle-btn').innerHTML=`${iconMarkup(active?'close':'check')}<span>${active?'完成':'多选'}</span>`;
  $('selection-all-btn').hidden=!active;
  $('selection-favorite-btn').hidden=!active;
  $('selection-add-btn').hidden=!active;
  $('selection-remove-btn').hidden=!active||activeTab==='results';
  $('selection-count').hidden=!active;
  const allSelected=list.length>0&&list.every(track=>state.selectedTracks.has(track.uid));
  $('selection-all-btn').innerHTML=`${iconMarkup(allSelected?'close':'check-all')}<span>${allSelected?'取消全选':'全选'}</span>`;
  $('selection-count').textContent=`已选 ${state.selectedTracks.size}`;
  const playlistToolsVisible=(activeTab==='playlists'&&state.playlists.length>0)||
    (activeTab==='favorites'&&state.favorites.length>0);
  // In-playlist song search belongs to a concrete self-created playlist only:
  // never show it for search results, favorites, or when no playlist exists.
  const playlistSearchVisible=activeTab==='playlists'&&state.playlists.length>0;
  if(dom.playlistSortControl)dom.playlistSortControl.hidden=!playlistToolsVisible;
  if(dom.playlistSongSearchBtn)dom.playlistSongSearchBtn.hidden=!playlistSearchVisible;
  if(dom.playlistSongSearchInput){
    dom.playlistSongSearchInput.placeholder='搜索歌名';
    dom.playlistSongSearchInput.setAttribute('aria-label','搜索歌单内歌曲名');
  }
  if(dom.playlistSortSelect)dom.playlistSortSelect.value=state.playlistSort;
  if(!playlistSearchVisible&&dom.playlistSongSearchInput){
    // Leaving a concrete playlist (or having no playlist at all) closes the
    // in-playlist search and discards its filter so the next view is not
    // silently filtered by a hidden query.
    state.playlistSongQuery='';
    dom.playlistSongSearchInput.value='';
    dom.playlistSongSearchInput.hidden=true;
    dom.playlistSongSearchBtn?.setAttribute('aria-expanded','false');
  }
}

function applyBulkSelection(action){
  const tab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  const list=currentLibraryTracks(tab);
  const selected=list.filter(track=>state.selectedTracks.has(track.uid));
  if(action==='all'){
    const allSelected=list.length>0&&list.every(track=>state.selectedTracks.has(track.uid));
    list.forEach(track=>allSelected?state.selectedTracks.delete(track.uid):state.selectedTracks.add(track.uid));
  }else if(action==='favorite'){
    selected.forEach(track=>{
      if(!state.favorites.some(item=>item.uid===track.uid))state.favorites.push(cloneTrackForFavorites(track));
    });
    showToast(`已收藏 ${selected.length} 首歌曲`);
    state.selectionMode=false;
    state.selectedTracks.clear();
    saveLibraryToStorage();
  }else if(action==='add'){
    if(!selected.length){showToast('请先选择歌曲');return;}
    openBulkPlaylistPicker(selected);
    return;
  }else if(action==='remove'){
    const selectedIds=new Set(selected.map(track=>track.uid));
    if(tab==='favorites')state.favorites=state.favorites.filter(track=>!selectedIds.has(track.uid));
    else{
      const playlist=state.playlists.find(item=>item.id===state.selectedPlaylistId);
      if(playlist)playlist.tracks=playlist.tracks.filter(track=>!selectedIds.has(track.uid));
    }
    showToast(`已移除 ${selected.length} 首歌曲`);
    state.selectionMode=false;
    state.selectedTracks.clear();
    saveLibraryToStorage();
  }
  renderPlaylistOptions();
  renderPlaylistList();
}

function getSelectedPlaylist(){
  return state.playlists.find(item=>item.id===state.selectedPlaylistId)||state.playlists[0]||null;
}

function closeBulkPlaylistPicker(clearTracks=true){
  dom.bulkPlaylistModal.classList.remove('show');
  if(clearTracks)pendingBulkPlaylistTracks=[];
}

function openBulkPlaylistPicker(selectedTracks=null){
  const tab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  const list=selectedTracks?.length?selectedTracks:currentLibraryTracks(tab).filter(track=>state.selectedTracks.has(track.uid));
  if(!list.length){showToast('请先选择歌曲');return;}
  pendingBulkPlaylistTracks=[...list];
  dom.bulkPlaylistDesc.textContent=`已选 ${list.length} 首歌曲，请选择要加入的具体歌单。`;
  dom.bulkPlaylistOptions.replaceChildren();
  if(!state.playlists.length){
    const empty=document.createElement('div');
    empty.className='playlist-choice-empty';
    empty.textContent='暂无自建歌单，请先新建歌单。';
    dom.bulkPlaylistOptions.appendChild(empty);
  }else{
    state.playlists.forEach(playlist=>{
      const button=document.createElement('button');
      button.type='button';
      button.className='playlist-choice-item ripple-target';
      button.innerHTML=`${iconMarkup('playlist')}<span class="playlist-choice-copy"><strong></strong><small></small></span>`;
      button.querySelector('strong').textContent=playlist.name;
      button.querySelector('small').textContent=`${(playlist.tracks||[]).length} 首歌曲`;
      button.addEventListener('click',()=>addPendingTracksToPlaylist(playlist.id));
      dom.bulkPlaylistOptions.appendChild(button);
    });
  }
  dom.bulkPlaylistModal.classList.add('show');
}

function addPendingTracksToPlaylist(playlistId){
  const playlist=state.playlists.find(item=>item.id===playlistId);
  if(!playlist||!pendingBulkPlaylistTracks.length)return;
  let added=0;
  let existing=0;
  pendingBulkPlaylistTracks.forEach(track=>{
    if(playlist.tracks.some(item=>item.uid===track.uid)){
      existing++;
      return;
    }
    playlist.tracks.push(cloneTrackForPlaylist(track));
    added++;
  });
  state.selectionMode=false;
  state.selectedTracks.clear();
  saveLibraryToStorage();
  renderPlaylistOptions();
  renderPlaylistTree();
  renderPlaylistList();
  closeBulkPlaylistPicker();
  showToast(existing?`已加入 ${added} 首，${existing} 首已在歌单`:`已加入 ${added} 首到「${playlist.name}」`);
}

function updatePlaylistTools(activeTab,list){
  const selectedPlaylist=activeTab==='playlists'&&state.playlists.length>0
    ?getSelectedPlaylist()
    :null;
  const commandVisible=Boolean(selectedPlaylist);
  if(dom.playlistCommandToolbar)dom.playlistCommandToolbar.hidden=!commandVisible;
  if(dom.deletePlaylistBtn)dom.deletePlaylistBtn.disabled=!selectedPlaylist;
  if(dom.addCurrentBtn)dom.addCurrentBtn.disabled=!selectedPlaylist;
  if(!dom.playlistBulkTools)return;
  const toolsVisible=Boolean(selectedPlaylist)&&(selectedPlaylist.tracks||[]).length>0;
  dom.playlistBulkTools.hidden=!toolsVisible;
  const expanded=toolsVisible&&state.playlistBulkExpanded;
  if(dom.playlistBulkActions)dom.playlistBulkActions.hidden=!expanded;
  if(dom.playlistBulkToggle)dom.playlistBulkToggle.setAttribute('aria-expanded',String(expanded));
  dom.playlistSourceBtn.disabled=playlistSourceBusy||playlistDownloadBusy;
  dom.playlistDownloadAllBtn.disabled=playlistDownloadBusy||playlistSourceBusy;
  if(!toolsVisible&&!playlistDownloadBusy)dom.playlistBulkStatus.textContent='';
}

function comparePlaylistTitles(left,right){
  return String(left.title||'').localeCompare(String(right.title||''),'zh-Hans-CN',{
    numeric:true,
    sensitivity:'base'
  });
}

function sortPlaylistDisplayTracks(tracks){
  const original=tracks.map((track,index)=>({track,index}));
  const mode=state.playlistSort||'original';
  if(mode==='original')return tracks.slice();
  original.sort((left,right)=>{
    let result=0;
    if(mode.startsWith('added-')){
      const leftTime=trackEntryTimestamp(left.track);
      const rightTime=trackEntryTimestamp(right.track);
      if(leftTime===null&&rightTime===null)result=0;
      else if(leftTime===null)return 1;
      else if(rightTime===null)return -1;
      else result=leftTime-rightTime;
      if(mode==='added-desc'&&result!==0)result*=-1;
    }else if(mode.startsWith('title-')){
      result=comparePlaylistTitles(left.track,right.track);
      if(mode==='title-desc'&&result!==0)result*=-1;
    }
    return result||left.index-right.index;
  });
  return original.map(item=>item.track);
}

function currentTrackLibraryLocation(){
  const track=state.currentTrack;
  if(!track?.uid)return null;
  const findPlaylistLocation=playlistId=>{
    const playlist=state.playlists.find(item=>item.id===playlistId);
    const index=playlist?.tracks?.findIndex(item=>item.uid===track.uid)??-1;
    return playlist&&index>=0
      ?{type:'playlist',playlistId:playlist.id,index}
      :null;
  };
  const preferred=state.playContext.type==='playlist'
    ?findPlaylistLocation(state.playContext.playlistId)
    :state.playContext.type==='favorites'
      ?(()=>{
          const index=state.favorites.findIndex(item=>item.uid===track.uid);
          return index>=0?{type:'favorites',playlistId:null,index}:null;
        })()
      :null;
  if(preferred)return preferred;
  for(const playlist of state.playlists){
    const location=findPlaylistLocation(playlist.id);
    if(location)return location;
  }
  const favoriteIndex=state.favorites.findIndex(item=>item.uid===track.uid);
  return favoriteIndex>=0?{type:'favorites',playlistId:null,index:favoriteIndex}:null;
}

function revealCurrentTrackInLibrary(){
  const location=currentTrackLibraryLocation();
  if(!location)return false;
  state.playlistSongQuery='';
  if(dom.playlistSongSearchInput){
    dom.playlistSongSearchInput.value='';
    dom.playlistSongSearchInput.hidden=true;
    dom.playlistSongSearchBtn?.setAttribute('aria-expanded','false');
  }
  const tracks=location.type==='favorites'
    ?state.favorites
    :state.playlists.find(item=>item.id===location.playlistId)?.tracks||[];
  const ordered=sortPlaylistDisplayTracks(tracks);
  const displayIndex=ordered.findIndex(track=>track.uid===state.currentTrack.uid);
  const page=displayIndex>=0?Math.floor(displayIndex/PAGE_SIZE)+1:1;

  document.body.dataset.view='home';
  document.body.dataset.playerStage='collapsed';
  appSettings.playerStageCollapsed=true;
  saveAppSettings();
  document.querySelector('.layout').classList.remove('profile-home');
  setLibraryOpen(false);
  selectLibrary(location.type,location.playlistId,{
    page,
    revealTrackUid:state.currentTrack.uid,
    playContextIndex:location.index
  });
  return true;
}

function setPlaylistSourceProgress(message){
  if(dom.playlistSourceProgress)dom.playlistSourceProgress.textContent=message||'';
}

function playlistSourceChoices(){
  return [
    {key:'auto',label:'自动修复音源',dot:'musicfree'},
    {key:'netease',label:'网易云音乐',dot:'netease'},
    {key:'qq',label:'QQ 音乐',dot:'qq'},
    {key:'kuwo',label:'酷我音乐',dot:'kuwo'},
    {key:'joox',label:'JOOX',dot:'joox'},
    {key:'musicfree',label:'MusicFree 音源',dot:'musicfree'},
    {key:'local',label:'本地歌曲',dot:'local'}
  ];
}

function renderPlaylistSourceOptions(){
  const playlist=getSelectedPlaylist();
  dom.playlistSourceOptions.replaceChildren();
  if(!playlist)return;
  const tracks=playlist.tracks||[];
  const onlineTracks=tracks.filter(track=>track.source!=='local');
  playlistSourceChoices().forEach(choice=>{
    const button=document.createElement('button');
    button.type='button';
    button.className='playlist-source-item ripple-target';
    const dot=document.createElement('span');
    dot.className=`source-dot ${choice.dot}`;
    const copy=document.createElement('span');
    copy.className='playlist-source-copy';
    const name=document.createElement('strong');
    name.textContent=choice.label;
    const detail=document.createElement('small');
    const currentCount=choice.key==='auto'
      ?tracks.filter(track=>track.fallbackSource?.source).length
      :tracks.filter(track=>track.source===choice.key).length;
    detail.textContent=choice.key==='auto'
      ?`已有备用音源 ${currentCount}/${onlineTracks.length} 首`
      :`当前 ${currentCount}/${tracks.length} 首`;
    copy.append(name,detail);
    button.append(dot,copy);
    const unavailable=choice.key==='auto'
      ?!onlineTracks.length
      :choice.key==='musicfree'&&!installedMusicFreePlugins().length;
    button.disabled=playlistSourceBusy||!tracks.length||unavailable;
    if(choice.key==='auto'&&!onlineTracks.length)detail.textContent='当前没有在线歌曲';
    if(unavailable&&choice.key!=='auto')detail.textContent='尚未导入 MusicFree 音源';
    button.addEventListener('click',()=>choice.key==='auto'
      ?void repairSelectedPlaylistSources()
      :void unifySelectedPlaylistSource(choice.key));
    dom.playlistSourceOptions.appendChild(button);
  });
}

function openPlaylistSourceModal(){
  const playlist=getSelectedPlaylist();
  if(!playlist){showToast('请先新建歌单');return;}
  if(!(playlist.tracks||[]).length){showToast('当前歌单没有歌曲');return;}
  setPlaylistSourceProgress('');
  renderPlaylistSourceOptions();
  dom.playlistSourceModal.classList.add('show');
}

function closePlaylistSourceModal(){
  if(playlistSourceBusy)return;
  dom.playlistSourceModal.classList.remove('show');
}

function sourceArtistForQuery(track){
  const artist=String(track?.artist||'').trim();
  return /^(本地文件|本地歌曲|unknown|未知)$/i.test(artist)?'':artist;
}

function sameTrackForSource(left,right){
  if(sameTrackRecording(left,right))return true;
  if(normalizedTrackText(left?.title)!==normalizedTrackText(right?.title))return false;
  const leftArtist=sourceArtistForQuery(left);
  const rightArtist=sourceArtistForQuery(right);
  return !leftArtist||!rightArtist;
}

function findLocalSourceCandidate(track){
  const localTracks=getLocalTracks();
  const exact=localTracks.find(candidate=>candidate.downloadSourceUid===track?.uid);
  if(exact)return exact;
  return localTracks
    .filter(candidate=>candidate.uid!==track?.uid&&sameTrackForSource(track,candidate))
    .sort((left,right)=>
      Number(Boolean(right.nativeUri||right.audioUrl))-Number(Boolean(left.nativeUri||left.audioUrl))||
      (trackEntryTimestamp(right)||0)-(trackEntryTimestamp(left)||0)
    )[0]||null;
}

async function findTrackOnSource(track,source,options={}){
  if(source==='local')return findLocalSourceCandidate(track);
  const previousResults=state.searchResults;
  const previousTrackMap=state.trackMap;
  state.searchResults=[];
  state.trackMap=new Map();
  try{
    const query=[track.title,sourceArtistForQuery(track)].filter(Boolean).join(' ').trim();
    if(!query)return null;
    if(source==='netease')await searchNetease(query,1,12);
    else if(source==='qq')await searchQQ(query,1,12);
    else if(source==='kuwo')await searchKuwo(query,1,12);
    else if(source==='joox')await searchJoox(query,12);
    else if(source==='musicfree')await searchMusicFree(query,1,12);
    else return null;
    return state.searchResults
      .filter(candidate=>candidate.source===source&&sameTrackForSource(track,candidate)&&
        (typeof options.accept!=='function'||options.accept(candidate)))
      .sort((left,right)=>
        Number(Boolean(right.audioUrl))-Number(Boolean(left.audioUrl))||
        Number(Boolean(right.cover))-Number(Boolean(left.cover))
      )[0]||null;
  }catch(error){
    console.warn(`source match failed: ${source}`,error);
    return null;
  }finally{
    state.searchResults=previousResults;
    state.trackMap=previousTrackMap;
  }
}

async function repairSelectedPlaylistSources(){
  if(playlistSourceBusy||state.searchInProgress)return;
  const playlist=getSelectedPlaylist();
  if(!playlist)return;
  const tracks=playlist.tracks||[];
  const onlineTracks=tracks.filter(track=>track.source!=='local');
  if(!onlineTracks.length){
    showToast('当前歌单没有在线歌曲');
    return;
  }
  playlistSourceBusy=true;
  renderPlaylistSourceOptions();
  updatePlaylistTools('playlists',tracks);
  let updated=0;
  let failed=0;
  try{
    for(let index=0;index<tracks.length;index++){
      const track=tracks[index];
      if(track.source==='local')continue;
      setPlaylistSourceProgress(
        `正在联网刷新 ${index+1}/${tracks.length} · ${track.title||'未知歌曲'}`
      );
      try{
        const recovered=await forceRefreshTrackSource(track,{force:true,reason:'playlist-repair'});
        if(recovered)updated++;
        else failed++;
      }catch(error){
        console.warn('playlist source repair failed',track,error);
        failed++;
      }
    }
    saveLibraryToStorage();
    renderPlaylistOptions();
    renderPlaylistTree();
    renderPlaylistList();
    const summary=`音源修复完成：已刷新 ${updated} 首${failed?`，仍失败 ${failed} 首`:''}`;
    setPlaylistSourceProgress(summary);
    showToast(summary);
  }finally{
    playlistSourceBusy=false;
    renderPlaylistSourceOptions();
    updatePlaylistTools('playlists',tracks);
  }
}

async function unifySelectedPlaylistSource(source){
  if(playlistSourceBusy||state.searchInProgress)return;
  if(source==='auto'){
    await repairSelectedPlaylistSources();
    return;
  }
  const playlist=getSelectedPlaylist();
  if(!playlist)return;
  const choice=playlistSourceChoices().find(item=>item.key===source);
  if(!choice)return;
  if(source==='musicfree'&&!installedMusicFreePlugins().length){
    showToast('请先导入 MusicFree 音源');
    return;
  }
  playlistSourceBusy=true;
  renderPlaylistSourceOptions();
  let updated=0;
  let unchanged=0;
  let missing=0;
  try{
    const tracks=playlist.tracks||[];
    const total=tracks.length;
    let processed=0;
    for(let index=0;index<tracks.length;index++){
      const track=tracks[index];
      processed++;
      if(track.source===source){
        unchanged++;
        setPlaylistSourceProgress(`正在检查 ${processed}/${total} · ${track.title||'未知歌曲'}`);
        continue;
      }
      setPlaylistSourceProgress(`正在匹配 ${processed}/${total} · ${track.title||'未知歌曲'}`);
      const replacement=await findTrackOnSource(track,source);
      if(replacement){
        const nextTrack={
          ...replacement,
          lrc:replacement.lrc||track.lrc||'',
          playlistAddedAt:normalizedTrackTimestamp(track.playlistAddedAt)||trackEntryTimestamp(track)||Date.now()
        };
        tracks[index]=nextTrack;
        state.trackMap.set(nextTrack.uid,nextTrack);
        updated++;
      }else{
        missing++;
      }
    }
    saveLibraryToStorage();
    renderPlaylistOptions();
    renderPlaylistTree();
    renderPlaylistList();
    const summary=`统一来源完成：更新 ${updated} 首，已是${choice.label} ${unchanged} 首，未匹配 ${missing} 首`;
    setPlaylistSourceProgress(summary);
    showToast(summary);
    setTimeout(()=>{
      if(!playlistSourceBusy)dom.playlistSourceModal.classList.remove('show');
    },1100);
  }finally{
    playlistSourceBusy=false;
    renderPlaylistSourceOptions();
    updatePlaylistTools('playlists',getSelectedPlaylist()?.tracks||[]);
  }
}

async function downloadSelectedPlaylist(){
  if(playlistDownloadBusy)return;
  const playlist=getSelectedPlaylist();
  if(!playlist){showToast('请先新建歌单');return;}
  const tracks=(playlist.tracks||[]).filter(track=>track.source!=='local');
  if(!tracks.length){showToast('当前歌单没有可下载的在线歌曲');return;}
  playlistDownloadBusy=true;
  dom.playlistSourceBtn.disabled=true;
  dom.playlistDownloadAllBtn.disabled=true;
  let success=0;
  let failed=0;
  try{
    for(let index=0;index<tracks.length;index++){
      const track=tracks[index];
      dom.playlistBulkStatus.textContent=`下载 ${index+1}/${tracks.length} · ${track.title||'未知歌曲'}`;
      try{
        await ensureTrackDetails(track);
        if(await downloadTrack(track,{quiet:true,render:false}))success++;
        else failed++;
      }catch(error){
        console.warn('playlist download failed',track,error);
        failed++;
      }
    }
    renderPlaylistList();
    dom.playlistBulkStatus.textContent=`完成：成功 ${success} 首，失败 ${failed} 首`;
    showToast(`歌单下载完成：成功 ${success} 首${failed?`，失败 ${failed} 首`:''}`);
  }finally{
    playlistDownloadBusy=false;
    updatePlaylistTools('playlists',playlist.tracks||[]);
  }
}

function renderPlaylistList(options={}){
  const wrap=dom.playlistList;
  wrap.innerHTML='';
  const playlistMatches=$('playlist-search-matches');
  playlistMatches.replaceChildren();
  const activeTab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  $('results-count').textContent=state.searchResults.length;
  $('favorites-count').textContent=state.favorites.length;
  let list=[];
  if(activeTab==='results'){
    const query=state.searchKeyword.trim().toLocaleLowerCase();
    state.playlists
      .filter(playlist=>query&&playlist.name.toLocaleLowerCase().includes(query))
      .forEach(playlist=>{
        const item=document.createElement('button');
        item.className='playlist-search-match';
        item.type='button';
        item.innerHTML=`${iconMarkup('playlist')}<span></span><small></small>`;
        item.querySelector('span').textContent=playlist.name;
        item.querySelector('small').textContent=`歌单 · ${(playlist.tracks||[]).length} 首`;
        item.addEventListener('click',()=>selectLibrary('playlist',playlist.id));
        playlistMatches.appendChild(item);
      });
    list=getInterleavedSearchList();
    if(!list.length && state.searchResults.length){
      list=[...state.searchResults];
    }
  }else if(activeTab==='favorites'){
    const titleQuery=state.playlistSongQuery.trim().toLocaleLowerCase();
    const filtered=titleQuery
      ?state.favorites.filter(track=>String(track.title||'').toLocaleLowerCase().includes(titleQuery))
      :state.favorites.slice();
    list=sortPlaylistDisplayTracks(filtered);
  }else{
    renderPlaylistOptions();
    if(!state.playlists.length){
      updatePlaylistInfoLabel();
      list=[];
    }else{
      const pl=state.playlists.find(p=>p.id===state.selectedPlaylistId)||state.playlists[0];
      dom.playlistHeaderSelect.value=pl.id;
      state.selectedPlaylistId=pl.id;
      state.playContext.playlistId=pl.id;
      const titleQuery=state.playlistSongQuery.trim().toLocaleLowerCase();
      const filtered=titleQuery
        ?pl.tracks.filter(track=>String(track.title||'').toLocaleLowerCase().includes(titleQuery))
        :pl.tracks.slice();
      list=sortPlaylistDisplayTracks(filtered);
    }
  }
  if(activeTab==='favorites')dom.playlistHeaderSelect.value=FAVORITES_PLAYLIST_ID;
  else if(activeTab==='results')dom.playlistHeaderSelect.value='';
  else dom.playlistHeaderSelect.value=state.selectedPlaylistId;
  updatePlaylistInfoLabel();
  renderPlaylistTree();
  updateSearchResultsLayout(activeTab);
  updatePlaylistTools(activeTab,list);
  updateBulkSelectionUI(activeTab,list);

  const totalPages=Math.max(1,Math.ceil(list.length/PAGE_SIZE));
  state.libraryPage=Math.max(1,Math.min(state.libraryPage,totalPages));
  const pageStart=(state.libraryPage-1)*PAGE_SIZE;
  const pageTracks=list.slice(pageStart,pageStart+PAGE_SIZE);
  const canLoadSearchPage=activeTab==='results'&&Boolean(state.searchKeyword)&&!state.noMoreResults;
  const pager=$('playlist-pagination');
  const pagerLabel=$('playlist-page-label');
  const previousPage=$('playlist-page-prev');
  const nextPage=$('playlist-page-next');
  pager.dataset.totalPages=String(totalPages);
  pager.hidden=totalPages<=1&&!canLoadSearchPage;
  pagerLabel.textContent=`${state.libraryPage} / ${totalPages}${canLoadSearchPage?'+':''}`;
  previousPage.disabled=state.libraryPage<=1||state.searchInProgress;
  nextPage.disabled=(state.libraryPage>=totalPages&&!canLoadSearchPage)||state.searchInProgress;

  if(!list.length){
    const empty=document.createElement('div');
    empty.className='track-empty';
    if(activeTab==='results'&&musicFreeSearchFailures.length){
      empty.textContent=musicFreeSearchFailures.some(message=>message.includes('file://'))
        ?'MusicFree 在线搜索被 file:// 浏览器跨域限制拦截，请在 Android APK 中使用。'
        :'MusicFree 搜索失败，请检查网络连接或音源状态。';
      empty.title=musicFreeSearchFailures.join('\n');
    }else{
      empty.textContent=activeTab==='results'
        ? (playlistMatches.childElementCount?'没有匹配的歌曲':'搜索歌曲，结果会显示在这里')
        : activeTab==='favorites'
          ?(state.playlistSongQuery.trim()?'没有匹配的收藏歌曲':'喜欢的歌曲会显示在这里')
          : state.playlistSongQuery.trim()?'没有匹配的歌曲名':'这个歌单还没有歌曲';
    }
    wrap.appendChild(empty);
  }

  pageTracks.forEach((track,idx)=>{
    const listIndex=pageStart+idx;
    const item=document.createElement('div');
    item.className='track-item ripple-target';
    item.dataset.trackUid=track.uid||'';
    if(state.selectionMode)item.classList.add('selection-mode');
    if(state.currentTrack && state.currentTrack.uid===track.uid){
      item.classList.add('playing');
      item.dataset.currentTrack='true';
      item.setAttribute('aria-current','true');
    }

    const index=document.createElement('div');
    index.className='track-index'; index.textContent=listIndex+1;

    const meta=document.createElement('div');
    const title=document.createElement('div');
    title.className='track-meta-title'; title.textContent=track.title||'Unknown';
    const sub=document.createElement('div');
    sub.className='track-meta-sub';
    const aSpan=document.createElement('span'); aSpan.textContent=track.artist||'';
    const sSpan=document.createElement('span');
    const dot=document.createElement('span'); dot.className='source-dot '+track.source;
    const txt=document.createElement('span'); txt.textContent=sourceLabel(track);
    sSpan.appendChild(dot);sSpan.appendChild(txt);
    sub.appendChild(aSpan);sub.appendChild(sSpan);
    const duration=document.createElement('span');
    duration.className='track-duration';
    duration.textContent=formatTrackDuration(track);
    if(duration.textContent)sub.appendChild(duration);
    meta.appendChild(title);meta.appendChild(sub);

    const act=document.createElement('div');
    act.className='track-actions';
    const pBtn=document.createElement('button');
    pBtn.className='btn btn-secondary btn-icon ripple-target track-play'; pBtn.innerHTML=iconMarkup('play');
    const fBtn=document.createElement('button');
    fBtn.className='btn btn-secondary btn-icon ripple-target track-fav'; fBtn.innerHTML=iconMarkup('heart');
    if(isFavorite(track)) fBtn.classList.add('btn-fav-active');
    const removeBtn=document.createElement('button');
    removeBtn.className='btn btn-ghost btn-icon ripple-target track-remove';
    removeBtn.innerHTML=iconMarkup('trash');
    removeBtn.title=t('removeFromPlaylist');
    const moreBtn=document.createElement('button');
    moreBtn.className='track-more';
    moreBtn.type='button';
    moreBtn.innerHTML=iconMarkup('more');
    moreBtn.title='更多操作';
    moreBtn.setAttribute('aria-label',`歌曲操作：${track.title||''}`);
    moreBtn.addEventListener('click',ev=>{
      ev.stopPropagation();
      openTrackActions(track);
    });

    pBtn.addEventListener('click',ev=>{
      ev.stopPropagation();
      if(activeTab==='results'){
        const visible=getInterleavedSearchList();
        const i=visible.findIndex(x=>x.uid===track.uid);
        playFromList('results',i);
      }else if(activeTab==='favorites'){
        const i=state.favorites.findIndex(x=>x.uid===track.uid);
        playFromList('favorites',i);
      }else{
        const plId=state.selectedPlaylistId;
        const pl=state.playlists.find(p=>p.id===plId);
        const i=pl?pl.tracks.findIndex(x=>x.uid===track.uid):-1;
        playFromList('playlist',i,plId);
      }
    });
    fBtn.addEventListener('click',ev=>{
      ev.stopPropagation();
      const i=state.favorites.findIndex(x=>x.uid===track.uid);
      if(i>=0){state.favorites.splice(i,1);showToast(t('toastRemovedFavorite'));}
      else{state.favorites.push(cloneTrackForFavorites(track));showToast(t('toastAddedFavorite'));}
      saveLibraryToStorage();
      renderPlaylistList();
      updateMainFavButton();
    });
    removeBtn.addEventListener('click',ev=>{
      ev.stopPropagation();
      removeTrackFromCurrentPlaylist(track.uid);
    });
    act.appendChild(pBtn);
    act.appendChild(fBtn);
    if(activeTab==='playlists') act.appendChild(removeBtn);
    act.appendChild(moreBtn);
    if(state.selectionMode){
      const checkbox=document.createElement('input');
      checkbox.type='checkbox';
      checkbox.className='track-select-checkbox';
      checkbox.checked=state.selectedTracks.has(track.uid);
      checkbox.setAttribute('aria-label',`选择歌曲：${track.title||''}`);
      checkbox.addEventListener('click',event=>event.stopPropagation());
      checkbox.addEventListener('change',()=>{
        if(checkbox.checked)state.selectedTracks.add(track.uid);
        else state.selectedTracks.delete(track.uid);
        updateBulkSelectionUI(activeTab,list);
      });
      item.appendChild(checkbox);
    }
    item.appendChild(index);item.appendChild(meta);item.appendChild(act);
    item.addEventListener('click',()=>{
      if(state.selectionMode){
        if(state.selectedTracks.has(track.uid))state.selectedTracks.delete(track.uid);
        else state.selectedTracks.add(track.uid);
        const checkbox=item.querySelector('.track-select-checkbox');
        if(checkbox)checkbox.checked=state.selectedTracks.has(track.uid);
        updateBulkSelectionUI(activeTab,list);
        return;
      }
      pBtn.click();
    });
    wrap.appendChild(item);
  });

  if(options.revealTrackUid){
    requestAnimationFrame(()=>{
      const row=[...wrap.querySelectorAll('[data-track-uid]')]
        .find(item=>item.dataset.trackUid===String(options.revealTrackUid));
      row?.scrollIntoView({block:'center',inline:'nearest'});
    });
  }
}

// ===================== 歌单弹窗 =====================

function openPlaylistModal(mode='create',playlistId=''){
  if(typeof mode!=='string')mode='create';
  editingPlaylistId=mode==='rename'?playlistId:null;
  const playlist=editingPlaylistId
    ?state.playlists.find(item=>item.id===editingPlaylistId)
    :null;
  if(editingPlaylistId&&!playlist)return;
  dom.playlistModal.classList.add('show');
  dom.playlistNameInput.value=playlist?.name||'';
  updatePlaylistModalCopy();
  setTimeout(()=>{
    dom.playlistNameInput.focus();
    dom.playlistNameInput.select();
  },50);
}
function closePlaylistModal(){
  dom.playlistModal.classList.remove('show');
  editingPlaylistId=null;
}
function updatePlaylistModalCopy(){
  const renaming=Boolean(editingPlaylistId);
  $('playlist-modal-title').textContent=t(renaming?'modalRenamePlaylistTitle':'modalNewPlaylistTitle');
  $('playlist-modal-desc').textContent=t(renaming?'modalRenamePlaylistDesc':'modalNewPlaylistDesc');
  dom.playlistConfirmBtn.textContent=t(renaming?'modalSave':'modalConfirm');
}
function createPlaylist(){
  let name=dom.playlistNameInput.value.trim();
  if(editingPlaylistId){
    if(!name){showToast(t('toastPlaylistNameRequired'));return;}
    const playlist=state.playlists.find(item=>item.id===editingPlaylistId);
    if(!playlist){closePlaylistModal();return;}
    playlist.name=name;
    saveLibraryToStorage();
    closePlaylistModal();
    renderPlaylistOptions();
    renderPlaylistList();
    showToast(t('toastPlaylistRenamed'));
    return;
  }
  if(!name)name=state.language==='zh'?'未命名歌单':'Untitled Playlist';
  const id='pl-'+Date.now()+'-'+Math.random().toString(16).slice(2);
  const pl={id,name,tracks:[]};
  state.playlists.push(pl);
  state.playContext.playlistId=pl.id;
  state.selectedPlaylistId=pl.id;
  renderPlaylistOptions();
  dom.playlistHeaderSelect.value=pl.id;
  saveLibraryToStorage();
  closePlaylistModal();
  selectLibrary('playlist',pl.id);
  showToast(t('toastPlaylistCreated'));
}

// ===================== 搜索加载更多 =====================

function requestMoreResults(){
  if(state.searchInProgress||state.noMoreResults)return;
  const enabled=enabledSearchSources();
  if(!enabled.length)return;

  enabled.forEach(src=>state.perSourcePage[src]=(state.perSourcePage[src]||1)+1);

  searchAllSources(false);
}

// ===================== 背景粒子 & 水波纹 =====================
