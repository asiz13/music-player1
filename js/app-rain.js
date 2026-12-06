/* Panel rain rendering and responsive layout. */
const RAIN_SOURCE_ASPECT=120/280;
const RAIN_VISUAL_WIDTH_SCALE=.62;
const RAIN_LAYER_CONFIGS={
  under:{
    count:216,
    laneCount:36,
    minWidthFactor:.3,
    maxWidthFactor:.9,
    widthBias:1.08,
    minSize:8,
    maxSize:46,
    durationMin:19,
    durationMax:36,
    previewStart:11,
    previewStep:22
  },
  front:{
    count:216,
    laneCount:36,
    minWidthFactor:.28,
    maxWidthFactor:1,
    widthBias:1.02,
    minSize:10,
    maxSize:62,
    durationMin:19,
    durationMax:36,
    previewStart:18,
    previewStep:22
  }
};
const RAIN_LAYER_KEYS=Object.keys(RAIN_LAYER_CONFIGS);
const RAIN_STATE_SOURCES=Array.from({length:6},(_,index)=>`drop${index+1}.png`);
function rainDropCount(layerKey){
  const multiplier=appSettings.rainDensity==='light'?.5:1;
  const config=RAIN_LAYER_CONFIGS[layerKey];
  return Math.max(config.laneCount,
    Math.round(config.count*multiplier/config.laneCount)*config.laneCount
  );
}
function rainDurationScale(){
  return appSettings.rainDensity==='light'?1.55:1;
}
let rainDrops={under:[],front:[]};
const rainWind={};
const rainMotion={};
const rainLaneProfiles={shared:[]};
let rainLayoutFrame=null;
let rainPanelSignature='';

function createRainLayer(panel){
  let layer=panel.querySelector(':scope > .panel-rain');
  if(!layer){
    layer=document.createElement('div');
    layer.className='panel-rain';
    layer.setAttribute('aria-hidden','true');
    panel.prepend(layer);
  }
  RAIN_LAYER_KEYS.forEach(key=>{
    if(layer.querySelector(`:scope > .rain-field-${key}`))return;
    const field=document.createElement('div');
    field.className=`rain-field rain-field-${key}`;
    field.dataset.rainLayer=key;
    field.setAttribute('aria-hidden','true');
    layer.appendChild(field);
  });
  return layer;
}

function createRainField(panel,key){
  const layer=createRainLayer(panel);
  return layer.querySelector(`:scope > .rain-field-${key}`);
}

function rainLaneProfile(layerKey,lane){
  const random=(minimum,maximum)=>minimum+Math.random()*(maximum-minimum);
  const config=RAIN_LAYER_CONFIGS[layerKey];
  const profiles=rainLaneProfiles.shared;
  if(profiles[lane])return profiles[lane];
  if(!rainMotion.sharedSpin){
    const start=random(-.15,.15);
    const middle=random(.25,.45);
    rainMotion.sharedSpin={
      start,
      middle,
      end:middle+random(.25,.4)
    };
  }
  const {start:sharedSpinStart,middle:sharedSpinMid,end:sharedSpinEnd}=rainMotion.sharedSpin;
  const duration=random(config.durationMin,config.durationMax)*rainDurationScale();
  if(!Number.isFinite(rainWind.shared))rainWind.shared=random(-5,5);
  profiles[lane]={
    duration,
    phase:random(.08,.42),
    x:(lane+.5)*(100/config.laneCount),
    wind:rainWind.shared,
    startSpin:sharedSpinStart,
    midSpin:sharedSpinMid,
    endSpin:sharedSpinEnd,
    startY:random(-64,-62),
    midY:random(42,56),
    endY:random(176,178),
    scaleStart:random(.84,.94),
    scaleMid:random(1.03,1.14),
    scaleEnd:random(1.13,1.3),
    fallEase:'linear'
  };
  return profiles[lane];
}

function createRainDrop(layerKey,index,dropCount=rainDropCount(layerKey)){
  const random=(minimum,maximum)=>minimum+Math.random()*(maximum-minimum);
  const config=RAIN_LAYER_CONFIGS[layerKey];
  const lane=index%config.laneCount;
  const slot=Math.floor(index/config.laneCount);
  const laneDropCount=1+Math.floor((dropCount-lane-1)/config.laneCount);
  const profile=rainLaneProfile(layerKey,lane);
  const size=random(config.minSize,config.maxSize);
  const sourceWidth=size*RAIN_SOURCE_ASPECT;
  // Bias toward the thin end while retaining the full existing-width drops.
  const widthFactor=config.minWidthFactor+
    Math.pow(random(0,1),config.widthBias||1)*(config.maxWidthFactor-config.minWidthFactor);
  const visualWidth=sourceWidth*RAIN_VISUAL_WIDTH_SCALE*widthFactor;
  const frameTilt=0;
  const layerPhaseOffset=layerKey==='front' ? .5/laneDropCount : 0;
  const phase=(profile.phase+layerPhaseOffset+slot/laneDropCount)%1;
  const drop=document.createElement('span');
  drop.className=`rain-drop rain-drop-${layerKey}`;
  drop.dataset.rainLayer=layerKey;
  drop.dataset.rainIndex=String(index);
  drop.dataset.rainLane=String(lane);
  drop.dataset.rainSlot=String(slot);
  drop.dataset.rainPhase=phase.toFixed(3);
  drop.dataset.rainWidthFactor=widthFactor.toFixed(3);
  drop.setAttribute('aria-hidden','true');
  drop.style.setProperty('--x',`${profile.x.toFixed(2)}vw`);
  drop.style.setProperty('--size',`${size.toFixed(2)}px`);
  drop.style.setProperty('--source-width',`${sourceWidth.toFixed(2)}px`);
  drop.style.setProperty('--drop-width',`${visualWidth.toFixed(2)}px`);
  drop.style.setProperty('--width-factor',widthFactor.toFixed(3));
  drop.style.setProperty('--blur',`${random(0,3).toFixed(2)}px`);
  drop.style.setProperty('--duration',`${profile.duration.toFixed(2)}s`);
  drop.dataset.rainDurationScale=rainDurationScale().toFixed(2);
  drop.style.setProperty('--fall-ease',profile.fallEase);
  drop.style.setProperty('--delay',`${(-phase*profile.duration).toFixed(2)}s`);
  drop.style.setProperty('--start-y',`${profile.startY.toFixed(2)}vh`);
  drop.style.setProperty('--mid-y',`${profile.midY.toFixed(2)}vh`);
  drop.style.setProperty('--end-y',`${profile.endY.toFixed(2)}vh`);
  drop.style.setProperty('--drift-mid',`${(profile.wind*.46).toFixed(2)}vw`);
  drop.style.setProperty('--drift-end',`${profile.wind.toFixed(2)}vw`);
  drop.style.setProperty('--fall-scale-start',profile.scaleStart.toFixed(3));
  drop.style.setProperty('--fall-scale-mid',profile.scaleMid.toFixed(3));
  drop.style.setProperty('--fall-scale-end',profile.scaleEnd.toFixed(3));
  drop.style.setProperty('--spin-start',`${profile.startSpin.toFixed(2)}deg`);
  drop.style.setProperty('--spin-mid',`${profile.midSpin.toFixed(2)}deg`);
  drop.style.setProperty('--spin-end',`${profile.endSpin.toFixed(2)}deg`);
  drop.style.setProperty('--rain-opacity',random(.78,.98).toFixed(2));
  drop.style.setProperty('--rain-frame-opacity',random(.88,.99).toFixed(2));
  drop.style.setProperty('--preview-y',`${config.previewStart+slot*config.previewStep}vh`);
  drop.style.setProperty('--frame-scale-x-start',random(1,1.07).toFixed(3));
  drop.style.setProperty('--frame-scale-x-mid',random(.84,.94).toFixed(3));
  drop.style.setProperty('--frame-scale-x-end',random(.68,.82).toFixed(3));
  drop.style.setProperty('--frame-scale-y-start',random(.84,.93).toFixed(3));
  drop.style.setProperty('--frame-scale-y-mid',random(1.05,1.15).toFixed(3));
  drop.style.setProperty('--frame-scale-y-end',random(1.16,1.3).toFixed(3));
  drop.style.setProperty('--frame-rotate-start',`${frameTilt.toFixed(2)}deg`);
  drop.style.setProperty('--frame-rotate-mid',`${(frameTilt+random(.15,.25)).toFixed(2)}deg`);
  drop.style.setProperty('--frame-rotate-end',`${(frameTilt+random(.35,.45)).toFixed(2)}deg`);
  const frame=(index+slot*2)%RAIN_STATE_SOURCES.length;
  const image=document.createElement('img');
  image.src=RAIN_STATE_SOURCES[frame];
  image.alt='';
  image.draggable=false;
  image.decoding='async';
  drop.dataset.rainFrame=String(frame+1);
  drop.appendChild(image);
  return drop;
}

function visibleRainPanels(){
  return [...document.querySelectorAll('.layout > .panel')].filter(panel=>{
    const style=getComputedStyle(panel);
    const rect=panel.getBoundingClientRect();
    return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>1&&rect.height>1;
  });
}

function refreshRainLayout(force=false){
  if(force)rainPanelSignature='';
  if(rainLayoutFrame!==null)cancelAnimationFrame(rainLayoutFrame);
  rainLayoutFrame=requestAnimationFrame(()=>{
    rainLayoutFrame=null;
    const panels=visibleRainPanels();
    if(!panels.length)return;
    const signature=panels.map(panel=>`${panel.className}:${panel.dataset.panelId||''}`).join('|');
    if(signature===rainPanelSignature)return;
    rainPanelSignature=signature;
    const areas=panels.map(panel=>{
      const rect=panel.getBoundingClientRect();
      return Math.max(1,rect.width*rect.height);
    });
    const totalArea=areas.reduce((sum,area)=>sum+area,0);
    RAIN_LAYER_KEYS.forEach(key=>{
      const drops=rainDrops[key];
      let assigned=0;
      let areaBefore=0;
      panels.forEach((panel,index)=>{
        areaBefore+=areas[index];
        const target=index===panels.length-1
          ? drops.length
          : Math.round(drops.length*areaBefore/totalArea);
        const field=createRainField(panel,key);
        const count=Math.max(0,target-assigned);
        drops.slice(assigned,assigned+count).forEach(drop=>field.appendChild(drop));
        assigned+=count;
      });
    });
  });
}

function renderRainDrops(){
  document.querySelectorAll('.layout > .panel > .panel-rain .rain-field').forEach(field=>{
    field.replaceChildren();
  });
  rainLaneProfiles.shared.length=0;
  delete rainMotion.sharedSpin;
  delete rainWind.shared;
  RAIN_LAYER_KEYS.forEach(key=>{
    const count=rainDropCount(key);
    rainDrops[key]=Array.from({length:count},(_,index)=>createRainDrop(key,index,count));
  });
  const firstPanel=document.querySelector('.layout > .panel');
  if(firstPanel){
    RAIN_LAYER_KEYS.forEach(key=>{
      const field=createRainField(firstPanel,key);
      rainDrops[key].forEach(drop=>field.appendChild(drop));
    });
  }
  refreshRainLayout(true);
}

function rebuildPanelRain(){
  document.querySelectorAll('.layout > .panel').forEach(createRainLayer);
  renderRainDrops();
}

function setupPanelRain(){
  document.querySelectorAll('.layout > .panel').forEach(createRainLayer);
  renderRainDrops();
  const layout=document.querySelector('.layout');
  const schedule=()=>refreshRainLayout();
  new MutationObserver(schedule).observe(document.body,{
    attributes:true,
    attributeFilter:['data-view','data-layout-mode']
  });
  if(layout){
    new MutationObserver(schedule).observe(layout,{
      attributes:true,
      attributeFilter:['class','data-layout-mode']
    });
  }
  window.addEventListener('resize',schedule,{passive:true});
}

// ===================== 初始化 =====================
