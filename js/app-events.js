/* Particles, ripples, DOM setup, and application events. */
function setupParticles(){
  const canvas=$('bg-canvas');const ctx=canvas.getContext('2d');
  function resize(){
    const dpr=window.devicePixelRatio||1;
    canvas.width=window.innerWidth*dpr;
    canvas.height=window.innerHeight*dpr;
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  resize();window.addEventListener('resize',resize);
  const parts=[];
  const N=90;
  for(let i=0;i<N;i++){
    parts.push({
      x:Math.random()*window.innerWidth,
      y:Math.random()*window.innerHeight,
      vx:(Math.random()-0.5)*0.4,
      vy:(Math.random()-0.5)*0.4,
      r:1+Math.random()*2.5,
      baseR:1+Math.random()*2.5,
      hue:200+Math.random()*120,
      a:0.22+Math.random()*0.3
    });
  }
  let mouse={x:window.innerWidth/2,y:window.innerHeight/2};
  window.addEventListener('mousemove',e=>{mouse.x=e.clientX;mouse.y=e.clientY;});
  function tick(){
    ctx.clearRect(0,0,window.innerWidth,window.innerHeight);
    const pulse = 1 + audioLevel * 2.2;
    for(const p of parts){
      p.x+=p.vx; p.y+=p.vy; p.hue+=0.08;
      if(p.x<-40)p.x=window.innerWidth+40;
      if(p.x>window.innerWidth+40)p.x=-40;
      if(p.y<-40)p.y=window.innerHeight+40;
      if(p.y>window.innerHeight+40)p.y=-40;
      const dx=p.x-mouse.x,dy=p.y-mouse.y;
      const dist=Math.sqrt(dx*dx+dy*dy);
      const push=Math.max(0,140-dist)/140;
      p.x+=dx*0.011*push; p.y+=dy*0.011*push;
      ctx.beginPath();
      ctx.arc(p.x,p.y,p.baseR*pulse,0,Math.PI*2);
      const light = Math.min(80, 60 + audioLevel*40);
      ctx.fillStyle=`hsla(${p.hue},70%,${light}%,${p.a})`;
      ctx.fill();
    }
    ctx.lineWidth=0.45;
    for(let i=0;i<parts.length;i++){
      for(let j=i+1;j<parts.length;j++){
        const a=parts[i],b=parts[j];
        const dx=a.x-b.x,dy=a.y-b.y;
        const d=Math.sqrt(dx*dx+dy*dy);
        if(d<100){
          const al=0.10*(1-d/100)*(0.6+audioLevel*1.5);
          ctx.beginPath();
          ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
          ctx.strokeStyle=`rgba(120,160,255,${al})`;
          ctx.stroke();
        }
      }
    }
    requestAnimationFrame(tick);
  }
  tick();
}

function setupRipple(){
  document.addEventListener('pointerdown',e=>{
    const target=e.target.closest('.ripple-target, .btn, .track-item, .search-mini-item');
    if(!target)return;
    const rect=target.getBoundingClientRect();
    const x=e.clientX-rect.left, y=e.clientY-rect.top;
    const max=Math.max(rect.width,rect.height);

    const outer=document.createElement('span');
    outer.className='ripple-circle';
    outer.style.left=x+'px'; outer.style.top=y+'px';
    outer.style.width=outer.style.height=(max*2)+'px';

    const inner=document.createElement('span');
    inner.className='ripple-circle-inner';
    inner.style.left=x+'px'; inner.style.top=y+'px';
    inner.style.width=inner.style.height=(max*1.4)+'px';

    target.appendChild(outer);
    target.appendChild(inner);
    setTimeout(()=>outer.remove(),800);
    setTimeout(()=>inner.remove(),800);
  });
}

// ===================== DOM / 事件绑定 =====================

function setupDOM(){
  setupCoverWaveform();
  dom.searchInput=$('search-input');
  dom.searchBtn=$('search-btn');
  dom.limitSelect=$('limit-select');
  dom.loadMoreBtn=$('load-more-btn');
  dom.searchStatus=$('search-status');
  dom.searchCount=$('search-count');
  dom.searchMiniList=$('search-mini-list');
  dom.searchSourcesToggle=$('search-sources-toggle');
  dom.trackInfoTile=$('track-info-tile');
  dom.trackQualitySelect=$('track-quality-select');
  dom.lyricsFontSlider=$('lyrics-font-slider');
  dom.lyricsFontValue=$('settings-lyrics-font-value');
  dom.lyricsJumpBtn=$('lyrics-jump-btn');
  const dockSearchSlot=document.querySelector('#dock-search-slot');
  dockSearchSlot.appendChild(document.querySelector('.search-row'));
  dockSearchSlot.appendChild(document.querySelector('.source-row'));
  document.querySelector('#app-dock').appendChild(dom.searchMiniList);
  dom.coverImg=$('cover-img');
  dom.coverPlaceholder=document.querySelector('.cover-placeholder');
  dom.trackTitle=$('track-title');
  dom.trackArtist=$('track-artist');
  dom.trackSourcePill=$('track-source-pill');
  dom.playerStatus=$('player-status');
  dom.playBtn=$('play-btn');
  dom.prevBtn=$('prev-btn');
  dom.nextBtn=$('next-btn');
  dom.favBtn=$('fav-btn');
  dom.downloadBtn=$('download-btn');
  dom.audio=$('audio');
  dom.currentTime=$('current-time');
  dom.totalTime=$('total-time');
  dom.progressWrapper=$('progress-bar-wrapper');
  dom.progressBar=$('progress-bar');
  dom.progressHandle=$('progress-handle');
  dom.volumeSlider=$('volume-slider');
  dom.lyricsInner=$('lyrics-inner');
  dom.lyricsLines=$('lyrics-lines');
  dom.lyricsContainer=document.querySelector('.lyrics-container');
  dom.playlistMain=document.querySelector('.playlist-main');
  dom.playlistList=$('playlist-list');
  dom.playlistInfo=$('playlist-info');
  dom.playlistCommandToolbar=$('playlist-command-toolbar');
  dom.playlistHeaderSelect=$('playlist-header-select');
  dom.playlistBulkTools=$('playlist-bulk-tools');
  dom.playlistBulkToggle=$('playlist-bulk-toggle');
  dom.playlistBulkActions=$('playlist-bulk-actions');
  dom.playlistSourceBtn=$('playlist-source-btn');
  dom.playlistDownloadAllBtn=$('playlist-download-all-btn');
  dom.playlistBulkStatus=$('playlist-bulk-status');
  dom.playlistSortControl=$('playlist-sort-control');
  dom.playlistSortSelect=$('playlist-sort-select');
  dom.playlistSongSearchBtn=$('playlist-song-search-btn');
  dom.playlistSongSearchInput=$('playlist-song-search-input');
  dom.deletePlaylistBtn=$('delete-playlist-btn');
  dom.newPlaylistBtn=$('new-playlist-btn');
  dom.importPlaylistBtn=$('import-playlist-btn');
  dom.importPlaylistInput=$('import-playlist-input');
  dom.exportPlaylistBtn=$('export-playlist-btn');
  dom.addCurrentBtn=$('add-current-btn');
  document.querySelector('.control-main').prepend(document.querySelector('.playmode-row'));

  dom.playlistModal=$('playlist-modal');
  dom.playlistNameInput=$('playlist-name-input');
  dom.playlistConfirmBtn=$('playlist-confirm-btn');
  dom.playlistCancelBtn=$('playlist-cancel-btn');
  dom.playlistCloseBtn=$('playlist-close');
  dom.bulkPlaylistModal=$('bulk-playlist-modal');
  dom.bulkPlaylistOptions=$('bulk-playlist-options');
  dom.bulkPlaylistDesc=$('bulk-playlist-desc');
  dom.bulkPlaylistCloseBtn=$('bulk-playlist-close');
  dom.bulkPlaylistCancelBtn=$('bulk-playlist-cancel');
  dom.playlistSourceModal=$('playlist-source-modal');
  dom.playlistSourceOptions=$('playlist-source-options');
  dom.playlistSourceProgress=$('playlist-source-progress');
  dom.playlistSourceCloseBtn=$('playlist-source-close');
  dom.playlistSourceCancelBtn=$('playlist-source-cancel');

  dom.shortcutToggleBtn=$('shortcut-toggle-btn');
  dom.shortcutModal=$('shortcut-modal');
  dom.shortcutCloseBtn=$('shortcut-close');
}

function currentSearchSurface(){
  const compactHost=$('compact-search-host');
  if(compactHost&&!compactHost.hidden)return compactHost;
  return $('dock-search-slot');
}

function setPlaymodeUI(){
  document.querySelectorAll('.playmode-btn').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.mode===state.playMode);
  });
}

function bindAudioEvents(audio){
  audio.addEventListener('timeupdate',()=>{
    if(state.nativePlayback||document.hidden)return;
    const cur=dom.audio.currentTime||0, dur=dom.audio.duration||0;
    if(dur>0)rememberTrackDuration(dur);
    dom.totalTime.textContent=formatTime(dur||0);
    if(!isUserInteracting&&!dom.progressWrapper.classList.contains('is-seeking')){
      dom.currentTime.textContent=formatTime(cur);
    }
    if(dur>0&&!isUserInteracting&&!dom.progressWrapper.classList.contains('is-seeking')){
      const r=cur/dur;
      dom.progressBar.style.transform='scaleX('+r+')';
      const w=dom.progressWrapper.clientWidth;
      dom.progressHandle.style.left=(w*r)+'px';
      dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(r*100)));
    }
    const intensity=Math.abs(Math.sin(cur*2.3));
    audioLevel=0.3+0.7*intensity*(dom.audio.volume||1);
    if(!isUserInteracting)updateLyricsHighlight(cur);
  });
  audio.addEventListener('play',()=>{
    if(state.nativePlayback)return;
    state.isPlaying=true;
    document.body.dataset.playing='true';
    dom.playBtn.innerHTML=iconMarkup('pause');
    dom.playerStatus.textContent=t('playerStatusPlaying');
    if(appSettings.keepAlive&&!localStorage.getItem('musicsquare-notification-prompted')){
      nativeMusicSquare?.requestNotificationPermission?.();
      localStorage.setItem('musicsquare-notification-prompted','true');
    }
    syncNativePlayback();
    ensureLyricSyncTicker();
  });
  audio.addEventListener('pause',()=>{
    if(state.nativePlayback)return;
    state.isPlaying=false;
    document.body.dataset.playing='false';
    dom.playBtn.innerHTML=iconMarkup('play');
    dom.playerStatus.textContent=t('playerStatusPaused');
    updatePlayerStageUI();
    audioLevel=0;
    syncNativePlayback();
    ensureLyricSyncTicker();
  });
  audio.addEventListener('error',()=>{
    if(state.nativePlayback)return;
    if(!state.currentTrack)return;
    state.isPlaying=false;
    document.body.dataset.playing='false';
    dom.playBtn.innerHTML=iconMarkup('play');
    dom.playerStatus.textContent=t('playerStatusUnavailable');
    audioLevel=0;
    ensureLyricSyncTicker();
    if(state.activeAudioPlayRequestId===state.playRequestId&&state.playRetryState){
      void recoverPlaybackFailure(
        state.currentTrack,
        state.playRequestId,
        state.playRetryState,
        new Error('Audio source could not be loaded')
      );
    }
  });
  audio.addEventListener('ended',()=>{
    if(state.nativePlayback)return;
    audioLevel=0;
    playNext('next');
  });
}

function setupEvents(){
  const qmcEkeyInput=$('qmc-ekey-input');
  if(qmcEkeyInput){
    qmcEkeyInput.value=appSettings.qmcEkey||'';
    const saveQmcEkey=event=>{
      appSettings.qmcEkey=normalizeLocalQmcEkey(event.target.value);
      saveAppSettings();
    };
    qmcEkeyInput.addEventListener('input',saveQmcEkey);
    qmcEkeyInput.addEventListener('change',event=>{
      saveQmcEkey(event);
      const normalized=normalizeLocalQmcEkey(event.target.value);
      if(event.target.value!==normalized)event.target.value=normalized;
    });
  }
  $('playlist-import-close').addEventListener('click',closeProviderPlaylistImport);
  $('playlist-import-cancel').addEventListener('click',closeProviderPlaylistImport);
  $('playlist-import-confirm').addEventListener('click',()=>void submitProviderPlaylistImport());
  $('playlist-import-input').addEventListener('keydown',event=>{
    if(event.key!=='Enter')return;
    event.preventDefault();
    void submitProviderPlaylistImport();
  });
  $('playlist-import-modal').addEventListener('click',event=>{
    if(event.target===$('playlist-import-modal'))closeProviderPlaylistImport();
  });
  document.querySelectorAll('.lang-btn').forEach(btn=>{
    btn.addEventListener('click',()=>setLanguage(btn.dataset.lang));
  });

  const runSearch=()=>{
    state.searchKeyword=dom.searchInput.value.trim();
    if(!state.searchKeyword)return;
    const layout=document.querySelector('.layout');
    if(layout.classList.contains('profile-home')){
      layout.classList.remove('profile-home');
      document.querySelectorAll('.playlist-tab').forEach(tab=>
        tab.classList.toggle('active',tab.dataset.tab==='results')
      );
      state.playContext={type:'results',index:-1,playlistId:null};
      document.querySelectorAll('[data-library]').forEach(button=>
        button.classList.toggle('active',button.dataset.library==='results')
      );
    }
    currentSearchSurface()?.classList.remove('sources-open');
    dom.searchSourcesToggle.setAttribute('aria-expanded','false');
    state.noMoreResults=false;
    searchAllSources(true);
  };
  dom.searchBtn.addEventListener('click',runSearch);
  dom.searchInput.addEventListener('input',()=>{
    document.querySelector('#app-dock').classList.remove('search-open');
  });
  dom.searchInput.addEventListener('keydown',e=>{if(e.key==='Enter')runSearch();});
  dom.searchSourcesToggle.addEventListener('click',()=>{
    const surface=currentSearchSurface();
    const open=surface?.classList.toggle('sources-open')||false;
    dom.searchSourcesToggle.setAttribute('aria-expanded',String(open));
  });
  $('musicfree-import-open').addEventListener('click',openMusicFreeManager);
  $('musicfree-close').addEventListener('click',()=>$('musicfree-modal').classList.remove('show'));
  $('musicfree-cancel').addEventListener('click',()=>$('musicfree-modal').classList.remove('show'));
  $('musicfree-modal').addEventListener('click',event=>{
    if(event.target===$('musicfree-modal'))$('musicfree-modal').classList.remove('show');
  });
  $('musicfree-link-import').addEventListener('click',()=>{
    importMusicFreePluginFromLink($('musicfree-link-input').value).catch(()=>{});
  });
  $('musicfree-link-input').addEventListener('keydown',event=>{
    if(event.key!=='Enter')return;
    event.preventDefault();
    $('musicfree-link-import').click();
  });
  $('musicfree-select-all').addEventListener('click',()=>{
    if(typeof selectAllMusicFreeCatalog==='function')selectAllMusicFreeCatalog(true);
    else document.querySelectorAll('[data-musicfree-select]:not(:disabled)').forEach(input=>{input.checked=true;});
  });
  $('musicfree-category-select').addEventListener('change',event=>{
    musicFreeCatalogCategory=event.target.value;
    loadMusicFreeCatalog().then(renderMusicFreeCatalog).catch(error=>{
      $('musicfree-import-status').textContent=error.message||'读取 MusicFree 清单失败';
    });
  });
  $('musicfree-update-all').addEventListener('click',()=>{
    updateAllMusicFreePlugins().catch(error=>{
      $('musicfree-import-status').textContent=error.message||'更新失败';
    });
  });
  $('musicfree-import-selected').addEventListener('click',()=>{
    importSelectedMusicFreePlugins().catch(error=>{
      $('musicfree-import-status').textContent=error.message||'导入失败';
    });
  });
  $('musicfree-installed-list').addEventListener('click',event=>{
    const retry=event.target.closest('[data-musicfree-retry]');
    const remove=event.target.closest('[data-musicfree-remove]');
    if(retry)retryMusicFreePlugin(retry.dataset.musicfreeRetry);
    if(remove)removeMusicFreePlugin(remove.dataset.musicfreeRemove)
      .catch(error=>{$('musicfree-import-status').textContent=error.message||'移除失败';});
  });
  document.addEventListener('click',event=>{
    const slot=currentSearchSurface();
    if(slot.contains(event.target))return;
    slot.classList.remove('sources-open');
    dom.searchSourcesToggle.setAttribute('aria-expanded','false');
  });

  document.querySelectorAll('.dock-nav-button').forEach(button=>{
    button.addEventListener('click',event=>{
      if(button.id==='dock-search-toggle')return;
      if(button.dataset.view==='home'){
        const inPlayer=document.body.dataset.view==='player';
        if(inPlayer&&!revealCurrentTrackInLibrary())setPlayerStage(false);
        else if(!inPlayer)showPersonalHome();
      }else setPlayerStage(true);
      document.querySelector('#app-dock').classList.remove('search-open');
      currentSearchSurface()?.classList.remove('sources-open');
      dom.searchSourcesToggle.setAttribute('aria-expanded','false');
    });
  });
  $('player-stage-bottom-toggle').addEventListener('click',()=>{
    setPlayerControlsCollapsed(document.body.dataset.playerControls!=='collapsed');
  });
  $('player-back-button').addEventListener('click',()=>{
    showLibraryHome();
    document.querySelector('#app-dock').classList.remove('search-open');
  });
  dom.trackQualitySelect.addEventListener('change',()=>{
    switchTrackQuality(parseInt(dom.trackQualitySelect.value,10));
  });
  dom.lyricsFontSlider.addEventListener('input',event=>setLyricsFontSize(event.target.value));
  dom.lyricsJumpBtn.addEventListener('click',jumpToSelectedLyric);
  let lyricPointer=null;
  let lyricSurfacePointerId=null;
  const finishLyricSurfacePointer=event=>{
    if(lyricSurfacePointerId!==event.pointerId)return;
    lyricSurfacePointerId=null;
    try{
      if(dom.lyricsLines.hasPointerCapture(event.pointerId))dom.lyricsLines.releasePointerCapture(event.pointerId);
    }catch(error){}
    scheduleUserInteractionUnlock();
  };
  const finishLyricPointer=event=>{
    if(!lyricPointer||lyricPointer.pointerId!==event.pointerId)return;
    const gesture=lyricPointer;
    lyricPointer=null;
    dom.lyricsLines.classList.remove('is-dragging');
    try{
      if(dom.lyricsLines.hasPointerCapture(event.pointerId))dom.lyricsLines.releasePointerCapture(event.pointerId);
    }catch(error){}
    scheduleUserInteractionUnlock();
    if(state.selectedLyricIndex>=0)scheduleLyricSelectionReset(gesture.moved?6000:3500);
  };
  dom.lyricsLines.addEventListener('pointerdown',event=>{
    if(event.button>0||document.body.dataset.view!=='player')return;
    if(event.target.closest?.('.lyrics-line-play'))return;
    const line=event.target.closest?.('.lyrics-line');
    if(!state.lyricLines.length){
      beginUserInteraction();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if(!line){
      beginUserInteraction();
      clearLyricSelection(true);
      dom.lyricsLines.focus({preventScroll:true});
      scheduleUserInteractionUnlock();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    lyricSurfacePointerId=event.pointerId;
    beginUserInteraction();
    try{dom.lyricsLines.setPointerCapture(event.pointerId);}catch(error){}
    const index=Number(line.dataset.index);
    if(!Number.isFinite(index))return;
    event.preventDefault();
    event.stopPropagation();
    dom.lyricsLines.focus({preventScroll:true});
    selectLyricIndex(index);
    lyricPointer={
      pointerId:event.pointerId,
      startY:event.clientY,
      startIndex:index,
      moved:false
    };
    dom.lyricsLines.classList.add('is-dragging');
  });
  dom.lyricsLines.addEventListener('pointermove',event=>{
    if(!lyricPointer||lyricPointer.pointerId!==event.pointerId)return;
    const deltaY=event.clientY-lyricPointer.startY;
    if(Math.abs(deltaY)>6)lyricPointer.moved=true;
    if(!lyricPointer.moved)return;
    event.preventDefault();
    event.stopPropagation();
    const lineGap=lyricLineGap();
    const index=Math.max(
      0,
      Math.min(state.lyricLines.length-1,lyricPointer.startIndex-Math.round(deltaY/lineGap))
    );
    selectLyricIndex(index);
    positionLyricsRing();
  });
  dom.lyricsLines.addEventListener('pointerup',finishLyricPointer);
  dom.lyricsLines.addEventListener('pointercancel',finishLyricPointer);
  dom.lyricsLines.addEventListener('pointerup',finishLyricSurfacePointer);
  dom.lyricsLines.addEventListener('pointercancel',finishLyricSurfacePointer);
  dom.lyricsLines.addEventListener('lostpointercapture',event=>{
    finishLyricPointer(event);
    finishLyricSurfacePointer(event);
  });
  window.addEventListener('pointerup',finishLyricSurfacePointer,true);
  window.addEventListener('pointercancel',finishLyricSurfacePointer,true);
  dom.lyricsLines.addEventListener('contextmenu',event=>event.preventDefault());
  dom.lyricsLines.addEventListener('dblclick',event=>{
    event.preventDefault();
    event.stopPropagation();
  });
  dom.lyricsLines.addEventListener('keydown',event=>{
    if(document.body.dataset.view!=='player'||!state.lyricLines.length)return;
    const selected=state.selectedLyricIndex>=0
      ?state.selectedLyricIndex
      :state.currentLyricIndex>=0?state.currentLyricIndex:0;
    if(event.key==='ArrowUp'||event.key==='ArrowDown'){
      event.preventDefault();
      selectLyricIndex(selected+(event.key==='ArrowDown'?1:-1));
      positionLyricsRing();
      scheduleLyricSelectionReset(2000);
    }else if(event.key==='Home'||event.key==='End'){
      event.preventDefault();
      selectLyricIndex(event.key==='Home'?0:state.lyricLines.length-1);
      positionLyricsRing();
      scheduleLyricSelectionReset(2000);
    }else if(event.key==='Enter'){
      event.preventDefault();
      jumpToSelectedLyric();
    }
  });
  $('playlist-page-prev').addEventListener('click',()=>changePlaylistPage(-1));
  $('playlist-page-next').addEventListener('click',()=>changePlaylistPage(1));
  $('library-home-button').addEventListener('click',showPersonalHome);
  $('layout-toggle').addEventListener('click',()=>{
    const layout=document.querySelector('.layout');
    setLibraryOpen(!layout.classList.contains('show-library'));
  });
  $('profile-settings-btn').addEventListener('click',()=>{
    $('settings-modal').classList.add('show');
    refreshBatteryOptimizationStatus();
  });
  $('library-toggle-btn').addEventListener('click',()=>{
    const layout=document.querySelector('.layout');
    setLibraryOpen(!layout.classList.contains('show-library'));
  });
  $('playlist-header-select').addEventListener('change',event=>{
    if(event.target.value===FAVORITES_PLAYLIST_ID)selectLibrary('favorites');
    else if(event.target.value)selectLibrary('playlist',event.target.value);
    else selectLibrary('results');
  });
  dom.playlistHeaderSelect.closest('.playlist-title-select-wrap')?.addEventListener('click',event=>{
    if(event.target===dom.playlistHeaderSelect)return;
    const select=dom.playlistHeaderSelect;
    if(typeof select.showPicker==='function'){
      try{select.showPicker();}catch(error){select.focus();}
    }else{
      select.focus();
    }
  });
  $('selection-toggle-btn').addEventListener('click',()=>{
    state.selectionMode=!state.selectionMode;
    if(!state.selectionMode)state.selectedTracks.clear();
    renderPlaylistList();
  });
  $('selection-all-btn').addEventListener('click',()=>applyBulkSelection('all'));
  $('selection-favorite-btn').addEventListener('click',()=>applyBulkSelection('favorite'));
  $('selection-add-btn').addEventListener('click',()=>applyBulkSelection('add'));
  $('selection-remove-btn').addEventListener('click',()=>applyBulkSelection('remove'));
  dom.playlistBulkToggle?.addEventListener('click',()=>{
    state.playlistBulkExpanded=!state.playlistBulkExpanded;
    updatePlaylistTools('playlists',getSelectedPlaylist()?.tracks||[]);
  });
  dom.playlistSortSelect?.addEventListener('change',event=>{
    state.playlistSort=event.target.value;
    state.libraryPage=1;
    renderPlaylistList();
  });
  dom.playlistSongSearchBtn?.addEventListener('click',()=>{
    if(!dom.playlistSongSearchInput)return;
    const open=dom.playlistSongSearchInput.hidden;
    dom.playlistSongSearchInput.hidden=!open;
    dom.playlistSongSearchBtn.setAttribute('aria-expanded',String(open));
    if(open){
      dom.playlistSongSearchInput.focus();
    }else if(state.playlistSongQuery){
      state.playlistSongQuery='';
      dom.playlistSongSearchInput.value='';
      state.libraryPage=1;
      renderPlaylistList();
    }
  });
  dom.playlistSongSearchInput?.addEventListener('input',event=>{
    state.playlistSongQuery=event.target.value;
    state.libraryPage=1;
    renderPlaylistList();
  });
  dom.playlistSongSearchInput?.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    event.preventDefault();
    state.playlistSongQuery='';
    dom.playlistSongSearchInput.value='';
    dom.playlistSongSearchInput.hidden=true;
    dom.playlistSongSearchBtn?.setAttribute('aria-expanded','false');
    state.libraryPage=1;
    renderPlaylistList();
  });
  dom.bulkPlaylistCloseBtn.addEventListener('click',()=>closeBulkPlaylistPicker());
  dom.bulkPlaylistCancelBtn.addEventListener('click',()=>closeBulkPlaylistPicker());
  dom.bulkPlaylistModal.addEventListener('click',event=>{
    if(event.target===dom.bulkPlaylistModal)closeBulkPlaylistPicker();
  });
  $('download-quality-close').addEventListener('click',closeDownloadQualityPicker);
  $('download-quality-cancel').addEventListener('click',closeDownloadQualityPicker);
  $('download-quality-modal').addEventListener('click',event=>{
    if(event.target===$('download-quality-modal'))closeDownloadQualityPicker();
  });
  $('download-quality-options').addEventListener('click',event=>{
    const button=event.target.closest('[data-download-quality]');
    if(!button)return;
    const track=pendingDownloadQualityTrack;
    const index=Number(button.dataset.downloadQuality);
    closeDownloadQualityPicker();
    if(track&&Number.isInteger(index))void downloadTrackAtQuality(track,index);
  });
  dom.playlistSourceBtn.addEventListener('click',openPlaylistSourceModal);
  dom.playlistDownloadAllBtn.addEventListener('click',()=>void downloadSelectedPlaylist());
  dom.playlistSourceCloseBtn.addEventListener('click',closePlaylistSourceModal);
  dom.playlistSourceCancelBtn.addEventListener('click',closePlaylistSourceModal);
  dom.playlistSourceModal.addEventListener('click',event=>{
    if(event.target===dom.playlistSourceModal)closePlaylistSourceModal();
  });
  document.querySelectorAll('[data-library]').forEach(button=>{
    button.addEventListener('click',()=>selectLibrary(button.dataset.library));
  });
  $('tree-toggle').addEventListener('click',()=>{
    const next=localStorage.getItem('pikachu-music-tree-collapsed')!=='true';
    localStorage.setItem('pikachu-music-tree-collapsed',String(next));
    renderPlaylistTree();
  });
  const localImportMenu=$('local-import-menu');
  const importLocalButton=$('import-local-btn');
  const positionLocalImportMenu=()=>{
    const rect=importLocalButton.getBoundingClientRect();
    localImportMenu.hidden=false;
    const menuRect=localImportMenu.getBoundingClientRect();
    const left=Math.max(8,Math.min(window.innerWidth-menuRect.width-8,rect.left));
    const below=rect.bottom+7;
    const top=below+menuRect.height<=window.innerHeight-8
      ?below
      :Math.max(8,rect.top-menuRect.height-7);
    localImportMenu.style.left=`${left}px`;
    localImportMenu.style.top=`${top}px`;
  };
  importLocalButton.addEventListener('click',event=>{
    event.stopPropagation();
    if(localImportMenu.hidden)positionLocalImportMenu();
    else localImportMenu.hidden=true;
  });
  localImportMenu.addEventListener('click',async event=>{
    const choice=event.target.closest('[data-local-import]')?.dataset.localImport;
    if(!choice)return;
    localImportMenu.hidden=true;
    if(choice==='folder'){
      if(nativeMusicSquare?.chooseLocalMusicFolder)await importNativeLocalFiles(false,true);
      else $('local-folder-input').click();
    }else if(nativeMusicSquare?.chooseLocalFiles){
      await importNativeLocalFiles(false);
    }else $('local-audio-input').click();
  });
  document.addEventListener('click',event=>{
    if(localImportMenu.hidden||localImportMenu.contains(event.target)||importLocalButton.contains(event.target))return;
    localImportMenu.hidden=true;
  });
  $('import-lyrics-btn').addEventListener('click',async()=>{
    if(nativeMusicSquare?.chooseLocalFiles)await importNativeLocalFiles(true);
    else $('local-lyrics-input').click();
  });
  $('local-audio-input').addEventListener('change',async event=>{
    await importLocalAudio(event.target.files);
    event.target.value='';
  });
  $('import-local-folder-btn').addEventListener('click',async()=>{
    if(nativeMusicSquare?.chooseLocalMusicFolder){
      await importNativeLocalFiles(false,true);
    }else $('local-folder-input').click();
  });
  $('local-folder-input').addEventListener('change',async event=>{
    const firstPath=event.target.files?.[0]?.webkitRelativePath||'';
    const folderName=firstPath.split('/')[0];
    if(folderName){
      appSettings.downloadLocation=folderName;
      $('download-location-label').textContent=folderName;
      saveAppSettings();
    }
    await importLocalAudio(event.target.files);
    event.target.value='';
  });
  $('local-lyrics-input').addEventListener('change',async event=>{
    await importLocalLyrics(event.target.files);
    event.target.value='';
  });
  $('import-netease-btn').addEventListener('click',()=>openProviderPlaylistImport('netease'));
  $('import-qq-btn').addEventListener('click',()=>openProviderPlaylistImport('qq'));
  $('import-kuwo-btn').addEventListener('click',()=>openProviderPlaylistImport('kuwo'));
  $('import-joox-btn').addEventListener('click',()=>openProviderPlaylistImport('joox'));
  $('import-musicfree-btn').addEventListener('click',()=>openProviderPlaylistImport('musicfree'));
  $('playlist-import-providers').addEventListener('click',event=>{
    const button=event.target.closest('[data-import-provider]');
    if(button&&typeof switchPlaylistImportProvider==='function'){
      switchPlaylistImportProvider(button.dataset.importProvider);
    }
  });
  document.querySelectorAll('.theme-swatch').forEach(button=>button.addEventListener('click',()=>setTheme(button.dataset.theme)));
  document.querySelectorAll('[data-material-style]').forEach(button=>{
    button.addEventListener('click',()=>setMaterialStyle(button.dataset.materialStyle));
  });
  $('settings-open-btn').addEventListener('click',()=>{
    $('settings-modal').classList.add('show');
    refreshBatteryOptimizationStatus();
  });
  $('playlist-settings-btn').addEventListener('click',()=>{
    $('settings-modal').classList.add('show');
    refreshBatteryOptimizationStatus();
  });
  $('settings-close').addEventListener('click',()=>$('settings-modal').classList.remove('show'));
  $('settings-modal').addEventListener('click',event=>{
    if(event.target===$('settings-modal'))$('settings-modal').classList.remove('show');
  });
  $('setting-keep-alive').addEventListener('change',event=>{
    appSettings.keepAlive=event.target.checked;
    saveAppSettings();
    syncNativeSettings(true);
  });
  $('setting-rain-effect').addEventListener('change',event=>{
    appSettings.rainEffect=event.target.checked;
    document.body.dataset.rainEffect=String(appSettings.rainEffect);
    saveAppSettings();
    refreshRainLayout(true);
  });
  $('rain-density-select').addEventListener('change',event=>{
    appSettings.rainDensity=event.target.value==='light'?'light':'dense';
    document.body.dataset.rainDensity=appSettings.rainDensity;
    saveAppSettings();
    rebuildPanelRain();
  });
  $('setting-rain-underlay').addEventListener('change',event=>{
    appSettings.rainUnderlay=event.target.checked;
    document.body.dataset.rainUnderlay=String(appSettings.rainUnderlay);
    saveAppSettings();
  });
  $('setting-floating-lyrics').addEventListener('change',event=>{
    appSettings.floatingLyrics=event.target.checked;
    saveAppSettings();
    syncNativeSettings(false);
    if(appSettings.floatingLyrics&&nativeMusicSquare?.requestOverlayPermission){
      nativeMusicSquare.requestOverlayPermission().then(result=>{
        if(!result?.granted){
          appSettings.floatingLyrics=false;
          event.target.checked=false;
          saveAppSettings();
          syncNativeSettings(false);
          showToast('未授予悬浮窗权限');
        }
      }).catch(()=>showToast('悬浮窗权限申请失败'));
    }
  });
  $('floating-lyrics-permission-btn').addEventListener('click',async()=>{
    if(!nativeMusicSquare?.requestOverlayPermission){showToast('悬浮歌词仅在 Android 应用中可用');return;}
    try{
      const result=await nativeMusicSquare.requestOverlayPermission();
      showToast(result?.granted?'悬浮窗权限已开启':'尚未授予悬浮窗权限');
    }catch(error){showToast(`权限申请失败：${error?.message||'请重试'}`);}
  });
  $('battery-settings-btn').addEventListener('click',async()=>{
    const native=getNativeMusicSquare();
    if(!native?.openBatteryOptimizationSettings){
      showToast('省电设置仅在 Android 应用中可用');
      return;
    }
    try{
      await native.openBatteryOptimizationSettings();
      await refreshBatteryOptimizationStatus();
    }catch(error){
      showToast(`无法打开省电设置：${error?.message||'请重试'}`);
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)refreshBatteryOptimizationStatus();
  });
  $('setting-system-font').addEventListener('change',event=>{
    appSettings.systemFont=event.target.checked;
    saveAppSettings();
    applySettings();
  });
  $('setting-audio-effects').addEventListener('change',event=>{
    appSettings.audioEffectsEnabled=event.target.checked;
    saveAppSettings();
    updateAudioEffects();
  });
  $('audio-effect-preset').addEventListener('change',event=>{
    appSettings.audioPreset=event.target.value;
    saveAppSettings();
    applyAudioFxSettings();
  });
  $('audio-ambience-mode').addEventListener('change',event=>{
    appSettings.ambienceMode=event.target.value;
    saveAppSettings();
    applyAudioFxSettings();
  });
  $('audio-ambience-level').addEventListener('input',event=>{
    appSettings.ambienceLevel=Math.max(0,Math.min(60,Number(event.target.value)||0));
    $('audio-ambience-value').textContent=`${appSettings.ambienceLevel}%`;
    saveAppSettings();
    applyAudioFxSettings();
  });
  $('download-location-btn').addEventListener('click',()=>{
    chooseDownloadFolder();
  });
  document.querySelectorAll('.gradient-stop input[type="color"]').forEach(input=>{
    const slot=Number(String(input.id||'').replace(/^gradient-color-/,''))-1;
    if(!Number.isInteger(slot)||slot<0||slot>6)return;
    input.addEventListener('input',event=>setGradientColor(slot,event.target.value));
    input.addEventListener('change',()=>syncNativeSettings(false));
  });
  document.querySelectorAll('.gradient-ratio-input').forEach(input=>{
    const slot=Number(String(input.id||'').replace(/^gradient-ratio-/,''))-1;
    if(!Number.isInteger(slot)||slot<0||slot>6)return;
    input.addEventListener('input',event=>{
      if(input.disabled)return;
      // Keep the previous share while the field is empty so typing is not interrupted.
      if(String(event.target.value).trim()==='')return;
      setGradientRatio(slot,event.target.value);
    });
    input.addEventListener('change',event=>{
      if(input.disabled)return;
      if(String(event.target.value).trim()===''||!setGradientRatio(slot,event.target.value)){
        // Empty or invalid edits revert the input to the last valid share.
        applyGradientColors(false);
      }
    });
  });
  $('gradient-color-count').addEventListener('change',event=>{
    appSettings.gradientColorCount=clampGradientColorCount(event.target.value,3);
    resetGradientRatios(appSettings.gradientColorCount);
    applyGradientColors(true);
    syncNativeSettings(false);
  });
  $('gradient-reset-btn').addEventListener('click',resetGradientColors);
  $('waveform-color').addEventListener('input',event=>{
    appSettings.waveformColor=event.target.value;
    applyWaveformColor();
  });
  $('unplayed-lyric-color').addEventListener('input',event=>{
    appSettings.unplayedLyricColor=event.target.value;
    applyLyricColors();
    syncNativeSettings(false);
  });
  $('played-lyric-color').addEventListener('input',event=>{
    appSettings.playedLyricColor=event.target.value;
    appSettings.playedLyricColorCustomized=true;
    applyLyricColors();
    syncNativeSettings(false);
  });
  $('setting-waveform-broken').addEventListener('change',event=>{
    appSettings.waveformBroken=event.target.checked;
    applyWaveformBroken();
  });
  $('setting-color-flow').addEventListener('change',event=>{
    setColorFlow(event.target.checked,true,appSettings.backgroundTarget);
  });
  document.querySelectorAll('[data-bg-mode]').forEach(button=>{
    button.addEventListener('click',()=>applyBackgroundMode(button.dataset.bgMode));
  });
  document.querySelectorAll('[data-bg-target]').forEach(button=>{
    button.addEventListener('click',()=>setBackgroundTarget(button.dataset.bgTarget));
  });
  $('background-position-y').addEventListener('input',event=>{
    const target=normalizeBackgroundTarget(appSettings.backgroundTarget);
    const meta=normalizeBackgroundMeta(appSettings.backgroundMeta[target]);
    meta.positionY=Math.max(0,Math.min(100,Number(event.target.value)||0));
    appSettings.backgroundMeta[target]=meta;
    $('background-position-y-value').textContent=`${Math.round(meta.positionY)}%`;
    if(target===currentBackgroundTarget())applyActiveBackground();
    saveAppSettings();
  });
  $('background-image-btn').addEventListener('click',()=>$('background-image-input').click());
  $('background-image-clear').addEventListener('click',async()=>{
    const target=appSettings.backgroundTarget==='player'?'player':'home';
    const key=appSettings.backgroundAssets[target];
    const url=backgroundObjectUrls.get(target);
    if(url)URL.revokeObjectURL(url);
    backgroundObjectUrls.delete(target);
    appSettings.backgroundAssets[target]='';
    appSettings.backgroundImages[target]='';
    appSettings.backgroundMeta[target]=normalizeBackgroundMeta({});
    appSettings.backgroundModes[target]='gradient';
    if(key){
      try{await deleteLocalFile(key);}catch(error){console.warn('background asset cleanup failed',error);}
    }
    if(target===currentBackgroundTarget())applyActiveBackground();
    renderBackgroundTargetUI();
    saveAppSettings();
  });
  $('background-image-input').addEventListener('change',async event=>{
    const file=event.target.files?.[0];
    if(file)await openImageCropper(file,'background');
    event.target.value='';
  });
  $('avatar-file-input').addEventListener('change',async event=>{
    const file=event.target.files?.[0];
    if(file)await openImageCropper(file,'avatar');
    event.target.value='';
  });
  $('image-crop-close').addEventListener('click',closeImageCropper);
  $('image-crop-cancel').addEventListener('click',closeImageCropper);
  $('image-crop-confirm').addEventListener('click',applyImageCrop);
  $('image-crop-modal').addEventListener('click',event=>{
    if(event.target===$('image-crop-modal'))closeImageCropper();
  });
  const cropStage=$('image-crop-stage');
  const cropPointerPair=()=>{
    if(!cropState||cropState.pointers.size<2)return[];
    return Array.from(cropState.pointers.values()).slice(0,2);
  };
  const startCropPinch=()=>{
    const [first,second]=cropPointerPair();
    if(!first||!second)return;
    const stageRect=cropStage.getBoundingClientRect();
    const midpointX=(first.x+second.x)/2-stageRect.left;
    const midpointY=(first.y+second.y)/2-stageRect.top;
    cropState.pinch={
      distance:Math.max(1,Math.hypot(second.x-first.x,second.y-first.y)),
      zoom:cropState.zoom,
      imageX:(midpointX-cropState.left)/cropState.renderScale,
      imageY:(midpointY-cropState.top)/cropState.renderScale
    };
    cropState.drag=null;
  };
  cropStage.addEventListener('pointerdown',event=>{
    if(!cropState)return;
    event.preventDefault();
    cropStage.setPointerCapture(event.pointerId);
    cropState.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(cropState.pointers.size>=2){
      startCropPinch();
    }else{
      cropState.drag={
        pointerId:event.pointerId,
        x:event.clientX,
        y:event.clientY,
        left:cropState.left,
        top:cropState.top
      };
    }
  });
  cropStage.addEventListener('pointermove',event=>{
    if(!cropState)return;
    if(cropState.pointers.has(event.pointerId))cropState.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(cropState.pointers.size>=2&&cropState.pinch){
      const [first,second]=cropPointerPair();
      if(!first||!second)return;
      const rect=cropStage.getBoundingClientRect();
      const midpointX=(first.x+second.x)/2-rect.left;
      const midpointY=(first.y+second.y)/2-rect.top;
      const distance=Math.max(1,Math.hypot(second.x-first.x,second.y-first.y));
      const nextZoom=Math.max(1,Math.min(3,cropState.pinch.zoom*distance/cropState.pinch.distance));
      cropState.zoom=nextZoom;
      cropState.renderScale=cropState.baseScale*nextZoom;
      cropState.left=midpointX-cropState.pinch.imageX*cropState.renderScale;
      cropState.top=midpointY-cropState.pinch.imageY*cropState.renderScale;
      $('image-crop-zoom').value=String(nextZoom);
      $('image-crop-zoom-value').textContent=`${nextZoom.toFixed(1)}×`;
      renderCropPreview();
      return;
    }
    if(!cropState.drag||cropState.drag.pointerId!==event.pointerId)return;
    cropState.left=cropState.drag.left+event.clientX-cropState.drag.x;
    cropState.top=cropState.drag.top+event.clientY-cropState.drag.y;
    renderCropPreview();
  });
  const endCropPointer=event=>{
    if(!cropState)return;
    cropState.pointers.delete(event.pointerId);
    cropState.pinch=null;
    if(cropState.pointers.size===1){
      const [remaining]=Array.from(cropState.pointers.entries());
      cropState.drag={pointerId:remaining[0],x:remaining[1].x,y:remaining[1].y,left:cropState.left,top:cropState.top};
    }else{
      cropState.drag=null;
    }
  };
  cropStage.addEventListener('pointerup',endCropPointer);
  cropStage.addEventListener('pointercancel',endCropPointer);
  cropStage.addEventListener('wheel',event=>{
    if(!cropState)return;
    event.preventDefault();
    const factor=event.deltaY<0?1.06:.94;
    zoomCropAt(cropState.zoom*factor,event.clientX,event.clientY);
  },{passive:false});
  $('image-crop-zoom').addEventListener('input',event=>{
    if(!cropState)return;
    const rect=cropStage.getBoundingClientRect();
    zoomCropAt(Number(event.target.value)||1,rect.left+rect.width/2,rect.top+rect.height/2);
  });
  window.addEventListener('resize',()=>{
    if(cropState)layoutCropImage(true);
    positionCoverWaveform();
    positionLyricsRing();
    if(typeof syncPlaylistHeaderSelectWidth==='function')syncPlaylistHeaderSelectWidth();
  });
  const hueWheel=$('hue-wheel');
  const setHueFromPointer=event=>{
    if(!hueWheel)return;
    const rect=hueWheel.getBoundingClientRect();
    const x=event.clientX-(rect.left+rect.width/2);
    const y=event.clientY-(rect.top+rect.height/2);
    setHue(Math.atan2(y,x)*180/Math.PI+90);
  };
  hueWheel?.addEventListener('pointerdown',event=>{
    hueWheel.setPointerCapture(event.pointerId);
    setHueFromPointer(event);
  });
  hueWheel?.addEventListener('pointermove',event=>{
    if(hueWheel.hasPointerCapture(event.pointerId))setHueFromPointer(event);
  });
  hueWheel?.addEventListener('keydown',event=>{
    const delta=event.shiftKey?10:1;
    if(event.key==='ArrowRight'||event.key==='ArrowUp'){event.preventDefault();setHue(appSettings.hue+delta);}
    if(event.key==='ArrowLeft'||event.key==='ArrowDown'){event.preventDefault();setHue(appSettings.hue-delta);}
  });
  $('profile-name').addEventListener('change',event=>{
    const name=event.target.value.trim()||'星星收藏家';
    event.target.value=name;
    localStorage.setItem('musicsquare-profile-name',name);
  });
  $('song-actions-backdrop').addEventListener('click',event=>{
    if(event.target===$('song-actions-backdrop'))closeTrackActions();
  });
  $('sheet-pin').addEventListener('click',pinActiveTrack);
  $('sheet-add').addEventListener('click',addMenuTrackToPlaylist);
  $('sheet-refresh-source').addEventListener('click',()=>void forceRefreshActiveTrackSource());
  $('sheet-remove').addEventListener('click',removeMenuTrack);
  $('sheet-download').addEventListener('click',async()=>{
    const track=activeMenuTrack;
    closeTrackActions();
    await openDownloadQualityPicker(track);
  });
  $('sheet-ringtone').addEventListener('click',async()=>{
    const track=activeMenuTrack;
    closeTrackActions();
    await openRingtoneRangePicker(track);
  });

  $('local-delete-close').addEventListener('click',closeLocalDeleteDialog);
  $('local-delete-cancel').addEventListener('click',closeLocalDeleteDialog);
  $('local-delete-list-only').addEventListener('click',removeLocalTrackFromList);
  $('local-delete-with-file').addEventListener('click',()=>void removeLocalTrackWithFile());
  $('local-delete-ringtone').addEventListener('click',()=>void removeLocalTrackRingtoneOnly());
  $('local-delete-modal').addEventListener('click',event=>{
    if(event.target===$('local-delete-modal'))closeLocalDeleteDialog();
  });

  $('ringtone-range-exit').addEventListener('click',closeRingtoneRangePicker);
  $('ringtone-range-cancel').addEventListener('click',closeRingtoneRangePicker);
  $('ringtone-range-backdrop').addEventListener('click',event=>{
    if(event.target===$('ringtone-range-backdrop'))closeRingtoneRangePicker();
  });
  $('ringtone-range-confirm').addEventListener('click',()=>void confirmRingtoneRange());
  $('ringtone-range-lyrics').addEventListener('click',event=>{
    const line=event.target.closest('[data-ringtone-lyric-index]');
    if(line)selectRingtoneLyric(line.dataset.ringtoneLyricIndex);
  });
  $('ringtone-range-resize').addEventListener('pointerdown',beginRingtoneResize);
  $('ringtone-range-start').addEventListener('pointerdown',event=>beginRingtoneRangeDrag('start',event));
  $('ringtone-range-end').addEventListener('pointerdown',event=>beginRingtoneRangeDrag('end',event));
  $('ringtone-range-start').addEventListener('keydown',event=>nudgeRingtoneBoundary('start',event));
  $('ringtone-range-end').addEventListener('keydown',event=>nudgeRingtoneBoundary('end',event));
  $('ringtone-range-track').addEventListener('pointerdown',event=>{
    if(event.target.closest('.ringtone-range-handle')||!ringtonePickerState?.durationMs)return;
    const rect=$('ringtone-range-track').getBoundingClientRect();
    if(rect.width<=0)return;
    const position=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*ringtonePickerState.durationMs;
    const kind=Math.abs(position-ringtonePickerState.startMs)<=Math.abs(position-ringtonePickerState.endMs)
      ?'start'
      :'end';
    beginRingtoneRangeDrag(kind,event);
  });
  window.addEventListener('pointermove',event=>{
    updateRingtoneRangeAtClientX(event.clientX);
    updateRingtoneResize(event);
  });
  window.addEventListener('pointerup',event=>{
    finishRingtoneRangeDrag(event);
    finishRingtoneResize(event);
  });
  window.addEventListener('pointercancel',event=>{
    finishRingtoneRangeDrag(event);
    finishRingtoneResize(event);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&ringtonePickerState)closeRingtoneRangePicker();
  });

  document.querySelectorAll('.source-chip input').forEach(cb=>{
    cb.addEventListener('change',()=>{
      if(cb.dataset.source==='musicfree'){
        appSettings.musicFreeEnabled=cb.checked;
        saveAppSettings();
      }else{
        state.enabledSources[cb.dataset.source]=cb.checked;
        appSettings.enabledSources={...state.enabledSources};
        saveAppSettings();
      }
    });
  });

  dom.loadMoreBtn.addEventListener('click',()=>{
    const enabled=enabledSearchSources();
    if(!enabled.length){showToast(t('searchStatusNoSource'));return;}
    requestMoreResults();
  });

  dom.playBtn.addEventListener('click',togglePlayPause);
  dom.prevBtn.addEventListener('click',()=>playNext('prev'));
  dom.nextBtn.addEventListener('click',()=>playNext('next'));
  dom.favBtn.addEventListener('click',toggleFavoriteCurrent);
  dom.downloadBtn.addEventListener('click',handleDownloadCurrent);

  dom.volumeSlider.addEventListener('input',()=>{
    appSettings.volume=parseFloat(dom.volumeSlider.value);
    saveAppSettings();
    if(state.nativePlayback)nativeMusicSquare?.setVolume?.({volume:parseFloat(dom.volumeSlider.value)});
    else dom.audio.volume=parseFloat(dom.volumeSlider.value);
  });

  bindAudioEvents(dom.audio);

  let progressPointerId=null;
  let progressSeekRatio=0;
  let progressLastClientX=0;
  const progressDuration=()=>{
    const duration=state.nativePlayback?state.nativeDuration/1000:dom.audio.duration;
    return Number.isFinite(duration)?Math.max(0,duration):0;
  };
  const renderProgressRatio=ratio=>{
    const safeRatio=Math.max(0,Math.min(1,ratio));
    progressSeekRatio=safeRatio;
    dom.progressBar.style.transform=`scaleX(${safeRatio})`;
    dom.progressHandle.style.left=`${dom.progressWrapper.clientWidth*safeRatio}px`;
    dom.currentTime.textContent=formatTime(progressDuration()*safeRatio);
    dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(safeRatio*100)));
    dom.progressWrapper.setAttribute('aria-valuetext',formatTime(progressDuration()*safeRatio));
  };
  const previewProgressAt=clientX=>{
    const rect=dom.progressWrapper.getBoundingClientRect();
    if(rect.width<=0)return;
    const safeClientX=Number.isFinite(clientX)?clientX:progressLastClientX;
    progressLastClientX=safeClientX;
    renderProgressRatio((safeClientX-rect.left)/rect.width);
  };
  const commitProgress=()=>{
    const duration=progressDuration();
    if(duration<=0)return;
    requestPlaybackSeek(Math.max(0,Math.min(duration,duration*progressSeekRatio))*1000);
  };
  const finishProgressPointer=(event,commit)=>{
    if(progressPointerId!==event.pointerId)return;
    progressPointerId=null;
    dom.progressWrapper.classList.remove('is-seeking');
    try{
      if(dom.progressWrapper.hasPointerCapture(event.pointerId)){
        dom.progressWrapper.releasePointerCapture(event.pointerId);
      }
    }catch(error){}
    if(commit){
      previewProgressAt(Number.isFinite(event.clientX)?event.clientX:progressLastClientX);
      commitProgress();
    }
    scheduleUserInteractionUnlock();
    event.preventDefault();
    event.stopPropagation();
  };

  dom.progressWrapper.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse'&&event.button!==0)return;
    progressPointerId=event.pointerId;
    progressLastClientX=event.clientX;
    beginUserInteraction();
    dom.progressWrapper.classList.add('is-seeking');
    dom.progressWrapper.focus({preventScroll:true});
    try{dom.progressWrapper.setPointerCapture(event.pointerId);}catch(error){}
    previewProgressAt(event.clientX);
    event.preventDefault();
    event.stopPropagation();
  });
  dom.progressWrapper.addEventListener('pointermove',event=>{
    if(progressPointerId!==event.pointerId)return;
    progressLastClientX=event.clientX;
    previewProgressAt(event.clientX);
    event.preventDefault();
    event.stopPropagation();
  });
  dom.progressWrapper.addEventListener('pointerup',event=>{
    finishProgressPointer(event,true);
  });
  dom.progressWrapper.addEventListener('pointercancel',event=>{
    finishProgressPointer(event,false);
  });
  dom.progressWrapper.addEventListener('lostpointercapture',event=>{
    if(progressPointerId===event.pointerId)finishProgressPointer(event,false);
  });
  dom.progressWrapper.addEventListener('contextmenu',event=>event.preventDefault());
  dom.progressWrapper.addEventListener('dblclick',event=>event.preventDefault());
  dom.progressWrapper.addEventListener('keydown',event=>{
    const duration=progressDuration();
    if(!duration)return;
    const current=state.nativePlayback?state.nativePosition/1000:dom.audio.currentTime||0;
    let ratio=Number(dom.progressWrapper.getAttribute('aria-valuenow'))/100;
    if(!Number.isFinite(ratio)||ratio<=0)ratio=current/duration;
    if(event.key==='ArrowLeft'||event.key==='ArrowDown')ratio-=.02;
    else if(event.key==='ArrowRight'||event.key==='ArrowUp')ratio+=.02;
    else if(event.key==='PageDown')ratio-=.1;
    else if(event.key==='PageUp')ratio+=.1;
    else if(event.key==='Home')ratio=0;
    else if(event.key==='End')ratio=1;
    else return;
    event.preventDefault();
    renderProgressRatio(ratio);
    commitProgress();
  });

  document.querySelectorAll('.playlist-tab').forEach(tab=>{
    tab.addEventListener('click',()=>{
      document.querySelectorAll('.playlist-tab').forEach(el=>el.classList.toggle('active',el===tab));
      state.libraryPage=1;
      state.selectionMode=false;
      state.selectedTracks.clear();
      const tName=tab.dataset.tab;
      if(tName==='results'){
        state.playContext.type='results';state.playContext.playlistId=null;
      }else if(tName==='favorites'){
        state.playContext.type='favorites';state.playContext.playlistId=null;
      }else{
        state.playContext.type='playlist';
        if(state.playlists.length&&!state.playContext.playlistId){
          state.playContext.playlistId=state.selectedPlaylistId||state.playlists[0].id;
        }
        if(state.playContext.playlistId)state.selectedPlaylistId=state.playContext.playlistId;
      }
      renderPlaylistList();
      const list=getActiveList();
      if(!state.currentTrack && list.length) playFromList(state.playContext.type,0,state.playContext.playlistId);
    });
  });

  dom.deletePlaylistBtn.addEventListener('click',deleteSelectedPlaylist);
  dom.newPlaylistBtn.addEventListener('click',openPlaylistModal);
  dom.importPlaylistBtn.addEventListener('click',()=>dom.importPlaylistInput.click());
  dom.importPlaylistInput.addEventListener('change',handleImportPlaylistFile);
  dom.exportPlaylistBtn.addEventListener('click',exportPlaylistData);
  dom.playlistConfirmBtn.addEventListener('click',createPlaylist);
  dom.playlistCancelBtn.addEventListener('click',closePlaylistModal);
  dom.playlistCloseBtn.addEventListener('click',closePlaylistModal);
  dom.playlistModal.addEventListener('click',e=>{if(e.target===dom.playlistModal)closePlaylistModal();});
  dom.addCurrentBtn.addEventListener('click',addCurrentToPlaylist);

  dom.shortcutToggleBtn.addEventListener('click',()=>{dom.shortcutModal.classList.add('show');});
  dom.shortcutCloseBtn.addEventListener('click',()=>{dom.shortcutModal.classList.remove('show');});
  dom.shortcutModal.addEventListener('click',e=>{if(e.target===dom.shortcutModal)dom.shortcutModal.classList.remove('show');});

  document.querySelectorAll('.playmode-btn').forEach(btn=>{
    btn.addEventListener('click',()=>{
      state.playMode=btn.dataset.mode;
      appSettings.playMode=state.playMode;
      saveAppSettings();
      setPlaymodeUI();
      syncNativePlayback();
      if(state.playMode==='list')showToast(t('toastPlaymodeList'));
      else if(state.playMode==='single')showToast(t('toastPlaymodeSingle'));
      else showToast(t('toastPlaymodeShuffle'));
    });
  });

  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented)return;
    if($('playlist-import-modal').classList.contains('show')){
      if(e.key==='Escape')closeProviderPlaylistImport();
      return;
    }
    const tag=document.activeElement.tagName.toLowerCase();
    const typing=(tag==='input'||tag==='textarea');
    const playlistOpen=dom.playlistModal.classList.contains('show');
    const shortcutOpen=dom.shortcutModal.classList.contains('show');
    const settingsOpen=$('settings-modal').classList.contains('show');
    const musicFreeOpen=$('musicfree-modal').classList.contains('show');
    const cropOpen=$('image-crop-modal').classList.contains('show');
    const actionsOpen=$('song-actions-backdrop').classList.contains('show');
    const bulkPlaylistOpen=dom.bulkPlaylistModal.classList.contains('show');
    const playlistSourceOpen=dom.playlistSourceModal.classList.contains('show');
    const downloadQualityOpen=$('download-quality-modal').classList.contains('show');

    if(e.key==='Escape'){
      if(cropOpen)closeImageCropper();
      if(actionsOpen)closeTrackActions();
      if(bulkPlaylistOpen)closeBulkPlaylistPicker();
      if(playlistSourceOpen)closePlaylistSourceModal();
      if(downloadQualityOpen)closeDownloadQualityPicker();
      if(playlistOpen)closePlaylistModal();
      if(shortcutOpen)dom.shortcutModal.classList.remove('show');
      if(settingsOpen)$('settings-modal').classList.remove('show');
      if(musicFreeOpen)$('musicfree-modal').classList.remove('show');
      return;
    }

    if(playlistOpen || shortcutOpen || settingsOpen || musicFreeOpen || cropOpen ||
      bulkPlaylistOpen || playlistSourceOpen || downloadQualityOpen){
      return;
    }

    if(e.code==='Space'&&!typing){e.preventDefault();togglePlayPause();}
    if(e.key==='ArrowRight'&&!typing){
      if(state.nativePlayback)requestPlaybackSeek(state.nativePosition+5000);
      else dom.audio.currentTime=(dom.audio.currentTime||0)+5;
    }
    if(e.key==='ArrowLeft'&&!typing){
      if(state.nativePlayback)requestPlaybackSeek(Math.max(0,state.nativePosition-5000));
      else dom.audio.currentTime=Math.max(0,(dom.audio.currentTime||0)-5);
    }
    if(e.key==='ArrowUp'&&!typing){
      const volume=Math.min(1,(state.nativePlayback?Number(dom.volumeSlider.value):dom.audio.volume)+0.05);
      dom.volumeSlider.value=String(volume);
      appSettings.volume=volume;
      saveAppSettings();
      if(state.nativePlayback)nativeMusicSquare?.setVolume?.({volume});
      else dom.audio.volume=volume;
    }
    if(e.key==='ArrowDown'&&!typing){
      const volume=Math.max(0,(state.nativePlayback?Number(dom.volumeSlider.value):dom.audio.volume)-0.05);
      dom.volumeSlider.value=String(volume);
      appSettings.volume=volume;
      saveAppSettings();
      if(state.nativePlayback)nativeMusicSquare?.setVolume?.({volume});
      else dom.audio.volume=volume;
    }
    if((e.key==='n'||e.key==='N')&&!typing)playNext('next');
    if((e.key==='p'||e.key==='P')&&!typing)playNext('prev');
    if((e.key==='f'||e.key==='F')&&!typing)toggleFavoriteCurrent();
    if((e.key==='l'||e.key==='L')&&!typing){
      state.lyricsAlt=!state.lyricsAlt;
      dom.lyricsContainer.classList.toggle('alt-style',state.lyricsAlt);
      showToast(t('toastLyricStyleSwitched'));
    }
    if((e.key==='m'||e.key==='M')&&!typing){
      state.muted=!state.muted;
      if(state.nativePlayback)nativeMusicSquare?.setVolume?.({volume:state.muted?0:Number(dom.volumeSlider.value)});
      else dom.audio.muted=state.muted;
    }
    if(e.key==='/'&&!typing){e.preventDefault();dom.searchInput.focus();dom.searchInput.select();}
  });
}
