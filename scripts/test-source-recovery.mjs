import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';

const root=resolve(import.meta.dirname,'..');
const storage=new Map();
const sandbox={
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  URLSearchParams,
  TextEncoder,
  TextDecoder,
  Blob,
  URL,
  performance,
  navigator:{onLine:true,userAgent:'source-recovery-test'},
  localStorage:{
    getItem:key=>storage.get(String(key))??null,
    setItem:(key,value)=>storage.set(String(key),String(value)),
    removeItem:key=>storage.delete(String(key))
  },
  document:{
    body:{dataset:{}},
    hidden:false,
    getElementById:()=>null,
    addEventListener:()=>{},
    querySelector:()=>null,
    querySelectorAll:()=>[]
  }
};
sandbox.window=sandbox;
sandbox.globalThis=sandbox;
sandbox.requestAnimationFrame=()=>1;
sandbox.cancelAnimationFrame=()=>{};
sandbox.fetch=async()=>{throw new Error('Network is not available in this unit test');};
const context=vm.createContext(sandbox);
for(const path of ['js/app-state.js','js/app-foundation.js','js/app-music-sources.js','js/app-source-recovery.js']){
  vm.runInContext(await readFile(resolve(root,path),'utf8'),context,{filename:path});
}

const outcome=await vm.runInContext(`(async()=>{
  musicFreeSourceKey=track=>track.source==='musicfree'
    ?\`musicfree:\${track.musicFreePluginId||''}\`
    :String(track.source||'');
  normalizeMusicFreeHeaders=headers=>Object.fromEntries(
    Object.entries(headers||{}).filter(([key,value])=>key&&value!=null)
      .map(([key,value])=>[String(key),String(value)])
  );
  const kuwoParsed=JSON.parse(singleQuotedJsonToJson(
    extractRecoveryJsonArray("{'abslist':[{'SONGNAME':'晴天','DC_TARGETID':'42'}]}","abslist")
  ));
  const calls=[];
  const baseCandidate={
    source:'kuwo',uid:'kuwo-recovery-42',songid:'42',kuwoRid:'42',
    title:'失效收藏测试',artist:'测试歌手',duration:245,
    audioUrl:'https://example.test/recovered.mp3',
    audioHeaders:{Referer:'https://www.kuwo.cn/'},
    qualityOptions:[{url:'https://example.test/recovered.mp3',label:'320K',tag:'320k',headers:{}}],
    quality:'320k',qualityLabel:'320K',lrc:'[00:00.00]测试歌词'
  };
  resolveRecoverySource=async(track,source)=>{
    calls.push(source);
    return source==='kuwo'?{...baseCandidate,title:track.title,artist:track.artist,duration:track.duration}:null;
  };
  const favorite={
    uid:'favorite-broken',source:'qq',songid:'qq-old',title:'失效收藏测试',artist:'测试歌手',
    duration:245,favoritedAt:1001,playlistAddedAt:800,audioUrl:'https://old.test/broken.mp3'
  };
  const duplicate={
    uid:'favorite-broken',source:'qq',songid:'qq-old',title:'失效收藏测试',artist:'测试歌手',
    duration:245,favoritedAt:1001,playlistAddedAt:900,audioUrl:'https://old.test/broken.mp3'
  };
  state.favorites=[favorite];
  state.playlists=[{id:'p1',name:'测试歌单',tracks:[duplicate]}];
  state.trackMap=new Map([[favorite.uid,favorite]]);
  const recovered=await forceRefreshTrackSource(favorite,{force:true});
  const persisted=serializeTrack(favorite);
  const reloaded=deserializeTrack(persisted);

  const failedCalls=[];
  resolveRecoverySource=async(track,source)=>{failedCalls.push(source);return null;};
  const failing={
    uid:'favorite-still-broken',source:'qq',title:'全部失败保留原字段',artist:'测试歌手',
    songid:'keep-id',favoritedAt:2222,playlistAddedAt:3333,audioUrl:'https://old.test/keep.mp3'
  };
  const failedResult=await forceRefreshTrackSource(failing,{force:true});

  const retryCalls=[];
  resolveRecoverySource=async(track,source)=>{
    retryCalls.push(source);
    return source==='netease'?{...baseCandidate,source:'netease',uid:'netease-99',songid:'99'}:null;
  };
  const retryTrack={
    uid:'favorite-retry',source:'qq',title:'重试跳过失效源',artist:'测试歌手',songid:'qq-retry'
  };
  const retryState={failedSourceKeys:new Set(['qq']),recovering:false};
  const retryResult=await forceRefreshTrackSource(retryTrack,{force:true,retryState});

  return {
    kuwoParsed,calls,recovered:Boolean(recovered),favorite,duplicate,persisted,reloaded,
    failedCalls,failedResult:Boolean(failedResult),failing,retryCalls,retryResult:Boolean(retryResult),retryTrack
  };
})()`,context);

assert.equal(outcome.recovered,true,'recovery resolves a playable fallback');
assert.equal(outcome.kuwoParsed[0].SONGNAME,'晴天','Kuwo pseudo-JSON search responses are parsed without eval');
assert.equal(outcome.favorite.playbackSource,'kuwo');
assert.equal(outcome.favorite.fallbackSource.source,'kuwo');
assert.equal(outcome.favorite.favoritedAt,1001,'favorite timestamp survives source recovery');
assert.equal(outcome.favorite.playlistAddedAt,800,'entry timestamp survives source recovery');
assert.equal(outcome.duplicate.playbackSource,'kuwo','the same uid is synchronized across library copies');
assert.equal(outcome.duplicate.playlistAddedAt,900,'duplicate entry keeps its own timestamp');
assert.equal(outcome.persisted.audioUrl,null,'resolved CDN URLs are not persisted');
assert.equal(outcome.persisted.fallbackSource.source,'kuwo');
assert.equal(outcome.persisted.fallbackSource.kuwoRid,'42');
assert.equal(outcome.reloaded.fallbackSource.source,'kuwo','fallback identifiers survive a reload');
assert.deepEqual(outcome.persisted.favoritedAt,1001);
assert.deepEqual(outcome.persisted.playlistAddedAt,800);
assert.equal(outcome.failedResult,false);
assert.equal(outcome.failing.songid,'keep-id');
assert.equal(outcome.failing.favoritedAt,2222);
assert.equal(outcome.failing.playlistAddedAt,3333);
assert.equal(outcome.failing.audioUrl,'https://old.test/keep.mp3','a failed refresh does not destroy the last known URL');
assert.equal(outcome.retryCalls.includes('qq'),false,'automatic recovery skips the source that just failed');
assert.equal(outcome.retryResult,true);
assert.equal(outcome.retryTrack.playbackSource,'netease');
console.log('PASS source recovery, fallback persistence, library sync, and failed-source retry');
