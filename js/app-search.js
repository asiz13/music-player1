/* Online source search and track detail resolution. */
async function searchNetease(kw, page, num){
  const pageNumber=Math.max(1,page||1);
  const pageSize=Math.max(1,num||PAGE_SIZE);
  const requestLimit=pageNumber*pageSize;
  let added=0;

  function appendOfficialSongs(songs){
    songs.forEach((song,index)=>{
      const songId=String(song?.id||'').trim();
      if(!songId)return;
      const uid=`netease-${songId}`;
      if(state.trackMap.has(uid))return;
      const artists=(song.ar||song.artists||[]).map(item=>item?.name).filter(Boolean);
      const album=song.al||song.album||{};
      const track={
        uid,
        source:'netease',
        displayIndex:(pageNumber-1)*pageSize+index+1,
        keyword:kw,
        songid:songId,
        title:song.name||'',
        artist:artists.join(' / '),
        album:album.name||'',
        duration:normalizeTrackDuration(song.dt||song.duration,true)||undefined,
        cover:album.picUrl||song.picUrl||song.pic||null,
        audioUrl:null,
        lrc:null,
        lrcUrl:`https://music.163.com/api/song/lyric?id=${encodeURIComponent(songId)}&lv=-1&kv=-1&tv=-1`,
        detailsLoaded:false,
        quality:null,
        qualityLabel:null,
        neteaseOfficialSearch:true
      };
      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });
  }

  function pickQueryParam(rawUrl, key){
    if(!rawUrl)return '';
    try{
      return new URL(rawUrl, window.location.href).searchParams.get(key) || '';
    }catch(e){
      const m=String(rawUrl).match(new RegExp('[?&]'+key+'=([^&]+)'));
      return m ? decodeURIComponent(m[1]) : '';
    }
  }

  try{
    const body=new URLSearchParams({
      s:kw,type:'1',limit:String(pageSize),offset:String((pageNumber-1)*pageSize)
    }).toString();
    const response=await musicFreeHostRequest({
      url:'https://music.163.com/api/cloudsearch/pc',
      method:'POST',
      timeoutMs:9000,
      headers:{
        'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8',
        Referer:'https://music.163.com/'
      },
      body
    });
    if(response.status<400){
      const payload=parsePublicMusicJson(response);
      const songs=Array.isArray(payload?.result?.songs)?payload.result.songs:[];
      appendOfficialSongs(songs);
    }
  }catch(error){
    console.warn('netease public search failed',error);
  }
  if(added)return added;

  const url=`https://api.qijieya.cn/meting/?type=search&id=${encodeURIComponent(kw)}&limit=${encodeURIComponent(requestLimit)}&server=netease`;
  try{
    const res=await appFetch(url);
    const json=await res.json();
    if(!Array.isArray(json))return 0;

    json.forEach((it, idx)=>{
      const songId = pickQueryParam(it.url, 'id') || `${kw}-${idx+1}`;
      const uid=`netease-${songId}`;
      if(state.trackMap.has(uid))return;

      const track={
        uid,
        source:'netease',
        displayIndex:idx+1,
        keyword:kw,

        songid:songId,
        title:it.name||'',
        artist:it.artist||'',
        album:'',
        duration:normalizeTrackDuration(it.duration??it.interval??it.dt??it.songTime)||undefined,

        cover:it.pic||null,
        audioUrl:it.url||null,
        lrc:null,
        lrcUrl:it.lrc||null,

        detailsLoaded:false,
        quality:null,
        qualityLabel:null,
        neteaseMetingSearch:true
      };
      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });

  }catch(e){console.error('netease(qijieya meting fallback)',e);}
  return added;
}

function parseQQSearchPayload(body){
  const text=String(body||'').trim();
  if(!text)return null;
  try{return JSON.parse(text);}catch(error){}
  const start=text.indexOf('{');
  const end=text.lastIndexOf('}');
  if(start>=0&&end>start){
    try{return JSON.parse(text.slice(start,end+1));}catch(error){}
  }
  return null;
}

// QQ 搜索优先走公开搜索接口，失败时再回落到 Meting 聚合。
async function searchQQ(kw, page, limit){
  const pageNumber=Math.max(1,page||1);
  const pageSize=Math.max(1,limit||PAGE_SIZE);
  const requestLimit=pageNumber*pageSize;
  let added=0;

  function appendPublicSongs(songs){
    songs.forEach((song,index)=>{
      const songId=String(song.songmid||song.mid||'').trim();
      if(!songId)return;
      const uid=`qq-${songId}`;
      if(state.trackMap.has(uid))return;
      const albumMid=String(song.albummid||'').trim();
      const artists=(song.singer||[]).map(item=>item?.name).filter(Boolean);
      const size320=Number(song.size320)||0;
      const sizeLossless=(Number(song.sizeflac)||0)+(Number(song.sizehires)||0);
      const track={
        uid,
        source:'qq',
        displayIndex:(pageNumber-1)*pageSize+index+1,
        keyword:kw,
        qqSearchKey:kw,
        qqId:songId,
        songid:songId,
        songMid:songId,
        title:song.songname||song.title||'',
        artist:artists.join(' / '),
        album:song.albumname||'',
        duration:normalizeTrackDuration(song.interval)||undefined,
        cover:albumMid?`https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`:null,
        audioUrl:null,
        lrc:null,
        lrcUrl:`https://api.qijieya.cn/meting/?server=tencent&type=lrc&id=${encodeURIComponent(songId)}`,
        detailsLoaded:false,
        quality:null,
        qualityLabel:null,
        qqHasLossless:sizeLossless>0,
        qqHas320:size320>0
      };
      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });
  }

  try{
    const params=new URLSearchParams({
      p:String(pageNumber),n:String(pageSize),w:kw,format:'json',cr:'1'
    });
    const response=await musicFreeHostRequest({
      url:`https://c.y.qq.com/soso/fcgi-bin/client_search_cp?${params}`,
      method:'GET',
      headers:{Referer:'https://y.qq.com/'}
    });
    if(response.status<400){
      const json=parseQQSearchPayload(response.body);
      const songs=json?.data?.song?.list||json?.data?.body?.song?.list||[];
      if(Array.isArray(songs)&&songs.length)appendPublicSongs(songs);
    }
  }catch(error){
    console.warn('qq public search failed',error);
  }
  if(added)return added;

  try{
    const url=`https://api.qijieya.cn/meting/?type=search&server=tencent&id=${encodeURIComponent(kw)}&limit=${encodeURIComponent(requestLimit)}`;
    const res=await appFetch(url);
    if(!res.ok)throw new Error(`QQ search HTTP ${res.status}`);
    const json=await res.json();
    const list=Array.isArray(json)?json:(Array.isArray(json?.data)?json.data:[]);
    list.forEach((it,idx)=>{
      let songId='';
      try{songId=new URL(it.url,window.location.href).searchParams.get('id')||'';}catch(e){}
      if(!songId)return;
      const uid=`qq-${songId}`;
      if(state.trackMap.has(uid))return;
      const track={
        uid,
        source:'qq',
        displayIndex:(pageNumber-1)*pageSize+idx+1,
        keyword:kw,
        qqSearchKey:kw,
        qqId:songId,
        songid:songId,
        title:it.name||'',
        artist:it.artist||'',
        album:'',
        duration:normalizeTrackDuration(it.duration??it.interval??it.dt??it.songTime)||undefined,
        cover:it.pic||null,
        audioUrl:it.url||null,
        lrc:null,
        lrcUrl:it.lrc||null,
        detailsLoaded:false,
        quality:null,
        qualityLabel:null,
        qqMeting:true
      };
      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });
  }catch(e){
    console.error('qq search (Meting Tencent)',e);
  }
  return added;
}

// 酷我搜索：XiaoAPI，使用服务端分页并兼容其稳定的 data.list 响应。
async function searchKuwo(kw, page, limit){
  const pageSize=Math.max(1,limit||PAGE_SIZE);
  const pageNumber=Math.max(1,page||1);
  const url=`https://xiaoapi.cn/v1/music_kw.php?action=search&msg=${encodeURIComponent(kw)}&page=${pageNumber}&size=${pageSize}`;
  let added=0;
  try{
    const res=await appFetch(url);
    const json=await res.json();
    const data=json?.code===200&&Array.isArray(json?.data?.list)?json.data.list:[];

    data.forEach((it, idx)=>{
      const rid=(it.rid ?? '').toString();
      if(!rid)return;

      const uid=`kuwo-${rid}`;
      if(state.trackMap.has(uid))return;

      const track={
        uid,
        source:'kuwo',
        displayIndex:(pageNumber-1)*pageSize+idx+1,
        keyword:kw,
        songid:rid,

        title:it.name||'',
        artist:it.artist||'',
        album:it.album||'',
        duration:normalizeTrackDuration(it.duration??it.interval??it.dt??it.songTime)||undefined,

        cover:it.pic||null,
        audioUrl:null,
        lrc:null,
        lrcUrl:null,
        detailsLoaded:false,
        quality:null,
        qualityLabel:null,
        kuwoQualities:Array.isArray(it.qualities)?it.qualities:[]
      };

      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });
  }catch(e){
    console.error('kuwo search (XiaoAPI)',e);
  }
  return added;
}

const JOOX_TOKEN = 'f84ao9lMF_q7husBWRfgUw';
const JOOX_BR = 4;

// JOOX 搜索
async function searchJoox(kw, limit){
  const url=`https://apicx.asia/api/joox_music?msg=${encodeURIComponent(kw)}&token=${encodeURIComponent(JOOX_TOKEN)}&br=${encodeURIComponent(JOOX_BR)}`;
  let added=0;
  try{
    const res=await appFetch(url);
    const json=await res.json();
    const songs=json && json.code===200 && json.data && Array.isArray(json.data.songs) ? json.data.songs : [];
    songs.slice(0, limit || songs.length).forEach((it, idx)=>{
      const songMid=it.songmid || '';
      const songId=it['歌曲ID'] || songMid || (idx+1);
      const uid=`joox-${songMid || songId}`;
      if(state.trackMap.has(uid))return;

      const track={
        uid,
        source:'joox',
        displayIndex:idx+1,
        keyword:kw,
        jooxIndex:idx+1,
        songid:songId,
        songMid:songMid,

        title:it['歌曲名称']||'',
        artist:it['歌手']||'',
        album:it['专辑']||'',
        duration:normalizeTrackDuration(it['歌曲时长']??it['时长']??it.duration??it.interval)||undefined,

        cover:null,
        audioUrl:null,
        lrc:it['歌词内容']||null,
        lrcUrl:null,
        detailsLoaded:false,
        quality:null,
        qualityLabel:null
      };

      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });
  }catch(e){
    console.error('joox search',e);
  }
  return added;
}

// ===================== 聚合搜索 =====================

function enabledSearchSources(){
  const enabled=Object.keys(state.enabledSources).filter(key=>state.enabledSources[key]);
  if(appSettings.musicFreeEnabled&&installedMusicFreePlugins().length)enabled.push('musicfree');
  return enabled;
}

async function searchAllSources(reset){
  if(!state.searchKeyword){showToast(t('toastNeedKeyword'));return;}
  const enabled=enabledSearchSources();
  if(!enabled.length){showToast(t('searchStatusNoSource'));return;}
  musicFreeSearchFailures=[];
  state.searchInProgress=true;
  dom.searchStatus.textContent=t('searchStatusSearching');
  dom.searchStatus.title='';

  if(reset){
    Object.keys(state.perSourcePage).forEach(k=>state.perSourcePage[k]=1);

    state.searchResults=[];
    state.trackMap.clear();
    state.noMoreResults=false;
    state.libraryPage=1;
  }

  const kw=state.searchKeyword;
  const tasks=[];
  for(const s of enabled){
    const page=state.perSourcePage[s]||1;
    if(s==='netease')tasks.push(searchNetease(kw,page,PAGE_SIZE));
    if(s==='qq')tasks.push(searchQQ(kw,page,PAGE_SIZE));
    if(s==='kuwo')tasks.push(searchKuwo(kw,page,PAGE_SIZE));
    if(s==='joox')tasks.push(searchJoox(kw,page*PAGE_SIZE));
    if(s==='musicfree')tasks.push(searchMusicFree(kw,page,PAGE_SIZE));
  }
  let added=0;
  try{
    const res=await Promise.all(tasks);
    added=res.reduce((a,b)=>a+(b||0),0);
  }catch(e){
    console.error(e);
    showToast(t('toastSearchError'));
  }

  state.searchInProgress=false;
  dom.searchStatus.textContent=musicFreeSearchFailures.length
    ?`MusicFree 搜索失败，请检查网络连接或音源状态（${musicFreeSearchFailures.length} 个来源）`
    :t('searchStatusDone');
  dom.searchStatus.title=musicFreeSearchFailures.join('\n');
  if(musicFreeSearchFailures.length)showToast(musicFreeSearchFailures[0]);
  if(!reset){
    state.noMoreResults=added===0;
    if(state.noMoreResults&&!musicFreeSearchFailures.length)showToast(t('toastNoMore'));
  }
  if(reset){
    const query=kw.toLocaleLowerCase();
    const localTracks=[...state.favorites,...state.playlists.flatMap(pl=>pl.tracks||[])];
    const seen=new Set(state.searchResults.map(track=>track.uid));
    localTracks.forEach(track=>{
      if(seen.has(track.uid))return;
      if(`${track.title||''} ${track.artist||''}`.toLocaleLowerCase().includes(query)){
        state.searchResults.push({...track});
        seen.add(track.uid);
      }
    });
    document.querySelectorAll('.playlist-tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.tab==='results'));
    state.playContext={type:'results',index:-1,playlistId:null};
    showLibraryHome();
    document.querySelectorAll('[data-library]').forEach(button=>{
      button.classList.toggle('active',button.dataset.library==='results');
    });
  }
  dom.searchCount.textContent=state.searchResults.length.toString();
  renderMiniSearchList();
  renderPlaylistList();
  document.querySelector('#app-dock').classList.remove('search-open');
}

// ===================== 各平台详情 =====================

function qualityOptionRank(option){
  const text=String(`${option?.label||''} ${option?.tag||''} ${option?.format||''}`).toLowerCase();
  const bitrate=Number(option?.bitrate)||Number(text.match(/(\d{2,4})\s*k?/)?.[1])||0;
  if(/母带|master|mqa/.test(text))return 150+bitrate/10000;
  if(/hi-?res|高解析/.test(text))return 140+bitrate/10000;
  if(/lossless|无损|flac|ape|alac|wav|aiff|sq|臻品|臻音/.test(text))return 130+bitrate/10000;
  if(/atmos|全景/.test(text))return 120+bitrate/10000;
  if(bitrate>=1000)return 125+bitrate/10000;
  if(bitrate)return bitrate/1000;
  if(/320/.test(text))return 32;
  if(/256/.test(text))return 26;
  if(/192/.test(text))return 20;
  if(/160/.test(text))return 16;
  if(/128/.test(text))return 13;
  if(/96|low|低/.test(text))return 8;
  return 10;
}

function sortQualityOptions(options){
  return (options||[])
    .map((option,index)=>({option,index,rank:qualityOptionRank(option)}))
    .sort((left,right)=>right.rank-left.rank||left.index-right.index)
    .map(item=>item.option);
}

function setTrackQualityOptions(track, options, preferredUrl){
  const seen=new Set();
  track.qualityOptions=sortQualityOptions((options||[]).filter(option=>{
    if(!option || typeof option.url!=='string' || !/^https?:|^blob:/i.test(option.url))return false;
    const url=option.url.trim();
    if(!url || seen.has(url))return false;
    seen.add(url);
    option.url=url;
    return true;
  }));
  if(!track.qualityOptions.length)return;
  const active=track.qualityOptions.find(option=>option.url===preferredUrl)
    ||track.qualityOptions[0];
  track.audioUrl=active.url;
  track.quality=active.tag||null;
  track.qualityLabel=active.label||'默认';
}

const PLAYBACK_RESOLUTION_CACHE_LIMIT=160;
const PLAYBACK_RESOLUTION_CACHE_TTL=15*60*1000;

function playbackResolutionKey(track){
  if(!track)return '';
  if(track.uid)return String(track.uid);
  return [track.source||'',track.songid||track.songMid||track.qqId||'',
    track.title||'',track.artist||''].join('|');
}

function invalidatePlaybackResolution(track){
  const key=playbackResolutionKey(track);
  if(key)playbackResolutionCache.delete(key);
}

function restorePlaybackResolution(track){
  const key=playbackResolutionKey(track);
  const cached=key?playbackResolutionCache.get(key):null;
  if(!cached)return false;
  if(Date.now()-cached.createdAt>PLAYBACK_RESOLUTION_CACHE_TTL){
    playbackResolutionCache.delete(key);
    return false;
  }
  playbackResolutionCache.delete(key);
  playbackResolutionCache.set(key,cached);
  Object.assign(track,cached.fields,{
    audioHeaders:{...(cached.fields.audioHeaders||{})},
    qualityOptions:(cached.fields.qualityOptions||[]).map(option=>({
      ...option,
      headers:{...(option.headers||{})}
    }))
  });
  return Boolean(track.audioUrl);
}

function cachePlaybackResolution(track){
  if(!track?.audioUrl||!track.detailsLoaded)return;
  const key=playbackResolutionKey(track);
  if(!key)return;
  const fields={};
  [
    'audioUrl','audioHeaders','qualityOptions','quality','qualityLabel','playbackSource',
    'playbackSourceLabel','fallbackSource','fallbackResolvedAt','fastPlaybackDetails',
    'detailsLoaded','lrc','cover','album','duration'
  ].forEach(field=>{
    if(track[field]!==undefined)fields[field]=track[field];
  });
  fields.audioHeaders={...(track.audioHeaders||{})};
  fields.qualityOptions=(track.qualityOptions||[]).map(option=>({
    ...option,
    headers:{...(option.headers||{})}
  }));
  playbackResolutionCache.delete(key);
  playbackResolutionCache.set(key,{createdAt:Date.now(),fields});
  while(playbackResolutionCache.size>PLAYBACK_RESOLUTION_CACHE_LIMIT){
    playbackResolutionCache.delete(playbackResolutionCache.keys().next().value);
  }
}

function getQQQualityOptions(data){
  const fields=[
    ['song_play_url_sq','SQ','lossless'],
    ['song_play_url_pq','PQ','lossless'],
    ['song_play_url_hq','HQ','hq'],
    ['song_play_url_standard','STD','standard'],
    ['song_play_url_fq','FQ','low'],
    ['song_play_url','默认','normal']
  ];
  return fields
    .filter(([key])=>typeof data[key]==='string' && data[key].trim())
    .map(([key,label,tag])=>({url:data[key].trim(),label,tag}));
}

// 网易云详情：优先公开镜像无损，失败后回落官方 320K / 128K。
async function fetchNeteaseDetails(track,options={}){
  const id=String(track.songid||'').trim();
  if(!id)return;
  if(!track.lrcUrl){
    track.lrcUrl=`https://music.163.com/api/song/lyric?id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1`;
  }
  if(!track.cover){
    track.cover=`https://api.qijieya.cn/meting/?server=netease&type=pic&id=${encodeURIComponent(id)}`;
  }

  const resolved=await resolveNeteasePlaybackOptions(id,{
    fastPlayback:options.fastPlayback===true
  });
  const headers={Referer:'https://music.163.com/'};
  if(resolved.length){
    const qualityOptions=resolved.map(item=>({
      url:item.url,
      label:item.label,
      tag:item.tag,
      format:item.format,
      bitrate:item.bitrate,
      provider:item.provider,
      headers:{...headers}
    }));
    setTrackQualityOptions(track,qualityOptions);
    track.audioHeaders={...headers};
    track.playbackSource='netease';
    track.playbackSourceLabel=resolved[0].provider||'网易云公开音源';
    track.detailsLoaded=true;
    track.fastPlaybackDetails=options.fastPlayback===true;
  }else if(track.audioUrl){
    const q=inferQualityFromUrl(track.audioUrl);
    setTrackQualityOptions(track,[{
      url:track.audioUrl,label:q.label||'默认',tag:q.tag,headers:{...headers}
    }]);
    track.audioHeaders={...headers};
    track.detailsLoaded=true;
    track.fastPlaybackDetails=options.fastPlayback===true;
  }else{
    track.audioUrl=null;
    track.qualityOptions=[];
    track.detailsLoaded=false;
  }

  if(!options.skipLyrics&&!track.lrc&&track.lrcUrl){
    try{
      const response=await musicFreeHostRequest({
        url:track.lrcUrl,
        method:'GET',
        timeoutMs:7000,
        headers:{Referer:'https://music.163.com/'}
      });
      if(response.status<400){
        const body=String(response.body||'').trim();
        let lyric=body;
        if(body.startsWith('{')){
          try{
            const json=JSON.parse(body);
            lyric=json?.lrc?.lyric||json?.klyric?.lyric||json?.tlyric?.lyric||body;
          }catch(error){}
        }
        track.lrc=String(lyric||'').trim()||null;
      }
    }catch(error){
      console.warn('netease lyric fetch failed',error);
    }
  }
  track.fastPlaybackDetails=options.fastPlayback===true;
}

async function resolveQQVkeyQuality(track,filename,label,tag,timeoutMs=8000){
  const mid=String(track.qqId||track.songMid||track.songid||'').trim();
  if(!mid)return null;
  const payload={
    req_0:{
      module:'vkey.GetVkeyServer',
      method:'CgiGetVkey',
      param:{
        guid:'10000',songmid:[mid],songtype:[0],uin:'0',loginflag:1,
        platform:'20',filename:[filename]
      }
    }
  };
  try{
    const params=new URLSearchParams({format:'json',data:JSON.stringify(payload)});
    let timer=null;
    const response=await Promise.race([
      musicFreeHostRequest({
        url:`https://u.y.qq.com/cgi-bin/musicu.fcg?${params}`,
        method:'GET',
        headers:{Referer:'https://y.qq.com/'}
      }),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs);})
    ]).finally(()=>{if(timer)clearTimeout(timer);});
    if(!response)return null;
    if(response.status>=400)return null;
    const data=parseQQSearchPayload(response.body);
    const info=data?.req_0?.data?.midurlinfo?.[0]||{};
    let url=String(info.purl||'').trim();
    if(!url)return null;
    // Some QQ CDN replies use protocol-relative URLs; normalize both purl
    // and sip so the resolved stream is always an absolute https URL.
    if(url.startsWith('//'))url=`https:${url}`;
    if(!/^https?:/i.test(url)){
      let sip=String(data?.req_0?.data?.sip?.[0]||'').trim();
      if(sip.startsWith('//'))sip=`https:${sip}`;
      sip=sip.replace(/\/$/,'');
      if(!sip)return null;
      url=`${sip}/${url.replace(/^\//,'')}`;
    }
    url=url.replace(/^http:\/\//i,'https://');
    if(!/^https:\/\//i.test(url))return null;
    return {
      url,
      headers:{Referer:'https://y.qq.com/'},
      label,tag,format:tag==='lossless'?'flac':'mp3'
    };
  }catch(error){
    return null;
  }
}

async function fetchQQPublicQualityOptions(track,options={}){
  const mid=String(track.qqId||track.songMid||track.songid||'').trim();
  if(!mid)return [];
  const candidates=[];
  if(track.qqHasLossless!==false)candidates.push([
    `F000${mid}${mid}.flac`,
    'LOSSLESS','lossless'
  ]);
  if(track.qqHas320!==false)candidates.push([
    `M800${mid}${mid}.mp3`,
    '320K','320k'
  ]);
  candidates.push([
    `M500${mid}${mid}.mp3`,
    '128K','128k'
  ]);
  const resolved=[];
  // Fast playback short-circuits on the first usable vkey but still walks the
  // full quality order (FLAC -> 320K -> 128K) when earlier tiers are empty,
  // so a free 128K stream is not skipped in favor of an unverified fallback.
  for(const [filename,label,tag] of candidates){
    const option=await resolveQQVkeyQuality(
      track,filename,label,tag,options.fastPlayback===true?2600:8000
    );
    if(!option)continue;
    resolved.push(option);
    if(options.fastPlayback===true)break;
  }
  return resolved;
}

async function fetchQQDetails(track,options={}){
  const songId=(track.qqId||track.songMid||track.songid||'').toString().trim();
  if(!songId)return;
  const base='https://api.qijieya.cn/meting/?server=tencent';
  track.lrcUrl=track.lrcUrl||`${base}&type=lrc&id=${encodeURIComponent(songId)}`;
  track.cover=track.cover||`${base}&type=pic&id=${encodeURIComponent(songId)}`;

  if(options.fastPlayback===true&&track.audioUrl){
    const q=inferQualityFromUrl(track.audioUrl);
    setTrackQualityOptions(track,[{
      url:track.audioUrl,label:track.qualityLabel||q.label||'默认',tag:track.quality||q.tag
    }]);
    track.detailsLoaded=true;
    track.fastPlaybackDetails=true;
    return;
  }

  const publicOptions=await fetchQQPublicQualityOptions(track,options);
  if(publicOptions.length){
    setTrackQualityOptions(track,publicOptions);
    track.audioHeaders={...(track.qualityOptions[0]?.headers||{})};
    track.playbackSource='qq';
    track.detailsLoaded=true;
    track.fastPlaybackDetails=options.fastPlayback===true;
  }else{
    const metingUrl=track.audioUrl||`${base}&type=url&id=${encodeURIComponent(songId)}`;
    let metingAvailable=options.fastPlayback===true;
    if(!metingAvailable){
      try{
        const probe=await appFetch(metingUrl,{method:'HEAD'});
        const contentType=(probe.headers.get('content-type')||'').toLowerCase();
        metingAvailable=probe.ok&&(contentType.startsWith('audio/')||contentType.includes('octet-stream'));
      }catch(error){console.warn('QQ playback probe failed',error);}
    }
    if(metingAvailable){
      track.audioUrl=metingUrl;
      const q=inferQualityFromUrl(metingUrl);
      setTrackQualityOptions(track,[{url:metingUrl,label:q.label||'默认',tag:q.tag}]);
      track.detailsLoaded=true;
      track.fastPlaybackDetails=options.fastPlayback===true;
    }else{
      track.audioUrl=null;
      track.qualityOptions=[];
      track.detailsLoaded=false;
    }
  }

  if(!options.skipLyrics&&track.lrcUrl&&!track.lrc){
    try{
      const response=await appFetch(track.lrcUrl);
      if(response.ok)track.lrc=(await response.text()).trim()||null;
    }catch(error){console.warn('QQ lyric request failed',error);}
  }

  if(options.fastPlayback!==true&&!track.audioUrl){
    const query=[track.title,track.artist].filter(Boolean).join(' ');
    try{
      const fallbackUrl=`https://xiaoapi.cn/v1/music_kw.php?action=search&msg=${encodeURIComponent(query)}&page=1&size=${PAGE_SIZE}`;
      const response=await appFetch(fallbackUrl);
      const json=await response.json();
      const songs=json?.code===200&&Array.isArray(json?.data?.list)?json.data.list:[];
      const normalize=value=>String(value||'').toLocaleLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
      const title=normalize(track.title);
      const artist=normalize(track.artist);
      const match=songs.find(item=>normalize(item.name)===title&&normalize(item.artist)===artist)
        ||songs.find(item=>normalize(item.name)===title);
      if(match){
        const fallbackTrack={
          ...track,
          source:'kuwo',
          songid:String(match.rid),
          kuwoRid:String(match.rid),
          kuwoQualities:Array.isArray(match.qualities)?match.qualities:[]
        };
        await fetchKuwoDetails(fallbackTrack);
        track.audioUrl=fallbackTrack.audioUrl;
        track.qualityOptions=fallbackTrack.qualityOptions;
        track.quality=fallbackTrack.quality;
        track.qualityLabel=fallbackTrack.qualityLabel;
        track.kuwoRid=fallbackTrack.kuwoRid;
        track.kuwoQualities=fallbackTrack.kuwoQualities;
        track.playbackSource='kuwo';
        track.detailsLoaded=Boolean(track.audioUrl);
      }
    }catch(error){console.warn('QQ public fallback failed',error);}
  }
  if(!options.fastPlayback)track.fastPlaybackDetails=false;
}

async function fetchKuwoAudio(track,quality){
  const rid=track.kuwoRid||track.songid;
  const url=`https://xiaoapi.cn/v1/music_kw.php?action=play&rid=${encodeURIComponent(rid)}&br=${encodeURIComponent(quality.level||'h')}`;
  const response=await appFetch(url);
  const json=await response.json();
  const data=json?.code===200?json?.data:null;
  const audio=data?.url||null;
  if(!response.ok||!audio)throw new Error(json?.msg||`Kuwo play HTTP ${response.status}`);
  return {
    url:audio.replace(/^http:/i,'https:'),
    qualityWarning:Boolean(data.quality_warning),
    bitrate:Number(data.bitrate)||0,
    format:data.format||''
  };
}

function applyKuwoActualQuality(option,result){
  if(!result?.qualityWarning)return;
  const format=String(result.format||'').toUpperCase();
  option.label=result.bitrate>1?`${result.bitrate}K ${format}`:'默认';
  option.tag=result.bitrate>1?`${result.bitrate}k`:null;
}

async function fetchKuwoDetails(track,options={}){
  let qualities=Array.isArray(track.kuwoQualities)?track.kuwoQualities:[];
  if(!qualities.length&&track.keyword){
    const page=Math.max(1,Math.ceil((track.displayIndex||1)/PAGE_SIZE));
    const url=`https://xiaoapi.cn/v1/music_kw.php?action=search&msg=${encodeURIComponent(track.keyword)}&page=${page}&size=${PAGE_SIZE}`;
    const response=await appFetch(url);
    const json=await response.json();
    const match=(json?.data?.list||[]).find(item=>String(item.rid)===String(track.songid));
    qualities=Array.isArray(match?.qualities)?match.qualities:[];
    if(match){
      track.cover=match.pic||track.cover;
      track.album=match.album||track.album;
    }
  }

  const byLevel=new Map();
  qualities.filter(item=>item&&item.level&&item.available!==false).forEach(item=>{
    const current=byLevel.get(item.level);
    if(!current||Number(item.bitrate)>Number(current.bitrate))byLevel.set(item.level,item);
  });
  if(!byLevel.size)byLevel.set('h',{level:'h',bitrate:128,format:'mp3',available:true});

  const qualityOptions=[...byLevel.values()].map(item=>{
    const bitrate=Number(item.bitrate)||0;
    const format=(item.format||'').toUpperCase();
    const label=format==='FLAC'||bitrate>=1000?'LOSSLESS':bitrate?`${bitrate}K ${format}`:(item.name||'默认');
    const tag=format==='FLAC'||bitrate>=1000?'lossless':bitrate?`${bitrate}k`:null;
    return {url:'',label,tag,level:item.level,bitrate,format};
  }).sort((left,right)=>qualityOptionRank(right)-qualityOptionRank(left));
  const active=qualityOptions[0];
  const resolved=await fetchKuwoAudio(track,active);
  active.url=resolved.url;
  applyKuwoActualQuality(active,resolved);
  track.qualityOptions=qualityOptions;
  track.audioUrl=active.url;
  track.quality=active.tag;
  track.qualityLabel=active.label;
  track.detailsLoaded=true;
  track.fastPlaybackDetails=options.fastPlayback===true;
}

async function fetchJooxDetails(track,options={}){
  const n=track.jooxIndex || track.displayIndex || 1;
  const url=`https://apicx.asia/api/joox_music?msg=${encodeURIComponent(track.keyword)}&n=${encodeURIComponent(n)}&token=${encodeURIComponent(JOOX_TOKEN)}&br=${encodeURIComponent(JOOX_BR)}`;
  const res=await appFetch(url);
  const j=await res.json();
  if(!j || j.code!==200 || !j.data) throw new Error('joox detail failed');

  const d=j.data;
  const playLinks=d['播放链接']||{};

  async function probeJooxAudioUrl(u){
    if(!u) return false;

    async function request(method, extraOptions){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),3000);
      try{
        const res=await appFetch(u,Object.assign({
          method,
          cache:'no-store',
          redirect:'follow',
          signal:controller.signal
        },extraOptions||{}));
        return res && (res.ok || res.status===206 || (res.status>=200 && res.status<400));
      }finally{
        clearTimeout(timer);
      }
    }

    try{
      if(await request('HEAD')) return true;
    }catch(e){
      // Some music CDN links do not allow HEAD. Try a tiny ranged GET below.
    }

    try{
      return await request('GET',{headers:{Range:'bytes=0-0'}});
    }catch(e){
      return false;
    }
  }

  const order=['Atmos全景声','无损FLAC','Hi-Res无损','母带无损','OGG 320','MP3 320','AAC 192','OGG 192','MP3 128','AAC 96','AAC 48'];
  const qualityOptions=order
    .filter(name=>typeof playLinks[name]==='string' && playLinks[name].trim())
    .map(name=>{
      const tag=/母带|无损|flac|hi-res|atmos/i.test(name)
        ? 'lossless'
        : (name.match(/(\d+)$/)?.[1]||null);
      const label=name
        .replace('Atmos全景声','Atmos')
        .replace('无损FLAC','FLAC')
        .replace('Hi-Res无损','Hi-Res')
        .replace('母带无损','母带');
      return {url:playLinks[name].trim(),label,tag};
    });

  if(options.fastPlayback===true){
    const quick=order.map(name=>({name,url:playLinks[name]})).find(item=>typeof item.url==='string'&&item.url.trim());
    if(quick){
      const active={url:quick.url.trim(),label:quick.name,tag:null};
      setTrackQualityOptions(track,[active,...qualityOptions]);
      track.audioUrl=active.url;
      track.quality=track.qualityOptions[0]?.tag||null;
      track.qualityLabel=track.qualityOptions[0]?.label||active.label;
      track.detailsLoaded=true;
      track.fastPlaybackDetails=true;
      return;
    }
  }

  async function pickJooxPlayUrl(links){
    for(const name of order){
      const u=links[name];
      if(!u)continue;
      if(!(await probeJooxAudioUrl(u)))continue;
      if(/母带|无损|flac|hi-res|atmos/i.test(name) || /\.flac(?:\?|$)/i.test(u)){
        return {url:u, tag:'lossless', label:'LOSSLESS', text:name};
      }
      const m=name.match(/(\d+)$/);
      if(m)return {url:u, tag:m[1]+'k', label:m[1]+'K', text:name};
      return {url:u, tag:null, label:null, text:name};
    }
    return {url:null, tag:null, label:null, text:null};
  }

  const best=await pickJooxPlayUrl(playLinks);
  setTrackQualityOptions(track,qualityOptions,best.url);
  Object.assign(track,{
    title:d['歌曲名称']||track.title,
    artist:d['歌手']||track.artist,
    album:d['专辑']||track.album,
    songid:d['歌曲ID']||track.songid,
    songMid:d.songmid||track.songMid,
    audioUrl:best.url||track.audioUrl,
    lrc:d['歌词内容']||track.lrc||null,
    lrcUrl:null,
    jooxQualityText:best.text||track.jooxQualityText||null,
    detailsLoaded:true
  });
  track.fastPlaybackDetails=false;

  if(best.tag && best.label){
    track.quality=best.tag;
    track.qualityLabel=best.label;
  }else if(track.audioUrl){
    const q=inferQualityFromUrl(track.audioUrl);
    track.quality=q.tag;
    track.qualityLabel=q.label;
  }
}

function musicFreeQualityValue(quality,index){
  if(typeof quality==='string'&&quality.trim())return quality.trim();
  if(quality&&typeof quality==='object'){
    const value=quality.value||quality.quality||quality.id||quality.name;
    if(value)return String(value);
  }
  return index===0?'standard':`quality-${index+1}`;
}

function musicFreeMediaQualityValue(value,fallback){
  if(value&&typeof value==='object'){
    return String(value.value||value.quality||value.name||fallback);
  }
  return String(value||fallback);
}

function musicFreeMediaOptions(media,qualityValue,qualityLabel){
  const entries=Array.isArray(media)?media:
    Array.isArray(media?.data)?media.data:[media];
  const rootHeaders=media?.headers&&typeof media.headers==='object'?media.headers:{};
  return entries.map((item,index)=>{
    const rawUrl=typeof item==='string'
      ?item
      :(item?.url||item?.data?.url||item?.playUrl||item?.src||'');
    if(!rawUrl)return null;
    const url=String(rawUrl).startsWith('//')?`https:${rawUrl}`:String(rawUrl);
    const mediaQuality=item?.quality||item?.type||qualityValue;
    const tag=musicFreeMediaQualityValue(mediaQuality,qualityValue);
    const label=qualityLabel||(
      mediaQuality&&typeof mediaQuality==='object'
        ?mediaQuality.name||mediaQuality.label
        :typeof mediaQuality==='string'&&mediaQuality
          ?mediaQuality
          :`音质 ${index+1}`
    );
    const itemHeaders=item?.headers&&typeof item.headers==='object'?item.headers:{};
    return {
      url,
      label,
      tag,
      headers:{...rootHeaders,...itemHeaders}
    };
  }).filter(Boolean);
}

async function fetchMusicFreeDetails(track,detailOptions={}){
  const pluginId=track.musicFreePluginId;
  const provider=(await ensureMusicFreeWorker()).find(item=>item.id===pluginId);
  if(!provider)throw new Error('MusicFree 插件未安装或已移除');
  const qualities=Array.isArray(provider.supportedQualities)&&provider.supportedQualities.length
    ?provider.supportedQualities
    :['standard'];
  const seenQualities=new Set();
  const requestedQualities=qualities.map((quality,index)=>({
    value:musicFreeQualityValue(quality,index),
    label:typeof quality==='object'&&quality
      ?quality.name||quality.label||null
      :null
  })).filter(quality=>{
    const key=quality.value.toLowerCase();
    if(seenQualities.has(key))return false;
    seenQualities.add(key);
    return true;
  }).sort((left,right)=>
    qualityOptionRank({label:right.label||right.value,tag:right.value})-
    qualityOptionRank({label:left.label||left.value,tag:left.value})
  ).slice(0,detailOptions.fastPlayback===true?2:6);
  const failures=[];
  const options=[];
  const startedAt=Date.now();
  const deadline=startedAt+(detailOptions.fastPlayback===true?12_000:75_000);
  let consecutiveFailures=0;
  // Several plugins mutate a shared media cache, so parallel quality requests
  // can make every result fail even though each quality works on its own.
  for(let index=0;index<requestedQualities.length;index++){
    const quality=requestedQualities[index];
    if(Date.now()>=deadline&&options.length)break;
    const attempts=detailOptions.fastPlayback===true?1:index===0?2:1;
    let mediaOptions=[];
    for(let attempt=0;attempt<attempts&&!mediaOptions.length;attempt++){
      try{
        const remaining=deadline-Date.now();
        const timeout=Math.max(1_000,Math.min(
          detailOptions.fastPlayback===true?(index===0?7_500:4_500):index===0?45_000:25_000,
          remaining
        ));
        if(remaining<=0)throw new Error('音质取链已超时');
        const media=await sendMusicFreeWorker('call',{
          action:'media',
          pluginId,
          item:track.musicFreeItem,
          quality:quality.value
        },timeout);
        mediaOptions=musicFreeMediaOptions(media,quality.value,quality.label||quality.value);
        if(!mediaOptions.length)throw new Error('未返回可播放地址');
      }catch(error){
        failures.push(`${quality.value}: ${error?.message||'取链失败'}`);
      }
    }
    if(mediaOptions.length){
      options.push(...mediaOptions);
      consecutiveFailures=0;
      if(detailOptions.fastPlayback===true)break;
    }else{
      consecutiveFailures++;
    }
    if(options.length&&consecutiveFailures>=2)break;
  }
  if(!options.length){
    throw new Error(`所有音质取链失败（${failures.join('；')}）`);
  }
  const labelTotals=new Map();
  options.forEach(option=>{
    const label=option.label||'默认';
    labelTotals.set(label,(labelTotals.get(label)||0)+1);
  });
  const labelIndexes=new Map();
  const labeledOptions=options.map(option=>{
    const label=option.label||'默认';
    if((labelTotals.get(label)||0)<2)return option;
    const index=(labelIndexes.get(label)||0)+1;
    labelIndexes.set(label,index);
    return {...option,label:`${label} · 线路 ${index}`};
  });
  setTrackQualityOptions(track,labeledOptions);
  const active=track.qualityOptions[0];
  track.audioHeaders=normalizeMusicFreeHeaders(active.headers);
  if(!detailOptions.skipLyrics&&!track.lrc){
    try{
      const lyric=await sendMusicFreeWorker('call',{
        action:'lyric',
        pluginId,
        item:track.musicFreeItem
      },45000);
      track.lrc=typeof lyric==='string'
        ?lyric
        :(lyric?.rawLrc||lyric?.lyric||lyric?.lrc||lyric?.data?.lyric||null);
    }catch(error){console.warn(`MusicFree lyric failed (${pluginId})`,error);}
  }
  track.detailsLoaded=true;
  track.fastPlaybackDetails=detailOptions.fastPlayback===true;
}

async function ensureTrackDetails(track,silent=false,options={}){
  if(track.source==='local'){
    if(track.nativeUri){
      if(appSettings.audioEffectsEnabled&&!track.audioUrl&&nativeMusicSquare?.prepareLocalAudio){
        try{
          const prepared=await nativeMusicSquare.prepareLocalAudio({
            uri:track.nativeUri,
            name:track.localFileName||track.title||'local-audio'
          });
          if(prepared?.path&&window.Capacitor?.convertFileSrc){
            track.localWebPath=prepared.path;
            track.audioUrl=window.Capacitor.convertFileSrc(prepared.path);
            saveLibraryToStorage();
          }
        }catch(error){
          console.warn('local audio effects path unavailable',error);
          showToast('本地音效不可用，将直接播放原文件');
        }
      }
      track.detailsLoaded=true;
      return;
    }
    if(!track.audioUrl && track.localFileKey){
      const blob=await readLocalFile(track.localFileKey);
      if(blob)track.audioUrl=URL.createObjectURL(blob);
    }
    track.detailsLoaded=Boolean(track.audioUrl);
    return;
  }
  const force=options.force===true;
  const fastPlayback=options.fastPlayback===true;
  const upgradeFast=options.upgradeFast===true;
  const skipLyrics=options.skipLyrics===true;
  if(force){
    invalidatePlaybackResolution(track);
    track.audioUrl=null;
    track.audioHeaders=null;
    track.qualityOptions=[];
    track.detailsLoaded=false;
    track.fastPlaybackDetails=false;
  }else if(!track.detailsLoaded||!track.audioUrl){
    restorePlaybackResolution(track);
  }
  if(!force&&!upgradeFast&&track.detailsLoaded&&track.audioUrl&&!track.fastPlaybackDetails&&
    (skipLyrics||track.lrc||!track.lrcUrl||track.source==='qq')) return;
  if(!force&&!upgradeFast&&fastPlayback&&track.detailsLoaded&&track.audioUrl){
    return;
  }
  const key=`${track.uid||track.title+':'+track.artist}|${fastPlayback?'fast':'full'}|${skipLyrics?'no-lyrics':'with-lyrics'}`;
  if(state.trackDetailPromises.has(key))return await state.trackDetailPromises.get(key);
  const task=(async()=>{
    if(!silent)dom.playerStatus.textContent=t('playerStatusLoading');
    const detailOptions={...options,fastPlayback,skipLyrics};
    if(track.source==='netease') await fetchNeteaseDetails(track,detailOptions);
    else if(track.source==='kuwo') await fetchKuwoDetails(track,detailOptions);
    else if(track.source==='joox') await fetchJooxDetails(track,detailOptions);
    else if(track.source==='musicfree') await fetchMusicFreeDetails(track,detailOptions);
    else await fetchQQDetails(track,detailOptions);
    if(fastPlayback&&track.audioUrl){
      track.detailsLoaded=true;
      track.fastPlaybackDetails=true;
    }else if(upgradeFast||track.detailsLoaded){
      track.fastPlaybackDetails=false;
    }
    cachePlaybackResolution(track);
    return track;
  })();
  state.trackDetailPromises.set(key,task);
  try{return await task;}
  finally{state.trackDetailPromises.delete(key);}
}

// ===================== 歌词处理 =====================
