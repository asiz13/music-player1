/* Application startup and native connection recovery. */
async function init(){
  setupDOM();
  setupPanelRain();
  const mobileWeb=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    ||navigator.userAgentData?.mobile===true
    ||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const updateDesktopCoverMode=()=>{
    document.body.dataset.desktopWeb=String(
      !mobileWeb&&!window.Capacitor?.isNativePlatform?.()
    );
  };
  updateDesktopCoverMode();
  document.body.dataset.view='home';
  document.body.dataset.layoutMode='full';
  document.querySelector('.layout').dataset.layoutMode='full';
  document.body.dataset.playing='false';
  try{const lg=localStorage.getItem('pikachu-music-lang'); if(lg)state.language=lg;}catch(e){}
  loadLibraryFromStorage();
  await restoreLocalAudio();
  const hasSavedAppSettings=Boolean(localStorage.getItem(APP_SETTINGS_KEY));
  loadAppSettings();
  await restoreBackgroundAssets();
  renderMusicFreeSources();
  renderMusicFreeInstalled();
  const savedHue=appSettings.hue;
  const savedTheme=localStorage.getItem('musicsquare-theme')||'orchid';
  setTheme(savedTheme);
  if(hasSavedAppSettings)setHue(savedHue);
  applySettings();
  if(appSettings.rainDensity==='light')rebuildPanelRain();
  const savedName=localStorage.getItem('musicsquare-profile-name');
  if(savedName)$('profile-name').value=savedName;
  const savedAvatar=localStorage.getItem('musicsquare-avatar');
  if(savedAvatar){
    $('avatar-image').src=savedAvatar;
    $('avatar-image').hidden=false;
    $('avatar-placeholder').hidden=true;
  }
  setupEvents();
  setupPlayerLayoutObserver();
  setLanguage(state.language);
  if(appSettings.playerStageCollapsed)document.body.dataset.playerStage='collapsed';
  renderPlaylistOptions();
  renderPlaylistList();
  setPlaymodeUI();
  dom.audio.volume=parseFloat(dom.volumeSlider.value);
  updateDockNavigation();
  updatePlayerStageUI();
  syncNativeSettings();
  connectNativePlayback();
  connectNativeFloatingCommands();
  window.addEventListener('pagehide',()=>{
    saveAppSettings();
    stopLyricSyncTicker();
    if(nativeConnectionRetryTimer!==null)clearInterval(nativeConnectionRetryTimer);
    nativeConnectionRetryTimer=null;
  });
  window.addEventListener('pageshow',()=>{
    ensureLyricSyncTicker();
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      saveAppSettings();
      stopLyricSyncTicker();
    }else{
      const native=getNativeMusicSquare();
      if(state.nativePlayback&&native?.getPlaybackState){
        Promise.resolve(native.getPlaybackState()).then(onNativePlaybackState).catch(()=>{});
      }
      ensureLyricSyncTicker();
    }
  });
  refreshAppBuildInfo();
  if(window.Capacitor&&!getNativeMusicSquare()){
    let attempts=0;
    nativeConnectionRetryTimer=window.setInterval(()=>{
      attempts+=1;
      if(getNativeMusicSquare()){
        window.clearInterval(nativeConnectionRetryTimer);
        nativeConnectionRetryTimer=null;
        syncNativeSettings();
        connectNativePlayback();
        connectNativeFloatingCommands();
        refreshAppBuildInfo();
      }else if(attempts>=12){
        window.clearInterval(nativeConnectionRetryTimer);
        nativeConnectionRetryTimer=null;
      }
    },250);
  }
  if(appSettings.musicFreePlugins.some(plugin=>
    plugin.status!=='installed'&&MUSICFREE_CATALOG.some(item=>item.id===plugin.id)
  )){
    ensureMusicFreeWorker().catch(error=>{
      console.warn('MusicFree automatic recovery failed',error);
      showToast(`MusicFree 音源自动恢复失败：${error.message||'请重试'}`);
    });
  }
}

if(window.__MUSIC_SQUARE_TEST_BRIDGE__){
  window.__playerTest=window.__playerTest||{};
  window.__playerTest.musicFreeHostRequest=musicFreeHostRequest;
}
