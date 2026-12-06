/* Online source search and track detail resolution. */
async function searchNetease(kw, page, num){
  const requestLimit=Math.max(1,page||1)*Math.max(1,num||PAGE_SIZE);
  const url=`https://api.qijieya.cn/meting/?type=search&id=${encodeURIComponent(kw)}&limit=${encodeURIComponent(requestLimit)}&server=netease`;
  let added=0;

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
        qualityLabel:null
      };
      state.trackMap.set(uid,track);
      state.searchResults.push(track);
      added++;
    });

  }catch(e){console.error('netease(qijieya meting)',e);}
  return added;
}

// QQ 搜索：Meting 腾讯源直接返回歌曲、播放、封面与歌词地址。
async function searchQQ(kw, page, limit){
  const requestLimit=Math.max(1,page||1)*Math.max(1,limit||PAGE_SIZE);
  const url=`https://api.qijieya.cn/meting/?type=search&server=tencent&id=${encodeURIComponent(kw)}&limit=${encodeURIComponent(requestLimit)}`;
  let added=0;
  try{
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
        displayIndex:idx+1,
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

function setTrackQualityOptions(track, options, preferredUrl){
  const seen=new Set();
  track.qualityOptions=(options||[]).filter(option=>{
    if(!option || typeof option.url!=='string' || !/^https?:|^blob:/i.test(option.url))return false;
    const url=option.url.trim();
    if(!url || seen.has(url))return false;
    seen.add(url);
    option.url=url;
    return true;
  });
  if(!track.qualityOptions.length)return;
  const active=track.qualityOptions.find(option=>option.url===preferredUrl)
    || track.qualityOptions.find(option=>option.url===track.audioUrl)
    || track.qualityOptions[0];
  track.audioUrl=active.url;
  track.quality=active.tag||null;
  track.qualityLabel=active.label||'默认';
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

// 网易云详情：搜索结果已返回播放、封面、歌词接口，这里只补全缓存歌曲和歌词内容
async function fetchNeteaseDetails(track){
  if(track.songid){
    if(!track.audioUrl){
      track.audioUrl=`https://api.qijieya.cn/meting/?server=netease&type=url&id=${encodeURIComponent(track.songid)}`;
    }
    if(!track.lrcUrl){
      track.lrcUrl=`https://api.qijieya.cn/meting/?server=netease&type=lrc&id=${encodeURIComponent(track.songid)}`;
    }
    if(!track.cover){
      track.cover=`https://api.qijieya.cn/meting/?server=netease&type=pic&id=${encodeURIComponent(track.songid)}`;
    }
  }

  if(track.audioUrl){
    const q=inferQualityFromUrl(track.audioUrl);
    track.quality=q.tag;
    track.qualityLabel=q.label;
    setTrackQualityOptions(track,[{
      url:track.audioUrl,
      label:q.label||'默认',
      tag:q.tag
    }]);
  }

  if(!track.lrc && track.lrcUrl){
    try{
      const lr=await appFetch(track.lrcUrl);
      const contentType=(lr.headers.get('content-type')||'').toLowerCase();
      if(contentType.includes('json')){
        const lj=await lr.json();
        track.lrc =
          (typeof lj === 'string' ? lj : null) ||
          lj?.lrc ||
          lj?.lyric ||
          lj?.data?.lrc ||
          lj?.data?.lyric ||
          (typeof lj?.data === 'string' ? lj.data : null) ||
          track.lrc ||
          null;
      }else{
        track.lrc=await lr.text();
      }
    }catch(e){
      console.warn('netease(qijieya meting) lyric fetch failed', e);
    }
  }

  track.detailsLoaded=true;
}

async function fetchQQDetails(track){
  const songId=(track.qqId||track.songid||'').toString().trim();
  if(!songId)return;
  const base='https://api.qijieya.cn/meting/?server=tencent';
  track.audioUrl=track.audioUrl||`${base}&type=url&id=${encodeURIComponent(songId)}`;
  track.lrcUrl=track.lrcUrl||`${base}&type=lrc&id=${encodeURIComponent(songId)}`;
  track.cover=track.cover||`${base}&type=pic&id=${encodeURIComponent(songId)}`;

  if(track.lrcUrl&&!track.lrc){
    try{
      const response=await appFetch(track.lrcUrl);
      if(response.ok)track.lrc=(await response.text()).trim()||null;
    }catch(error){console.warn('QQ lyric request failed',error);}
  }

  let metingAudioAvailable=false;
  try{
    const probe=await appFetch(track.audioUrl,{method:'HEAD'});
    const contentType=(probe.headers.get('content-type')||'').toLowerCase();
    metingAudioAvailable=probe.ok&&(contentType.startsWith('audio/')||contentType.includes('octet-stream'));
  }catch(error){console.warn('QQ playback probe failed',error);}

  if(!metingAudioAvailable){
    const query=[track.title,track.artist].filter(Boolean).join(' ');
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
    }
  }

  if(track.audioUrl){
    if(!track.qualityOptions?.length){
      setTrackQualityOptions(track,[{url:track.audioUrl,label:'默认',tag:null}]);
    }
    track.detailsLoaded=true;
  }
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

async function fetchKuwoDetails(track){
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

  const options=[...byLevel.values()].map(item=>{
    const bitrate=Number(item.bitrate)||0;
    const format=(item.format||'').toUpperCase();
    const label=format==='FLAC'||bitrate>=1000?'LOSSLESS':bitrate?`${bitrate}K ${format}`:(item.name||'默认');
    const tag=format==='FLAC'||bitrate>=1000?'lossless':bitrate?`${bitrate}k`:null;
    return {url:'',label,tag,level:item.level,bitrate,format};
  });
  const active=options[0];
  const resolved=await fetchKuwoAudio(track,active);
  active.url=resolved.url;
  applyKuwoActualQuality(active,resolved);
  track.qualityOptions=options;
  track.audioUrl=active.url;
  track.quality=active.tag;
  track.qualityLabel=active.label;
  track.detailsLoaded=true;
}

async function fetchJooxDetails(track){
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

async function fetchMusicFreeDetails(track){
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
  }).slice(0,6);
  const failures=[];
  const options=[];
  const startedAt=Date.now();
  const deadline=startedAt+75_000;
  let consecutiveFailures=0;
  // Several plugins mutate a shared media cache, so parallel quality requests
  // can make every result fail even though each quality works on its own.
  for(let index=0;index<requestedQualities.length;index++){
    const quality=requestedQualities[index];
    if(Date.now()>=deadline&&options.length)break;
    const attempts=index===0?2:1;
    let mediaOptions=[];
    for(let attempt=0;attempt<attempts&&!mediaOptions.length;attempt++){
      try{
        const remaining=deadline-Date.now();
        const timeout=Math.max(
          5_000,
          Math.min(index===0?45_000:25_000,remaining)
        );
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
  if(!track.lrc){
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
}

async function ensureTrackDetails(track,silent=false){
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
  if(track.detailsLoaded && track.audioUrl && (track.lrc || !track.lrcUrl || track.source==='qq')) return;
  if(!silent)dom.playerStatus.textContent=t('playerStatusLoading');
  if(track.source==='netease') await fetchNeteaseDetails(track);
  else if(track.source==='kuwo') await fetchKuwoDetails(track);
  else if(track.source==='joox') await fetchJooxDetails(track);
  else if(track.source==='musicfree') await fetchMusicFreeDetails(track);
  else await fetchQQDetails(track);
}

// ===================== 歌词处理 =====================
