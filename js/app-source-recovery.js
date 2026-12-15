/* Public-source fallback resolution for favorites and playlists.
 * Endpoint flow is adapted from RuiC-MusicDock (MIT). Only public,
 * no-login audio URLs are used; paid/account-only media is not bypassed.
 */
const SOURCE_RECOVERY_ORDER=['netease','kuwo','qq','kugou','joox','musicfree'];
const SOURCE_RECOVERY_CACHE_TTL=6*60*1000;
const sourceRecoveryPromises=new Map();
let sourceRecoveryManualBusy=false;

function recoverySourceKey(trackOrSource){
  const source=typeof trackOrSource==='string'
    ?trackOrSource
    :(trackOrSource?.playbackSource||trackOrSource?.source||'');
  if(source==='musicfree'){
    const pluginId=typeof trackOrSource==='string'
      ?''
      :(trackOrSource?.fallbackSource?.musicFreePluginId||trackOrSource?.musicFreePluginId||'');
    return `musicfree:${pluginId}`;
  }
  return String(source||'');
}

function recoverySourceName(source,track=null){
  if(source==='musicfree')return track?.musicFreeSourceName||track?.fallbackSource?.musicFreeSourceName||'MusicFree';
  if(source==='kugou')return '酷狗音乐';
  return sourceDisplayName(source,track);
}

function parseRecoveryJson(response){
  const body=String(response?.body||'').trim();
  if(!body)return null;
  try{return JSON.parse(body);}catch(error){}
  const start=body.indexOf('{');
  const end=body.lastIndexOf('}');
  if(start>=0&&end>start){
    try{return JSON.parse(body.slice(start,end+1));}catch(error){}
  }
  const listStart=body.indexOf('[');
  const listEnd=body.lastIndexOf(']');
  if(listStart>=0&&listEnd>listStart){
    try{return JSON.parse(body.slice(listStart,listEnd+1));}catch(error){}
  }
  return null;
}

function recoveryQuery(track){
  return [track?.title,sourceArtistForQuery(track)].filter(Boolean).join(' ').trim();
}

function recoveryDurationPenalty(track,candidate){
  const expected=trackDurationSeconds(track);
  const actual=trackDurationSeconds(candidate);
  if(!expected||!actual)return 0;
  const delta=Math.abs(expected-actual);
  if(delta<=3)return 4;
  if(delta<=8)return 2;
  if(delta>20)return -4;
  return 0;
}

function recoveryMatchScore(track,candidate){
  if(!track||!candidate)return -Infinity;
  const expectedTitle=normalizedTrackText(track.title);
  const actualTitle=normalizedTrackText(candidate.title);
  if(expectedTitle!==actualTitle){
    const decoded=decodeRecoveryText(candidate.title);
    if(/伴奏|ktv|cover|翻唱|片段|纯音乐|吉他|铃声|抖音/i.test(decoded))return -Infinity;
    const baseTitle=normalizedTrackText(decoded.split(/[（(\[【]/)[0]);
    if(!expectedTitle||baseTitle!==expectedTitle)return -Infinity;
  }
  const leftArtist=sourceArtistForQuery(track);
  const rightArtist=sourceArtistForQuery(candidate);
  const artistMatch=sameTrackRecording(track,candidate)||
    (!leftArtist||!rightArtist)||
    (leftArtist&&rightArtist&&(
      normalizedTrackText(leftArtist).includes(normalizedTrackText(rightArtist))||
      normalizedTrackText(rightArtist).includes(normalizedTrackText(leftArtist))
    ));
  if(!artistMatch)return -Infinity;
  return 10+recoveryDurationPenalty(track,candidate)+
    (candidate.cover?1:0)+(candidate.lrc?1:0);
}

function pickRecoveryMatch(track,candidates){
  return (Array.isArray(candidates)?candidates:[])
    .map(candidate=>({candidate,score:recoveryMatchScore(track,candidate)}))
    .filter(item=>Number.isFinite(item.score))
    .sort((left,right)=>right.score-left.score)[0]?.candidate||null;
}

async function searchNeteaseRecoveryTracks(track){
  const query=recoveryQuery(track);
  if(!query)return [];
  const body=new URLSearchParams({s:query,type:'1',limit:'12',offset:'0'}).toString();
  const response=await musicFreeHostRequest({
    url:'https://music.163.com/api/cloudsearch/pc',
    method:'POST',
    headers:{
      'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8',
      Referer:'https://music.163.com/'
    },
    body
  });
  if(response.status>=400)return [];
  const payload=parseRecoveryJson(response);
  const songs=Array.isArray(payload?.result?.songs)?payload.result.songs:[];
  return songs.map((song,index)=>{
    const id=String(song?.id||'').trim();
    if(!id)return null;
    const artists=(song.ar||song.artists||[]).map(item=>item?.name).filter(Boolean);
    const album=song.al||song.album||{};
    return {
      uid:`netease-${id}`,
      source:'netease',
      displayIndex:index+1,
      keyword:query,
      songid:id,
      title:song.name||'',
      artist:artists.join(' / '),
      album:album.name||'',
      duration:normalizeTrackDuration(song.dt||song.duration,true)||undefined,
      cover:album.picUrl||song.pic||null,
      lrc:null,
      lrcUrl:null,
      detailsLoaded:false
    };
  }).filter(Boolean);
}

function extractRecoveryJsonArray(text,marker){
  const markerIndex=text.indexOf(marker);
  if(markerIndex<0)return '';
  const start=text.indexOf('[',markerIndex);
  if(start<0)return '';
  let depth=0;
  let quote='';
  for(let index=start;index<text.length;index++){
    const char=text[index];
    if(quote){
      if(char==='\\'){index++;continue;}
      if(char===quote)quote='';
      continue;
    }
    if(char==="'"||char==='"'){quote=char;continue;}
    if(char==='[')depth++;
    else if(char===']'){
      depth--;
      if(depth===0)return text.slice(start,index+1);
    }
  }
  return '';
}

function singleQuotedJsonToJson(text){
  let output='';
  let inString=false;
  for(let index=0;index<text.length;index++){
    const char=text[index];
    if(inString){
      if(char==='\\'){
        const next=text[index+1];
        if(next==="'"){output+="'";index++;}
        else if(next==='"'){output+='\\"';index++;}
        else if(next==='\\'){output+='\\\\';index++;}
        else {output+='\\';}
        continue;
      }
      if(char==="'"){output+='"';inString=false;continue;}
      if(char==='"'){output+='\\"';continue;}
      output+=char;
      continue;
    }
    if(char==="'"){output+='"';inString=true;continue;}
    output+=char;
  }
  return output;
}

function decodeRecoveryText(value){
  const text=String(value||'').replace(/\\u([0-9a-f]{4})/gi,(_,hex)=>
    String.fromCharCode(parseInt(hex,16))
  );
  if(typeof document?.createElement!=='function')return text;
  const element=document.createElement('textarea');
  element.innerHTML=text;
  return element.value||element.textContent||text;
}

async function searchKuwoRecoveryTracks(track){
  const query=recoveryQuery(track);
  if(!query)return [];
  const params=new URLSearchParams({
    all:query,ft:'music',itemset:'web_2013',client:'kt',pn:'0',rn:'12',rformat:'json',encoding:'utf8'
  });
  const response=await musicFreeHostRequest({
    url:`https://search.kuwo.cn/r.s?${params}`,
    method:'GET',
    headers:{Referer:'https://www.kuwo.cn/'}
  });
  if(response.status>=400)return [];
  const arrayText=extractRecoveryJsonArray(String(response.body||''),"abslist");
  if(!arrayText)return [];
  let items;
  try{items=JSON.parse(singleQuotedJsonToJson(arrayText));}catch(error){return [];}
  return (Array.isArray(items)?items:[]).map((item,index)=>{
    const rid=String(item.DC_TARGETID||item.MUSICRID||'').replace(/^MUSIC_/,'').trim();
    if(!rid)return null;
    let cover=String(item.web_albumpic_short||item.PICPATH||'');
    if(cover&&!cover.startsWith('http'))cover=`https://img1.kuwo.cn/star/albumcover/${cover.replace(/^\//,'')}`;
    return {
      uid:`kuwo-${rid}`,
      source:'kuwo',
      displayIndex:index+1,
      keyword:query,
      songid:rid,
      kuwoRid:rid,
      title:decodeRecoveryText(item.SONGNAME||item.NAME||''),
      artist:decodeRecoveryText(item.ARTIST||''),
      album:decodeRecoveryText(item.ALBUM||''),
      duration:normalizeTrackDuration(item.DURATION)||undefined,
      cover:cover||null,
      lrc:null,
      lrcUrl:null,
      detailsLoaded:false,
      kuwoFormats:item.FORMATS||''
    };
  }).filter(Boolean);
}

async function searchQQRecoveryTracks(track){
  const query=recoveryQuery(track);
  if(!query)return [];
  const params=new URLSearchParams({
    p:'1',n:'12',w:query,format:'json',cr:'1'
  });
  const response=await musicFreeHostRequest({
    url:`https://c.y.qq.com/soso/fcgi-bin/client_search_cp?${params}`,
    method:'GET',
    headers:{Referer:'https://y.qq.com/'}
  });
  if(response.status>=400)return [];
  const payload=parseRecoveryJson(response);
  const songs=payload?.data?.song?.list||payload?.data?.body?.song?.list||[];
  return songs.map((song,index)=>{
    const mid=String(song.songmid||song.mid||'').trim();
    if(!mid)return null;
    const artists=(song.singer||[]).map(item=>item?.name).filter(Boolean);
    const albumMid=String(song.albummid||'').trim();
    return {
      uid:`qq-recovery-${mid}`,
      source:'qq',
      displayIndex:index+1,
      keyword:query,
      songid:mid,
      songMid:mid,
      qqId:mid,
      title:song.songname||song.title||'',
      artist:artists.join(' / '),
      album:song.albumname||'',
      duration:normalizeTrackDuration(song.interval)||undefined,
      cover:albumMid?`https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`:null,
      lrc:null,
      lrcUrl:null,
      detailsLoaded:false
    };
  }).filter(Boolean);
}

async function searchKugouRecoveryTracks(track){
  const query=recoveryQuery(track);
  if(!query)return [];
  const params=new URLSearchParams({
    keyword:query,page:'1',pagesize:'12',platform:'WebFilter',userid:'-1',
    clientver:'2000',iscorrection:'1',privilege_filter:'0',filter:'10',token:'',appid:'1014',signature:''
  });
  const response=await musicFreeHostRequest({
    url:`https://songsearch.kugou.com/song_search_v2?${params}`,
    method:'GET',
    headers:{Referer:'https://www.kugou.com/'}
  });
  if(response.status>=400)return [];
  const payload=parseRecoveryJson(response);
  const items=payload?.data?.lists||[];
  return items.map((item,index)=>{
    const hash=String(item.FileHash||item.EMixSongID||'').trim();
    if(!hash)return null;
    let cover=String(item.Image||'');
    if(cover.startsWith('//'))cover=`https:${cover}`;
    return {
      uid:`kugou-${hash}`,
      source:'kugou',
      displayIndex:index+1,
      keyword:query,
      songid:hash,
      kugouHash:hash,
      kugouAlbumId:item.AlbumID||null,
      title:item.SongName||'',
      artist:item.SingerName||'',
      album:item.AlbumName||'',
      duration:normalizeTrackDuration(item.Duration)||undefined,
      cover:cover||null,
      lrc:null,
      lrcUrl:null,
      detailsLoaded:false
    };
  }).filter(Boolean);
}

function normalizeRecoveryAudioUrl(value){
  const url=String(value||'').trim();
  if(!url)return '';
  return url.replace(/^http:\/\//i,'https://');
}

function audioMagicLooksValid(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<4)return false;
  const text=String.fromCharCode(...bytes.slice(0,16)).toLowerCase();
  if(text.startsWith('flac')||text.startsWith('ogg')||text.startsWith('id3')||text.startsWith('riff'))return true;
  if(text.slice(4,8)==='ftyp')return true;
  if(bytes[0]===0x30&&bytes[1]===0x26&&bytes[2]===0xb2&&bytes[3]===0x75)return true;
  if(bytes[0]===0xff&&(bytes[1]&0xf6)===0xf0)return true;
  if(bytes[0]===0xff&&(bytes[1]&0xe0)===0xe0)return true;
  return false;
}

async function probeRecoveryAudioUrl(rawUrl,headers={}){
  const url=normalizeRecoveryAudioUrl(rawUrl);
  if(!url)return {ok:false};
  let probeUrl=url;
  try{
    const target=musicFreePlaybackTarget(url,headers);
    probeUrl=target?.candidates?.[0]?.url||url;
  }catch(error){}
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try{
    const response=await window.fetch(probeUrl,{
      method:'GET',
      headers:{...headers,Range:'bytes=0-4095','Accept-Encoding':'identity'},
      redirect:'follow',
      cache:'no-store',
      signal:controller.signal
    });
    if(!response.ok&&response.status!==206)return {ok:false,status:response.status};
    const contentType=String(response.headers.get('content-type')||'').toLowerCase();
    if(/text\/html|application\/json|text\/plain|application\/xml/.test(contentType)){
      return {ok:false,status:response.status,reason:'not-audio'};
    }
    const buffer=await response.arrayBuffer();
    const bytes=new Uint8Array(buffer.slice(0,Math.min(buffer.byteLength,256)));
    if(!bytes.length)return {ok:false,status:response.status,reason:'empty-audio'};
    const preview=String.fromCharCode(...bytes.slice(0,128)).toLowerCase();
    if(preview.includes('<!doctype html')||preview.includes('<html')||preview.trimStart().startsWith('{'))return {ok:false,status:response.status,reason:'html-response'};
    const magic=audioMagicLooksValid(bytes);
    if(!magic&&!/audio\//.test(contentType)&&response.status!==206){
      return {ok:true,verified:false,status:response.status,contentType};
    }
    return {ok:true,verified:true,status:response.status,contentType};
  }catch(error){
    // Cross-origin media CDNs often reject probes while still accepting playback.
    if(error?.name==='AbortError')return {ok:false,reason:'probe-timeout'};
    return {ok:true,verified:false,reason:'probe-cors'};
  }finally{
    clearTimeout(timer);
  }
}

function recoveryQualityLabel(format,bitrate){
  const ext=String(format||'').toLowerCase();
  const numeric=Number(bitrate)||0;
  if(ext==='flac'||numeric>=900)return {tag:'lossless',label:'LOSSLESS'};
  if(numeric)return {tag:`${numeric}k`,label:`${numeric}K`};
  return {tag:'normal',label:'默认'};
}

async function withRecoveryAudioCandidate(candidate,url,headers,label,tag){
  const normalized=normalizeRecoveryAudioUrl(url);
  if(!normalized)return null;
  const probe=await probeRecoveryAudioUrl(normalized,headers);
  if(!probe.ok)return null;
  const option={url:normalized,headers:normalizeMusicFreeHeaders(headers),label:label||'默认',tag:tag||null};
  return {
    ...candidate,
    audioUrl:normalized,
    audioHeaders:option.headers,
    qualityOptions:[option],
    quality:option.tag,
    qualityLabel:option.label,
    detailsLoaded:true,
    recoveryVerified:Boolean(probe.verified)
  };
}

async function resolveNeteaseLosslessMirror(candidate){
  const id=String(candidate.songid||'').trim();
  if(!id)return null;
  const mirror=await resolveNeteaseMirrorAudio(id,{timeoutMs:12000});
  if(!mirror?.url)return null;
  return await withRecoveryAudioCandidate(
    candidate,mirror.url,{'User-Agent':'Mozilla/5.0'},mirror.label,mirror.tag
  );
}

async function resolveNeteaseRecovery(candidate){
  const id=String(candidate?.songid||'').trim();
  if(!id)return null;
  const mirror=await resolveNeteaseLosslessMirror(candidate);
  if(mirror)return mirror;
  const headers={Referer:'https://music.163.com/'};
  const official=await resolveNeteaseOfficialAudio(id,{level:'exhigh',encodeType:'mp3'});
  if(official?.url){
    const resolved=await withRecoveryAudioCandidate(
      candidate,official.url,headers,official.label,official.tag
    );
    if(resolved)return resolved;
  }

  const outer=`https://music.163.com/song/media/outer/url?id=${encodeURIComponent(id)}.mp3`;
  return await withRecoveryAudioCandidate(candidate,outer,headers,'128K','128k');
}

async function resolveQQPublicRecovery(candidate){
  const mid=String(candidate?.songMid||candidate?.qqId||candidate?.songid||'').trim();
  if(!mid)return null;
  const filenames=[
    [`F000${mid}${mid}.flac`,'LOSSLESS','lossless'],
    [`M800${mid}${mid}.mp3`,'320K','320k'],
    [`M500${mid}${mid}.mp3`,'128K','128k']
  ];
  const headers={Referer:'https://y.qq.com/'};
  for(const [filename,label,tag] of filenames){
    const payload={
      req_0:{
        module:'vkey.GetVkeyServer',
        method:'CgiGetVkey',
        param:{
          guid:'10000',songmid:[mid],songtype:[0],uin:'0',loginflag:1,platform:'20',filename:[filename]
        }
      }
    };
    try{
      const params=new URLSearchParams({format:'json',data:JSON.stringify(payload)});
      const response=await musicFreeHostRequest({
        url:`https://u.y.qq.com/cgi-bin/musicu.fcg?${params}`,
        method:'GET',
        headers
      });
      if(response.status>=400)continue;
      const data=parseRecoveryJson(response);
      const info=data?.req_0?.data?.midurlinfo?.[0]||{};
      let purl=String(info.purl||'').trim();
      if(!purl)continue;
      // Keep recovery URL resolution in sync with resolveQQVkeyQuality:
      // normalize protocol-relative purl/sip and always land on https.
      if(purl.startsWith('//'))purl=`https:${purl}`;
      if(!/^https?:/i.test(purl)){
        let sip=String(data?.req_0?.data?.sip?.[0]||'').trim();
        if(sip.startsWith('//'))sip=`https:${sip}`;
        sip=sip.replace(/\/$/,'');
        if(sip)purl=`${sip}/${purl.replace(/^\//,'')}`;
      }
      purl=purl.replace(/^http:\/\//i,'https://');
      if(!/^https:\/\//i.test(purl))continue;
      const resolved=await withRecoveryAudioCandidate(candidate,purl,headers,label,tag);
      if(resolved)return resolved;
    }catch(error){}
  }
  return null;
}

async function resolveQQRecovery(candidate){
  const direct=await resolveQQPublicRecovery(candidate);
  if(direct)return direct;
  const metingId=String(candidate?.qqId||candidate?.songid||'').trim();
  if(!metingId)return null;
  const base='https://api.qijieya.cn/meting/?server=tencent';
  const audioUrl=`${base}&type=url&id=${encodeURIComponent(metingId)}`;
  const resolved=await withRecoveryAudioCandidate(candidate,audioUrl,{Referer:'https://y.qq.com/'},'默认',null);
  if(resolved)return resolved;
  try{
    const details={...candidate};
    await fetchQQDetails(details);
    if(details.audioUrl){
      return await withRecoveryAudioCandidate(
        {...candidate,...details},details.audioUrl,details.audioHeaders||{},details.qualityLabel||'默认',details.quality
      );
    }
  }catch(error){}
  return null;
}

async function resolveKuwoPublicRecovery(candidate){
  const rid=String(candidate?.kuwoRid||candidate?.songid||'').trim();
  if(!rid)return null;
  const sourceApp='kwplayer_ar_5.1.0.0_B_jiakong_vh.apk';
  for(const [br,label,tag] of [
    ['2000kflac','LOSSLESS','lossless'],
    ['320kmp3','320K','320k'],
    ['128kmp3','128K','128k']
  ]){
    try{
      const params=new URLSearchParams({
        f:'web',source:sourceApp,type:'convert_url_with_sign',br,rid
      });
      const response=await musicFreeHostRequest({
        url:`https://mobi.kuwo.cn/mobi.s?${params}`,
        method:'GET',
        headers:{'User-Agent':'okhttp/3.10.0',Referer:'https://www.kuwo.cn/'}
      });
      if(response.status>=400)continue;
      const payload=parseRecoveryJson(response);
      const data=payload?.data||payload;
      const url=normalizeRecoveryAudioUrl(data?.url);
      if(!url)continue;
      let format=String(data?.format||'').toLowerCase();
      if(!['mp3','flac','m4a','aac','ogg','wav'].includes(format))format=url.includes('.flac')?'flac':'mp3';
      let bitrate=Math.round(Number(data?.bitrate)||0);
      if(bitrate>1000)bitrate=format==='mp3'?320:0;
      if(br==='2000kflac'&&format!=='flac')continue;
      const q=recoveryQualityLabel(format,bitrate);
      const resolved=await withRecoveryAudioCandidate(candidate,url,{Referer:'https://www.kuwo.cn/'},q.label||label,q.tag||tag);
      if(resolved)return resolved;
    }catch(error){}
  }
  try{
    const details={...candidate};
    await fetchKuwoDetails(details);
    if(details.audioUrl){
      return await withRecoveryAudioCandidate(
        {...candidate,...details},details.audioUrl,details.audioHeaders||{},details.qualityLabel||'默认',details.quality
      );
    }
  }catch(error){}
  return null;
}

async function resolveKugouRecovery(candidate){
  const hash=String(candidate?.kugouHash||candidate?.songid||'').trim();
  if(!hash)return null;
  try{
    const params=new URLSearchParams({cmd:'playInfo',hash});
    const response=await musicFreeHostRequest({
      url:`https://m.kugou.com/app/i/getSongInfo.php?${params}`,
      method:'GET',
      headers:{Referer:'https://m.kugou.com/'}
    });
    if(response.status>=400)return null;
    const payload=parseRecoveryJson(response);
    const url=normalizeRecoveryAudioUrl(payload?.url);
    if(!url)return null;
    const format=payload?.extName||'mp3';
    const bitrate=Number(payload?.bitRate)||0;
    const q=recoveryQualityLabel(format,bitrate);
    return await withRecoveryAudioCandidate(
      candidate,url,{Referer:'https://m.kugou.com/'},q.label,q.tag
    );
  }catch(error){
    return null;
  }
}

async function resolveJooxRecovery(candidate){
  try{
    const details={...candidate};
    await fetchJooxDetails(details);
    if(!details.audioUrl)return null;
    return await withRecoveryAudioCandidate(
      details,details.audioUrl,details.audioHeaders||{},details.qualityLabel||'默认',details.quality
    );
  }catch(error){
    return null;
  }
}

async function resolveMusicFreeRecovery(track,retryState,seedCandidate=null){
  if(!installedMusicFreePlugins().length)return null;
  const excluded=retryState?.failedSourceKeys||new Set();
  const candidate=seedCandidate||await findTrackOnSource(track,'musicfree',{
    accept:item=>!excluded.has(musicFreeSourceKey(item))
  });
  if(!candidate)return null;
  try{
    const details={...candidate};
    await fetchMusicFreeDetails(details);
    for(const option of details.qualityOptions||[]){
      if(!option?.url)continue;
      const probe=await probeRecoveryAudioUrl(option.url,option.headers||{});
      if(!probe.ok)continue;
      const resolved={
        ...details,
        audioUrl:option.url,
        audioHeaders:normalizeMusicFreeHeaders(option.headers||{}),
        quality:option.tag||details.quality,
        qualityLabel:option.label||details.qualityLabel,
        qualityOptions:[option,...(details.qualityOptions||[]).filter(item=>item!==option)],
        recoveryVerified:Boolean(probe.verified)
      };
      return resolved;
    }
  }catch(error){}
  return null;
}

function rankRecoveryMatches(track,candidates,limit=3){
  return (Array.isArray(candidates)?candidates:[])
    .map(candidate=>({candidate,score:recoveryMatchScore(track,candidate)}))
    .filter(item=>Number.isFinite(item.score))
    .sort((left,right)=>right.score-left.score)
    .slice(0,limit)
    .map(item=>item.candidate);
}

function recoverySeedForSource(track,source){
  const fallback=track?.fallbackSource;
  if(fallback?.source===source){
    return {
      ...track,
      ...fallback,
      source,
      uid:fallback.uid||track.uid,
      title:track.title||fallback.title||'',
      artist:track.artist||fallback.artist||'',
      album:track.album||fallback.album||'',
      duration:trackDurationSeconds(track)||fallback.duration
    };
  }
  if(source!==track?.source&&source!==track?.playbackSource)return null;
  if(source==='netease'&&track.songid)return {...track,source};
  if(source==='qq'&&(track.songMid||track.qqId||track.songid))return {...track,source};
  if(source==='kuwo'&&(track.kuwoRid||track.songid))return {...track,source,kuwoRid:track.kuwoRid||track.songid};
  if(source==='musicfree'&&track.musicFreePluginId&&track.musicFreeItem)return {...track,source};
  if(source==='kugou'&&track.kugouHash)return {...track,source};
  return null;
}

async function searchRecoveryCandidates(track,source,retryState){
  if(source==='netease'){
    const direct=rankRecoveryMatches(track,await searchNeteaseRecoveryTracks(track));
    if(direct.length)return direct;
  }
  if(source==='qq'){
    const direct=rankRecoveryMatches(track,await searchQQRecoveryTracks(track));
    if(direct.length)return direct;
  }
  if(source==='kuwo'){
    const direct=rankRecoveryMatches(track,await searchKuwoRecoveryTracks(track));
    if(direct.length)return direct;
  }
  if(source==='kugou'){
    return rankRecoveryMatches(track,await searchKugouRecoveryTracks(track));
  }
  const excluded=retryState?.failedSourceKeys||new Set();
  const match=await findTrackOnSource(track,source,{
    accept:item=>!excluded.has(musicFreeSourceKey(item))
  });
  return match?[match]:[];
}

async function resolveRecoverySource(track,source,retryState){
  const seed=recoverySeedForSource(track,source);
  let candidates=seed?[seed]:[];
  if(!candidates.length){
    try{candidates=await searchRecoveryCandidates(track,source,retryState);}catch(error){}
  }
  for(const candidate of candidates.slice(0,3)){
    let resolved=null;
    if(source==='netease')resolved=await resolveNeteaseRecovery(candidate);
    else if(source==='qq')resolved=await resolveQQRecovery(candidate);
    else if(source==='kuwo')resolved=await resolveKuwoPublicRecovery(candidate);
    else if(source==='kugou')resolved=await resolveKugouRecovery(candidate);
    else if(source==='joox')resolved=await resolveJooxRecovery(candidate);
    else if(source==='musicfree')resolved=await resolveMusicFreeRecovery(track,retryState,candidate);
    if(resolved?.audioUrl)return resolved;
  }
  return null;
}

function recoverySourceOrder(track,retryState){
  const order=[
    track?.source,
    track?.playbackSource,
    track?.fallbackSource?.source,
    ...SOURCE_RECOVERY_ORDER
  ].filter((source,index,list)=>source&&source!=='local'&&list.indexOf(source)===index);
  const excluded=retryState?.failedSourceKeys||new Set();
  return order.filter(source=>{
    const key=source==='musicfree'
      ?`musicfree:${track?.fallbackSource?.musicFreePluginId||track?.musicFreePluginId||''}`
      :source;
    return !excluded.has(key);
  });
}

function sourceRecoveryFallbackSnapshot(candidate){
  const keys=[
    'source','uid','title','artist','album','duration','cover','songid','songMid','qqId','keyword',
    'displayIndex','kuwoRid','kuwoQualities','musicFreePluginId','musicFreeSourceName','musicFreeItem',
    'kugouHash','kugouAlbumId'
  ];
  const snapshot={resolvedAt:Date.now()};
  keys.forEach(key=>{
    const value=candidate?.[key];
    if(value!==undefined&&value!==null&&value!=='')snapshot[key]=value;
  });
  return snapshot;
}

function cloneRecoveryValue(value){
  if(value===null||value===undefined||typeof value!=='object')return value;
  try{return JSON.parse(JSON.stringify(value));}catch(error){return value;}
}

function syncRecoveredTrackCopies(sourceTrack,fields){
  if(!sourceTrack?.uid)return;
  const tracks=[...state.favorites,...state.playlists.flatMap(playlist=>playlist.tracks||[])];
  for(const track of tracks){
    if(track?.uid!==sourceTrack.uid||track===sourceTrack)continue;
    Object.entries(fields).forEach(([key,value])=>{
      track[key]=cloneRecoveryValue(value);
    });
  }
  if(state.trackMap.has(sourceTrack.uid))state.trackMap.set(sourceTrack.uid,sourceTrack);
}

function applyRecoveredTrackSource(track,candidate){
  if(!track||!candidate?.audioUrl)return null;
  const endpointSource=candidate.source||track.source;
  const fallbackUsed=endpointSource!==track.source;
  const options=(candidate.qualityOptions||[{
    url:candidate.audioUrl,
    headers:candidate.audioHeaders||{},
    label:candidate.qualityLabel||'默认',
    tag:candidate.quality||null
  }]).filter(option=>option?.url);
  const fields={
    audioUrl:candidate.audioUrl,
    audioHeaders:normalizeMusicFreeHeaders(candidate.audioHeaders||options[0]?.headers||{}),
    qualityOptions:options,
    quality:candidate.quality||options[0]?.tag||null,
    qualityLabel:candidate.qualityLabel||options[0]?.label||'默认',
    playbackSource:endpointSource,
    playbackSourceLabel:recoverySourceName(endpointSource,candidate),
    detailsLoaded:true,
    fastPlaybackDetails:false
  };
  if(candidate.lrc&&!track.lrc)fields.lrc=candidate.lrc;
  if(candidate.cover&&!track.cover)fields.cover=candidate.cover;
  if(candidate.album&&!track.album)fields.album=candidate.album;
  if(candidate.duration&&!trackDurationSeconds(track))fields.duration=candidate.duration;
  if(fallbackUsed){
    fields.fallbackSource=sourceRecoveryFallbackSnapshot(candidate);
    fields.fallbackResolvedAt=fields.fallbackSource.resolvedAt;
  }else{
    fields.fallbackSource=null;
    fields.fallbackResolvedAt=null;
  }
  Object.assign(track,fields);
  syncRecoveredTrackCopies(track,fields);
  if(typeof cachePlaybackResolution==='function')cachePlaybackResolution(track);
  saveLibraryToStorage();
  return fields;
}

async function forceRefreshTrackSource(track,options={}){
  if(!track||track.source==='local')return null;
  if(typeof invalidatePlaybackResolution==='function')invalidatePlaybackResolution(track);
  const key=String(track.uid||`${track.source}:${track.title}:${track.artist}`);
  if(sourceRecoveryPromises.has(key))return await sourceRecoveryPromises.get(key);
  const task=(async()=>{
    const sources=recoverySourceOrder(track,options.retryState);
    for(const source of sources){
      if(options.retryState?.failedSourceKeys?.has(source))continue;
      try{
        const candidate=await resolveRecoverySource(track,source,options.retryState);
        if(!candidate?.audioUrl)continue;
        const candidateKey=musicFreeSourceKey(candidate);
        if(options.retryState?.failedSourceKeys?.has(candidateKey))continue;
        applyRecoveredTrackSource(track,candidate);
        return candidate;
      }catch(error){
        console.warn(`source recovery failed: ${source}`,error);
      }
    }
    return null;
  })();
  sourceRecoveryPromises.set(key,task);
  try{return await task;}
  finally{sourceRecoveryPromises.delete(key);}
}

async function forceRefreshActiveTrackSource(){
  const track=activeMenuTrack;
  if(!track||sourceRecoveryManualBusy)return;
  closeTrackActions();
  if(track.source==='local'){
    showToast('本地歌曲无需联网刷新音源');
    return;
  }
  sourceRecoveryManualBusy=true;
  showToast('正在联网刷新音源…');
  try{
    const recovered=await forceRefreshTrackSource(track,{force:true,reason:'manual'});
    if(!recovered){
      showToast('所有公开音源均未找到可播放版本');
      return;
    }
    const label=recoverySourceName(recovered.source,recovered);
    showToast(`音源已刷新：${label}`);
    if(state.currentTrack?.uid===track.uid&&state.isPlaying){
      await playTrack(track,state.playContext);
    }
  }finally{
    sourceRecoveryManualBusy=false;
  }
}
