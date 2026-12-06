/* Settings, backgrounds, audio effects, and native playback bridge. */
function saveAppSettings(){
  try{localStorage.setItem(APP_SETTINGS_KEY,JSON.stringify(appSettings));}catch(e){}
}

function normalizeBackgroundMeta(meta){
  const clampPercentage=value=>{
    const number=Number(value);
    return Number.isFinite(number)?Math.max(0,Math.min(100,number)):50;
  };
  return {
    zoom:Math.max(1,Math.min(3,Number(meta?.zoom)||1)),
    sizeMode:meta?.sizeMode==='width'?'width':'height',
    positionX:clampPercentage(meta?.positionX),
    positionY:clampPercentage(meta?.positionY),
    name:typeof meta?.name==='string'?meta.name:'',
    type:typeof meta?.type==='string'?meta.type:'',
    animated:Boolean(meta?.animated)
  };
}

function normalizeBackgroundTarget(target){
  return target==='player'?'player':'home';
}

function currentBackgroundTarget(){
  return normalizeBackgroundTarget(document.body.dataset.view);
}

function backgroundModeFor(target){
  const page=normalizeBackgroundTarget(target);
  return ['gradient','image'].includes(appSettings.backgroundModes[page])
    ?appSettings.backgroundModes[page]
    :'gradient';
}

function backgroundFlowFor(target){
  return Boolean(appSettings.colorFlows[normalizeBackgroundTarget(target)]);
}

function solidBackgroundFor(target){
  const color=appSettings.solidColors[normalizeBackgroundTarget(target)];
  return /^#[0-9a-f]{6}$/i.test(color||'')?color:'#f1ecef';
}

function backgroundUrlFor(target){
  const page=normalizeBackgroundTarget(target);
  return backgroundObjectUrls.get(page)||appSettings.backgroundImages[page]||'';
}

function hasBackgroundImage(target){
  return Boolean(backgroundUrlFor(target));
}

function renderBackgroundTargetUI(){
  const target=normalizeBackgroundTarget(appSettings.backgroundTarget);
  const mode=backgroundModeFor(target);
  document.querySelectorAll('[data-bg-target]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.bgTarget===target));
  });
  document.querySelectorAll('[data-bg-mode]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.bgMode===mode));
  });
  const flowToggle=$('setting-color-flow');
  if(flowToggle)flowToggle.checked=backgroundFlowFor(target);
  const solidInput=$('solid-background-color');
  if(solidInput)solidInput.value=solidBackgroundFor(target);
  const solidRow=$('solid-bg-row');
  if(solidRow)solidRow.hidden=mode!=='solid';
  const imageRow=$('image-bg-row');
  if(imageRow)imageRow.hidden=mode!=='image';
  const positionRow=$('image-bg-position-row');
  if(positionRow)positionRow.hidden=mode!=='image';
  const targetRow=$('image-bg-target-row');
  if(targetRow)targetRow.hidden=false;
  const clearButton=$('background-image-clear');
  if(clearButton)clearButton.disabled=!hasBackgroundImage(target);
  const meta=normalizeBackgroundMeta(appSettings.backgroundMeta[target]);
  const positionInput=$('background-position-y');
  if(positionInput)positionInput.value=String(Math.round(meta.positionY));
  const positionValue=$('background-position-y-value');
  if(positionValue)positionValue.textContent=`${Math.round(meta.positionY)}%`;
  const label=$('background-image-label');
  if(label){
    const slot=target==='player'?'播放器底图':'主页底图';
    label.textContent=meta.name?`${slot} · ${meta.name}`:`${slot} · 尚未导入`;
  }
}

function applyActiveBackground(){
  const target=currentBackgroundTarget();
  const mode=backgroundModeFor(target);
  const url=backgroundUrlFor(target);
  const meta=normalizeBackgroundMeta(appSettings.backgroundMeta[target]);
  document.body.dataset.background=mode;
  document.body.dataset.colorFlow=backgroundFlowFor(target)?'true':'false';
  document.body.style.setProperty('--solid-bg-color',solidBackgroundFor(target));
  if(mode==='image'&&url){
    document.body.style.setProperty('--background-image',`url("${url.replace(/"/g,'%22')}")`);
    document.body.style.setProperty('--background-position',`${meta.positionX}% ${meta.positionY}%`);
    document.body.style.setProperty('--background-size',meta.sizeMode==='width'
      ?`${Math.max(100,meta.zoom*100)}% auto`
      :`auto ${Math.max(100,meta.zoom*100)}%`);
    document.body.dataset.backgroundEmpty='false';
  }else{
    document.body.style.removeProperty('--background-image');
    document.body.style.removeProperty('--background-position');
    document.body.style.removeProperty('--background-size');
    document.body.dataset.backgroundEmpty='true';
  }
}

async function restoreBackgroundAssets(){
  for(const target of ['home','player']){
    const key=appSettings.backgroundAssets[target];
    if(!key)continue;
    const blob=await readLocalFile(key);
    if(!blob)continue;
    const previous=backgroundObjectUrls.get(target);
    if(previous)URL.revokeObjectURL(previous);
    backgroundObjectUrls.set(target,URL.createObjectURL(blob));
  }
}

function setBackgroundTarget(target){
  appSettings.backgroundTarget=normalizeBackgroundTarget(target);
  renderBackgroundTargetUI();
  saveAppSettings();
}

function updateHueWheel(){
  const wheel=$('hue-wheel');
  if(!wheel)return;
  wheel.style.setProperty('--hue-angle',`${appSettings.hue}deg`);
  wheel.setAttribute('aria-valuenow',String(appSettings.hue));
  document.body.style.setProperty('--theme-hue',String(appSettings.hue));
  document.body.style.setProperty('--gradient-hue-shift',`${appSettings.hue-334}deg`);
}

function setHue(value,save=true){
  appSettings.hue=((Math.round(value)%360)+360)%360;
  updateHueWheel();
  if(save)saveAppSettings();
}

function applyGradientColors(save=true){
  appSettings.gradientColors.forEach((color,index)=>{
    document.body.style.setProperty(`--gradient-color-${index+1}`,color);
    const input=$(`gradient-color-${index+1}`);
    if(input)input.value=color;
  });
  if(save)saveAppSettings();
}

function applyWaveformColor(save=true){
  if(!/^#[0-9a-f]{6}$/i.test(appSettings.waveformColor||''))appSettings.waveformColor='#ffffff';
  document.documentElement.style.setProperty('--waveform-bar-color',appSettings.waveformColor);
  const input=$('waveform-color');
  if(input)input.value=appSettings.waveformColor;
  if(save)saveAppSettings();
}

function isWhiteLikeLyricColor(color){
  const match=String(color||'').match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if(!match)return false;
  const channels=match.slice(1).map(value=>parseInt(value,16));
  return channels.every(value=>value>=240);
}

function applyLyricColors(save=true){
  if(
    !/^#[0-9a-f]{6}$/i.test(appSettings.unplayedLyricColor||'') ||
    isWhiteLikeLyricColor(appSettings.unplayedLyricColor)
  ){
    appSettings.unplayedLyricColor='#9d98a0';
  }
  if(
    !/^#[0-9a-f]{6}$/i.test(appSettings.playedLyricColor||'') ||
    isWhiteLikeLyricColor(appSettings.playedLyricColor)
  ){
    appSettings.playedLyricColor='#17151a';
    appSettings.playedLyricColorCustomized=false;
  }
  document.documentElement.style.setProperty('--lyric-unplayed-color',appSettings.unplayedLyricColor);
  document.documentElement.style.setProperty('--lyric-played-color',appSettings.playedLyricColor);
  const unplayedInput=$('unplayed-lyric-color');
  if(unplayedInput)unplayedInput.value=appSettings.unplayedLyricColor;
  const playedInput=$('played-lyric-color');
  if(playedInput)playedInput.value=appSettings.playedLyricColor;
  applyFloatingLyricsColorVars();
  if(save)saveAppSettings();
}

function applyWaveformBroken(save=true){
  appSettings.waveformBroken=Boolean(appSettings.waveformBroken);
  document.body.dataset.waveformBroken=String(appSettings.waveformBroken);
  const toggle=$('setting-waveform-broken');
  if(toggle)toggle.checked=appSettings.waveformBroken;
  setupCoverWaveform(true);
  requestAnimationFrame(positionCoverWaveform);
  if(save)saveAppSettings();
}

function resetGradientColors(){
  appSettings.gradientColors=['#f2dfe7','#e1edf5','#f2e2eb'];
  setTheme('orchid');
  applyGradientColors(false);
  saveAppSettings();
}

function setTheme(theme){
  const presets={orchid:334,citrus:28,lagoon:168};
  if(!(theme in presets))theme='orchid';
  document.body.dataset.theme=theme;
  setHue(presets[theme],false);
  document.querySelectorAll('.theme-swatch').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.theme===theme));
  });
  try{localStorage.setItem('musicsquare-theme',theme);}catch(e){}
  saveAppSettings();
}

function setMaterialStyle(style,save=true){
  if(!['liquid','glass'].includes(style))style='glass';
  appSettings.materialStyle=style;
  document.body.dataset.materialStyle=style;
  document.querySelectorAll('[data-material-style]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.materialStyle===style));
  });
  if(save)saveAppSettings();
}

function setColorFlow(enabled,save=true,target=appSettings.backgroundTarget){
  const page=normalizeBackgroundTarget(target);
  appSettings.colorFlows[page]=Boolean(enabled);
  if(page===currentBackgroundTarget()){
    document.body.dataset.colorFlow=backgroundFlowFor(page)?'true':'false';
    applyActiveBackground();
  }
  const toggle=$('setting-color-flow');
  if(toggle&&page===normalizeBackgroundTarget(appSettings.backgroundTarget)){
    toggle.checked=backgroundFlowFor(page);
  }
  if(save)saveAppSettings();
}

function loadAppSettings(){
  try{
    const saved=JSON.parse(localStorage.getItem(APP_SETTINGS_KEY)||'{}');
    if(Number.isFinite(saved.hue))appSettings.hue=((Math.round(saved.hue)%360)+360)%360;
    if(Array.isArray(saved.gradientColors)&&saved.gradientColors.length===3){
      appSettings.gradientColors=saved.gradientColors.map((color,index)=>
        /^#[0-9a-f]{6}$/i.test(color)?color:appSettings.gradientColors[index]);
    }
    if(/^#[0-9a-f]{6}$/i.test(saved.waveformColor||''))appSettings.waveformColor=saved.waveformColor;
    if(typeof saved.waveformBroken==='boolean')appSettings.waveformBroken=saved.waveformBroken;
    if(/^#[0-9a-f]{6}$/i.test(saved.unplayedLyricColor||'')){
      appSettings.unplayedLyricColor=saved.unplayedLyricColor;
    }else if(/^#[0-9a-f]{6}$/i.test(saved.floatingLyricsStartColor||'')){
      appSettings.unplayedLyricColor=saved.floatingLyricsStartColor;
    }
    if(/^#[0-9a-f]{6}$/i.test(saved.playedLyricColor||''))appSettings.playedLyricColor=saved.playedLyricColor;
    if(typeof saved.playedLyricColorCustomized==='boolean'){
      appSettings.playedLyricColorCustomized=saved.playedLyricColorCustomized;
    }
    if(saved.colorFlows&&typeof saved.colorFlows==='object'){
      for(const target of ['home','player']){
        if(typeof saved.colorFlows[target]==='boolean')appSettings.colorFlows[target]=saved.colorFlows[target];
      }
    }else if(typeof saved.colorFlow==='boolean'){
      appSettings.colorFlows.home=saved.colorFlow;
      appSettings.colorFlows.player=saved.colorFlow;
    }
    if(typeof saved.rainEffect==='boolean')appSettings.rainEffect=saved.rainEffect;
    if(['dense','light'].includes(saved.rainDensity))appSettings.rainDensity=saved.rainDensity;
    if(typeof saved.rainUnderlay==='boolean')appSettings.rainUnderlay=saved.rainUnderlay;
    if(Number.isFinite(saved.lyricsFontSize))appSettings.lyricsFontSize=Math.max(12,Math.min(32,Math.round(saved.lyricsFontSize)));
    if(saved.backgroundModes&&typeof saved.backgroundModes==='object'){
      for(const target of ['home','player']){
        if(['gradient','image'].includes(saved.backgroundModes[target])){
          appSettings.backgroundModes[target]=saved.backgroundModes[target];
        }
      }
    }else if(['gradient','image'].includes(saved.backgroundMode)){
      appSettings.backgroundModes.home=saved.backgroundMode;
      appSettings.backgroundModes.player=saved.backgroundMode;
    }
    if(saved.solidColors&&typeof saved.solidColors==='object'){
      for(const target of ['home','player']){
        if(/^#[0-9a-f]{6}$/i.test(saved.solidColors[target]||''))appSettings.solidColors[target]=saved.solidColors[target];
      }
    }else if(/^#[0-9a-f]{6}$/i.test(saved.solidColor||'')){
      appSettings.solidColors.home=saved.solidColor;
      appSettings.solidColors.player=saved.solidColor;
    }
    if(saved.backgroundImages&&typeof saved.backgroundImages==='object'){
      for(const target of ['home','player']){
        if(typeof saved.backgroundImages[target]==='string')appSettings.backgroundImages[target]=saved.backgroundImages[target];
      }
    }
    if(saved.backgroundAssets&&typeof saved.backgroundAssets==='object'){
      for(const target of ['home','player']){
        if(typeof saved.backgroundAssets[target]==='string')appSettings.backgroundAssets[target]=saved.backgroundAssets[target];
      }
    }
    if(saved.backgroundMeta&&typeof saved.backgroundMeta==='object'){
      for(const target of ['home','player']){
        appSettings.backgroundMeta[target]=normalizeBackgroundMeta(saved.backgroundMeta[target]);
      }
    }
    if(!appSettings.backgroundImages.home&&typeof saved.backgroundImage==='string'){
      appSettings.backgroundImages.home=saved.backgroundImage;
    }
    if(['home','player'].includes(saved.backgroundTarget))appSettings.backgroundTarget=saved.backgroundTarget;
    if(typeof saved.playerStageCollapsed==='boolean')appSettings.playerStageCollapsed=saved.playerStageCollapsed;
    if(typeof saved.playerControlsCollapsed==='boolean')appSettings.playerControlsCollapsed=saved.playerControlsCollapsed;
    if(typeof saved.keepAlive==='boolean')appSettings.keepAlive=saved.keepAlive;
    if(typeof saved.floatingLyrics==='boolean')appSettings.floatingLyrics=saved.floatingLyrics;
    if(typeof saved.systemFont==='boolean')appSettings.systemFont=saved.systemFont;
    if(typeof saved.downloadLocation==='string')appSettings.downloadLocation=saved.downloadLocation;
    if(typeof saved.audioEffectsEnabled==='boolean')appSettings.audioEffectsEnabled=saved.audioEffectsEnabled;
    if(['flat','bass','vocal','bright'].includes(saved.audioPreset))appSettings.audioPreset=saved.audioPreset;
    if(['none','room','hall','echo'].includes(saved.ambienceMode))appSettings.ambienceMode=saved.ambienceMode;
    if(Number.isFinite(saved.ambienceLevel))appSettings.ambienceLevel=Math.max(0,Math.min(60,Math.round(saved.ambienceLevel)));
    if(['liquid','glass'].includes(saved.materialStyle))appSettings.materialStyle=saved.materialStyle;
    else if(saved.materialStyle==='neumorphic')appSettings.materialStyle='glass';
    if(typeof saved.musicFreeEnabled==='boolean')appSettings.musicFreeEnabled=saved.musicFreeEnabled;
    if(Number.isFinite(saved.volume))appSettings.volume=Math.max(0,Math.min(1,saved.volume));
    if(['list','single','shuffle'].includes(saved.playMode))appSettings.playMode=saved.playMode;
    if(saved.enabledSources&&typeof saved.enabledSources==='object'){
      for(const source of Object.keys(appSettings.enabledSources)){
        if(typeof saved.enabledSources[source]==='boolean')appSettings.enabledSources[source]=saved.enabledSources[source];
      }
    }
    if(Array.isArray(saved.musicFreePlugins)){
      appSettings.musicFreePlugins=saved.musicFreePlugins
        .map(normalizeSavedMusicFreePlugin)
        .filter(plugin=>plugin&&['pending','downloading','error','installed']
          .includes(plugin.status));
    }
  }catch(e){}
}

function applyBackgroundMode(mode,save=true,target=appSettings.backgroundTarget){
  if(!['gradient','image'].includes(mode))mode='gradient';
  const page=normalizeBackgroundTarget(target);
  appSettings.backgroundModes[page]=mode;
  if(page===currentBackgroundTarget())applyActiveBackground();
  renderBackgroundTargetUI();
  if(save)saveAppSettings();
}

function applySettings(){
  $('setting-keep-alive').checked=appSettings.keepAlive;
  $('setting-floating-lyrics').checked=appSettings.floatingLyrics;
  $('setting-rain-effect').checked=appSettings.rainEffect;
  document.body.dataset.rainEffect=String(appSettings.rainEffect);
  $('rain-density-select').value=appSettings.rainDensity;
  document.body.dataset.rainDensity=appSettings.rainDensity;
  $('setting-rain-underlay').checked=appSettings.rainUnderlay;
  document.body.dataset.rainUnderlay=String(appSettings.rainUnderlay);
  $('setting-system-font').checked=appSettings.systemFont;
  $('setting-color-flow').checked=backgroundFlowFor(appSettings.backgroundTarget);
  setPlayerControlsCollapsed(appSettings.playerControlsCollapsed,false);
  $('setting-audio-effects').checked=appSettings.audioEffectsEnabled;
  $('audio-effect-preset').value=appSettings.audioPreset;
  $('audio-ambience-mode').value=appSettings.ambienceMode;
  $('audio-ambience-level').value=String(appSettings.ambienceLevel);
  $('audio-ambience-value').textContent=`${appSettings.ambienceLevel}%`;
  $('download-location-label').textContent=appSettings.downloadLocation||'音乐/MusicSquare';
  document.body.style.setProperty('--app-font-family',appSettings.systemFont
    ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    : 'Arial, "Noto Sans", sans-serif');
  setMaterialStyle(appSettings.materialStyle,false);
  applyGradientColors(false);
  applyWaveformColor(false);
  applyLyricColors(false);
  applyWaveformBroken(false);
  setLyricsFontSize(appSettings.lyricsFontSize,false);
  updateHueWheel();
  renderBackgroundTargetUI();
  applyActiveBackground();
  state.playMode=appSettings.playMode;
  state.enabledSources={...appSettings.enabledSources};
  dom.volumeSlider.value=String(appSettings.volume);
  dom.audio.volume=appSettings.volume;
  document.querySelectorAll('.source-chip input').forEach(input=>{
    if(input.dataset.source in state.enabledSources)input.checked=state.enabledSources[input.dataset.source];
  });
}

function isLocalAudioSource(url){
  if(!url)return false;
  if(String(url).startsWith('blob:'))return true;
  try{return new URL(url,location.href).origin===location.origin;}
  catch(error){return false;}
}

function createAmbienceImpulse(context,mode){
  if(mode==='none')return null;
  const seconds=mode==='hall'?2.8:mode==='echo'?1.5:1.1;
  const decay=mode==='hall'?3.2:mode==='echo'?1.5:5;
  const length=Math.floor(context.sampleRate*seconds);
  const impulse=context.createBuffer(2,length,context.sampleRate);
  for(let channel=0;channel<2;channel++){
    const samples=impulse.getChannelData(channel);
    for(let index=0;index<length;index++){
      const progress=index/length;
      samples[index]=(Math.random()*2-1)*Math.pow(1-progress,decay);
    }
  }
  return impulse;
}

function ensureAudioFxGraph(){
  if(audioFx?.audio===dom.audio)return audioFx;
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass)throw new Error('此设备不支持音效处理');
  const context=new AudioContextClass();
  const source=context.createMediaElementSource(dom.audio);
  const bypass=context.createGain();
  const lowShelf=context.createBiquadFilter();
  const highShelf=context.createBiquadFilter();
  const processed=context.createGain();
  const convolver=context.createConvolver();
  const ambience=context.createGain();
  lowShelf.type='lowshelf';
  lowShelf.frequency.value=180;
  highShelf.type='highshelf';
  highShelf.frequency.value=3600;
  source.connect(bypass);
  bypass.connect(context.destination);
  source.connect(lowShelf);
  lowShelf.connect(highShelf);
  highShelf.connect(processed);
  processed.connect(context.destination);
  highShelf.connect(convolver);
  convolver.connect(ambience);
  ambience.connect(context.destination);
  audioFx={audio:dom.audio,context,source,bypass,lowShelf,highShelf,processed,convolver,ambience};
  applyAudioFxSettings();
  context.resume().catch(()=>{});
  return audioFx;
}

function applyAudioFxSettings(){
  if(!audioFx)return;
  const presets={
    flat:[0,0],
    bass:[7,2],
    vocal:[-2,5],
    bright:[1,6]
  };
  const [bass,treble]=presets[appSettings.audioPreset]||presets.flat;
  const enabled=appSettings.audioEffectsEnabled;
  audioFx.bypass.gain.setTargetAtTime(enabled?0:1,audioFx.context.currentTime,.04);
  audioFx.processed.gain.setTargetAtTime(enabled?1:0,audioFx.context.currentTime,.04);
  audioFx.lowShelf.gain.setTargetAtTime(enabled?bass:0,audioFx.context.currentTime,.04);
  audioFx.highShelf.gain.setTargetAtTime(enabled?treble:0,audioFx.context.currentTime,.04);
  const ambienceLevel=enabled&&appSettings.ambienceMode!=='none'
    ?appSettings.ambienceLevel/100*.55
    :0;
  audioFx.ambience.gain.setTargetAtTime(ambienceLevel,audioFx.context.currentTime,.06);
  if(audioFx.ambienceMode!==appSettings.ambienceMode){
    audioFx.convolver.buffer=createAmbienceImpulse(audioFx.context,appSettings.ambienceMode);
    audioFx.ambienceMode=appSettings.ambienceMode;
  }
}

function replaceAudioElement(){
  const previous=dom.audio;
  const replacement=document.createElement('audio');
  replacement.id='audio';
  replacement.preload='metadata';
  replacement.volume=previous.volume;
  replacement.playbackRate=previous.playbackRate;
  replacement.muted=previous.muted;
  previous.pause();
  previous.removeAttribute('src');
  previous.load();
  previous.replaceWith(replacement);
  dom.audio=replacement;
  bindAudioEvents(replacement);
  if(audioFx?.context){
    audioFx.source.disconnect();
    audioFx.context.close().catch(()=>{});
  }
  audioFx=null;
}

async function prepareAudioSource(url){
  const isLocal=isLocalAudioSource(url);
  if(audioFx&&!isLocal)replaceAudioElement();
  if(appSettings.audioEffectsEnabled&&isLocal){
    if(!audioFx&&dom.audio.currentSrc&&!isLocalAudioSource(dom.audio.currentSrc))replaceAudioElement();
    try{ensureAudioFxGraph();}
    catch(error){
      appSettings.audioEffectsEnabled=false;
      if($('setting-audio-effects'))$('setting-audio-effects').checked=false;
      saveAppSettings();
      showToast(error?.message||'音效处理不可用');
    }
  }else if(appSettings.audioEffectsEnabled&&!isLocal){
    showToast('在线音源暂不支持音效处理，本地音乐可使用均衡与环境混响');
  }
  applyAudioFxSettings();
}

async function updateAudioEffects(){
  const track=state.currentTrack;
  if(track?.nativeUri&&state.isPlaying){
    const shouldUseNative=!appSettings.audioEffectsEnabled;
    if(shouldUseNative!==state.nativePlayback){
      if(!shouldUseNative)await ensureTrackDetails(track);
      playTrack(track,state.playContext);
      return;
    }
  }
  const currentUrl=dom.audio?.currentSrc||dom.audio?.src||'';
  if(appSettings.audioEffectsEnabled&&currentUrl&&!isLocalAudioSource(currentUrl)){
    showToast('在线音源暂不支持音效处理，本地音乐可使用均衡与环境混响');
    return;
  }
  if(appSettings.audioEffectsEnabled&&currentUrl){
    try{ensureAudioFxGraph();}
    catch(error){
      appSettings.audioEffectsEnabled=false;
      $('setting-audio-effects').checked=false;
      saveAppSettings();
      showToast(error?.message||'音效处理不可用');
      return;
    }
  }
  applyAudioFxSettings();
}

function updateFloatingLyricsStatus(){
  const status=$('floating-lyrics-status');
  if(!status)return;
  status.textContent=state.currentTrack&&!state.lyricLines?.length
    ? '未获取到歌词；悬浮歌词会保持显示明确提示，也可稍后重试或导入 LRC。'
    : '未播放色和已播放色会实时同步到 Android 悬浮歌词；歌词未获取时会显示“未获取到歌词”。';
}

function applyFloatingLyricsColorVars(){
  const palette=$('floating-lyrics-palette');
  if(palette){
    [appSettings.unplayedLyricColor,appSettings.playedLyricColor].forEach((color,index)=>{
      palette.children[index]?.style.setProperty('--palette-color',color);
    });
  }
}

function syncNativeSettings(requestPermission=false){
  const native=getNativeMusicSquare();
  if(!native)return;
  native.setPlaybackSettings?.({
    keepAlive:appSettings.keepAlive,
    floatingLyrics:appSettings.floatingLyrics,
    lyricUnplayedColor:appSettings.unplayedLyricColor,
    lyricPlayedColor:appSettings.playedLyricColor
  });
  native.setVolume?.({volume:appSettings.volume});
  if(requestPermission&&appSettings.keepAlive&&typeof native.requestNotificationPermission==='function'){
    native.requestNotificationPermission();
  }
  if(typeof native.getDownloadFolderName==='function'){
    Promise.resolve(native.getDownloadFolderName()).then(result=>{
      const name=result?.name;
      if(name){appSettings.downloadLocation=name;$('download-location-label').textContent=name;saveAppSettings();}
    }).catch(()=>{});
  }
  syncNativePlayback();
}

function syncNativePlayback(){
  const native=getNativeMusicSquare();
  const track=state.currentTrack;
  if(!native||!track||!state.nativePlayback)return;
  const line=state.currentLyricIndex>=0?state.lyricLines[state.currentLyricIndex]?.text||'':'';
  const nextLyric=state.currentLyricIndex>=0?state.lyricLines[state.currentLyricIndex+1]?.text||'':'';
  const currentLine=state.currentLyricIndex>=0?state.lyricLines[state.currentLyricIndex]:null;
  native.updatePlayback?.({
    title:track.title||'',
    artist:track.artist||'',
    lyric:line,
    nextLyric,
    lyricStartMs:currentLine?Math.round(currentLine.time*1000):0,
    lyricEndMs:currentLine?Math.round((currentLine.endTime||currentLine.time)*1000):0,
    lyricTimeline:state.lyricTimelineJson||'',
    playbackMode:state.playMode,
    playing:Boolean(state.isPlaying)
  });
}

function requestPlaybackSeek(positionMs){
  const parsed=Number(positionMs);
  if(!Number.isFinite(parsed))return false;
  const rawDuration=state.nativePlayback?state.nativeDuration/1000:dom.audio?.duration;
  const duration=Number.isFinite(rawDuration)?Math.max(0,rawDuration):0;
  const targetSeconds=Math.max(0,duration?Math.min(duration,parsed/1000):parsed/1000);
  if(state.nativePlayback){
    const targetMs=Math.round(targetSeconds*1000);
    const seekId=String(++state.nativeSeekSequence);
    state.nativeSeekTarget=targetMs;
    state.nativeSeekId=seekId;
    state.nativeSeekIssuedAt=performance.now();
    state.nativeSeekDeadline=state.nativeSeekIssuedAt+12000;
    state.nativeSeekAcknowledged=false;
    state.nativePosition=targetMs;
    state.nativePositionUpdatedAt=state.nativeSeekIssuedAt;
    resetNativeLyricClock();
    const result=nativeMusicSquare?.seekTo?.({positionMs:targetMs,seekId});
    if(result?.catch)result.catch(()=>{
      if(state.nativeSeekId===seekId){
        state.nativeSeekTarget=null;
        state.nativeSeekId='';
        state.nativeSeekDeadline=0;
        state.nativeSeekIssuedAt=0;
        state.nativeSeekAcknowledged=false;
        const actual=Math.max(0,state.nativePosition/1000);
        const ratio=state.nativeDuration?Math.min(1,state.nativePosition/state.nativeDuration):0;
        dom.currentTime.textContent=formatTime(actual);
        dom.progressBar.style.transform=`scaleX(${ratio})`;
        dom.progressHandle.style.left=`${dom.progressWrapper.clientWidth*ratio}px`;
        dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
      }
    });
  }else{
    if(!state.currentTrack||!dom.audio?.src)return false;
    dom.audio.currentTime=targetSeconds;
  }
  if(state.nativePlayback&&dom.progressWrapper&&dom.progressBar&&dom.progressHandle){
    const ratio=duration?Math.max(0,Math.min(1,targetSeconds/duration)):0;
    dom.currentTime.textContent=formatTime(targetSeconds);
    dom.progressBar.style.transform=`scaleX(${ratio})`;
    dom.progressHandle.style.left=`${dom.progressWrapper.clientWidth*ratio}px`;
    dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
  }
  return true;
}

function applyNativeTrackFromState(payload){
  const incomingUid=String(payload?.trackUid||'');
  const current=state.currentTrack;
  const titleChanged=Boolean(payload?.title)&&current&&(
    payload.title!==current.title||
    (payload.artist&&normalizedTrackText(payload.artist)!==normalizedTrackText(current.artist))
  );
  if(!incomingUid||current?.uid===incomingUid)return !titleChanged;
  const track=findTrackByUid(incomingUid);
  if(!track)return !titleChanged;
  state.currentTrack=track;
  state.currentLyricIndex=-1;
  state.selectedLyricIndex=-1;
  state.lyricLines=track.lrc?parseLRC(track.lrc):[];
  resetNativeLyricClock();
  dom.trackTitle.textContent=track.title||payload.title||'';
  dom.trackArtist.textContent=track.artist||payload.artist||'';
  dom.trackSourcePill.style.display='inline-flex';
  dom.trackSourcePill.className='source-pill source-'+track.source;
  dom.trackSourcePill.replaceChildren();
  const dot=document.createElement('span');
  dot.className='source-dot '+track.source;
  const label=document.createElement('span');
  label.textContent=sourceLabel(track);
  dom.trackSourcePill.append(dot,label);
  renderQualitySelect(track);
  if(track.cover)setPlayerCover(track.cover);
  else{
    setPlayerCover(null);
    void fetchTrackCover(track);
  }
  const activeList=getActiveList();
  const activeIndex=activeList.findIndex(item=>item.uid===track.uid);
  if(activeIndex>=0)state.playContext.index=activeIndex;
  renderLyrics();
  updateMainFavButton();
  return true;
}

function onNativePlaybackState(payload){
  if(!payload||!state.nativePlayback)return;
  if(!payload.title&&!payload.error){
    state.nativePlayback=false;
    state.isPlaying=false;
    stopLyricSyncTicker();
    return;
  }
  state.nativeQueueIndex=Number.isInteger(payload.queueIndex)?payload.queueIndex:-1;
  if(!applyNativeTrackFromState(payload))return;
  if(payload.ended){
    if(!state.nativeEndHandled){
      state.nativeEndHandled=true;
      playNext('next');
    }
    return;
  }
  if(payload.playing)state.nativeEndHandled=false;
  state.nativePlayback=true;
  const incomingPosition=Math.max(0,Number(payload.position)||0);
  state.nativeDuration=Math.max(0,Number(payload.duration)||state.nativeDuration||0);
  if(state.nativeDuration>0)rememberTrackDuration(state.nativeDuration/1000);
  const now=performance.now();
  const seekFailed=state.nativeSeekTarget!==null&&
    payload.seekFailed&&String(payload.seekId||'')===state.nativeSeekId;
  if(seekFailed){
    state.nativeSeekTarget=null;
    state.nativeSeekId='';
    state.nativeSeekDeadline=0;
    state.nativeSeekIssuedAt=0;
    state.nativeSeekAcknowledged=false;
    resetNativeLyricClock();
  }
  const pendingSeek=!seekFailed&&state.nativeSeekTarget!==null&&now<state.nativeSeekDeadline;
  if(pendingSeek&&payload.seekAcknowledged&&String(payload.seekId||'')===state.nativeSeekId){
    state.nativeSeekAcknowledged=true;
  }
  const seekSettled=pendingSeek&&state.nativeSeekAcknowledged;
  state.nativePosition=pendingSeek&&!seekSettled?state.nativeSeekTarget:incomingPosition;
  state.nativePositionUpdatedAt=now;
  if(!pendingSeek||seekSettled){
    state.nativeSeekTarget=null;
    state.nativeSeekId='';
    state.nativeSeekDeadline=0;
    state.nativeSeekIssuedAt=0;
    state.nativeSeekAcknowledged=false;
    if(seekSettled)resetNativeLyricClock();
  }
  state.isPlaying=Boolean(payload.playing);
  const displayedPositionMs=Math.round(currentPlaybackTime()*1000);
  updatePlayerStageUI();
  dom.totalTime.textContent=formatTime(state.nativeDuration/1000);
  if(!isUserInteracting&&!dom.progressWrapper.classList.contains('is-seeking')){
    dom.currentTime.textContent=formatTime(displayedPositionMs/1000);
    const ratio=state.nativeDuration?Math.min(1,displayedPositionMs/state.nativeDuration):0;
    dom.progressBar.style.transform=`scaleX(${ratio})`;
    dom.progressHandle.style.left=`${dom.progressWrapper.clientWidth*ratio}px`;
    dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
  }
  document.body.dataset.playing=String(state.isPlaying);
  dom.playBtn.innerHTML=iconMarkup(state.isPlaying?'pause':'play');
  dom.playerStatus.textContent=state.isPlaying?t('playerStatusPlaying'):t('playerStatusPaused');
  if(!isUserInteracting)updateLyricsHighlight(displayedPositionMs/1000,!pendingSeek);
  ensureLyricSyncTicker();
  if(seekFailed)showToast('当前音源不支持精确跳转，已恢复实际播放进度');
  if(payload.error){
    state.isPlaying=false;
    dom.playerStatus.textContent=t('playerStatusUnavailable');
    const track=state.currentTrack;
    if(track&&payload.title===track.title&&
      (!payload.artist||normalizedTrackText(payload.artist)===normalizedTrackText(track.artist))){
      if(state.playRetryState){
        void recoverPlaybackFailure(
          track,
          state.playRequestId,
          state.playRetryState,
          new Error(payload.error)
        );
      }else showToast(`播放失败：${payload.error}`);
    }
  }
}

async function connectNativePlayback(){
  if(nativePlaybackListenerConnected||!nativeMusicSquare?.addListener)return;
  try{
    await nativeMusicSquare.addListener('playbackState',onNativePlaybackState);
    nativePlaybackListenerConnected=true;
    const playback=await nativeMusicSquare.getPlaybackState?.();
    if(!playback?.title)return;
    const libraryTracks=[...state.favorites,...state.playlists.flatMap(playlist=>playlist.tracks||[])];
    const track=libraryTracks.find(item=>
      item.title===playback.title&&(!playback.artist||item.artist===playback.artist)
    );
    state.currentTrack=track||{
      uid:'native-resumed-track',
      source:'local',
      title:playback.title,
      artist:playback.artist||'',
      nativeUri:'',
      lrc:''
    };
    if(track?.lrc)state.lyricLines=parseLRC(track.lrc);
    state.nativePlayback=true;
    dom.trackTitle.textContent=playback.title;
    dom.trackArtist.textContent=playback.artist||'';
    if(track?.cover){
      setPlayerCover(track.cover);
    }else{
      setPlayerCover(null);
      void fetchTrackCover(state.currentTrack);
    }
    renderLyrics();
    onNativePlaybackState(playback);
  }catch(error){
    console.warn('native playback connection failed',error);
  }
}

async function refreshAppBuildInfo(){
  const label=$('app-build-info');
  if(!label)return;
  const native=getNativeMusicSquare();
  if(!native?.getAppBuildInfo){
    label.textContent='网页版';
    return;
  }
  try{
    const info=await native.getAppBuildInfo();
    const version=String(info?.versionName||'未知版本');
    const code=info?.versionCode??'?';
    const assetHash=String(info?.webAssetSha256||'').slice(0,12)||'未知';
    label.textContent=`APK ${version} (${code}) · 页面 ${assetHash}`;
  }catch(error){
    label.textContent='无法读取安装包版本';
  }
}

async function connectNativeFloatingCommands(){
  if(nativeFloatingCommandListenerConnected||!nativeMusicSquare?.addListener)return;
  try{
    await nativeMusicSquare.addListener('floatingCommand',payload=>{
      const command=payload?.command;
      if(command==='next')playNext('next');
      else if(command==='previous')playNext('prev');
      else if(command==='playmode'&&['list','single','shuffle'].includes(payload.mode)){
        state.playMode=payload.mode;
        setPlaymodeUI();
        syncNativePlayback();
      }
    });
    nativeFloatingCommandListenerConnected=true;
  }catch(error){
    console.warn('native floating command connection failed',error);
  }
}

window.onNativeMediaAction=action=>{
  if(action==='play'&&!state.isPlaying)togglePlayPause();
  else if(action==='pause'&&state.isPlaying)togglePlayPause();
  else if(action==='next')playNext('next');
  else if(action==='previous')playNext('prev');
};
window.onNativeDownloadResult=result=>{
  showToast(result?.ok?'下载已保存':`下载失败：${result?.message||'请重试'}`);
};
window.onDownloadFolderSelected=name=>{
  appSettings.downloadLocation=name||'已选择文件夹';
  $('download-location-label').textContent=appSettings.downloadLocation;
  saveAppSettings();
};
