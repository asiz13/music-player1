/* DOM helpers, formatting, storage, and playlist serialization. */
function $(id){return document.getElementById(id);}
function iconMarkup(name){
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}
function t(k){const lang=state.language;return (translations[lang]&&translations[lang][k])||translations.zh[k]||k;}
function sourceDisplayName(key,track=null){
  if(key==='musicfree')return track?.fallbackSource?.musicFreeSourceName||track?.musicFreeSourceName||t('sourceMusicFree');
  if(key==='netease')return t('sourceNetease');
  if(key==='qq')return t('sourceQQ');
  if(key==='joox')return t('sourceJoox');
  if(key==='kuwo')return t('sourceKuwo');
  if(key==='kugou')return '酷狗音乐';
  if(key==='local')return t('sourceLocal');
  return key||'备用音源';
}
function sourceLabel(track){
  const primary=sourceDisplayName(track?.source,track);
  const playback=track?.playbackSource||track?.source;
  if(track?.source!=='local'&&playback&&playback!==track?.source){
    return `${primary} / ${sourceDisplayName(playback,track)}`;
  }
  return primary;
}
function showToast(msg){
  const toast=$('toast'); if(!toast)return;
  toast.textContent=msg;
  toast.classList.add('show');
  setTimeout(()=>toast.classList.remove('show'),2000);
}
function formatTime(sec){
  if(!isFinite(sec)||sec<0)sec=0;
  const m=Math.floor(sec/60);const s=Math.floor(sec%60);
  return String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
}

function normalizeTrackDuration(value,assumeMilliseconds=false){
  if(value===null||value===undefined||value==='')return null;
  if(typeof value==='string'){
    const trimmed=value.trim();
    const clock=trimmed.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?(?:\.(\d{1,3}))?$/);
    if(clock){
      const first=Number(clock[1])||0;
      const second=Number(clock[2])||0;
      const third=clock[3]!==undefined?Number(clock[3])||0:0;
      const fraction=clock[4]?Number(`0.${clock[4].padEnd(3,'0')}`):0;
      return clock[3]!==undefined
        ?first*3600+second*60+third+fraction
        :first*60+second+fraction;
    }
  }
  const numeric=Number(value);
  if(!Number.isFinite(numeric)||numeric<=0)return null;
  if(assumeMilliseconds||numeric>10000)return numeric/1000;
  return numeric;
}

function trackDurationSeconds(track){
  if(!track)return null;
  const item=track.musicFreeItem||{};
  const candidates=[
    [track.durationMs,true],
    [track.duration_ms,true],
    [track.songTimeMs,true],
    [track.intervalMs,true],
    [item.durationMs,true],
    [item.duration_ms,true],
    [track.duration,false],
    [track.songTime,false],
    [track.interval,false],
    [track.dt,false],
    [track.time,false],
    [item.duration,false],
    [item.interval,false]
  ];
  for(const [value,assumeMilliseconds] of candidates){
    const seconds=normalizeTrackDuration(value,assumeMilliseconds);
    if(seconds)return seconds;
  }
  return null;
}

function formatTrackDuration(track){
  const seconds=trackDurationSeconds(track);
  return seconds?formatTime(seconds):'';
}

function normalizedTrackTimestamp(value){
  if(value===null||value===undefined||value==='')return null;
  const numeric=Number(value);
  if(Number.isFinite(numeric)&&numeric>0)return numeric;
  const parsed=Date.parse(value);
  return Number.isFinite(parsed)&&parsed>0?parsed:null;
}

function trackEntryTimestamp(track){
  if(!track)return null;
  const candidates=track.source==='local'
    ?[track.downloadedAt,track.importedAt,track.playlistAddedAt,track.favoritedAt]
    :[track.playlistAddedAt,track.favoritedAt];
  for(const value of candidates){
    const timestamp=normalizedTrackTimestamp(value);
    if(timestamp)return timestamp;
  }
  return null;
}

function cloneTrackForPlaylist(track,addedAt=Date.now()){
  if(!track)return null;
  return {
    ...track,
    playlistAddedAt:normalizedTrackTimestamp(addedAt)||Date.now()
  };
}

function cloneTrackForFavorites(track,addedAt=Date.now()){
  if(!track)return null;
  return {
    ...track,
    favoritedAt:normalizedTrackTimestamp(addedAt)||Date.now()
  };
}

function rememberTrackDuration(seconds){
  const track=state.currentTrack;
  const normalized=normalizeTrackDuration(seconds,false);
  if(!track||!normalized)return false;
  const existing=trackDurationSeconds(track);
  if(existing&&Math.abs(existing-normalized)<1)return false;
  track.duration=Number(normalized.toFixed(3));
  if(track.source==='local'||track.source==='local-download')saveLibraryToStorage();
  return true;
}

function getInterleavedSearchList(){
  const grouped={netease:[],qq:[],kuwo:[],joox:[],musicfree:[]};
  state.searchResults.forEach(t=>{if(grouped[t.source])grouped[t.source].push(t);});
  Object.keys(grouped).forEach(k=>grouped[k].sort((a,b)=>(a.displayIndex||0)-(b.displayIndex||0)));
  const order=['netease','qq','kuwo','joox','musicfree'];
  const idx={netease:0,qq:0,kuwo:0,joox:0,musicfree:0};
  const out=[];
  let added=true;
  while(added){
    added=false;
    for(const s of order){
      const arr=grouped[s]; const i=idx[s];
      if(arr && i<arr.length){out.push(arr[i]);idx[s]++;added=true;}
    }
  }
  out.push(...state.searchResults.filter(track=>track.source==='local'));
  return out.sort((a,b)=>Number(Boolean(b.pinned))-Number(Boolean(a.pinned)));
}

function setLanguage(lang){
  if(lang!=='zh' && lang!=='en') lang='zh';
  state.language=lang;
  try{localStorage.setItem('pikachu-music-lang',lang);}catch(e){}
  document.querySelectorAll('.lang-btn').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.lang===lang);
  });
  document.querySelectorAll('[data-i18n]').forEach(el=>{
    const key=el.dataset.i18n;
    if(key) el.textContent = t(key);
  });
  dom.searchInput.placeholder = lang==='zh'
    ? '输入歌名 / 歌手，回车搜索…'
    : 'Type song / artist, press Enter…';
  dom.playlistNameInput.placeholder = lang==='zh'
    ? '例如：通勤歌单 / 夜间歌单'
    : 'e.g. Commute mix / Night mix';
  updatePlaylistModalCopy();
  if(dom.playlistHeaderSelect) renderPlaylistOptions();
  renderPlaylistTree();
  updatePlaylistInfoLabel();
}

// ========== 旧的质量映射函数，暂时保留（不再使用 API 的 quality 字段） ==========
function neteaseQualityToTag(q){
  const s = (q || '').toString().toLowerCase();
  if (/lossless|无损|flac|ape|wav|hi-?res|sq|臻品|臻音|高清臻音|spatial/.test(s)) return 'lossless';
  return 'normal';
}
function kuwoQualityToTag(qualityStr, urlStr, actualLevel){
  const s1=(qualityStr||'').toString().toLowerCase();
  const s2=(urlStr||'').toString().toLowerCase();
  const s3=(actualLevel||'').toString().toLowerCase();
  if (s3==='zp' || s3==='lossless') return 'lossless';
  if (/flac|lossless|无损|超高/.test(s1)) return 'lossless';
  if (s2.endsWith('.flac') || s2.includes('.flac?')) return 'lossless';
  return 'normal';
}

// ========== 新增：统一根据音频链接后缀判断音质 ==========
function inferQualityFromUrl(url){
  if(!url) return {tag:null,label:''};
  let base = url.split('?')[0].toLowerCase();
  const m = base.match(/\.([a-z0-9]+)$/);
  const ext = m ? m[1] : '';
  const losslessExts = ['flac','wav','ape','alac','aiff'];
  if (losslessExts.includes(ext)) {
    return {tag:'lossless', label:'LOSSLESS'};
  }
  const bitrate=url.match(/[?&](?:br|bitrate)=(\d{2,3}k?)(?:&|$)/i)?.[1];
  if(bitrate){
    const label=bitrate.toUpperCase().endsWith('K')?bitrate.toUpperCase():`${bitrate}K`;
    return {tag:label.toLowerCase(),label};
  }
  return {tag:'normal',label:'默认'};
}

// ===================== 歌单缓存 / 导出 =====================

function serializeTrack(track){
  if(!track) return null;
  const keys=[
    'uid','source','displayIndex','keyword','songid','songMid','qqId','qqSearchKey','qqIndex',
    'jooxIndex','jooxSongId','jooxSongMid','title','artist','album','cover','pageUrl',
    'duration','quality','qualityLabel','qqQualityText','jooxQualityText','pay','localFileKey','localFileName','localOriginalName','localRelativePath','localEncryptedFormat','localUnlockSource','nativeUri','localWebPath','lrcFileKey','pinned',
    'musicFreePluginId','musicFreeSourceName','musicFreeItem','downloadSourceUid','downloadQuality',
    'playbackSource','playbackSourceLabel','fallbackResolvedAt','kuwoRid','kuwoQualities','kugouHash',
    'ringtoneUri','ringtoneCopyUris',
    'ringtoneStartMs','ringtoneEndMs','ringtoneCreatedAt',
    'playlistAddedAt','downloadedAt','importedAt','favoritedAt'
  ];
  const out={};
  keys.forEach(k=>{
    if(track[k]!==undefined && track[k]!==null && track[k]!=='') out[k]=track[k];
  });
  if(track.fallbackSource&&typeof track.fallbackSource==='object'){
    const fallbackKeys=[
      'source','uid','title','artist','album','duration','cover','songid','songMid','qqId','keyword',
      'displayIndex','kuwoRid','kuwoQualities','musicFreePluginId','musicFreeSourceName','musicFreeItem',
      'kugouHash','kugouAlbumId','resolvedAt'
    ];
    const fallback={};
    fallbackKeys.forEach(key=>{
      const value=track.fallbackSource[key];
      if(value!==undefined&&value!==null&&value!=='')fallback[key]=value;
    });
    if(Object.keys(fallback).length)out.fallbackSource=fallback;
  }
  if(track.source==='local'&&track.lrc)out.lrc=track.lrc;
  out.detailsLoaded=false;
  out.audioUrl=null;
  if(track.source!=='local')out.lrc=null;
  out.lrcUrl=null;
  return out.uid ? out : null;
}

function deserializeTrack(raw){
  if(raw && raw.source === 'migu') return null;
  const track=serializeTrack(raw);
  if(!track) return null;
  track.detailsLoaded=false;
  track.audioUrl=null;
  if(track.source!=='local')track.lrc=null;
  track.lrcUrl=null;
  return track;
}

function getLibrarySnapshot(){
  return {
    version:1,
    savedAt:new Date().toISOString(),
    favorites:state.favorites.map(serializeTrack).filter(Boolean),
    playlists:state.playlists.map(pl=>({
      id:pl.id,
      name:pl.name,
      tracks:(pl.tracks||[]).map(serializeTrack).filter(Boolean)
    }))
  };
}

function saveLibraryToStorage(){
  try{
    localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(getLibrarySnapshot()));
  }catch(e){
    console.warn('save library failed', e);
  }
}

function rebuildLibraryTrackMap(){
  [...state.favorites, ...state.playlists.flatMap(pl=>pl.tracks||[])].forEach(track=>{
    if(track && track.uid && !state.trackMap.has(track.uid)){
      state.trackMap.set(track.uid, track);
    }
  });
}

const LIBRARY_VIEW_STORAGE_KEY='pikachu-music-library-view-v1';

function saveLibraryViewState(){
  try{
    const tab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
    const playlistId=state.selectedPlaylistId||state.playlists[0]?.id||'';
    localStorage.setItem(LIBRARY_VIEW_STORAGE_KEY,JSON.stringify({tab,playlistId}));
  }catch(error){}
}

function restoreLibraryViewState(){
  let saved=null;
  try{saved=JSON.parse(localStorage.getItem(LIBRARY_VIEW_STORAGE_KEY)||'null');}catch(error){}
  if(!saved||typeof saved!=='object')return;
  let tab=['results','favorites','playlists'].includes(saved.tab)?saved.tab:'results';
  const rememberedPlaylist=state.playlists.find(item=>item.id===saved.playlistId)||null;
  if(rememberedPlaylist)state.selectedPlaylistId=rememberedPlaylist.id;
  if(tab==='playlists'){
    const playlist=rememberedPlaylist||state.playlists[0];
    if(playlist){
      state.selectedPlaylistId=playlist.id;
      state.playContext={type:'playlist',index:-1,playlistId:playlist.id};
    }else{
      tab='results';
      state.playContext={type:'results',index:-1,playlistId:null};
    }
  }else if(tab==='favorites'){
    state.playContext={type:'favorites',index:-1,playlistId:null};
  }else{
    state.playContext={type:'results',index:-1,playlistId:null};
  }
  document.querySelectorAll('.playlist-tab').forEach(el=>{
    el.classList.toggle('active',el.dataset.tab===tab);
  });
  const activeLibrary=tab==='favorites'?'favorites':tab==='results'?'results':'';
  document.querySelectorAll('[data-library]').forEach(button=>{
    button.classList.toggle('active',Boolean(activeLibrary)&&button.dataset.library===activeLibrary);
  });
}

function loadLibraryFromStorage(){
  try{
    const raw=localStorage.getItem(LIBRARY_STORAGE_KEY);
    if(raw){
      const data=JSON.parse(raw);
      state.favorites=Array.isArray(data.favorites)
        ? data.favorites.map(deserializeTrack).filter(Boolean)
        : [];
      state.playlists=Array.isArray(data.playlists)
        ? data.playlists.map((pl,idx)=>({
            id:pl.id || ('pl-cached-'+idx+'-'+Date.now()),
            name:pl.name || (state.language==='zh'?'未命名歌单':'Untitled Playlist'),
            tracks:Array.isArray(pl.tracks) ? pl.tracks.map(deserializeTrack).filter(Boolean) : []
          }))
        : [];
      rebuildLibraryTrackMap();
    }
  }catch(e){
    console.warn('load library failed', e);
  }
  restoreLibraryViewState();
}

function exportPlaylistData(){
  const payload=getLibrarySnapshot();
  const hasAny=payload.favorites.length || payload.playlists.length;
  if(!hasAny){showToast(t('toastPlaylistExportEmpty'));return;}

  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  const date=new Date().toISOString().slice(0,10);
  a.href=url;
  a.download='six-days-music-playlists-'+date+'.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(t('toastPlaylistExported'));
}

function mergeImportedTracks(targetList, rawTracks){
  let added=0;
  if(!Array.isArray(rawTracks)) return added;

  rawTracks.forEach(raw=>{
    const imported=deserializeTrack(raw);
    if(!imported || !imported.uid) return;

    const track=state.trackMap.get(imported.uid) || imported;
    if(!state.trackMap.has(track.uid)) state.trackMap.set(track.uid, track);

    if(!targetList.some(item=>item.uid===track.uid)){
      targetList.push(track);
      added++;
    }
  });

  return added;
}

function importPlaylistData(data){
  if(!data || typeof data!=='object') throw new Error('invalid import data');

  let addedFavorites=0;
  let addedPlaylists=0;
  let addedPlaylistTracks=0;
  let lastImportedPlaylistId=null;

  addedFavorites=mergeImportedTracks(state.favorites, data.favorites);

  const importedPlaylists=Array.isArray(data.playlists) ? data.playlists : [];
  importedPlaylists.forEach((pl,idx)=>{
    if(!pl || typeof pl!=='object') return;

    const fallbackName=state.language==='zh' ? '导入歌单' : 'Imported Playlist';
    const name=(pl.name || fallbackName).toString().trim() || fallbackName;
    const rawId=(pl.id || '').toString().trim();

    let target=rawId ? state.playlists.find(item=>item.id===rawId) : null;
    if(!target) target=state.playlists.find(item=>item.name===name);

    if(!target){
      let id=rawId || ('pl-import-'+Date.now()+'-'+idx+'-'+Math.random().toString(16).slice(2));
      if(state.playlists.some(item=>item.id===id)){
        id='pl-import-'+Date.now()+'-'+idx+'-'+Math.random().toString(16).slice(2);
      }
      target={id,name,tracks:[]};
      state.playlists.push(target);
      addedPlaylists++;
    }

    addedPlaylistTracks += mergeImportedTracks(target.tracks, pl.tracks);
    lastImportedPlaylistId=target.id;
  });

  const totalAdded=addedFavorites + addedPlaylists + addedPlaylistTracks;
  const hasUsableData=(Array.isArray(data.favorites) && data.favorites.length) || importedPlaylists.length;
  if(!hasUsableData) return {empty:true, addedFavorites, addedPlaylists, addedPlaylistTracks, totalAdded};

  rebuildLibraryTrackMap();
  renderPlaylistOptions();
  saveLibraryToStorage();
  if(lastImportedPlaylistId)selectLibrary('playlist',lastImportedPlaylistId);
  else selectLibrary('favorites');
  updateMainFavButton();

  return {empty:false, addedFavorites, addedPlaylists, addedPlaylistTracks, totalAdded};
}

function handleImportPlaylistFile(e){
  const input=e.target;
  const file=input.files && input.files[0];
  if(!file) return;

  const reader=new FileReader();
  reader.onload=()=>{
    try{
      const data=JSON.parse(reader.result);
      const stat=importPlaylistData(data);
      if(stat.empty){
        showToast(t('toastPlaylistImportEmpty'));
      }else{
        const msg=state.language==='zh'
          ? `${t('toastPlaylistImported')}：新增 ${stat.addedPlaylists} 个歌单，${stat.addedFavorites} 首收藏，${stat.addedPlaylistTracks} 首歌单歌曲。`
          : `${t('toastPlaylistImported')}: ${stat.addedPlaylists} playlists, ${stat.addedFavorites} favorites, ${stat.addedPlaylistTracks} playlist tracks added.`;
        showToast(msg);
      }
    }catch(err){
      console.error('import playlist failed', err);
      showToast(t('toastPlaylistImportError'));
    }finally{
      input.value='';
    }
  };
  reader.onerror=()=>{
    showToast(t('toastPlaylistImportError'));
    input.value='';
  };
  reader.readAsText(file, 'utf-8');
}
