/* Local imports, provider imports, and library navigation. */
async function restoreLocalAudio(){
  const tracks=state.playlists.flatMap(pl=>pl.tracks||[])
    .concat(state.favorites).filter((track,i,all)=>track.source==='local'&&all.findIndex(x=>x.uid===track.uid)===i);
  for(const track of tracks){
    if(track.nativeUri){
      if(track.localWebPath&&window.Capacitor?.convertFileSrc){
        track.audioUrl=window.Capacitor.convertFileSrc(track.localWebPath);
      }
      track.detailsLoaded=true;
      continue;
    }
    const blob=await readLocalFile(track.localFileKey||track.uid);
    if(blob)track.audioUrl=URL.createObjectURL(blob);
    if(track.lrcFileKey){
      const lyricFile=await readLocalFile(track.lrcFileKey);
      if(lyricFile)track.lrc=await lyricFile.text();
    }
    track.detailsLoaded=Boolean(track.audioUrl);
  }
}

function normalizeLocalTrackName(value){
  return (value||'').replace(/\.[^.]+$/,'').normalize('NFKC').toLocaleLowerCase().replace(/[\s._-]+/g,'');
}

function getLocalTracks(){
  return state.playlists.flatMap(playlist=>playlist.tracks||[])
    .concat(state.favorites)
    .filter((track,index,all)=>track.source==='local'&&all.findIndex(item=>item.uid===track.uid)===index);
}

function findLocalTrackForLyrics(fileName){
  const target=normalizeLocalTrackName(fileName);
  return getLocalTracks().find(track=>{
    const names=[
      track.localFileName,
      track.localRelativePath,
      track.title,
      `${track.artist||''}${track.title||''}`,
      `${track.title||''}${track.artist||''}`
    ].map(normalizeLocalTrackName);
    return names.includes(target);
  });
}

function setLocalTrackLyrics(uid,text,key){
  const tracks=getLocalTracks().filter(track=>track.uid===uid);
  tracks.forEach(track=>{
    track.lrc=text;
    if(key)track.lrcFileKey=key;
  });
  const mapped=state.trackMap.get(uid);
  if(mapped){
    mapped.lrc=text;
    if(key)mapped.lrcFileKey=key;
  }
  if(state.currentTrack?.uid===uid){
    state.currentTrack.lrc=text;
    if(key)state.currentTrack.lrcFileKey=key;
    state.lyricLines=parseLRC(text);
    renderLyrics();
  }
}

async function readLrcText(file){
  const bytes=await file.arrayBuffer();
  let text=new TextDecoder('utf-8').decode(bytes);
  if((text.match(/\uFFFD/g)||[]).length>2){
    try{text=new TextDecoder('gb18030').decode(bytes);}catch(error){}
  }
  return text.replace(/^\uFEFF/,'');
}

async function readEmbeddedLyrics(file){
  if(!/\.mp3$/i.test(file.name))return '';
  try{
    const bytes=new Uint8Array(await file.slice(0,4_000_000).arrayBuffer());
    if(bytes.length<10||String.fromCharCode(...bytes.subarray(0,3))!=='ID3')return '';
    const version=bytes[3];
    const tagSize=(bytes[6]<<21)|(bytes[7]<<14)|(bytes[8]<<7)|bytes[9];
    let offset=10;
    while(offset+10<=Math.min(bytes.length,tagSize+10)){
      const id=String.fromCharCode(...bytes.subarray(offset,offset+4));
      if(!/^[A-Z0-9]{4}$/.test(id))break;
      const size=version===4
        ?(bytes[offset+4]<<21)|(bytes[offset+5]<<14)|(bytes[offset+6]<<7)|bytes[offset+7]
        :(bytes[offset+4]<<24)|(bytes[offset+5]<<16)|(bytes[offset+6]<<8)|bytes[offset+7];
      const start=offset+10;
      const end=start+size;
      if(size<=0||end>bytes.length)break;
      if(id==='USLT'||id==='ULT'){
        const encoding=bytes[start];
        let cursor=start+4;
        if(encoding===1||encoding===2){
          while(cursor+1<end&&(bytes[cursor]!==0||bytes[cursor+1]!==0))cursor+=2;
          cursor+=2;
        }else{
          while(cursor<end&&bytes[cursor]!==0)cursor++;
          cursor++;
        }
        const charset=encoding===0?'iso-8859-1':encoding===2?'utf-16be':'utf-16';
        return new TextDecoder(charset).decode(bytes.subarray(cursor,end)).replace(/\0/g,'').trim();
      }
      offset=end;
    }
  }catch(error){
    console.warn('embedded lyrics could not be read',error);
  }
  return '';
}

async function importLocalLyrics(fileList){
  const files=Array.from(fileList||[]);
  let imported=0;
  for(const file of files){
    const base=file.name.replace(/\.(lrc|txt)$/i,'');
    const track=findLocalTrackForLyrics(base);
    if(!track)continue;
    const key=track.lrcFileKey||`lrc-${track.uid}`;
    const text=await readLrcText(file);
    setLocalTrackLyrics(track.uid,text,key);
    try{await saveLocalFile(key,file);}catch(error){console.warn('local lyrics save failed',error);}
    imported++;
  }
  if(imported){
    saveLibraryToStorage();
  }
  showToast(imported?`已匹配 ${imported} 首本地歌词`:'没有找到同名本地歌曲；请让 LRC 文件名与歌曲文件名一致');
}

function createLocalImportPlaylist(){
  const id=`pl-local-import-${crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2)}`;
  const stamp=new Date().toLocaleString('zh-CN',{
    month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
  });
  let name=`本地导入 ${stamp}`;
  let suffix=2;
  while(state.playlists.some(playlist=>playlist.name===name)){
    name=`本地导入 ${stamp} (${suffix++})`;
  }
  const playlist={id,name,tracks:[]};
  state.playlists.unshift(playlist);
  return playlist;
}

async function importLocalAudio(fileList){
  const files=Array.from(fileList||[]);
  const audioFiles=files.filter(file=>isSupportedLocalAudioName(file.name,file.type));
  const lyricFiles=files.filter(file=>/\.(lrc|txt)$/i.test(file.name));
  if(!audioFiles.length){
    if(lyricFiles.length)await importLocalLyrics(lyricFiles);
    return;
  }
  const lyricsByPath=new Map(lyricFiles.map(file=>[
    normalizeLocalTrackName(file.relativePath||file.webkitRelativePath||file.name),
    file
  ]));
  const playlist=createLocalImportPlaylist();
  const playlistAddedAt=Date.now();
  let imported=0;
  let lyricsMatched=0;
  const failures=[];
  for(const originalFile of audioFiles){
    let unlocked=null;
    let file=originalFile;
    try{
      unlocked=await decryptLocalAudioFileIfNeeded(originalFile);
      if(unlocked)file=unlocked.file;
    }catch(error){
      failures.push(error.message||`${originalFile.name}: 解密失败`);
      continue;
    }
    const key='local-'+(crypto.randomUUID ? crypto.randomUUID() : Date.now()+'-'+Math.random().toString(16).slice(2));
    const base=originalFile.name.replace(/\.[^.]+$/,'');
    const parts=base.split(/\s+-\s+/,2);
    const relativePath=originalFile.relativePath||originalFile.webkitRelativePath||originalFile.name;
    const lyricFile=lyricsByPath.get(normalizeLocalTrackName(relativePath));
    const lyricKey=lyricFile?`lrc-${key}`:'';
    const importedAt=Number(originalFile.lastModified)>0?Number(originalFile.lastModified):playlistAddedAt;
    const title=unlocked?.title||(parts.length>1?parts[1]:base);
    const artist=unlocked?.artist||(parts.length>1?parts[0]:'本地文件');
    const cover=unlocked?.coverBlob?URL.createObjectURL(unlocked.coverBlob):null;
    const track={
      uid:key,source:'local',localFileKey:key,title,
      localFileName:file.name,localOriginalName:originalFile.name,localRelativePath:relativePath,
      artist,album:unlocked?.album||'',cover,
      localEncryptedFormat:unlocked?.encryptedFormat||undefined,
      localUnlockSource:unlocked?.source||undefined,
      lrc:lyricFile?await readLrcText(lyricFile):await readEmbeddedLyrics(file),lrcFileKey:lyricKey||undefined,
      audioUrl:URL.createObjectURL(file),detailsLoaded:true,importedAt,playlistAddedAt
    };
    try{await saveLocalFile(key,file);}catch(e){console.warn('local audio save failed',e);}
    if(lyricFile){
      try{await saveLocalFile(lyricKey,lyricFile);}catch(e){console.warn('local lyrics save failed',e);}
      lyricsMatched++;
    }
    state.trackMap.set(key,track);
    if(!playlist.tracks.some(item=>item.uid===key)){
      playlist.tracks.push(cloneTrackForPlaylist(track,playlistAddedAt));
      imported++;
    }
  }
  if(!imported){
    state.playlists=state.playlists.filter(item=>item.id!==playlist.id);
    renderPlaylistOptions();
    renderPlaylistList();
    const detail=failures.slice(0,2).join('；');
    showToast(detail||'所选文件没有可导入的本地歌曲');
    return;
  }
  state.selectedPlaylistId=playlist.id;
  renderPlaylistOptions();
  dom.playlistHeaderSelect.value=playlist.id;
  saveLibraryToStorage();
  selectLibrary('playlist',playlist.id);
  renderPlaylistList();
  const failureTail=failures.length?`，${failures.length} 个文件未导入`:'';
  showToast(`已导入 ${imported} 首本地歌曲${lyricsMatched?`，自动匹配 ${lyricsMatched} 首歌词`:''}${failureTail}`);
}

async function materializeNativeEncryptedEntry(entry){
  if(!nativeMusicSquare?.prepareLocalAudio)throw new Error('当前安装包缺少本地文件读取能力');
  const prepared=await nativeMusicSquare.prepareLocalAudio({
    uri:entry.uri,
    name:entry.name||'local-encrypted-audio'
  });
  if(!prepared?.path||!window.Capacitor?.convertFileSrc)throw new Error('无法读取加密本地文件');
  const response=await fetch(window.Capacitor.convertFileSrc(prepared.path));
  if(!response.ok)throw new Error(`读取加密文件失败（HTTP ${response.status}）`);
  const blob=await response.blob();
  const sourceFile=typeof File==='function'
    ?new File([blob],entry.name||prepared.name||'local-encrypted-audio',{
      type:blob.type||'application/octet-stream',lastModified:Date.now()
    })
    :blob;
  return await decryptLocalEncryptedFile(sourceFile);
}

async function importNativeFileEntries(files,lyricsOnly=false){
  const entries=Array.from(files||[]);
  const lyricFiles=entries.filter(file=>file.kind==='lyrics');
  const audioFiles=lyricsOnly?[]:entries.filter(file=>file.kind==='audio');
  const playlist=audioFiles.length?createLocalImportPlaylist():null;
  const playlistAddedAt=Date.now();
  let imported=0;
  const failures=[];
  for(const file of audioFiles){
    let unlocked=null;
    try{
      if(file.encrypted||isEncryptedLocalMusicName(file.name))unlocked=await materializeNativeEncryptedEntry(file);
    }catch(error){
      failures.push(error.message||`${file.name}: 解密失败`);
      continue;
    }
    const base=(file.name||unlocked?.fileName||'local-audio').replace(/\.[^.]+$/,'');
    const parts=base.split(/\s+-\s+/,2);
    const title=unlocked?.title||file.title||(parts.length>1?parts[1]:base);
    const artist=unlocked?.artist||file.artist||(parts.length>1?parts[0]:'本地文件');
    const trackPath=file.relativePath||file.name;
    const lyricMatch=lyricFiles.find(item=>
      normalizeLocalTrackName(item.relativePath||item.name)===normalizeLocalTrackName(trackPath)
    );
    const key='local-'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2));
    const track=getLocalTracks().find(item=>unlocked
      ?item.localOriginalName===file.name&&item.localRelativePath===trackPath
      :item.nativeUri===file.uri)||{
      uid:'local-'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2)),
      source:'local',
      nativeUri:unlocked?undefined:file.uri,
      localFileKey:unlocked?key:undefined,
      localFileName:unlocked?.fileName||file.name,
      localOriginalName:unlocked?file.name:undefined,
      localRelativePath:trackPath,
      title,
      artist,
      album:unlocked?.album||file.album||'',
      cover:unlocked?.coverBlob?URL.createObjectURL(unlocked.coverBlob):null,
      lrc:lyricMatch?.text||file.lyrics||'',
      duration:Number(file.durationMs)>0?Number(file.durationMs)/1000:undefined,
      detailsLoaded:true,
      audioUrl:unlocked?URL.createObjectURL(unlocked.file):undefined,
      localEncryptedFormat:unlocked?.encryptedFormat||undefined,
      localUnlockSource:unlocked?.source||undefined,
      importedAt:playlistAddedAt
    };
    track.title=title;
    track.artist=artist;
    track.album=unlocked?.album||file.album||track.album||'';
    if(unlocked){
      track.nativeUri=null;
      track.localFileKey=track.localFileKey||key;
      track.localFileName=unlocked.fileName;
      track.localOriginalName=file.name;
      track.localEncryptedFormat=unlocked.encryptedFormat;
      track.localUnlockSource=unlocked.source;
      track.audioUrl=track.audioUrl||URL.createObjectURL(unlocked.file);
      track.detailsLoaded=true;
      try{await saveLocalFile(track.localFileKey,unlocked.file);}catch(error){console.warn('decrypted local audio save failed',error);}
    }
    if(Number(file.durationMs)>0)track.duration=Number(file.durationMs)/1000;
    track.localRelativePath=trackPath;
    if(!normalizedTrackTimestamp(track.importedAt))track.importedAt=playlistAddedAt;
    if(lyricMatch?.text)track.lrc=lyricMatch.text;
    else if(file.lyrics)track.lrc=file.lyrics;
    state.trackMap.set(track.uid,track);
    if(playlist&&!playlist.tracks.some(item=>item.uid===track.uid)){
      playlist.tracks.push(cloneTrackForPlaylist(track,playlistAddedAt));
      imported++;
    }
  }
  if(audioFiles.length&&playlist&&!imported){
    state.playlists=state.playlists.filter(item=>item.id!==playlist.id);
    renderPlaylistOptions();
    renderPlaylistList();
    const detail=failures.slice(0,2).join('；');
    showToast(detail||'没有成功解密的本地歌曲');
    return {audioCount:audioFiles.length,imported:0,lyricsImported:0};
  }
  let lyricsImported=0;
  for(const file of lyricFiles){
    const base=file.relativePath||file.name.replace(/\.(lrc|txt)$/i,'');
    const track=findLocalTrackForLyrics(base);
    if(track){
      setLocalTrackLyrics(track.uid,file.text||'');
      lyricsImported++;
    }
  }
  if(playlist)state.selectedPlaylistId=playlist.id;
  renderPlaylistOptions();
  if(audioFiles.length&&playlist){
    dom.playlistHeaderSelect.value=playlist.id;
    saveLibraryToStorage();
    selectLibrary('playlist',playlist.id);
  }else if(lyricsImported){
    saveLibraryToStorage();
    renderPlaylistList();
  }
  if(audioFiles.length)showToast(`已导入 ${imported} 首本地歌曲${lyricsImported?`，匹配 ${lyricsImported} 首歌词`:''}${failures.length?`，${failures.length} 个文件未导入`:''}`);
  else showToast(lyricsImported?`已匹配 ${lyricsImported} 首本地歌词`:'所选目录未包含可识别的本地歌曲或歌词');
  return {audioCount:audioFiles.length,imported,lyricsImported};
}

async function importNativeLocalFiles(lyricsOnly=false,folder=false){
  const choose=folder?nativeMusicSquare?.chooseLocalMusicFolder:nativeMusicSquare?.chooseLocalFiles;
  if(!choose)return false;
  try{
    const result=await choose.call(nativeMusicSquare);
    if(result?.cancelled)return true;
    await importNativeFileEntries(result?.files||[],lyricsOnly);
  }catch(error){
    console.error('native local import failed',error);
    showToast(`本地文件导入失败：${error?.message||'请重试'}`);
  }
  return true;
}

function extractPlaylistId(input){
  const value=(input||'').trim();
  try{
    const url=new URL(value);
    const queryId=url.searchParams.get('id')||url.searchParams.get('disstid');
    if(queryId)return queryId;
    const match=url.pathname.match(/(?:playlist|songlist|detail)\/(\d+)/i);
    if(match)return match[1];
  }catch(e){}
  const match=value.match(/\d{5,}/);
  return match?match[0]:'';
}

function loadQQPlaylistJsonp(id){
  return new Promise((resolve,reject)=>{
    const callback='__musicSquareQQ'+Date.now();
    const script=document.createElement('script');
    const timeout=setTimeout(()=>finish(new Error('QQ playlist request timed out')),12000);
    function finish(error,data){
      clearTimeout(timeout);
      delete window[callback];
      script.remove();
      error?reject(error):resolve(data);
    }
    window[callback]=data=>finish(null,data);
    script.onerror=()=>finish(new Error('QQ playlist request failed'));
    const query=new URLSearchParams({
      type:'1',json:'1',utf8:'1',onlysong:'0',disstid:id,g_tk:'5381',
      loginUin:'0',hostUin:'0',format:'jsonp',inCharset:'utf8',
      outCharset:'utf-8',notice:'0',platform:'yqq.json',
      needNewCode:'0',jsonpCallback:callback
    });
    script.src='https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?'+query;
    document.head.appendChild(script);
  });
}

let pendingPlaylistImportProvider='';

function playlistProviderLabel(provider){
  return provider==='netease'?'网易云':'QQ 音乐';
}

function setPlaylistImportStatus(message,state='idle'){
  const status=$('playlist-import-status');
  if(!status)return;
  status.textContent=message;
  status.dataset.state=state;
}

function setPlaylistImportBusy(busy){
  const input=$('playlist-import-input');
  const confirm=$('playlist-import-confirm');
  if(input)input.disabled=busy;
  if(confirm){
    confirm.disabled=busy;
    const label=$('playlist-import-confirm-label');
    if(label)label.textContent=busy?'正在读取…':'导入歌单';
  }
}

function openProviderPlaylistImport(provider){
  pendingPlaylistImportProvider=provider==='netease'?'netease':'qq';
  const label=playlistProviderLabel(pendingPlaylistImportProvider);
  const modal=$('playlist-import-modal');
  if(!modal)return;
  $('playlist-import-title').textContent=`导入${label}歌单`;
  $('playlist-import-desc').textContent=`粘贴${label}歌单分享链接或歌单 ID，网页会读取公开歌单。`;
  $('playlist-import-input').value='';
  $('playlist-import-input').placeholder='https://... 或 123456789';
  setPlaylistImportBusy(false);
  setPlaylistImportStatus('支持分享链接或纯数字歌单 ID');
  modal.classList.add('show');
  requestAnimationFrame(()=>$('playlist-import-input').focus());
}

function closeProviderPlaylistImport(){
  const modal=$('playlist-import-modal');
  if(!modal)return;
  modal.classList.remove('show');
  setPlaylistImportBusy(false);
}

async function submitProviderPlaylistImport(){
  const provider=pendingPlaylistImportProvider||'netease';
  const input=$('playlist-import-input').value.trim();
  if(!input){
    setPlaylistImportStatus('请先粘贴歌单分享链接或歌单 ID','error');
    $('playlist-import-input').focus();
    return;
  }
  if(!extractPlaylistId(input)){
    setPlaylistImportStatus('没有识别到有效的歌单 ID，请检查链接或数字 ID','error');
    $('playlist-import-input').focus();
    return;
  }
  await importProviderPlaylist(provider,input);
}

async function importProviderPlaylist(provider,rawInput){
  if(rawInput===undefined){
    openProviderPlaylistImport(provider);
    return false;
  }
  const label=playlistProviderLabel(provider);
  const id=extractPlaylistId(rawInput);
  if(!id){
    setPlaylistImportStatus('没有识别到有效的歌单 ID，请检查链接或数字 ID','error');
    return false;
  }
  const modalOpen=$('playlist-import-modal')?.classList.contains('show');
  setPlaylistImportBusy(true);
  setPlaylistImportStatus(`正在读取${label}歌单 ${id}…`,'loading');
  showToast(`正在读取${label}歌单…`);
  try{
    let name=`${label}歌单 ${id}`;
    let tracks=[];
    if(provider==='netease'){
      const url=`https://api.qijieya.cn/meting/?type=playlist&id=${encodeURIComponent(id)}&server=netease`;
      const response=await appFetch(url);
      if(!response.ok)throw new Error('network error');
      const data=await response.json();
      if(!Array.isArray(data))throw new Error('invalid playlist');
      tracks=data.map((item,index)=>{
        const songId=(item.url||'').match(/[?&]id=([^&]+)/)?.[1]||`playlist-${id}-${index}`;
        return {
          uid:`netease-${songId}`,source:'netease',songid:songId,title:item.name||'未知歌曲',
          artist:item.artist||'',album:'',cover:item.pic||null,audioUrl:item.url||null,
          lrcUrl:item.lrc||null,detailsLoaded:Boolean(item.url),displayIndex:index+1
        };
      });
    }else{
      let data;
      try{
        const response=await appFetch(`https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&disstid=${encodeURIComponent(id)}&g_tk=5381&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`);
        const text=await response.text();
        try{data=JSON.parse(text);}catch(e){data=await loadQQPlaylistJsonp(id);}
      }catch(e){data=await loadQQPlaylistJsonp(id);}
      let playlist=data?.cdlist?.[0]||data?.data?.cdlist?.[0]||data?.data?.[0];
      if(!playlist){
        data=await loadQQPlaylistJsonp(id);
        playlist=data?.cdlist?.[0]||data?.data?.cdlist?.[0]||data?.data?.[0];
      }
      if(!playlist)throw new Error('invalid playlist');
      name=playlist.dissname||name;
      tracks=(playlist.songlist||[]).map((item,index)=>{
        const mid=item.songmid||item.mid||'';
        const albumMid=item.albummid||item.album?.mid||'';
        return {
          uid:`qq-${mid||item.songid||index}`,source:'qq',songMid:mid,qqId:mid,songid:mid,
          qqSearchKey:item.songname||item.name||'',keyword:item.songname||item.name||'',
          title:item.songname||item.name||'未知歌曲',
          artist:(item.singer||[]).map(s=>s.name).filter(Boolean).join(' / '),
          album:item.albumname||'',cover:albumMid?`https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg?max_age=2592000`:null,
          detailsLoaded:false,displayIndex:index+1
        };
      });
    }
    if(!tracks.length)throw new Error('empty playlist');
    const playlistAddedAt=Date.now();
    tracks=tracks.map(track=>({...track,playlistAddedAt}));
    const playlist={id:`pl-${provider}-${id}-${Date.now()}`,name,tracks};
    tracks.forEach(track=>state.trackMap.set(track.uid,track));
    state.playlists.unshift(playlist);
    state.selectedPlaylistId=playlist.id;
    rebuildLibraryTrackMap();
    renderPlaylistOptions();
    dom.playlistHeaderSelect.value=playlist.id;
    state.playContext={type:'playlist',index:-1,playlistId:playlist.id};
    saveLibraryToStorage();
    selectLibrary('playlist',playlist.id);
    setPlaylistImportStatus(`已导入 ${tracks.length} 首歌曲`,'success');
    closeProviderPlaylistImport();
    showToast(`已导入 ${tracks.length} 首歌曲`);
    return true;
  }catch(e){
    console.error(`${provider} playlist import failed`,e);
    const message=`${label}歌单读取失败，请确认链接公开，或导入歌单 JSON`;
    if(modalOpen)setPlaylistImportStatus(message,'error');
    else showToast(message);
    return false;
  }finally{
    setPlaylistImportBusy(false);
  }
}

function selectLibrary(type,playlistId,options={}){
  const tabName=type==='playlist'?'playlists':type;
  state.libraryPage=Math.max(1,Number(options.page)||1);
  state.selectionMode=false;
  state.selectedTracks.clear();
  const previousPlaylistId=state.selectedPlaylistId;
  const playlistChanged=type==='playlist'&&playlistId&&playlistId!==previousPlaylistId;
  if(type!=='playlist'||playlistChanged){
    state.playlistSongQuery='';
    if(dom.playlistSongSearchInput){
      dom.playlistSongSearchInput.value='';
      dom.playlistSongSearchInput.hidden=true;
    }
    dom.playlistSongSearchBtn?.setAttribute('aria-expanded','false');
  }
  document.querySelectorAll('.playlist-tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.tab===tabName));
  const layout=document.querySelector('.layout');
  layout.classList.remove('profile-home');
  if(type==='playlist'&&playlistId){
    state.selectedPlaylistId=playlistId;
    dom.playlistHeaderSelect.value=playlistId;
    state.playContext={
      type:'playlist',
      index:Number.isInteger(options.playContextIndex)?options.playContextIndex:-1,
      playlistId
    };
  }else{
    state.playContext={
      type,
      index:Number.isInteger(options.playContextIndex)?options.playContextIndex:-1,
      playlistId:null
    };
  }
  document.body.dataset.view='home';
  renderPlaylistList({revealTrackUid:options.revealTrackUid||''});
  dom.playlistHeaderSelect.value=type==='favorites'
    ?FAVORITES_PLAYLIST_ID
    :type==='playlist'?playlistId||'':'';
  if(typeof syncPlaylistHeaderSelectWidth==='function')syncPlaylistHeaderSelectWidth();
  document.querySelectorAll('[data-library]').forEach(button=>button.classList.toggle('active',button.dataset.library===type));
  document.querySelectorAll('.playlist-tree-row').forEach(button=>{
    const active=type==='favorites'
      ?button.dataset.playlistId===FAVORITES_PLAYLIST_ID
      :type==='playlist'&&button.dataset.playlistId===playlistId;
    button.classList.toggle('active',active);
  });
  updateLibraryToggleButton();
  updateDockNavigation();
}

function renderPlaylistTree(){
  const tree=$('playlist-tree');
  if(!tree)return;
  tree.innerHTML='';
  const collapsed=localStorage.getItem('pikachu-music-tree-collapsed')==='true';
  $('tree-toggle').setAttribute('aria-label',collapsed?'展开歌单':'折叠歌单');
  $('tree-toggle').title=collapsed?'展开歌单':'折叠歌单';
  $('tree-toggle').dataset.collapsed=String(collapsed);
  if(collapsed)return;
  const favorites=document.createElement('button');
  favorites.className='playlist-tree-row';
  favorites.type='button';
  favorites.dataset.playlistId=FAVORITES_PLAYLIST_ID;
  favorites.innerHTML=`<span class="tree-icon">${iconMarkup('heart')}</span>`;
  const favoritesName=document.createElement('span');
  favoritesName.textContent=t('favoritesPlaylist');
  const favoritesCount=document.createElement('span');
  favoritesCount.className='tree-count';
  favoritesCount.textContent=state.favorites.length;
  favorites.append(favoritesName,favoritesCount);
  favorites.addEventListener('click',()=>selectLibrary('favorites'));
  tree.appendChild(favorites);
  state.playlists.forEach(playlist=>{
    const item=document.createElement('div');
    item.className='playlist-tree-item';
    const row=document.createElement('button');
    row.className='playlist-tree-row';
    row.type='button';
    row.dataset.playlistId=playlist.id;
    row.innerHTML=`<span class="tree-icon">${iconMarkup('playlist')}</span>`;
    const name=document.createElement('span');
    name.textContent=playlist.name;
    const count=document.createElement('span');
    count.className='tree-count';
    count.textContent=(playlist.tracks||[]).length;
    row.append(name,count);
    row.addEventListener('click',()=>selectLibrary('playlist',playlist.id));
    const rename=document.createElement('button');
    rename.className='playlist-rename-button';
    rename.type='button';
    rename.title=t('renamePlaylist');
    rename.setAttribute('aria-label',`${t('renamePlaylist')}: ${playlist.name}`);
    rename.innerHTML=iconMarkup('edit');
    rename.addEventListener('click',event=>{
      event.stopPropagation();
      openPlaylistModal('rename',playlist.id);
    });
    item.append(row,rename);
    tree.appendChild(item);
  });
  const activeTab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  const activeId=activeTab==='favorites'
    ?FAVORITES_PLAYLIST_ID
    :activeTab==='playlists'
      ?(state.selectedPlaylistId||state.playlists[0]?.id||'')
      :'';
  tree.querySelectorAll('.playlist-tree-row').forEach(row=>row.classList.toggle('active',row.dataset.playlistId===activeId));
}

function updateDockNavigation(){
  document.querySelectorAll('.dock-nav-button').forEach(button=>button.classList.toggle('active',button.dataset.view===(document.body.dataset.view||'home')));
  applyActiveBackground();
  updatePlayerStageUI();
}

function updatePlayerStageUI(){
  const expanded=document.body.dataset.playerControls!=='collapsed';
  const toggle=$('player-stage-bottom-toggle');
  if(toggle){
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.setAttribute('aria-label',expanded?'收起播放控制':'展开播放控制');
    toggle.title=expanded?'收起播放控制':'展开播放控制';
  }
}

function setPlayerControlsCollapsed(collapsed,save=true){
  appSettings.playerControlsCollapsed=Boolean(collapsed);
  document.body.dataset.playerControls=collapsed?'collapsed':'expanded';
  updatePlayerStageUI();
  if(save)saveAppSettings();
}

function setPlayerStage(expanded){
  const layout=document.querySelector('.layout');
  if(expanded){
    if(document.body.dataset.view!=='player'){
      playerReturnState={
        profileHome:layout.classList.contains('profile-home'),
        showLibrary:layout.classList.contains('show-library'),
        layoutMode:document.body.dataset.layoutMode||'full'
      };
    }
    document.body.dataset.view='player';
    document.body.dataset.playerStage='expanded';
    appSettings.playerStageCollapsed=false;
  }else{
    document.body.dataset.view='home';
    document.body.dataset.playerStage='collapsed';
    appSettings.playerStageCollapsed=true;
    if(playerReturnState){
      layout.classList.toggle('profile-home',playerReturnState.profileHome);
      layout.classList.toggle('show-library',playerReturnState.showLibrary);
      layout.dataset.layoutMode=playerReturnState.layoutMode;
      document.body.dataset.layoutMode=playerReturnState.layoutMode;
      updateLibraryToggleButton();
    }
  }
  saveAppSettings();
  updateDockNavigation();
  updatePlayerStageUI();
  requestAnimationFrame(()=>{
    positionCoverWaveform();
    positionLyricsRing();
    updateLyricsHighlight(currentPlaybackTime(),false);
    ensureLyricSyncTicker();
  });
}

function updateLibraryToggleButton(){
  const layout=document.querySelector('.layout');
  const open=layout.classList.contains('show-library');
  const toggle=$('library-toggle-btn');
  toggle.setAttribute('aria-pressed',String(open));
  toggle.setAttribute('aria-expanded',String(open));
  toggle.title=open?'隐藏个人主页侧栏':'展开个人主页侧栏';
  toggle.setAttribute('aria-label',toggle.title);
  const profileToggle=$('layout-toggle');
  if(profileToggle){
    profileToggle.querySelector('span').textContent=open?'收起':'展开';
    profileToggle.title=open?'收起个人主页侧栏':'展开个人主页侧栏';
    profileToggle.setAttribute('aria-label',profileToggle.title);
    profileToggle.setAttribute('aria-expanded',String(open));
  }
}

function setLibraryOpen(open){
  const layout=document.querySelector('.layout');
  if(open)layout.classList.remove('profile-home');
  layout.classList.toggle('show-library',Boolean(open));
  const mode=open?'split':'full';
  document.body.dataset.layoutMode=mode;
  layout.dataset.layoutMode=mode;
  updateLibraryToggleButton();
}

function showPersonalHome(){
  const layout=document.querySelector('.layout');
  document.body.dataset.view='home';
  document.body.dataset.playerStage='collapsed';
  appSettings.playerStageCollapsed=true;
  saveAppSettings();
  document.body.dataset.layoutMode='full';
  layout.dataset.layoutMode='full';
  layout.classList.remove('show-library','has-search-results');
  layout.classList.add('profile-home');
  updateLibraryToggleButton();
  updateDockNavigation();
}

function showLibraryHome(){
  document.body.dataset.view='home';
  document.body.dataset.playerStage='collapsed';
  appSettings.playerStageCollapsed=true;
  saveAppSettings();
  document.querySelector('.layout').classList.remove('profile-home');
  setLibraryOpen(false);
  renderPlaylistList();
  updateDockNavigation();
}
