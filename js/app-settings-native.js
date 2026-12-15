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

function gradientDirectionFor(target){
  return appSettings.gradientDirections[normalizeBackgroundTarget(target)]==='vertical'
    ?'vertical'
    :'diagonal';
}

function backgroundFlowFor(target){
  return Boolean(appSettings.colorFlows[normalizeBackgroundTarget(target)]);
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
  const count=clampGradientColorCount(appSettings.gradientColorCount,3);
  const directionSelect=$('gradient-direction-select');
  if(directionSelect){
    directionSelect.value=gradientDirectionFor(target);
    directionSelect.disabled=count===1;
  }
  const directionControl=$('gradient-direction-control')||directionSelect?.closest('label');
  if(directionControl)directionControl.toggleAttribute('hidden',count===1);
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
  applyGradientPalette(target);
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

const GRADIENT_DEFAULT_COLORS=['#f2dfe7','#e1edf5','#f2e2eb','#e8e4f3','#dfeef2','#f4e9dc','#e6e9f5'];
const GRADIENT_DEFAULT_RATIOS=[34,33,33,25,20,17,15];
const THEME_PRESET_HUES={orchid:334,citrus:28,lagoon:168};
const GRADIENT_COLOR_PATTERN=/^#[0-9a-f]{6}$/i;
/* Keeps the unquantized HSL targets for each slot so fast pointer drags do not
 * compound 8-bit rounding drift between frames. Re-derived from the saved hex
 * colors whenever they no longer match (load, reset, external edits). */
let gradientColorStates=[];

function normalizeHueValue(value){
  const number=Number(value);
  if(!Number.isFinite(number))return 0;
  return ((Math.round(number)%360)+360)%360;
}

function normalizeGradientColor(color,fallback){
  return GRADIENT_COLOR_PATTERN.test(String(color||''))
    ?String(color).toLowerCase()
    :(fallback||GRADIENT_DEFAULT_COLORS[0]);
}

function clampGradientColorCount(value,fallback=3){
  const number=Number(value);
  if(!Number.isFinite(number))return fallback;
  return Math.max(1,Math.min(7,Math.round(number)));
}

function parseGradientRatioNumber(value){
  if(typeof value==='number')return Number.isFinite(value)?value:NaN;
  if(typeof value==='string'&&value.trim()!==''){
    const number=Number(value);
    return Number.isFinite(number)?number:NaN;
  }
  return NaN;
}

function splitEqualGradientRatios(count){
  const total=clampGradientColorCount(count,3);
  const base=Math.floor(100/total);
  const remainder=100-base*total;
  return Array.from({length:total},(_,index)=>base+(index<remainder?1:0));
}

function equalGradientRatios(count){
  const total=clampGradientColorCount(count,3);
  const equal=splitEqualGradientRatios(total);
  return Array.from({length:7},(_,index)=>
    index<total?equal[index]:GRADIENT_DEFAULT_RATIOS[index]
  );
}

function normalizeActiveGradientRatios(values,count){
  const total=clampGradientColorCount(count,3);
  if(total===1)return [100];
  const parsed=Array.from({length:total},(_,index)=>parseGradientRatioNumber(values?.[index]));
  if(parsed.some(value=>!Number.isFinite(value)))return null;
  const clamped=parsed.map(value=>Math.max(0,Math.min(100,value)));
  const sum=clamped.reduce((totalValue,value)=>totalValue+value,0);
  if(sum<=0)return null;
  const scaled=clamped.map(value=>value/sum*100);
  const shares=scaled.map(Math.floor);
  const leftover=100-shares.reduce((totalValue,value)=>totalValue+value,0);
  const order=scaled.map((value,index)=>({index,fraction:value-Math.floor(value)}))
    .sort((first,second)=>second.fraction-first.fraction||first.index-second.index);
  for(let step=0;step<leftover;step+=1){
    shares[order[step%total].index]+=1;
  }
  return shares;
}

/* Returns a full 7-slot integer ratio list. Active slots always sum to 100;
 * forceEqual keeps the legacy equal-spacing behavior for custom=false. */
function normalizeGradientRatios(values,count,forceEqual=false){
  const total=clampGradientColorCount(count,3);
  const fallback=equalGradientRatios(total);
  if(forceEqual)return fallback;
  const active=normalizeActiveGradientRatios(values,total);
  if(!active)return fallback;
  return Array.from({length:7},(_,index)=>{
    if(index<total)return active[index];
    const saved=parseGradientRatioNumber(values?.[index]);
    return Number.isFinite(saved)
      ?Math.max(0,Math.min(100,Math.round(saved)))
      :GRADIENT_DEFAULT_RATIOS[index];
  });
}

function resolveLoadedGradientRatios(savedRatios,savedCustom,count){
  const total=clampGradientColorCount(count,3);
  const fallback=equalGradientRatios(total);
  if(!Array.isArray(savedRatios)||!savedRatios.length||total<=1){
    return {ratios:fallback,custom:false};
  }
  const active=normalizeActiveGradientRatios(savedRatios,total);
  if(!active)return {ratios:fallback,custom:false};
  const custom=Boolean(savedCustom);
  if(!custom)return {ratios:fallback,custom:false};
  const ratios=Array.from({length:7},(_,index)=>{
    if(index<total)return active[index];
    const saved=parseGradientRatioNumber(savedRatios[index]);
    return Number.isFinite(saved)
      ?Math.max(0,Math.min(100,Math.round(saved)))
      :GRADIENT_DEFAULT_RATIOS[index];
  });
  return {ratios,custom};
}

function resetGradientRatios(count=appSettings.gradientColorCount){
  appSettings.gradientRatios=equalGradientRatios(count);
  appSettings.gradientRatiosCustom=false;
  return appSettings.gradientRatios;
}

function hexToHsl(color){
  const match=String(color||'').match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if(!match)return {h:0,s:0,l:0};
  const [r,g,b]=match.slice(1).map(value=>parseInt(value,16)/255);
  const max=Math.max(r,g,b);
  const min=Math.min(r,g,b);
  const l=(max+min)/2;
  const delta=max-min;
  if(delta===0)return {h:0,s:0,l};
  const s=delta/(1-Math.abs(2*l-1));
  let h;
  if(max===r)h=((g-b)/delta)%6;
  else if(max===g)h=(b-r)/delta+2;
  else h=(r-g)/delta+4;
  h*=60;
  if(h<0)h+=360;
  return {h,s,l};
}

function hslToHex(h,s,l){
  const hue=((Number(h)%360)+360)%360;
  const saturation=Math.max(0,Math.min(1,Number(s)||0));
  const lightness=Math.max(0,Math.min(1,Number(l)||0));
  const chroma=(1-Math.abs(2*lightness-1))*saturation;
  const segment=hue/60;
  const second=chroma*(1-Math.abs((segment%2)-1));
  let r=0,g=0,b=0;
  if(segment<1)[r,g,b]=[chroma,second,0];
  else if(segment<2)[r,g,b]=[second,chroma,0];
  else if(segment<3)[r,g,b]=[0,chroma,second];
  else if(segment<4)[r,g,b]=[0,second,chroma];
  else if(segment<5)[r,g,b]=[second,0,chroma];
  else [r,g,b]=[chroma,0,second];
  const offset=lightness-chroma/2;
  const channel=value=>Math.max(0,Math.min(255,Math.round((value+offset)*255)))
    .toString(16)
    .padStart(2,'0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function hueOfGradientColor(color){
  return normalizeHueValue(hexToHsl(color).h);
}

function syncGradientColorStates(){
  if(!Array.isArray(gradientColorStates))gradientColorStates=[];
  for(let index=0;index<7;index++){
    const color=normalizeGradientColor(appSettings.gradientColors[index],GRADIENT_DEFAULT_COLORS[index]);
    const current=gradientColorStates[index];
    const matches=current&&
      Number.isFinite(current.h)&&Number.isFinite(current.s)&&Number.isFinite(current.l)&&
      hslToHex(current.h,current.s,current.l)===color;
    if(!matches)gradientColorStates[index]=hexToHsl(color);
  }
  gradientColorStates.length=7;
  return gradientColorStates;
}

function themeForHue(hue){
  return Object.keys(THEME_PRESET_HUES).find(theme=>THEME_PRESET_HUES[theme]===hue)||'';
}

function renderThemeSelection(theme){
  const active=theme||'';
  document.querySelectorAll('.theme-swatch').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.theme===active));
  });
  if(active){
    document.body.dataset.theme=active;
    try{localStorage.setItem('musicsquare-theme',active);}catch(e){}
  }else{
    document.body.dataset.theme='custom';
    try{localStorage.removeItem('musicsquare-theme');}catch(e){}
  }
}

function updateHueWheel(){
  const wheel=$('hue-wheel');
  const hue=normalizeHueValue(appSettings.hue);
  appSettings.hue=hue;
  document.body.style.setProperty('--theme-hue',String(hue));
  document.body.style.removeProperty('--gradient-hue-shift');
  if(wheel){
    wheel.style.setProperty('--hue-angle',`${hue}deg`);
    wheel.setAttribute('aria-valuenow',String(hue));
  }
  renderThemeSelection(themeForHue(hue));
}

function rotateGradientColors(delta){
  const shift=((Number(delta)||0)%360+360)%360;
  if(!shift)return false;
  syncGradientColorStates();
  gradientColorStates=gradientColorStates.map(state=>{
    if(state.s<=0.0001)return state;
    return {h:((state.h+shift)%360+360)%360,s:state.s,l:state.l};
  });
  appSettings.gradientColors=gradientColorStates.map(state=>hslToHex(state.h,state.s,state.l));
  return true;
}

function setHue(value,save=true){
  const hue=normalizeHueValue(value);
  const delta=((hue-appSettings.hue)%360+360)%360;
  rotateGradientColors(delta);
  appSettings.hue=hue;
  updateHueWheel();
  applyGradientColors(save);
}

function gradientStopsForColors(colors,ratios=[],custom=false){
  const first=colors[0]||GRADIENT_DEFAULT_COLORS[0];
  if(colors.length<=1)return `${first} 0%, ${first} 100%`;
  if(!custom){
    return colors.map((color,index)=>
      `${color} ${Math.round(index/(colors.length-1)*1000)/10}%`
    ).join(', ');
  }
  /* Custom shares: c1 0%, c2 at s1, c3 at s1+s2, ..., cN at s1+...+s(N-1),
   * then the last color repeated at 100% for its solid plateau. */
  const shares=normalizeActiveGradientRatios(ratios,colors.length)
    ||splitEqualGradientRatios(colors.length);
  const stops=[`${colors[0]} 0%`];
  let cumulative=0;
  for(let index=1;index<colors.length;index+=1){
    cumulative+=shares[index-1];
    stops.push(`${colors[index]} ${Math.round(cumulative*10)/10}%`);
  }
  stops.push(`${colors[colors.length-1]} 100%`);
  return stops.join(', ');
}

function colorFlowStopsForColors(colors,ratios=[],custom=false){
  if(colors.length<=1)return gradientStopsForColors(colors);
  if(!custom){
    const flowColors=[...colors,...colors,colors[0]];
    return flowColors.map((color,index)=>
      `${color} ${Math.round(index/(flowColors.length-1)*1000)/10}%`
    ).join(', ');
  }
  /* Custom flow: one proportional cycle over 0-50% and a repeat over 50-100%,
   * keeping the 2N+1 stop shape used by equal shares. */
  const shares=normalizeActiveGradientRatios(ratios,colors.length)
    ||splitEqualGradientRatios(colors.length);
  const stops=[`${colors[0]} 0%`];
  let cumulative=0;
  for(let index=1;index<colors.length;index+=1){
    cumulative+=shares[index-1];
    stops.push(`${colors[index]} ${Math.round(cumulative*5)/10}%`);
  }
  stops.push(`${colors[0]} 50%`);
  cumulative=0;
  for(let index=1;index<colors.length;index+=1){
    cumulative+=shares[index-1];
    stops.push(`${colors[index]} ${Math.round(500+cumulative*5)/10}%`);
  }
  stops.push(`${colors[0]} 100%`);
  return stops.join(', ');
}

function applyGradientPalette(target=currentBackgroundTarget()){
  const page=normalizeBackgroundTarget(target);
  const count=clampGradientColorCount(appSettings.gradientColorCount,3);
  const colors=[];
  for(let index=0;index<7;index++){
    const color=normalizeGradientColor(appSettings.gradientColors[index],GRADIENT_DEFAULT_COLORS[index]);
    appSettings.gradientColors[index]=color;
    document.body.style.setProperty(`--gradient-color-${index+1}`,color);
    if(index<count)colors.push(color);
  }
  const direction=gradientDirectionFor(page);
  const angle=direction==='vertical'?'180deg':'135deg';
  const customRatio=Boolean(appSettings.gradientRatiosCustom)&&count>1;
  const ratios=normalizeGradientRatios(appSettings.gradientRatios,count,!customRatio);
  appSettings.gradientRatios=ratios;
  appSettings.gradientRatiosCustom=customRatio;
  const stops=gradientStopsForColors(colors,ratios,customRatio);
  const flowStops=colorFlowStopsForColors(colors,ratios,customRatio);
  document.body.style.setProperty('--gradient-angle',angle);
  document.body.style.setProperty('--gradient-stops',stops);
  document.body.style.setProperty('--gradient-flow-stops',flowStops);
  if(count===1){
    document.body.style.setProperty('--gradient-bg',colors[0]);
    document.body.style.setProperty('--gradient-flow-image','none');
  }else{
    document.body.style.setProperty('--gradient-bg',`linear-gradient(${angle}, ${stops})`);
    document.body.style.setProperty('--gradient-flow-image',`linear-gradient(${angle}, ${flowStops})`);
  }
  document.body.dataset.gradientDirection=direction;
  document.body.dataset.gradientCount=String(count);
}

function gradientStopLabel(index,count){
  if(count===1)return '底色';
  if(index===0)return '起始色';
  if(count===2)return '结束色';
  if(index===1)return '中间色';
  if(index===2)return '结束色';
  return `颜色 ${index+1}`;
}

function applyGradientColors(save=true){
  const count=clampGradientColorCount(appSettings.gradientColorCount,3);
  appSettings.gradientColorCount=count;
  const customRatio=Boolean(appSettings.gradientRatiosCustom)&&count>1;
  appSettings.gradientRatiosCustom=customRatio;
  appSettings.gradientRatios=normalizeGradientRatios(
    appSettings.gradientRatios,
    count,
    !customRatio
  );
  syncGradientColorStates();
  for(let index=0;index<7;index++){
    const color=normalizeGradientColor(appSettings.gradientColors[index],GRADIENT_DEFAULT_COLORS[index]);
    appSettings.gradientColors[index]=color;
    const stopLabel=gradientStopLabel(index,count);
    const input=$(`gradient-color-${index+1}`);
    if(input){
      input.value=color;
      input.setAttribute('aria-label',count===1?'渐变底色':`渐变${stopLabel}`);
      const stop=input.closest('.gradient-stop');
      if(stop){
        stop.toggleAttribute('hidden',index>=count);
        stop.classList.toggle('is-single',count===1&&index===0);
        const label=stop.querySelector('span');
        if(label)label.textContent=stopLabel;
      }
    }
    const ratioInput=$(`gradient-ratio-${index+1}`);
    if(ratioInput){
      ratioInput.value=String(appSettings.gradientRatios[index]??GRADIENT_DEFAULT_RATIOS[index]);
      ratioInput.disabled=count===1||index>=count;
      ratioInput.setAttribute('aria-label',`${stopLabel}占比`);
    }
  }
  applyGradientPalette(currentBackgroundTarget());
  const countSelect=$('gradient-color-count');
  if(countSelect)countSelect.value=String(count);
  const directionSelect=$('gradient-direction-select');
  if(directionSelect){
    directionSelect.value=gradientDirectionFor(appSettings.backgroundTarget);
    directionSelect.disabled=count===1;
  }
  const directionControl=$('gradient-direction-control')||directionSelect?.closest('label');
  if(directionControl)directionControl.toggleAttribute('hidden',count===1);
  if(save)saveAppSettings();
}

function setGradientColor(index,color){
  const slot=Math.max(0,Math.min(6,Number(index)||0));
  const next=normalizeGradientColor(color,GRADIENT_DEFAULT_COLORS[slot]);
  appSettings.gradientColors[slot]=next;
  syncGradientColorStates();
  appSettings.hue=hueOfGradientColor(next);
  updateHueWheel();
  applyGradientColors(true);
}

/* Edits one active share to X and redistributes 100-X among the other active
 * colors in proportion to their previous shares (equal split when they sum to
 * zero). Ratios are kept as integers that always total 100. */
function setGradientRatio(index,value){
  const count=clampGradientColorCount(appSettings.gradientColorCount,3);
  if(count<=1)return false;
  const slot=Math.round(Number(index));
  if(!Number.isInteger(slot)||slot<0||slot>=count)return false;
  const parsed=parseGradientRatioNumber(value);
  if(!Number.isFinite(parsed))return false;
  const target=Math.max(0,Math.min(100,Math.round(parsed)));
  const current=appSettings.gradientRatiosCustom
    ?normalizeGradientRatios(appSettings.gradientRatios,count,false)
    :equalGradientRatios(count);
  const next=current.slice();
  const others=[];
  for(let position=0;position<count;position+=1){
    if(position!==slot)others.push(position);
  }
  const remaining=100-target;
  const otherTotal=others.reduce((total,position)=>total+current[position],0);
  const weights=otherTotal>0
    ?others.map(position=>current[position])
    :others.map(()=>1);
  const weightTotal=weights.reduce((total,weight)=>total+weight,0);
  const exact=others.map((position,order)=>
    weightTotal>0?remaining*weights[order]/weightTotal:remaining/others.length
  );
  const shares=exact.map(share=>Math.floor(share));
  const leftover=remaining-shares.reduce((total,share)=>total+share,0);
  const order=exact.map((share,position)=>({position,fraction:share-Math.floor(share)}))
    .sort((first,second)=>second.fraction-first.fraction||first.position-second.position);
  for(let step=0;step<leftover;step+=1){
    shares[order[step%order.length].position]+=1;
  }
  next[slot]=target;
  others.forEach((position,orderIndex)=>{next[position]=shares[orderIndex];});
  appSettings.gradientRatios=normalizeGradientRatios(next,count,false);
  appSettings.gradientRatiosCustom=true;
  applyGradientColors(true);
  return true;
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
  appSettings.gradientColors=[...GRADIENT_DEFAULT_COLORS];
  appSettings.gradientColorCount=3;
  resetGradientRatios(3);
  appSettings.hue=THEME_PRESET_HUES.orchid;
  gradientColorStates=[];
  applyGradientColors(false);
  updateHueWheel();
  saveAppSettings();
}

function setTheme(theme){
  if(!(theme in THEME_PRESET_HUES))theme='orchid';
  const target=THEME_PRESET_HUES[theme];
  const delta=((target-appSettings.hue)%360+360)%360;
  rotateGradientColors(delta);
  appSettings.hue=target;
  updateHueWheel();
  applyGradientColors(true);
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
    gradientColorStates=[];
    if(Number.isFinite(saved.hue))appSettings.hue=normalizeHueValue(saved.hue);
    const savedGradientColors=Array.isArray(saved.gradientColors)
      ?saved.gradientColors.slice(0,7)
      :[];
    if(savedGradientColors.length>=1){
      appSettings.gradientColors=savedGradientColors.map((color,index)=>
        normalizeGradientColor(color,GRADIENT_DEFAULT_COLORS[index]));
      while(appSettings.gradientColors.length<7){
        appSettings.gradientColors.push(GRADIENT_DEFAULT_COLORS[appSettings.gradientColors.length]);
      }
      appSettings.gradientColorCount=Math.max(1,Math.min(7,savedGradientColors.length));
    }
    if(Number.isFinite(saved.gradientColorCount)){
      appSettings.gradientColorCount=clampGradientColorCount(
        saved.gradientColorCount,
        appSettings.gradientColorCount
      );
    }
    if(saved.gradientDirections&&typeof saved.gradientDirections==='object'){
      for(const target of ['home','player']){
        if(['diagonal','vertical'].includes(saved.gradientDirections[target])){
          appSettings.gradientDirections[target]=saved.gradientDirections[target];
        }
      }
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
    const savedBackgroundTarget=['home','player'].includes(saved.backgroundTarget)
      ?saved.backgroundTarget
      :'home';
    const legacySolidColors={};
    if(saved.solidColors&&typeof saved.solidColors==='object'){
      for(const target of ['home','player']){
        if(GRADIENT_COLOR_PATTERN.test(String(saved.solidColors[target]||''))){
          legacySolidColors[target]=String(saved.solidColors[target]).toLowerCase();
        }
      }
    }else if(GRADIENT_COLOR_PATTERN.test(String(saved.solidColor||''))){
      legacySolidColors.home=String(saved.solidColor).toLowerCase();
      legacySolidColors.player=String(saved.solidColor).toLowerCase();
    }
    const legacySolidTargets=[];
    const normalizeSavedBackgroundMode=mode=>{
      if(mode==='solid')return 'gradient';
      return ['gradient','image'].includes(mode)?mode:'';
    };
    if(saved.backgroundModes&&typeof saved.backgroundModes==='object'){
      for(const target of ['home','player']){
        const rawMode=saved.backgroundModes[target];
        if(rawMode==='solid')legacySolidTargets.push(target);
        const normalizedMode=normalizeSavedBackgroundMode(rawMode);
        if(normalizedMode)appSettings.backgroundModes[target]=normalizedMode;
      }
    }else if(saved.backgroundMode){
      if(saved.backgroundMode==='solid')legacySolidTargets.push('home','player');
      const normalizedMode=normalizeSavedBackgroundMode(saved.backgroundMode);
      if(normalizedMode){
        appSettings.backgroundModes.home=normalizedMode;
        appSettings.backgroundModes.player=normalizedMode;
      }
    }
    if(legacySolidTargets.length){
      const preferredSolidTargets=legacySolidTargets.includes(savedBackgroundTarget)
        ?[savedBackgroundTarget,...legacySolidTargets]
        :legacySolidTargets;
      const legacySolidColor=preferredSolidTargets
        .map(target=>legacySolidColors[target])
        .find(Boolean);
      if(legacySolidColor){
        appSettings.gradientColors[0]=legacySolidColor;
        appSettings.gradientColorCount=1;
      }
    }
    const loadedGradientRatios=resolveLoadedGradientRatios(
      saved.gradientRatios,
      saved.gradientRatiosCustom,
      appSettings.gradientColorCount
    );
    appSettings.gradientRatios=loadedGradientRatios.ratios;
    appSettings.gradientRatiosCustom=loadedGradientRatios.custom;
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
    if(typeof saved.compactHome==='boolean')appSettings.compactHome=saved.compactHome;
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
  $('setting-compact-home').checked=appSettings.compactHome;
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
  }
  state.isPlaying=Boolean(payload.playing);
  updatePlayerStageUI();
  dom.totalTime.textContent=formatTime(state.nativeDuration/1000);
  if(!isUserInteracting&&!dom.progressWrapper.classList.contains('is-seeking')){
    dom.currentTime.textContent=formatTime(state.nativePosition/1000);
    const ratio=state.nativeDuration?Math.min(1,state.nativePosition/state.nativeDuration):0;
    dom.progressBar.style.transform=`scaleX(${ratio})`;
    dom.progressHandle.style.left=`${dom.progressWrapper.clientWidth*ratio}px`;
    dom.progressWrapper.setAttribute('aria-valuenow',String(Math.round(ratio*100)));
  }
  document.body.dataset.playing=String(state.isPlaying);
  dom.playBtn.innerHTML=iconMarkup(state.isPlaying?'pause':'play');
  dom.playerStatus.textContent=state.isPlaying?t('playerStatusPlaying'):t('playerStatusPaused');
  if(!isUserInteracting)updateLyricsHighlight(currentPlaybackTime(),!pendingSeek);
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
