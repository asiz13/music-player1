/* Shared translations, settings, state, and constants. */
const translations = {
  zh: {
    appTitle:"六日",
    shortcutHint:"快捷键：Space 播放/暂停 · ←/→ 跳转 · ↑/↓ 音量 · N/P 切歌 · F 收藏 · L 切换歌词效果",
    shortcutPanelTitle:"快捷键说明",
    shortcutPlayPause:"播放 / 暂停",
    shortcutSeek:"快退 / 快进 5 秒",
    shortcutVolume:"音量加 / 减",
    shortcutPrevNext:"上一首 / 下一首",
    shortcutFav:"收藏 / 取消收藏当前歌曲",
    shortcutLyricsFX:"切换歌词炫酷效果",
    shortcutMute:"静音 / 取消静音",
    shortcutFocusSearch:"聚焦搜索框",
    shortcutCloseModal:"提示：按 Esc 可以关闭弹窗。",
    searchTitle:"歌曲搜索",
    searchSubtitle:"支持网易云 / QQ / 酷我 / JOOX",
    searchButton:"搜索",
    perSourceCount:"每个源加载",
    perSourceCountTail:"首结果",
    loadMore:"加载更多",
    searchStatusIdle:"尚未搜索，试试输入“林俊杰”？",
    searchStatusSearching:"正在搜索中…",
    searchStatusDone:"搜索完成。",
    searchStatusNoSource:"请至少选择一个音乐源。",
    playerTitle:"正在播放",
    playerSubtitle:"歌词动态高亮 · 柔和玻璃感",
    coverHint:"搜索并播放一首歌吧！",
    playerStatusIdle:"空闲",
    playerStatusLoading:"加载音源中…",
    playerStatusPlaying:"播放中",
    playerStatusPaused:"已暂停",
    playerStatusUnavailable:"音源不可用",
    lyricsEmpty:"暂未获取到歌词，可稍后重试或导入 LRC。",
    playlistTitle:"播放列表",
    tabResults:"搜索结果",
    tabFavorites:"我的收藏",
    tabCustomLists:"自建歌单",
    playlistInfoResults:"搜索结果列表",
    playlistInfoFavorites:"收藏列表",
    playlistInfoPlaylist:"歌单",
    newPlaylist:"新建歌单",
    renamePlaylist:"重命名歌单",
    favoritesPlaylist:"我喜欢的",
    importPlaylist:"导入歌单",
    exportPlaylist:"导出歌单",
    deletePlaylist:"删除歌单",
    removeFromPlaylist:"从歌单移除",
    footerText:"本站仅作为学习演示，音乐版权归各平台与原作者所有。",
    toastAddedFavorite:"已添加到收藏",
    toastRemovedFavorite:"已从收藏移除",
    toastAddedToPlaylist:"已添加到歌单",
    toastAlreadyInList:"该歌曲已在当前列表里~",
    toastNoMore:"已经没有更多搜索结果啦~",
    toastNeedKeyword:"请先输入搜索关键词。",
    toastSearchError:"搜索时发生了一点小错误，请稍后再试。",
    toastPlayError:"播放失败：音源失效、网络异常或当前账号没有播放权限。",
    toastLyricStyleSwitched:"已切换歌词炫酷效果。",
    toastDownloadNotReady:"当前歌曲还未加载完成，稍后再试。",
    toastPlaylistCreated:"歌单创建成功。",
    toastPlaylistRenamed:"歌单已改名。",
    toastPlaylistNameRequired:"请输入歌单名称。",
    toastPlaylistDeleted:"歌单已删除。",
    toastTrackRemovedFromPlaylist:"已从歌单移除。",
    confirmDeletePlaylist:"确定要删除这个歌单吗？",
    confirmRemoveTrack:"确定要从歌单中移除这首歌吗？",
    toastPlaylistImported:"导入完成",
    toastPlaylistImportEmpty:"导入文件里没有可用歌单或收藏。",
    toastPlaylistImportError:"导入失败，请确认文件是本站导出的 JSON。",
    toastPlaylistExported:"已导出歌单文件。",
    toastPlaylistExportEmpty:"暂无可导出的歌单。",
    toastPlaylistEmpty:"当前歌单为空，先添加几首歌吧~",
    toastPlaymodeList:"播放模式：列表循环",
    toastPlaymodeSingle:"播放模式：单曲循环",
    toastPlaymodeShuffle:"播放模式：随机播放",
    toastNeedPlaylistSelected:"请先选择一个歌单。",
    toastNoCurrentTrack:"当前没有正在播放的歌曲。",
    sourceNetease:"网易云",
    sourceQQ:"QQ音乐",
    sourceKuwo:"酷我",
    sourceJoox:"JOOX",
    sourceMusicFree:"MusicFree",
    sourceLocal:"本地",
    modalNewPlaylistTitle:"新建歌单",
    modalNewPlaylistDesc:"给你的歌单取一个可爱的名字吧～",
    modalRenamePlaylistTitle:"重命名歌单",
    modalRenamePlaylistDesc:"歌单名称",
    modalSave:"保存",
    modalConfirm:"确定",
    modalCancel:"取消"
  },
  en: {
    appTitle:"六日",
    shortcutHint:"Shortcuts: Space Play/Pause · ←/→ Seek · ↑/↓ Volume · N/P Track · F Fav · L Lyrics FX",
    shortcutPanelTitle:"Keyboard Shortcuts",
    shortcutPlayPause:"Play / Pause",
    shortcutSeek:"Seek backward / forward 5s",
    shortcutVolume:"Volume up / down",
    shortcutPrevNext:"Previous / Next track",
    shortcutFav:"Favorite / unfavorite current track",
    shortcutLyricsFX:"Toggle lyrics FX",
    shortcutMute:"Mute / unmute",
    shortcutFocusSearch:"Focus on search box",
    shortcutCloseModal:"Tip: press Esc to close dialogs.",
    searchTitle:"Search",
    searchSubtitle:"Supports Netease / QQ / Kuwo / JOOX",
    searchButton:"Search",
    perSourceCount:"Per source",
    perSourceCountTail:"results",
    loadMore:"Load more",
    searchStatusIdle:"No search yet. Try typing \"JJ Lin\"?",
    searchStatusSearching:"Searching…",
    searchStatusDone:"Search completed.",
    searchStatusNoSource:"Please select at least one music source.",
    playerTitle:"Now Playing",
    playerSubtitle:"Live lyrics · soft glass",
    coverHint:"Search and play a song!",
    playerStatusIdle:"Idle",
    playerStatusLoading:"Loading audio…",
    playerStatusPlaying:"Playing",
    playerStatusPaused:"Paused",
    playerStatusUnavailable:"Source unavailable",
    lyricsEmpty:"Lyrics are not available yet. Try again later or import an LRC file.",
    playlistTitle:"Playlists",
    tabResults:"Default",
    tabFavorites:"Favorites",
    tabCustomLists:"Playlists",
    playlistInfoResults:"Search Result List",
    playlistInfoFavorites:"Favorites List",
    playlistInfoPlaylist:"Playlist",
    newPlaylist:"Create",
    renamePlaylist:"Rename playlist",
    favoritesPlaylist:"Favorites",
    importPlaylist:"Import",
    exportPlaylist:"Export",
    deletePlaylist:"Delete",
    removeFromPlaylist:"Remove from playlist",
    footerText:"For demo only. All music copyrights belong to original owners.",
    toastAddedFavorite:"Added to favorites",
    toastRemovedFavorite:"Removed from favorites",
    toastAddedToPlaylist:"Added to playlist",
    toastAlreadyInList:"This song is already in this list.",
    toastNoMore:"No more results to load.",
    toastNeedKeyword:"Please enter a search keyword first.",
    toastSearchError:"An error occurred while searching.",
    toastPlayError:"Playback failed: the source, network, or account access is unavailable.",
    toastLyricStyleSwitched:"Lyrics FX toggled.",
    toastDownloadNotReady:"Song not fully loaded yet. Try again later.",
    toastPlaylistCreated:"Playlist created.",
    toastPlaylistRenamed:"Playlist renamed.",
    toastPlaylistNameRequired:"Enter a playlist name.",
    toastPlaylistDeleted:"Playlist deleted.",
    toastTrackRemovedFromPlaylist:"Removed from playlist.",
    confirmDeletePlaylist:"Delete this playlist?",
    confirmRemoveTrack:"Remove this song from the playlist?",
    toastPlaylistImported:"Import completed",
    toastPlaylistImportEmpty:"No usable playlists or favorites found in this file.",
    toastPlaylistImportError:"Import failed. Please choose a JSON file exported by this site.",
    toastPlaylistExported:"Playlist file exported.",
    toastPlaylistExportEmpty:"No playlist to export.",
    toastPlaylistEmpty:"Playlist is empty. Add some songs first.",
    toastPlaymodeList:"Play mode: list loop",
    toastPlaymodeSingle:"Play mode: single loop",
    toastPlaymodeShuffle:"Play mode: shuffle",
    toastNeedPlaylistSelected:"Please select a playlist first.",
    toastNoCurrentTrack:"No track is currently playing.",
    sourceNetease:"Netease",
    sourceQQ:"QQ Music",
    sourceKuwo:"Kuwo",
    sourceJoox:"JOOX",
    sourceMusicFree:"MusicFree",
    sourceLocal:"Local",
    modalNewPlaylistTitle:"Create Playlist",
    modalNewPlaylistDesc:"Give your playlist a cute name!",
    modalRenamePlaylistTitle:"Rename Playlist",
    modalRenamePlaylistDesc:"Playlist name",
    modalSave:"Save",
    modalConfirm:"Confirm",
    modalCancel:"Cancel"
  }
};

const state = {
  language:'zh',
  enabledSources:{netease:true, qq:true, kuwo:true, joox:true},
  perSourcePage:{netease:1, qq:1, kuwo:1, joox:1, musicfree:1},
  libraryPage:1,

  searchKeyword:'',
  searchResults:[],
  trackMap:new Map(),
  favorites:[],
  playlists:[],
  selectedPlaylistId:'',
  currentTrack:null,
  playContext:{type:'results',index:-1,playlistId:null},
  playMode:'list',
  isPlaying:false,
  lyricLines:[],
  currentLyricIndex:-1,
  selectedLyricIndex:-1,
  lyricsFontSize:18,
  searchInProgress:false,
  noMoreResults:false,
  lyricsAlt:false,
  muted:false,
  selectionMode:false,
  selectedTracks:new Set(),
  lyricTimelineJson:'',
  playlistSort:'original',
  playlistSongQuery:'',
  playlistBulkExpanded:false,
  playRequestId:0,
  playRetryState:null,
  trackDetailPromises:new Map(),
  activeAudioPlayRequestId:0,
  nativePlayback:false,
  nativeEndHandled:false,
  nativeQueuePayload:'',
  nativeQueueIndex:-1,
  nativePosition:0,
  nativePositionUpdatedAt:0,
  nativeDuration:0,
  nativeSeekTarget:null,
  nativeSeekDeadline:0,
  nativeSeekId:'',
  nativeSeekIssuedAt:0,
  nativeSeekAcknowledged:false,
  nativeSeekSequence:0
};

const APP_SETTINGS_KEY = 'musicsquare-app-settings-v1';
function readSavedQmcEkey(){
  try{
    const saved=JSON.parse(localStorage.getItem(APP_SETTINGS_KEY)||'{}');
    return typeof saved.qmcEkey==='string'?saved.qmcEkey.replace(/\s+/g,'').trim():'';
  }catch(error){
    return '';
  }
}
const appSettings = {
  hue:334,
  gradientColors:['#f2dfe7','#e1edf5','#f2e2eb','#e8e4f3','#dfeef2','#f4e9dc','#e6e9f5'],
  gradientColorCount:3,
  gradientDirections:{home:'diagonal',player:'diagonal'},
  compactHome:false,
  playerVisualMode:'vinyl',
  memoryPhotoKeys:[],
  memoryPhotoImages:[],
  waveformColor:'#ffffff',
  waveformBroken:false,
  unplayedLyricColor:'#9d98a0',
  playedLyricColor:'#17151a',
  playedLyricColorCustomized:false,
  colorFlows:{home:false,player:false},
  rainEffect:false,
  rainDensity:'dense',
  rainUnderlay:true,
  lyricsFontSize:18,
  backgroundModes:{home:'gradient',player:'gradient'},
  backgroundTarget:'home',
  backgroundImages:{home:'',player:''},
  backgroundAssets:{home:'',player:''},
  backgroundMeta:{
    home:{zoom:1,sizeMode:'height',positionX:50,positionY:50,name:'',type:'',animated:false},
    player:{zoom:1,sizeMode:'height',positionX:50,positionY:50,name:'',type:'',animated:false}
  },
  playerStageCollapsed:false,
  playerControlsCollapsed:false,
  keepAlive:true,
  floatingLyrics:false,
  systemFont:true,
  downloadLocation:'',
  qmcEkey:readSavedQmcEkey(),
  audioEffectsEnabled:false,
  audioPreset:'flat',
  ambienceMode:'room',
  ambienceLevel:18,
  materialStyle:'glass',
  musicFreeEnabled:false,
  musicFreePlugins:[],
  volume:.8,
  playMode:'list',
  enabledSources:{netease:true,qq:true,kuwo:true,joox:true},
};

const LIBRARY_STORAGE_KEY = 'pikachu-music-library-v1';
const FAVORITES_PLAYLIST_ID = '__favorites__';
const PAGE_SIZE = 10;
const MUSICFREE_BUNDLE_META = window.MUSICFREE_PLUGIN_META || {};
const MUSICFREE_COMMIT = MUSICFREE_BUNDLE_META.githubCommit || '';
const MUSICFREE_RAW_BASE = `https://raw.githubusercontent.com/hebijunge/musicfree-plugins/${MUSICFREE_COMMIT}/plugins/`;
const MUSICFREE_CDN_BASE = `https://cdn.jsdelivr.net/gh/hebijunge/musicfree-plugins@${MUSICFREE_COMMIT}/plugins/`;
const MUSICFREE_CATALOG_CACHE_KEY = 'musicsquare-musicfree-catalog-v2';
const MUSICFREE_BUNDLED_CATALOG = (MUSICFREE_BUNDLE_META.catalog || []).map(plugin=>({
  ...plugin,
  id:plugin.id||plugin.fileName.replace(/\.js$/i,''),
  category:plugin.category||'music',
  sourceLabel:plugin.sourceLabel||'GitHub 插件库'
}));
const MUSICFREE_BUNDLED_CATEGORIES = MUSICFREE_BUNDLE_META.categories || [
  {key:'common',label:'常用平台',count:MUSICFREE_BUNDLED_CATALOG.length},
  {key:'all',label:'全部音源',count:MUSICFREE_BUNDLED_CATALOG.length}
];
function readMusicFreeCatalogCache(){
  try{
    const cached=JSON.parse(localStorage.getItem(MUSICFREE_CATALOG_CACHE_KEY)||'null');
    if(!cached||cached.bundleCommit!==MUSICFREE_COMMIT||
      !Array.isArray(cached.catalog)||!cached.catalog.length)return null;
    const catalog=cached.catalog.filter(plugin=>
      plugin&&typeof plugin.id==='string'&&typeof plugin.name==='string'&&
      typeof plugin.fileName==='string'&&typeof plugin.version==='string'&&
      typeof plugin.downloadUrl==='string'&&/^https:\/\//i.test(plugin.downloadUrl)
    );
    if(!catalog.length)return null;
    const categories=Array.isArray(cached.categories)&&cached.categories.length
      ?cached.categories
      :MUSICFREE_BUNDLED_CATEGORIES;
    return {
      catalog,
      categories,
      checkedAt:Number(cached.checkedAt)||0,
      network:Boolean(cached.network)
    };
  }catch(error){
    return null;
  }
}
const MUSICFREE_CATALOG_CACHE=readMusicFreeCatalogCache();
let MUSICFREE_CATALOG=MUSICFREE_CATALOG_CACHE?.catalog||MUSICFREE_BUNDLED_CATALOG;
let MUSICFREE_CATEGORIES=MUSICFREE_CATALOG_CACHE?.categories||MUSICFREE_BUNDLED_CATEGORIES;
const MUSICFREE_PLUGIN_SOURCES = window.MUSICFREE_PLUGIN_SOURCES || {};
const MUSICFREE_CORS_PROXY_TEMPLATES = [
  'https://corsproxy.io/?url={url}',
  'https://api.allorigins.win/raw?url={url}',
  'https://api.codetabs.com/v1/proxy?quest={url}',
  'https://cors.isomorphic-git.org/{rawUrl}'
];

const dom = {};
let registeredMusicSquarePlugin=null;
let lyricSelectionResetTimer=null;
let recentLyricJump={index:-1,at:0};
let lyricSyncFrame=null;
let nativeConnectionRetryTimer=null;
let lyricCharacterLineIndex=-2;
let lyricCharacterIndex=-2;
let lyricRowsCache=[];
let lyricGlyphRowsCache=[];
let isUserInteracting=false;
let userInteractionUnlockTimer=null;
const USER_INTERACTION_RELEASE_DELAY=300;

function beginUserInteraction(){
  if(userInteractionUnlockTimer){
    clearTimeout(userInteractionUnlockTimer);
    userInteractionUnlockTimer=null;
  }
  isUserInteracting=true;
  if(document.body)document.body.dataset.userInteracting='true';
}

function scheduleUserInteractionUnlock(){
  if(userInteractionUnlockTimer)clearTimeout(userInteractionUnlockTimer);
  userInteractionUnlockTimer=window.setTimeout(()=>{
    userInteractionUnlockTimer=null;
    isUserInteracting=false;
    if(document.body)document.body.dataset.userInteracting='false';
    refreshPlaybackAfterUserInteraction();
  },USER_INTERACTION_RELEASE_DELAY);
}

function refreshPlaybackAfterUserInteraction(){
  if(!dom.audio||!dom.progressWrapper)return;
  const duration=state.nativePlayback
    ?Math.max(0,state.nativeDuration/1000)
    :Math.max(0,dom.audio.duration||0);
  const current=state.nativePlayback
    ?Math.max(0,state.nativePosition/1000)
    :Math.max(0,dom.audio.currentTime||0);
  const ratio=duration>0?Math.max(0,Math.min(1,current/duration)):0;
  if(dom.totalTime)dom.totalTime.textContent=formatTime(duration);
  if(dom.currentTime)dom.currentTime.textContent=formatTime(current);
  if(dom.progressBar&&dom.progressHandle){
    dom.progressBar.style.transform=`scaleX(${ratio})`;
    dom.progressHandle.style.left=`${dom.progressWrapper.clientWidth*ratio}px`;
  }
  dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
  dom.progressWrapper.setAttribute('aria-valuetext',formatTime(current));
  updateLyricsHighlight(current);
  ensureLyricSyncTicker();
}

function currentPlaybackTime(){
  if(state.nativePlayback){
    const base=Math.max(0,state.nativePosition/1000);
    const elapsed=state.isPlaying&&state.nativePositionUpdatedAt
      ?Math.max(0,(performance.now()-state.nativePositionUpdatedAt)/1000)
      :0;
    const duration=Math.max(0,state.nativeDuration/1000);
    return duration>0?Math.min(duration,base+elapsed):base+elapsed;
  }
  return Math.max(0,dom.audio?.currentTime||0);
}

function runLyricSyncFrame(){
  lyricSyncFrame=null;
  if(document.hidden||document.body.dataset.view!=='player'||!state.isPlaying||
    isUserInteracting||!state.lyricLines.length)return;
  updateLyricsHighlight(currentPlaybackTime());
  lyricSyncFrame=requestAnimationFrame(runLyricSyncFrame);
}

function stopLyricSyncTicker(){
  if(lyricSyncFrame!==null)cancelAnimationFrame(lyricSyncFrame);
  lyricSyncFrame=null;
}

function ensureLyricSyncTicker(){
  if(!document.hidden&&document.body.dataset.view==='player'&&
    state.isPlaying&&!isUserInteracting&&state.lyricLines.length){
    if(lyricSyncFrame===null)lyricSyncFrame=requestAnimationFrame(runLyricSyncFrame);
  }else{
    stopLyricSyncTicker();
  }
}

function getNativeMusicSquare(){
  const capacitor=window.Capacitor;
  if(capacitor?.isNativePlatform?.()){
    registeredMusicSquarePlugin=registeredMusicSquarePlugin||
      capacitor.Plugins?.MusicSquare||
      (typeof capacitor.registerPlugin==='function'
        ?capacitor.registerPlugin('MusicSquare')
        :null);
    if(registeredMusicSquarePlugin)return registeredMusicSquarePlugin;
  }
  return window.MusicSquare||null;
}
const nativeMusicSquare=new Proxy(Object.create(null),{
  get(_target,property){
    const plugin=getNativeMusicSquare();
    const value=plugin?.[property];
    return typeof value==='function'?value.bind(plugin):value;
  }
});
let audioLevel = 0;
let activeMenuTrack = null;
let editingPlaylistId = null;
let pendingBulkPlaylistTracks = [];
let playlistSourceBusy = false;
let playlistDownloadBusy = false;
let localDbPromise = null;
let musicFreeDbPromise = null;
const musicFreeMemoryPlugins = new Map();
let musicFreeCatalogPromise = null;
let musicFreeCatalogLastRefresh = MUSICFREE_CATALOG_CACHE?.checkedAt||0;
let musicFreeCatalogUsesNetwork = Boolean(MUSICFREE_CATALOG_CACHE?.network);
let musicFreeCatalogRefreshWarning = '';
let musicFreeWorker = null;
let musicFreeWorkerPromise = null;
let musicFreeWorkerFingerprint = '';
let musicFreeRuntimeMode = '';
let musicFreeRuntimeScriptPromise = null;
let musicFreeRuntimeMessageListener = false;
let musicFreeRuntimeProviders = [];
let musicFreeWorkerSequence = 0;
let musicFreeCatalogCategory='common';
let musicFreeCatalogBusy=false;
let musicFreeSharedModulesPromise=null;
let musicFreeSharedModulesLoaded=false;
let nativePlaybackListenerConnected = false;
let nativeFloatingCommandListenerConnected = false;
const musicFreeWorkerCalls = new Map();
let musicFreeSearchFailures = [];
let audioFx = null;
let cropState = null;
const backgroundObjectUrls = new Map();
const memoryPhotoObjectUrls = new Map();
const playbackResolutionCache = new Map();
let playerReturnState = null;
let pendingLocalDelete = null;
let ringtonePickerState = null;
let ringtonePickerSequence = 0;
let ringtonePanelSize = null;
