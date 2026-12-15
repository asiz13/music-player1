/* Covers, quality switching, playback, queue sync, and downloads. */
function isFavorite(track){
  if(!track)return false;
  return state.favorites.some(x=>x.uid===track.uid);
}
function updateMainFavButton(){
  const tr=state.currentTrack;
  const active=isFavorite(tr);
  dom.favBtn.classList.toggle('btn-fav-active',active);
}

function normalizedTrackText(value){
  return String(value||'')
    .toLowerCase()
    .replace(/\b(feat(?:uring)?|ft)\b.*$/i,'')
    .replace(/[^\p{L}\p{N}]/gu,'');
}

function musicFreeSourceKey(track){
  return track.source==='musicfree'
    ?`musicfree:${track.musicFreePluginId||''}`
    :String(track.source||'');
}

function sameTrackRecording(left,right){
  if(normalizedTrackText(left.title)!==normalizedTrackText(right.title))return false;
  const artistTokens=track=>{
    const raw=String(track.artist||'').split(/[\/、,，&]| feat\.? | ft\.? |和|与/i);
    return new Set(raw.map(normalizedTrackText).filter(Boolean));
  };
  const leftArtists=artistTokens(left);
  const rightArtists=artistTokens(right);
  if(!leftArtists.size||!rightArtists.size)return false;
  return [...leftArtists].some(artist=>rightArtists.has(artist));
}

function normalizedCoverUrl(value){
  if(typeof value==='string')return value.trim();
  if(!value||typeof value!=='object')return '';
  return String(value.url||value.src||value.pic||value.cover||value.artwork||'').trim();
}

let coverRenderToken=0;

function showCoverFallback(){
  dom.coverImg.style.display='none';
  dom.coverPlaceholder.style.display='flex';
  document.body.dataset.coverState='fallback';
  requestAnimationFrame(positionLyricsRing);
}

function setPlayerCover(value){
  const cover=normalizedCoverUrl(value);
  const token=++coverRenderToken;
  if(!cover){
    dom.coverImg.removeAttribute('src');
    showCoverFallback();
    return;
  }
  document.body.dataset.coverState='loading';
  dom.coverImg.style.display='none';
  dom.coverPlaceholder.style.display='flex';
  dom.coverImg.onload=()=>{
    if(token!==coverRenderToken)return;
    dom.coverImg.style.display='block';
    dom.coverPlaceholder.style.display='none';
    document.body.dataset.coverState='loaded';
    requestAnimationFrame(positionLyricsRing);
  };
  dom.coverImg.onerror=()=>{
    if(token!==coverRenderToken)return;
    dom.coverImg.removeAttribute('src');
    showCoverFallback();
  };
  dom.coverImg.src=cover;
}

function applyCurrentCover(track,cover){
  if(!cover||state.currentTrack?.uid!==track.uid)return;
  setPlayerCover(cover);
}

async function fetchTrackCover(track){
  if(!track||track.cover||track.coverLoading||track.coverFetchAttempted)return track?.cover||null;
  track.coverFetchAttempted=true;
  track.coverLoading=true;
  try{
    const cached=[...state.searchResults,...state.favorites,...state.playlists.flatMap(playlist=>playlist.tracks||[])]
      .find(candidate=>candidate.uid!==track.uid&&candidate.cover&&sameTrackRecording(track,candidate));
    let cover=normalizedCoverUrl(cached?.cover);
    const songId=String(track.songid||track.qqId||track.musicFreeItem?.id||'').trim();

    if(!cover&&track.title&&track.artist){
      const sourceOrder=[track.source,'netease','qq','kuwo']
        .filter((source,index,list)=>['netease','qq','kuwo'].includes(source)&&list.indexOf(source)===index);
      for(const source of sourceOrder){
        const candidate=await findTrackOnSource(track,source);
        cover=normalizedCoverUrl(candidate?.cover);
        if(cover)break;
      }
    }

    if(!cover&&songId){
      if(track.source==='netease'){
        cover=`https://api.qijieya.cn/meting/?type=pic&id=${encodeURIComponent(songId)}&server=netease`;
      }else if(track.source==='qq'){
        cover=`https://api.qijieya.cn/meting/?type=pic&id=${encodeURIComponent(songId)}&server=tencent`;
      }
    }

    if(!cover){
      const query=[track.title,track.artist].filter(Boolean).join(' ').trim();
      if(query){
        const response=await appFetch(`https://api.qijieya.cn/meting/?type=search&id=${encodeURIComponent(query)}&limit=20&server=netease`);
        if(response.ok){
          const results=await response.json();
          const title=normalizedTrackText(track.title);
          const artist=normalizedTrackText(track.artist);
          const items=Array.isArray(results)?results:[];
          const matched=items.find(item=>{
            const itemTitle=normalizedTrackText(item.name||item.title);
            const itemArtist=normalizedTrackText(item.artist||item.singer);
            return itemTitle===title&&(!artist||!itemArtist||itemArtist.includes(artist)||artist.includes(itemArtist));
          })||items.find(item=>normalizedTrackText(item.name||item.title)===title);
          if(matched){
            cover=normalizedCoverUrl(
              matched.pic||matched.cover||matched.artwork||matched.img||
              matched.album?.picUrl||matched.al?.picUrl
            );
            if(!cover){
              let matchedId=String(matched.songid||matched.id||'').trim();
              if(!matchedId&&matched.url){
                try{matchedId=new URL(matched.url,location.href).searchParams.get('id')||'';}catch(error){}
              }
              if(matchedId){
                cover=`https://api.qijieya.cn/meting/?type=pic&id=${encodeURIComponent(matchedId)}&server=netease`;
              }
            }
          }
        }
      }
    }

    if(!cover)return null;
    track.cover=cover;
    applyCurrentCover(track,cover);
    if(track.source==='local'||track.source==='local-download')saveLibraryToStorage();
    return cover;
  }catch(error){
    return null;
  }finally{
    track.coverLoading=false;
  }
}

function findCrossSourceTrack(track,retryState){
  return state.searchResults.find(candidate=>
    candidate.uid!==track.uid&&
    !retryState.attemptedTrackIds.has(candidate.uid)&&
    !retryState.failedSourceKeys.has(musicFreeSourceKey(candidate))&&
    candidate.source!=='local'&&
    sameTrackRecording(track,candidate)
  )||null;
}

async function recoverPlaybackFailure(track,requestId,retryState,error){
  if(requestId!==state.playRequestId||!retryState||retryState.recovering)return;
  retryState.recovering=true;
  retryState.failedSourceKeys.add(
    typeof recoverySourceKey==='function'?recoverySourceKey(track):musicFreeSourceKey(track)
  );
  state.isPlaying=false;
  document.body.dataset.playing='false';
  dom.playBtn.innerHTML=iconMarkup('play');
  dom.playerStatus.textContent=t('playerStatusUnavailable');
  audioLevel=0;
  const candidate=findCrossSourceTrack(track,retryState);
  if(candidate){
    const list=getInterleavedSearchList();
    const index=list.findIndex(item=>item.uid===candidate.uid);
    retryState.attemptedTrackIds.add(candidate.uid);
    retryState.recovering=false;
    showToast(`当前音源播放失败，正在尝试${sourceLabel(candidate)}`);
    await playTrack(candidate,{type:'results',index,playlistId:null},retryState);
    return;
  }
  const recoveryAttempts=Number(retryState.sourceRecoveryAttempts)||0;
  if(recoveryAttempts<5&&typeof forceRefreshTrackSource==='function'){
    retryState.sourceRecoveryAttempts=recoveryAttempts+1;
    showToast('当前音源已失效，正在联网寻找可播放音源…');
    const recovered=await forceRefreshTrackSource(track,{
      force:true,
      reason:'playback-failure',
      retryState
    });
    if(requestId!==state.playRequestId)return;
    if(recovered){
      retryState.recovering=false;
      showToast(`已找到备用音源：${recoverySourceName(recovered.source,recovered)}`);
      await playTrack(track,state.playContext,retryState);
      return;
    }
  }
  console.warn('playback failed; no untried matching source',error);
  showToast(retryState.attemptedTrackIds.size>1
    ?'播放失败，已尝试其他同名来源'
    :'播放失败，所有公开备用音源均不可用');
}

function renderQualitySelect(track){
  const select=dom.trackQualitySelect;
  const options=track.qualityOptions||[];
  select.replaceChildren();
  options.forEach((option,index)=>{
    const item=document.createElement('option');
    item.value=String(index);
    item.textContent=option.label||'默认';
    select.appendChild(item);
  });
  select.hidden=!options.length;
  select.disabled=options.length<2;
  select.title=options.length===1
    ?`当前音源只返回 1 个可播放音质：${options[0].label||'默认'}`
    :options.length>1?'选择音质':'当前音源暂无可选音质';
  const selected=options.findIndex(option=>option.url===track.audioUrl);
  if(selected>=0)select.value=String(selected);
}

async function loadAudioSource(url,time,resume){
  await prepareAudioSource(url);
  return new Promise((resolve,reject)=>{
    const audio=dom.audio;
    let settled=false;
    const timeout=setTimeout(()=>finish(new Error('Audio source timed out')),15000);
    const cleanup=()=>{
      clearTimeout(timeout);
      audio.removeEventListener('loadedmetadata',onLoaded);
      audio.removeEventListener('error',onError);
    };
    const finish=error=>{
      if(settled)return;
      settled=true;
      cleanup();
      if(error)reject(error);
      else resolve();
    };
    const onLoaded=async()=>{
      try{
        if(Number.isFinite(time) && time>0 && Number.isFinite(audio.duration)){
          audio.currentTime=Math.min(time,Math.max(0,audio.duration-0.1));
        }
        if(resume)await audio.play();
        finish();
      }catch(error){finish(error);}
    };
    const onError=()=>finish(new Error('Audio source could not be loaded'));
    audio.addEventListener('loadedmetadata',onLoaded);
    audio.addEventListener('error',onError);
    audio.src=url;
    audio.load();
  });
}

async function loadAudioPlaybackTarget(target,time,resume){
  const candidates=Array.isArray(target?.candidates)&&target.candidates.length
    ?target.candidates
    :[target];
  let lastError=null;
  for(const candidate of candidates){
    if(!candidate?.url)continue;
    try{
      await loadAudioSource(candidate.url,time,resume);
      return candidate;
    }catch(error){
      lastError=error;
      console.warn('playback candidate failed',candidate.source||'unknown',candidate.url,error);
    }
  }
  throw lastError||new Error('No playable audio candidate');
}

async function resolveTrackQualityOption(track,option){
  const resolved=!option.url&&(track.source==='kuwo'||track.kuwoRid)
    ?await fetchKuwoAudio(track,option)
    :null;
  const url=option.url||resolved?.url||'';
  if(!url)throw new Error('Selected quality has no playback URL');
  return {
    url,
    headers:normalizeMusicFreeHeaders(option.headers||{}),
    resolved
  };
}

async function switchTrackQuality(index){
  const track=state.currentTrack;
  const option=track?.qualityOptions?.[index];
  if(!track || !option || option.url===track.audioUrl)return;

  const previousUrl=track.audioUrl;
  const previousHeaders=track.audioHeaders||{};
  const wasPlaying=state.nativePlayback?state.isPlaying:!dom.audio.paused;
  const time=state.nativePlayback?state.nativePosition/1000:(dom.audio.currentTime||0);
  dom.trackQualitySelect.disabled=true;
  dom.audio.pause();
  try{
    const selected=await resolveTrackQualityOption(track,option);
    const nextUrl=selected.url;
    const nextHeaders=selected.headers;
    if(state.nativePlayback){
      await nativeMusicSquare.play({
        url:nextUrl,
        trackUid:track.uid,
        title:track.title||'',
        artist:track.artist||'',
        positionMs:Math.round(time*1000),
        headers:JSON.stringify(nextHeaders)
      });
      track.audioPlaybackUrl=nextUrl;
    }else{
      const target=track.source==='musicfree'||Object.keys(nextHeaders).length
        ?musicFreePlaybackTarget(nextUrl,nextHeaders)
        :{candidates:[{url:nextUrl,headers:{},source:'original'}]};
      const loaded=await loadAudioPlaybackTarget(target,time,wasPlaying);
      track.audioPlaybackUrl=loaded.url;
    }
    applyKuwoActualQuality(option,selected.resolved);
    option.url=nextUrl;
    option.headers={...nextHeaders};
    track.audioUrl=nextUrl;
    track.audioHeaders=nextHeaders;
    track.quality=option.tag||null;
    track.qualityLabel=option.label||'默认';
    renderQualitySelect(track);
    cachePlaybackResolution(track);
  }catch(error){
    console.error('quality switch failed',error);
    track.audioUrl=previousUrl;
    if(previousUrl){
      try{
        if(state.nativePlayback){
          await nativeMusicSquare.play({
            url:previousUrl,
            trackUid:track.uid,
            title:track.title||'',
            artist:track.artist||'',
            positionMs:Math.round(time*1000),
            headers:JSON.stringify(previousHeaders)
          });
          track.audioPlaybackUrl=previousUrl;
        }else{
          const target=track.source==='musicfree'||Object.keys(previousHeaders).length
            ?musicFreePlaybackTarget(previousUrl,previousHeaders)
            :{candidates:[{url:previousUrl,headers:{},source:'original'}]};
          const restored=await loadAudioPlaybackTarget(target,time,wasPlaying);
          track.audioPlaybackUrl=restored.url;
        }
      }catch(restoreError){console.error(restoreError);}
    }
    renderQualitySelect(track);
    showToast('音质切换失败，已恢复原音源');
  }
}

async function upgradeTrackDetailsInBackground(track,requestId,applyUI){
  if(!track||requestId!==state.playRequestId)return;
  try{
    if(track.fastPlaybackDetails){
      await ensureTrackDetails(track,true,{upgradeFast:true,skipLyrics:true});
      if(requestId!==state.playRequestId)return;
      applyUI?.();
    }
    if(!track.lrc&&requestId===state.playRequestId){
      await fetchTrackLyrics(track,true);
      if(requestId!==state.playRequestId)return;
      if(track.lrc){
        state.lyricLines=parseLRC(track.lrc);
        renderLyrics();
      }
    }
    cachePlaybackResolution(track);
  }catch(error){
    console.warn('background track details failed',track?.title,error);
  }
}

async function prefetchPlaybackResolutionWindow(requestId,limit=3){
  if(requestId!==state.playRequestId||state.nativePlayback)return;
  const list=getActiveList();
  if(!list.length)return;
  const currentIndex=Math.max(0,list.findIndex(track=>track.uid===state.currentTrack?.uid));
  const ordered=[...list.slice(currentIndex+1),...list.slice(0,currentIndex+1)];
  let resolved=0;
  for(const track of ordered){
    if(resolved>=limit||requestId!==state.playRequestId||state.nativePlayback)break;
    if(!track||track.source==='local'||(track.detailsLoaded&&track.audioUrl))continue;
    try{
      await ensureTrackDetails(track,true,{fastPlayback:true,skipLyrics:true});
      resolved++;
    }catch(error){
      console.warn('playback prefetch failed',track?.title,error);
    }
  }
}

async function playTrack(track,context,retryState=null){
  if(!track)return;
  retryState=retryState||{
    attemptedTrackIds:new Set(),
    failedSourceKeys:new Set(),
    recovering:false
  };
  retryState.attemptedTrackIds.add(track.uid);
  state.playRetryState=retryState;
  const requestId=++state.playRequestId;
  state.nativeEndHandled=false;
  state.currentTrack=track;
  state.nativeSeekTarget=null;
  state.nativeSeekId='';
  state.nativeSeekDeadline=0;
  state.nativeSeekIssuedAt=0;
  state.nativeSeekAcknowledged=false;
  state.playContext=context||state.playContext;
  state.currentLyricIndex=-1;
  state.selectedLyricIndex=-1;

  const applyUI=()=>{
    dom.trackTitle.textContent=track.title||'';
    dom.trackArtist.textContent=track.artist||'';

    const sk=track.source;
    dom.trackSourcePill.style.display='inline-flex';
    dom.trackSourcePill.className='source-pill source-'+sk;
    dom.trackSourcePill.innerHTML='';
    const dot=document.createElement('span');
    dot.className='source-dot '+sk;
    const txt=document.createElement('span');
    txt.textContent=sourceLabel(track);
    dom.trackSourcePill.appendChild(dot);
    dom.trackSourcePill.appendChild(txt);

    renderQualitySelect(track);

    if(track.cover){
      setPlayerCover(track.cover);
    }else{
      setPlayerCover(null);
      void fetchTrackCover(track);
    }
  };

  dom.playerStatus.textContent=t('playerStatusLoading');
  applyUI();

  state.lyricLines = track.lrc ? parseLRC(track.lrc) : [];
  renderLyrics();
  if(track.source==='local'&&!state.lyricLines.length){
    void fetchTrackLyrics(track,true);
  }
  updateMainFavButton();

  try{
    await ensureTrackDetails(track,false,{fastPlayback:true,skipLyrics:true});
    if(requestId!==state.playRequestId)return;
    applyUI();
    state.lyricLines = track.lrc ? parseLRC(track.lrc) : [];
    renderLyrics();
    const source=track.source==='local'&&appSettings.audioEffectsEnabled&&track.audioUrl
      ?track.audioUrl
      :(track.nativeUri||track.audioUrl);
    if(!source)throw new Error('音源未返回可播放地址');
    const useNative=Boolean(nativeMusicSquare?.play&&(
      (track.nativeUri&&(!appSettings.audioEffectsEnabled||!track.audioUrl))||/^https?:/i.test(source)
    ));
    if(useNative){
      dom.audio.pause();
      state.nativePlayback=true;
      await nativeMusicSquare.play({
        url:source,
        trackUid:track.uid,
        title:track.title||'',
        artist:track.artist||'',
        positionMs:0,
        headers:JSON.stringify(track.audioHeaders||{})
      });
      if(requestId!==state.playRequestId)return;
      state.nativePlayback=true;
      track.audioPlaybackUrl=source;
      if(appSettings.keepAlive&&!localStorage.getItem('musicsquare-notification-prompted')){
        nativeMusicSquare.requestNotificationPermission?.();
        localStorage.setItem('musicsquare-notification-prompted','true');
      }
    }else{
      if(state.nativePlayback)nativeMusicSquare?.stop?.();
      state.nativePlayback=false;
      state.activeAudioPlayRequestId=requestId;
      const headers=normalizeMusicFreeHeaders(track.audioHeaders||{});
      const target=track.source==='musicfree'||Object.keys(headers).length
        ?musicFreePlaybackTarget(source,headers)
        :{candidates:[{url:source,headers:{},source:'original'}]};
      const loaded=await loadAudioPlaybackTarget(target,0,true);
      if(requestId!==state.playRequestId)return;
      track.audioPlaybackUrl=loaded.url;
    }
    state.isPlaying=true;
    document.body.dataset.playing='true';
    dom.playBtn.innerHTML=iconMarkup('pause');
    dom.playerStatus.textContent=t('playerStatusPlaying');
    updatePlayerStageUI();
    syncNativePlayback();
    ensureLyricSyncTicker();
    if(state.nativePlayback){
      window.setTimeout(()=>void syncNativePlaybackQueue(requestId),1600);
    }else{
      window.setTimeout(()=>void prefetchPlaybackResolutionWindow(requestId),2400);
    }
    window.setTimeout(()=>void upgradeTrackDetailsInBackground(track,requestId,applyUI),1800);
  }catch(e){
    if(requestId!==state.playRequestId)return;
    state.nativePlayback=false;
    console.error(e);
    if(e?.name==='NotAllowedError'){
      showToast(t('toastPlayError'));
      dom.playerStatus.textContent=t('playerStatusUnavailable');
    }else{
      await recoverPlaybackFailure(track,requestId,retryState,e);
    }
  }

  renderMiniSearchList();
  renderPlaylistList();
}

function getActiveList(){
  const tp=state.playContext.type;
  if(tp==='results'){
    let list=getInterleavedSearchList();
    if(!list.length && state.searchResults.length){
      list=[...state.searchResults];
    }
    return list;
  }
  if(tp==='favorites')return state.favorites;
  if(tp==='playlist'){
    const pl=state.playlists.find(p=>p.id===state.playContext.playlistId);
    return pl?pl.tracks:[];
  }
  return getInterleavedSearchList();
}

function findTrackByUid(uid){
  if(!uid)return null;
  const mapped=state.trackMap.get(uid);
  if(mapped)return mapped;
  return [...state.favorites,...state.playlists.flatMap(playlist=>playlist.tracks||[]),...state.searchResults]
    .find(track=>track.uid===uid)||null;
}

function nativeQueueSource(track){
  const source=track.nativeUri||track.audioUrl;
  return /^(https?|file|content):/i.test(String(source||''))?source:null;
}

async function syncNativePlaybackQueue(requestId){
  const native=getNativeMusicSquare();
  if(!state.nativePlayback||!native?.setPlaybackQueue)return;
  const list=getActiveList();
  if(!list.length)return;
  const currentIndex=Math.max(0,list.findIndex(track=>track.uid===state.currentTrack?.uid));
  const ordered=[...list.slice(currentIndex),...list.slice(0,currentIndex)]
    .filter((track,index,all)=>track&&all.findIndex(item=>item?.uid===track.uid)===index);
  if(!ordered.length)return;

  let publishedFirstBatch=false;
  let publishedCount=0;
  const publish=async(entries,append)=>{
    if(requestId!==state.playRequestId||!state.nativePlayback||!entries.length)return false;
    const payload={
      queue:JSON.stringify(entries),
      index:0,
      playMode:state.playMode,
      append
    };
    try{
      await native.setPlaybackQueue(payload);
    }catch(error){
      console.warn('native playback queue unavailable',error);
      return false;
    }
    if(requestId===state.playRequestId){
      state.nativeQueuePayload=payload.queue;
      state.nativeQueueIndex=0;
    }
    publishedCount+=entries.length;
    return true;
  };
  for(let offset=0;offset<ordered.length;){
    if(requestId!==state.playRequestId)return;
    const batchSize=publishedFirstBatch?24:6;
    const batch=ordered.slice(offset,offset+batchSize);
    offset+=batchSize;
    const resolved=await Promise.all(batch.map(async track=>{
      try{
        await ensureTrackDetails(track,true,{fastPlayback:true,skipLyrics:true});
      }catch(error){
        console.warn('native queue track unavailable',track?.title,error);
      }
      if(requestId!==state.playRequestId)return null;
      const url=nativeQueueSource(track);
      if(!url)return null;
      return {
        uid:String(track.uid||''),
        title:String(track.title||''),
        artist:String(track.artist||''),
        url,
        headers:JSON.stringify(track.audioHeaders||{}),
        lyric:String(track.lrc||''),
        lyricTimeline:track.uid===state.currentTrack?.uid
          ?String(state.lyricTimelineJson||'')
          :serializeLyricTimeline(track.lrc?parseLRC(track.lrc):[])
      };
    }));
    const entries=resolved.filter(Boolean);
    if(!entries.length)continue;
    if(!publishedFirstBatch){
      const currentEntryIndex=entries.findIndex(entry=>entry.uid===state.currentTrack?.uid);
      if(currentEntryIndex<0)continue;
      if(currentEntryIndex>0)entries.unshift(...entries.splice(currentEntryIndex,1));
      publishedFirstBatch=await publish(entries,false);
    }else{
      await publish(entries,true);
    }
  }
  if(!publishedFirstBatch){
    console.warn('native playback queue could not include the active track');
  }else if(publishedCount<ordered.length){
    console.warn('native playback queue skipped unresolved tracks',ordered.length-publishedCount);
  }
}

function playFromList(type,index,plId){
  let list;
  if(type==='results') list=getInterleavedSearchList();
  else if(type==='favorites') list=state.favorites;
  else{
    const pl=state.playlists.find(p=>p.id===plId);
    list=pl?pl.tracks:[];
  }
  if(!list.length){
    if(type!=='results')showToast(t('toastPlaylistEmpty'));
    return;
  }
  if(index<0)index=list.length-1;
  if(index>=list.length)index=0;
  state.playContext={type,index,playlistId:plId||null};
  playTrack(list[index],state.playContext);
}

function playNext(direction){
  const list=getActiveList(); if(!list.length)return;
  let idx=state.playContext.index ?? -1;
  if(idx<0||idx>=list.length)idx=0;

  if(state.playMode==='single'){
    requestPlaybackSeek(0);
    if(state.nativePlayback)nativeMusicSquare?.resume?.();
    else dom.audio.play().catch(()=>{});
    return;
  }
  if(state.playMode==='shuffle'){
    if(list.length===1){
      idx=0;
    }else{
      let newIdx;
      do{ newIdx=Math.floor(Math.random()*list.length); }while(newIdx===idx);
      idx=newIdx;
    }
  }else{
    idx = (idx + (direction==='prev'?-1:1) + list.length) % list.length;
  }
  playFromList(state.playContext.type,idx,state.playContext.playlistId);
}

function togglePlayPause(){
  if(state.nativePlayback){
    const command=state.isPlaying?'pause':'resume';
    nativeMusicSquare?.[command]?.();
    return;
  }
  if(!dom.audio.src)return;
  if(state.isPlaying)dom.audio.pause();
  else dom.audio.play().catch(e=>console.error(e));
}

function toggleFavoriteCurrent(){
  const tr=state.currentTrack; if(!tr)return;
  const i=state.favorites.findIndex(x=>x.uid===tr.uid);
  if(i>=0){state.favorites.splice(i,1);showToast(t('toastRemovedFavorite'));}
  else{state.favorites.push(cloneTrackForFavorites(tr));showToast(t('toastAddedFavorite'));}
  saveLibraryToStorage();
  updateMainFavButton();
  renderPlaylistList();
}

function audioFileExtension(track,blob){
  const supported=new Set(['mp3','m4a','flac','wav','ogg','aac','opus','wma','aiff','ape']);
  try{
    const extension=new URL(track.audioUrl,location.href).pathname.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    if(extension&&supported.has(extension))return extension;
  }catch(error){}
  const mime=(blob?.type||'').toLowerCase().split(';')[0];
  const extensions={
    'audio/mpeg':'mp3','audio/mp3':'mp3','audio/mp4':'m4a','audio/x-m4a':'m4a',
    'audio/flac':'flac','audio/x-flac':'flac','audio/wav':'wav','audio/x-wav':'wav',
    'audio/ogg':'ogg','audio/aac':'aac','audio/opus':'opus','audio/x-ms-wma':'wma'
  };
  return extensions[mime]||'mp3';
}

function downloadFileName(track,extension=''){
  const title=(track.title||'music').replace(/[\\/:*?"<>|\p{Cc}]/gu,'_').trim().slice(0,100)||'music';
  return `${title}${extension&&!title.toLowerCase().endsWith(`.${extension.toLowerCase()}`)?'.'+extension:''}`;
}

async function addDownloadedTrack(track,result={},blob=null){
  const playlist=state.playlists.find(item=>item.name==='本地歌曲')||{
    id:'pl-local-'+Date.now(),name:'本地歌曲',tracks:[]
  };
  if(!state.playlists.includes(playlist))state.playlists.unshift(playlist);
  const downloadQuality=String(track.quality||track.qualityLabel||'default');
  const existing=playlist.tracks.find(item=>
    item.downloadSourceUid===track.uid &&
    String(item.downloadQuality||item.quality||'default')===downloadQuality
  );
  if(existing){
    if(!normalizedTrackTimestamp(existing.downloadedAt))existing.downloadedAt=Date.now();
    if(!normalizedTrackTimestamp(existing.playlistAddedAt))existing.playlistAddedAt=existing.downloadedAt;
    return existing;
  }
  const uid=`local-download-${crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2)}`;
  const downloadedAt=Date.now();
  const localTrack={
    uid,
    source:'local',
    downloadSourceUid:track.uid,
    downloadQuality,
    title:track.title||'未知歌曲',
    artist:track.artist||'',
    album:track.album||'',
    cover:track.cover||null,
    quality:track.quality||null,
    qualityLabel:track.qualityLabel||'默认',
    lrc:track.lrc||'',
    nativeUri:result.uri||'',
    localFileName:result.name||downloadFileName(track),
    detailsLoaded:true,
    downloadedAt,
    playlistAddedAt:downloadedAt
  };
  if(blob){
    localTrack.localFileKey=uid;
    localTrack.audioUrl=URL.createObjectURL(blob);
    try{
      await saveLocalFile(uid,blob);
    }catch(error){
      console.warn('download cache save failed',error);
      localTrack.localFileKey='';
    }
  }
  playlist.tracks.push(localTrack);
  state.trackMap.set(uid,localTrack);
  renderPlaylistOptions();
  renderPlaylistTree();
  saveLibraryToStorage();
  return localTrack;
}

let pendingDownloadQualityTrack=null;

function closeDownloadQualityPicker(){
  $('download-quality-modal')?.classList.remove('show');
  pendingDownloadQualityTrack=null;
}

async function downloadTrackAtQuality(track,index){
  const option=track?.qualityOptions?.[index];
  if(!option){
    showToast('所选音质不可用');
    return false;
  }
  showToast(`正在准备 ${option.label||'所选音质'}…`);
  try{
    const selected=await resolveTrackQualityOption(track,option);
    const downloadTrackData={
      ...track,
      audioUrl:selected.url,
      audioHeaders:selected.headers,
      quality:option.tag||null,
      qualityLabel:option.label||'默认'
    };
    return await downloadTrack(downloadTrackData);
  }catch(error){
    showToast(`音质准备失败：${error?.message||'请重试'}`);
    return false;
  }
}

async function openDownloadQualityPicker(track){
  if(!track){
    showToast(t('toastDownloadNotReady'));
    return false;
  }
  try{
    await ensureTrackDetails(track,true);
  }catch(error){
    showToast(`音源准备失败：${error?.message||'请重试'}`);
    return false;
  }
  const options=Array.isArray(track.qualityOptions)?track.qualityOptions:[];
  if(options.length<2)return downloadTrack(track);
  pendingDownloadQualityTrack=track;
  const list=$('download-quality-options');
  list.replaceChildren();
  const activeIndex=options.findIndex(option=>option.url===track.audioUrl);
  options.forEach((option,index)=>{
    const button=document.createElement('button');
    button.type='button';
    button.className='download-quality-option';
    button.dataset.downloadQuality=String(index);
    if(index===activeIndex)button.classList.add('is-current');
    const copy=document.createElement('span');
    const title=document.createElement('strong');
    title.textContent=option.label||`音质 ${index+1}`;
    const meta=document.createElement('small');
    meta.textContent=[option.tag,index===activeIndex?'当前播放':'可选'].filter(Boolean).join(' · ');
    copy.append(title,meta);
    const action=document.createElement('em');
    action.textContent='下载';
    button.append(copy,action);
    list.appendChild(button);
  });
  $('download-quality-desc').textContent=`${track.title||'当前歌曲'} · 选择下载音质`;
  $('download-quality-modal').classList.add('show');
  list.querySelector('button')?.focus();
  return true;
}

async function downloadTrack(track,options={}){
  const quiet=Boolean(options.quiet);
  const shouldRender=options.render!==false;
  const tr=track;
  if(!tr||!tr.audioUrl){
    if(!quiet)showToast(t('toastDownloadNotReady'));
    return false;
  }
  const name=downloadFileName(tr);
  if(nativeMusicSquare?.downloadAudio && /^https?:/i.test(tr.audioUrl)){
    if(!quiet)showToast('正在下载…');
    try{
      const result=await nativeMusicSquare.downloadAudio({
        url:tr.audioUrl,
        fileName:name,
        headers:tr.audioHeaders||{}
      });
      await addDownloadedTrack(tr,result);
      if(shouldRender)renderPlaylistList();
      if(!quiet)showToast(`已下载到：${result?.name||name}`);
      return true;
    }catch(error){
      if(!quiet)showToast(`下载失败：${error?.message||'请重试'}`);
      return false;
    }
  }
  if(/^https?:/i.test(tr.audioUrl)){
    if(!quiet)showToast('正在下载…');
    try{
      const response=await window.fetch(tr.audioUrl,{
        headers:tr.audioHeaders||{},
        redirect:'follow'
      });
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const blob=await response.blob();
      if(!blob.size)throw new Error('下载文件为空');
      const extension=audioFileExtension(tr,blob);
      const fileName=downloadFileName(tr,extension);
      const url=URL.createObjectURL(blob);
      const anchor=document.createElement('a');
      anchor.href=url;
      anchor.download=fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      await addDownloadedTrack(tr,{name:fileName},blob);
      if(shouldRender)renderPlaylistList();
      if(!quiet)showToast(`已下载到本地歌曲：${fileName}`);
      return true;
    }catch(error){
      if(!quiet)showToast(`无法直接下载此音源：${error?.message||'当前网络不支持跨域下载'}`);
      return false;
    }
  }
  if(!quiet)showToast('当前音源暂不支持下载');
  return false;
}
