/* Public source helpers shared by search, playback, and recovery. */
const NETEASE_MIRROR_API='https://music-api.gdstudio.xyz/api.php';
const NETEASE_MIRROR_CACHE_TTL=6*60*1000;
const NETEASE_MIRROR_CACHE_LIMIT=120;
const NETEASE_MIRROR_MIN_INTERVAL=350;
const neteaseMirrorCache=new Map();
let neteaseMirrorQueue=Promise.resolve();
let neteaseMirrorLastRequestAt=0;

function parsePublicMusicJson(response){
  const body=String(response?.body||'').trim();
  if(!body)return null;
  try{return JSON.parse(body);}catch(error){}
  const objectStart=body.indexOf('{');
  const objectEnd=body.lastIndexOf('}');
  if(objectStart>=0&&objectEnd>objectStart){
    try{return JSON.parse(body.slice(objectStart,objectEnd+1));}catch(error){}
  }
  const listStart=body.indexOf('[');
  const listEnd=body.lastIndexOf(']');
  if(listStart>=0&&listEnd>listStart){
    try{return JSON.parse(body.slice(listStart,listEnd+1));}catch(error){}
  }
  return null;
}

function publicMusicQuality(url,format,bitrate,provider){
  const extension=String(format||'').toLowerCase()||
    String(url||'').match(/\.([a-z0-9]+)(?:\?|$)/i)?.[1]?.toLowerCase()||'';
  const numeric=Number(bitrate)||0;
  if(extension==='flac'||numeric>=900){
    return {label:'LOSSLESS',tag:'lossless',format:'flac',bitrate:numeric||1000,provider};
  }
  if(numeric){
    return {label:`${numeric}K`,tag:`${numeric}k`,format:extension||'mp3',bitrate:numeric,provider};
  }
  return {label:'默认',tag:'normal',format:extension||'mp3',bitrate:0,provider};
}

function getCachedNeteaseMirror(id){
  const key=String(id||'').trim();
  const cached=key?neteaseMirrorCache.get(key):null;
  if(!cached)return null;
  if(Date.now()-cached.createdAt>NETEASE_MIRROR_CACHE_TTL){
    neteaseMirrorCache.delete(key);
    return null;
  }
  neteaseMirrorCache.delete(key);
  neteaseMirrorCache.set(key,cached);
  return cached.value;
}

function cacheNeteaseMirror(id,value){
  const key=String(id||'').trim();
  if(!key||!value)return;
  neteaseMirrorCache.delete(key);
  neteaseMirrorCache.set(key,{createdAt:Date.now(),value});
  while(neteaseMirrorCache.size>NETEASE_MIRROR_CACHE_LIMIT){
    neteaseMirrorCache.delete(neteaseMirrorCache.keys().next().value);
  }
}

function withNeteaseMirrorQueue(task){
  const run=neteaseMirrorQueue.then(task,task);
  neteaseMirrorQueue=run.catch(()=>{});
  return run;
}

async function waitNeteaseMirrorSlot(){
  const waitMs=Math.max(0,NETEASE_MIRROR_MIN_INTERVAL-(Date.now()-neteaseMirrorLastRequestAt));
  if(waitMs)await new Promise(resolve=>setTimeout(resolve,waitMs));
  neteaseMirrorLastRequestAt=Date.now();
}

async function resolveNeteaseMirrorAudio(id,options={}){
  const key=String(id||'').trim();
  if(!key)return null;
  const cached=getCachedNeteaseMirror(key);
  if(cached)return cached;
  return withNeteaseMirrorQueue(async()=>{
    const current=getCachedNeteaseMirror(key);
    if(current)return current;
    const attempts=options.fastPlayback===true?1:2;
    const timeoutMs=Math.max(1200,Number(options.timeoutMs)||(options.fastPlayback===true?3200:15000));
    for(let attempt=0;attempt<attempts;attempt++){
      await waitNeteaseMirrorSlot();
      try{
        const params=new URLSearchParams({types:'url',source:'netease',id:key,br:'999'});
        const response=await musicFreeHostRequest({
          url:`${NETEASE_MIRROR_API}?${params}`,
          method:'GET',
          timeoutMs,
          headers:{
            Referer:'https://music.gdstudio.xyz/',
            Origin:'https://music.gdstudio.xyz',
            Accept:'application/json, text/plain, */*'
          }
        });
        if(response.status===429||response.status===503){
          if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,1600*(attempt+1)));
          continue;
        }
        if(response.status>=400)continue;
        const payload=parsePublicMusicJson(response);
        const url=String(payload?.url||'').trim().replace(/^http:\/\//i,'https://');
        if(!/^https?:/i.test(url))continue;
        const rawBitrate=Number(payload?.br)||0;
        // Mirror servers report br as kbps (999/320) or bps (999000/320000);
        // normalize to kbps and trust the URL/type so a 320K MP3 fallback is
        // never mislabeled as lossless.
        const bitrate=rawBitrate>=10000?Math.round(rawBitrate/1000):rawBitrate;
        const format=String(payload?.type||'').toLowerCase()||
          (url.match(/\.(flac|mp3|m4a|aac|ogg|wav)(?:\?|$)/i)?.[1]||'').toLowerCase();
        const size=Number(payload?.size)||0;
        const quality=publicMusicQuality(url,format,bitrate,'GD 公开镜像');
        const result={url,...quality,size,from:'gdstudio',resolvedAt:Date.now()};
        cacheNeteaseMirror(key,result);
        return result;
      }catch(error){
        if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,1200));
      }
    }
    return null;
  });
}

async function resolveNeteaseOfficialAudio(id,options={}){
  const key=String(id||'').trim();
  if(!key)return null;
  const level=options.level||'exhigh';
  const encodeType=options.encodeType||'mp3';
  const params=new URLSearchParams({ids:`[${key}]`,level,encodeType});
  try{
    const response=await musicFreeHostRequest({
      url:`https://music.163.com/api/song/enhance/player/url/v1?${params}`,
      method:'GET',
      timeoutMs:Math.max(1200,Number(options.timeoutMs)||6500),
      headers:{Referer:'https://music.163.com/'}
    });
    if(response.status>=400)return null;
    const payload=parsePublicMusicJson(response);
    const item=Array.isArray(payload?.data)?payload.data[0]:null;
    const url=String(item?.url||'').trim().replace(/^http:\/\//i,'https://');
    if(!/^https?:/i.test(url))return null;
    const bitrate=Math.round((Number(item.br)||0)/1000)||(level==='standard'?128:320);
    const format=String(item.type||item.encodeType||encodeType||'mp3').toLowerCase();
    const quality=publicMusicQuality(url,format,bitrate,'网易云公开接口');
    return {url,...quality,size:Number(item.size)||0,from:'netease',resolvedAt:Date.now()};
  }catch(error){
    return null;
  }
}

async function resolveNeteasePlaybackOptions(id,options={}){
  const key=String(id||'').trim();
  if(!key)return [];
  const results=[];
  const seen=new Set();
  const append=item=>{
    if(!item?.url||seen.has(item.url))return;
    seen.add(item.url);
    results.push(item);
  };
  const fastPlayback=options.fastPlayback===true;

  append(await resolveNeteaseMirrorAudio(id,{
    fastPlayback,
    timeoutMs:fastPlayback?2600:15000
  }));
  if(!fastPlayback||!results.length){
    append(await resolveNeteaseOfficialAudio(id,{
      level:'exhigh',
      encodeType:'mp3',
      timeoutMs:fastPlayback?3000:6500
    }));
  }
  if(!fastPlayback){
    append(await resolveNeteaseOfficialAudio(id,{level:'standard',encodeType:'mp3',timeoutMs:5000}));
    const outer=`https://music.163.com/song/media/outer/url?id=${encodeURIComponent(id)}.mp3`;
    append({url:outer,label:'128K',tag:'128k',format:'mp3',bitrate:128,provider:'网易云外链'});
  }else if(!results.length){
    const outer=`https://music.163.com/song/media/outer/url?id=${encodeURIComponent(id)}.mp3`;
    append({url:outer,label:'128K',tag:'128k',format:'mp3',bitrate:128,provider:'网易云外链'});
  }
  return results;
}

