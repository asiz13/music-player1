/* Downloads, image cropping, ringtones, deletion, and track actions. */
async function collectFilesFromDirectoryHandle(handle,prefix=''){
  const files=[];
  for await(const [name,entry] of handle.entries()){
    const relativePath=prefix?`${prefix}/${name}`:name;
    if(entry.kind==='directory'){
      files.push(...await collectFilesFromDirectoryHandle(entry,relativePath));
      continue;
    }
    try{
      const file=await entry.getFile();
      try{file.relativePath=relativePath;}catch(error){}
      files.push(file);
    }catch(error){
      console.warn('directory entry could not be read',relativePath,error);
    }
  }
  return files;
}

async function chooseDownloadFolder(){
  if(!nativeMusicSquare?.chooseDownloadFolder){
    if(typeof window.showDirectoryPicker==='function'){
      try{
        const handle=await window.showDirectoryPicker({mode:'read'});
        appSettings.downloadLocation=handle.name;
        $('download-location-label').textContent=handle.name;
        saveAppSettings();
        const files=await collectFilesFromDirectoryHandle(handle);
        await importLocalAudio(files);
      }catch(error){
        if(error?.name!=='AbortError')showToast(`目录读取失败：${error?.message||'请重试'}`);
      }
      return;
    }
    $('local-folder-input').click();
    return;
  }
  try{
    const result=await nativeMusicSquare.chooseDownloadFolder();
    if(result?.name){
      appSettings.downloadLocation=result.name;
      $('download-location-label').textContent=result.name;
      saveAppSettings();
    }
    if(Array.isArray(result?.files)&&result.files.length){
      await importNativeFileEntries(result.files,false);
    }else if(result?.name){
      showToast('目录已选择，未发现可导入的本地音乐');
    }
  }catch(error){
    showToast(`目录选择失败：${error?.message||'请重试'}`);
  }
}

async function refreshBatteryOptimizationStatus(){
  const label=$('battery-optimization-status');
  const native=getNativeMusicSquare();
  if(!native?.getBatteryOptimizationStatus){
    label.textContent='省电状态检测仅在 Android 应用中可用';
    return;
  }
  try{
    const result=await native.getBatteryOptimizationStatus();
    label.textContent=result?.ignoringOptimizations
      ?'当前应用不受电池优化限制'
      :'系统电池优化可能限制后台播放；可在省电设置中检查';
  }catch(error){
    label.textContent='暂时无法读取电池优化状态';
  }
}

async function openImageCropper(file,purpose){
  try{
    const previewUrl=URL.createObjectURL(file);
    const image=new Image();
    image.decoding='async';
    image.src=previewUrl;
    await image.decode();
    const target=purpose==='avatar'?'avatar':appSettings.backgroundTarget;
    cropState={
      image,
      previewUrl,
      purpose,
      target,
      file,
      width:image.naturalWidth||image.width,
      height:image.naturalHeight||image.height,
      zoom:1,
      renderScale:1,
      left:0,
      top:0,
      drag:null,
      pointers:new Map(),
      pinch:null
    };
    $('image-crop-title').textContent=purpose==='avatar'
      ?'裁剪头像'
      :`调整${target==='player'?'播放器':'主页'}底图`;
    $('image-crop-zoom').value='1';
    $('image-crop-zoom-value').textContent='1.0×';
    $('image-crop-preview').src=previewUrl;
    $('image-crop-modal').classList.add('show');
    requestAnimationFrame(()=>layoutCropImage(true));
  }catch(error){
    showToast('图片读取失败');
  }
}

function layoutCropImage(reset=false){
  if(!cropState)return;
  const stage=$('image-crop-stage');
  const aspect=cropState.purpose==='avatar'?1:window.innerWidth/window.innerHeight;
  const maxWidth=Math.min(420,stage.parentElement.clientWidth);
  const maxHeight=Math.min(window.innerHeight*.52,440);
  const width=Math.max(80,Math.min(maxWidth,maxHeight*aspect));
  const height=width/aspect;
  stage.style.width=`${width}px`;
  stage.style.height=`${height}px`;
  const stageWidth=stage.clientWidth;
  const stageHeight=stage.clientHeight;
  cropState.imageWidth=cropState.width||cropState.image.naturalWidth||cropState.image.width;
  cropState.imageHeight=cropState.height||cropState.image.naturalHeight||cropState.image.height;
  cropState.baseScale=Math.max(stageWidth/cropState.imageWidth,stageHeight/cropState.imageHeight);
  if(reset){
    cropState.zoom=Number($('image-crop-zoom').value)||1;
    cropState.renderScale=cropState.baseScale*cropState.zoom;
    cropState.left=(stageWidth-cropState.imageWidth*cropState.renderScale)/2;
    cropState.top=(stageHeight-cropState.imageHeight*cropState.renderScale)/2;
  }
  renderCropPreview();
}

function renderCropPreview(){
  if(!cropState)return;
  const stage=$('image-crop-stage');
  const image=$('image-crop-preview');
  const width=cropState.imageWidth*cropState.renderScale;
  const height=cropState.imageHeight*cropState.renderScale;
  cropState.left=Math.max(stage.clientWidth-width,Math.min(0,cropState.left));
  cropState.top=Math.max(stage.clientHeight-height,Math.min(0,cropState.top));
  image.style.width=`${width}px`;
  image.style.height=`${height}px`;
  image.style.left=`${cropState.left}px`;
  image.style.top=`${cropState.top}px`;
}

function closeImageCropper(){
  $('image-crop-modal').classList.remove('show');
  $('image-crop-preview').removeAttribute('src');
  if(cropState){
    URL.revokeObjectURL(cropState.previewUrl);
  }
  cropState=null;
}

function zoomCropAt(nextZoom,clientX,clientY){
  if(!cropState)return;
  const stage=$('image-crop-stage');
  const rect=stage.getBoundingClientRect();
  const pointX=Math.max(0,Math.min(stage.clientWidth,clientX-rect.left));
  const pointY=Math.max(0,Math.min(stage.clientHeight,clientY-rect.top));
  const imageX=(pointX-cropState.left)/cropState.renderScale;
  const imageY=(pointY-cropState.top)/cropState.renderScale;
  cropState.zoom=Math.max(1,Math.min(3,Number(nextZoom)||1));
  cropState.renderScale=cropState.baseScale*cropState.zoom;
  cropState.left=pointX-imageX*cropState.renderScale;
  cropState.top=pointY-imageY*cropState.renderScale;
  $('image-crop-zoom').value=String(cropState.zoom);
  $('image-crop-zoom-value').textContent=`${cropState.zoom.toFixed(1)}×`;
  renderCropPreview();
}

async function applyImageCrop(){
  if(!cropState)return;
  const stage=$('image-crop-stage');
  const scale=cropState.renderScale;
  const sourceX=-cropState.left/scale;
  const sourceY=-cropState.top/scale;
  const sourceWidth=stage.clientWidth/scale;
  const sourceHeight=stage.clientHeight/scale;
  if(cropState.purpose==='avatar'){
    try{
      const canvas=document.createElement('canvas');
      canvas.width=512;
      canvas.height=512;
      const context=canvas.getContext('2d');
      context.drawImage(
        cropState.image,
        sourceX,sourceY,sourceWidth,sourceHeight,
        0,0,512,512
      );
      const imageData=canvas.toDataURL('image/jpeg',0.84);
      $('avatar-image').src=imageData;
      $('avatar-image').hidden=false;
      $('avatar-placeholder').hidden=true;
      localStorage.setItem('musicsquare-avatar',imageData);
      closeImageCropper();
    }catch(error){
      showToast('头像保存失败，请选择较小的图片');
    }
    return;
  }
  const target=cropState.target==='player'?'player':'home';
  const file=cropState.file;
  const renderedWidth=cropState.imageWidth*scale;
  const renderedHeight=cropState.imageHeight*scale;
  const widthFit=cropState.baseScale===stage.clientWidth/cropState.imageWidth;
  const positionX=renderedWidth<=stage.clientWidth
    ?50
    :Math.max(0,Math.min(100,cropState.left/(stage.clientWidth-renderedWidth)*100));
  const positionY=renderedHeight<=stage.clientHeight
    ?50
    :Math.max(0,Math.min(100,cropState.top/(stage.clientHeight-renderedHeight)*100));
  const key=`background-${target}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try{
    await saveLocalFile(key,file);
    const previousKey=appSettings.backgroundAssets[target];
    const previousUrl=backgroundObjectUrls.get(target);
    if(previousUrl)URL.revokeObjectURL(previousUrl);
    backgroundObjectUrls.set(target,URL.createObjectURL(file));
    appSettings.backgroundAssets[target]=key;
    appSettings.backgroundImages[target]='';
    appSettings.backgroundMeta[target]=normalizeBackgroundMeta({
      zoom:cropState.zoom,
      sizeMode:widthFit?'width':'height',
      positionX,
      positionY,
      name:file.name,
      type:file.type,
      animated:/image\/(gif|apng)|\.(gif|apng)$/i.test(`${file.type} ${file.name}`)
    });
    appSettings.backgroundTarget=target;
    appSettings.backgroundModes[target]='image';
    if(previousKey&&previousKey!==key&&typeof deleteLocalFile==='function'){
      deleteLocalFile(previousKey).catch(()=>{});
    }
    closeImageCropper();
    applyBackgroundMode('image',true,target);
    showToast(`已更新${target==='player'?'播放器':'主页'}底图`);
  }catch(error){
    showToast('底图保存失败，请选择较小的图片');
  }
}

function ringtoneTime(ms){
  return formatTime(Math.max(0,Number(ms)||0)/1000);
}

function ringtoneLyricsForTrack(track){
  const currentLyrics=state.currentTrack?.uid===track?.uid?state.lyricLines:[];
  const lines=Array.isArray(currentLyrics)&&currentLyrics.length
    ?currentLyrics
    :parseLRC(track?.lrc||'');
  return lines
    .filter(line=>line&&line.text&&Number.isFinite(Number(line.time)))
    .map(line=>({time:Math.max(0,Number(line.time)),text:String(line.text).trim()}))
    .filter(line=>line.text);
}

function ringtoneLyricIndexAt(lines,timeMs){
  let active=-1;
  for(let index=0;index<lines.length;index++){
    if(lines[index].time*1000>timeMs+80)break;
    active=index;
  }
  return active;
}

function sortedRingtoneLyricRange(firstMs,secondMs,durationMs){
  const minLength=Math.min(1000,Math.max(1,durationMs));
  let startMs=Math.max(0,Math.min(durationMs,Math.min(firstMs,secondMs)));
  let endMs=Math.max(0,Math.min(durationMs,Math.max(firstMs,secondMs)));
  if(endMs-startMs<minLength){
    startMs=Math.max(0,Math.min(startMs,durationMs-minLength));
    endMs=Math.min(durationMs,startMs+minLength);
  }
  return {startMs,endMs};
}

function ringtoneLyricPrompt(picker){
  const anchors=Array.isArray(picker?.lyricAnchors)?picker.lyricAnchors:[];
  const selected=anchors.filter(value=>Number.isFinite(value)).length;
  if(!selected)return '第一次点击选择开始时间';
  if(selected===1)return '第二次点击选择结束时间';
  return picker.lyricPickSlot===0?'点击歌词替换开始时间':'点击歌词替换结束时间';
}

function renderRingtoneLyrics(picker){
  const wrap=$('ringtone-range-lyrics');
  if(!wrap)return;
  const signature=(picker.lyricLines||[]).map(line=>`${line.time}:${line.text}`).join('|')||'empty';
  if(wrap.dataset.signature!==signature){
    wrap.replaceChildren();
    wrap.dataset.signature=signature;
    if(!picker.lyricLines.length){
      const empty=document.createElement('div');
      empty.className='ringtone-range-lyric-empty';
      empty.textContent='未获取到歌词，可拖动下方进度选择时间。';
      wrap.appendChild(empty);
    }else{
      picker.lyricLines.forEach((line,index)=>{
        const button=document.createElement('button');
        button.type='button';
        button.className='ringtone-range-lyric';
        button.dataset.ringtoneLyricIndex=String(index);
        button.setAttribute('role','option');
        const time=document.createElement('span');
        time.className='ringtone-range-lyric-time';
        time.textContent=ringtoneTime(line.time*1000);
        const text=document.createElement('span');
        text.className='ringtone-range-lyric-text';
        text.textContent=line.text;
        const role=document.createElement('span');
        role.className='ringtone-range-lyric-role';
        role.hidden=true;
        button.append(time,text,role);
        wrap.appendChild(button);
      });
    }
  }

  const anchors=Array.isArray(picker.lyricAnchors)?picker.lyricAnchors:[];
  const anchorIndexes=Array.isArray(picker.lyricAnchorIndexes)?picker.lyricAnchorIndexes:[];
  let startSlot=-1;
  let endSlot=-1;
  if(Number.isFinite(anchors[0])&&Number.isFinite(anchors[1])){
    const firstIsStart=anchors[0]<=anchors[1];
    startSlot=firstIsStart?0:1;
    endSlot=firstIsStart?1:0;
  }else if(Number.isFinite(anchors[0])){
    startSlot=0;
  }else if(Number.isFinite(anchors[1])){
    startSlot=1;
  }
  const startIndex=startSlot>=0?anchorIndexes[startSlot]:-1;
  const endIndex=endSlot>=0?anchorIndexes[endSlot]:-1;
  wrap.querySelectorAll('.ringtone-range-lyric').forEach((button,index)=>{
    const isStart=index===startIndex;
    const isEnd=index===endIndex;
    const selected=isStart||isEnd;
    button.classList.toggle('is-active',selected);
    button.classList.toggle('is-start',isStart);
    button.classList.toggle('is-end',isEnd);
    button.setAttribute('aria-selected',String(selected));
    const role=button.querySelector('.ringtone-range-lyric-role');
    if(role){
      role.hidden=!selected;
      role.textContent=isStart&&isEnd?'开始 / 结束':isStart?'开始':isEnd?'结束':'';
    }
  });
  if(Number.isInteger(picker.scrollLyricIndex)){
    const target=wrap.querySelector(`[data-ringtone-lyric-index="${picker.scrollLyricIndex}"]`);
    picker.scrollLyricIndex=null;
    if(target){
      const top=target.offsetTop-(wrap.clientHeight-target.offsetHeight)/2;
      wrap.scrollTo({top:Math.max(0,top),behavior:'smooth'});
    }
  }
}

function renderRingtoneRangePicker(){
  const picker=ringtonePickerState;
  if(!picker)return;
  const duration=Math.max(1,picker.durationMs||0);
  const startRatio=Math.max(0,Math.min(1,picker.startMs/duration));
  const endRatio=Math.max(startRatio,Math.min(1,picker.endMs/duration));
  const startLabel=ringtoneTime(picker.startMs);
  const endLabel=ringtoneTime(picker.endMs);
  const selectedDuration=Math.max(0,picker.endMs-picker.startMs);
  $('ringtone-range-title').textContent=ringtoneLyricPrompt(picker);
  $('ringtone-range-start-label').textContent=startLabel;
  $('ringtone-range-end-label').textContent=endLabel;
  $('ringtone-range-duration').textContent=ringtoneTime(selectedDuration);
  $('ringtone-range-start').style.left=`${startRatio*100}%`;
  $('ringtone-range-end').style.left=`${endRatio*100}%`;
  $('ringtone-range-selected').style.left=`${startRatio*100}%`;
  $('ringtone-range-selected').style.width=`${Math.max(0,(endRatio-startRatio)*100)}%`;
  $('ringtone-range-start').setAttribute('aria-valuemax',String(Math.max(0,Math.round(duration/1000))));
  $('ringtone-range-start').setAttribute('aria-valuenow',String(Math.round(picker.startMs/1000)));
  $('ringtone-range-start').setAttribute('aria-valuetext',startLabel);
  $('ringtone-range-end').setAttribute('aria-valuemax',String(Math.max(0,Math.round(duration/1000))));
  $('ringtone-range-end').setAttribute('aria-valuenow',String(Math.round(picker.endMs/1000)));
  $('ringtone-range-end').setAttribute('aria-valuetext',endLabel);
  $('ringtone-range-status').textContent=picker.message||`拖动两端选择片段，当前已选 ${ringtoneTime(selectedDuration)}。`;
  $('ringtone-range-summary').textContent=picker.busy
    ?'正在准备铃声片段…'
    :`${startLabel} - ${endLabel} · ${ringtoneTime(selectedDuration)}`;
  $('ringtone-range-confirm').disabled=Boolean(picker.busy)||selectedDuration<Math.min(1000,duration);
  $('ringtone-range-track').classList.toggle('is-busy',Boolean(picker.busy));
  renderRingtoneLyrics(picker);
}

function selectRingtoneLyric(index){
  const picker=ringtonePickerState;
  if(!picker||picker.busy||!picker.durationMs)return;
  const lineIndex=Math.round(Number(index));
  const line=picker.lyricLines[lineIndex];
  if(!line)return;
  const minLength=Math.min(1000,picker.durationMs);
  const lineMs=Math.round(line.time*1000);
  const slot=picker.lyricPickSlot===1?1:0;
  picker.lyricAnchors[slot]=lineMs;
  picker.lyricAnchorIndexes[slot]=lineIndex;
  picker.scrollLyricIndex=lineIndex;
  if(Number.isFinite(picker.lyricAnchors[0])&&Number.isFinite(picker.lyricAnchors[1])){
    const range=sortedRingtoneLyricRange(
      picker.lyricAnchors[0],
      picker.lyricAnchors[1],
      picker.durationMs
    );
    picker.startMs=range.startMs;
    picker.endMs=range.endMs;
  }else{
    const previousLength=Math.max(minLength,picker.endMs-picker.startMs);
    picker.startMs=Math.max(0,Math.min(lineMs,picker.durationMs-minLength));
    picker.endMs=Math.min(
      picker.durationMs,
      Math.max(picker.startMs+minLength,picker.startMs+previousLength)
    );
  }
  picker.lyricPickSlot=slot===0?1:0;
  const nextRole=picker.lyricPickSlot===0?'开始':'结束';
  picker.message=Number.isFinite(picker.lyricAnchors[1])
    ?`已按歌词时间排序：开始 ${ringtoneTime(picker.startMs)}，结束 ${ringtoneTime(picker.endMs)}。下一次点击替换${nextRole}歌词。`
    :`已选择开始歌词 ${ringtoneTime(picker.startMs)}，请选择结束歌词。`;
  renderRingtoneRangePicker();
}

function syncRingtoneLyricAnchorsFromRange(picker){
  if(!picker?.lyricLines?.length)return;
  picker.lyricAnchors=[picker.startMs,picker.endMs];
  picker.lyricAnchorIndexes=[
    ringtoneLyricIndexAt(picker.lyricLines,picker.startMs),
    ringtoneLyricIndexAt(picker.lyricLines,Math.max(picker.startMs,picker.endMs-1))
  ];
}

function closeRingtoneRangePicker(){
  if(!ringtonePickerState)return;
  ringtonePickerState=null;
  $('ringtone-range-backdrop').classList.remove('show','is-resizing');
  $('ringtone-range-backdrop').setAttribute('aria-hidden','true');
  $('ringtone-range-confirm').disabled=true;
  $('ringtone-range-status').textContent='正在读取歌曲时长…';
  $('ringtone-range-summary').textContent='正在准备铃声片段…';
  const lyrics=$('ringtone-range-lyrics');
  lyrics.replaceChildren();
  delete lyrics.dataset.signature;
}

async function openRingtoneRangePicker(track){
  if(!track?.nativeUri){
    showToast('当前歌曲没有可裁剪的本地文件');
    return;
  }
  const native=getNativeMusicSquare();
  if(!native?.setAsRingtone){
    showToast('当前环境不支持设置来电铃声');
    return;
  }
  const sequence=++ringtonePickerSequence;
  ringtonePickerState={
    sequence,
    track,
    durationMs:0,
    startMs:0,
    endMs:0,
    busy:true,
    drag:null,
    resize:null,
    lyricLines:ringtoneLyricsForTrack(track),
    lyricAnchors:[null,null],
    lyricAnchorIndexes:[null,null],
    lyricPickSlot:0,
    scrollLyricIndex:null,
    message:'正在读取歌曲时长…'
  };
  const backdrop=$('ringtone-range-backdrop');
  const panel=$('ringtone-range-panel');
  backdrop.classList.add('show');
  backdrop.setAttribute('aria-hidden','false');
  if(ringtonePanelSize){
    panel.style.setProperty('--ringtone-panel-width',`${ringtonePanelSize.width}px`);
    panel.style.setProperty('--ringtone-panel-height',`${ringtonePanelSize.height}px`);
  }
  $('ringtone-range-title').textContent='第一次点击选择开始时间';
  $('ringtone-range-status').textContent='正在读取歌曲时长…';
  $('ringtone-range-start-label').textContent='00:00';
  $('ringtone-range-end-label').textContent='00:00';
  $('ringtone-range-duration').textContent='00:00';
  $('ringtone-range-selected').style.left='0%';
  $('ringtone-range-selected').style.width='0%';
  $('ringtone-range-start').style.left='0%';
  $('ringtone-range-end').style.left='0%';
  $('ringtone-range-confirm').disabled=true;
  renderRingtoneRangePicker();
  panel.focus({preventScroll:true});

  let info={};
  try{
    if(typeof native.getAudioInfo==='function'){
      info=await native.getAudioInfo({uri:track.nativeUri});
    }
  }catch(error){
    console.warn('ringtone audio info unavailable',error);
  }
  if(sequence!==ringtonePickerState?.sequence)return;
  const storedDuration=normalizeTrackDuration(track.duration,false)||0;
  const durationMs=Math.round(Number(info?.durationMs)||storedDuration*1000);
  if(!Number.isFinite(durationMs)||durationMs<1){
    ringtonePickerState.busy=false;
    ringtonePickerState.message='无法读取歌曲时长，请重新导入或下载该歌曲后再试。';
    renderRingtoneRangePicker();
    return;
  }
  ringtonePickerState.durationMs=durationMs;
  ringtonePickerState.startMs=0;
  ringtonePickerState.endMs=Math.min(durationMs,30000);
  ringtonePickerState.busy=false;
  ringtonePickerState.message=ringtonePickerState.lyricLines.length
    ?'第一次点击选择开始，第二次点击选择结束；之后交替替换开始和结束歌词。'
    :'未获取到歌词，可拖动下方进度选择时间，最小时长 1 秒。';
  renderRingtoneRangePicker();
}

function updateRingtoneRangeAtClientX(clientX){
  const picker=ringtonePickerState;
  if(!picker?.drag||picker.busy)return;
  const rect=$('ringtone-range-track').getBoundingClientRect();
  if(rect.width<=0)return;
  const ratio=Math.max(0,Math.min(1,(clientX-rect.left)/rect.width));
  const requested=Math.round(ratio*picker.durationMs);
  const minLength=Math.min(1000,picker.durationMs);
  if(picker.drag.kind==='start'){
    picker.startMs=Math.max(0,Math.min(requested,picker.endMs-minLength));
  }else{
    picker.endMs=Math.max(picker.startMs+minLength,Math.min(requested,picker.durationMs));
  }
  syncRingtoneLyricAnchorsFromRange(picker);
  renderRingtoneRangePicker();
}

function beginRingtoneRangeDrag(kind,event){
  const picker=ringtonePickerState;
  if(!picker||picker.busy||event.pointerType==='mouse'&&event.button!==0)return;
  picker.drag={kind,pointerId:event.pointerId};
  $('ringtone-range-track').classList.add('is-dragging');
  updateRingtoneRangeAtClientX(event.clientX);
  event.preventDefault();
  event.stopPropagation();
}

function finishRingtoneRangeDrag(event){
  const picker=ringtonePickerState;
  if(!picker?.drag||picker.drag.pointerId!==event.pointerId)return;
  picker.drag=null;
  $('ringtone-range-track').classList.remove('is-dragging');
}

function nudgeRingtoneBoundary(kind,event){
  const picker=ringtonePickerState;
  if(!picker||picker.busy)return;
  const step=(event.shiftKey?5000:1000);
  const minLength=Math.min(1000,picker.durationMs);
  if(kind==='start'){
    if(event.key==='ArrowLeft'||event.key==='ArrowDown')picker.startMs=Math.max(0,picker.startMs-step);
    else if(event.key==='ArrowRight'||event.key==='ArrowUp')picker.startMs=Math.min(picker.endMs-minLength,picker.startMs+step);
    else if(event.key==='Home')picker.startMs=0;
    else return;
  }else{
    if(event.key==='ArrowLeft'||event.key==='ArrowDown')picker.endMs=Math.max(picker.startMs+minLength,picker.endMs-step);
    else if(event.key==='ArrowRight'||event.key==='ArrowUp')picker.endMs=Math.min(picker.durationMs,picker.endMs+step);
    else if(event.key==='End')picker.endMs=picker.durationMs;
    else return;
  }
  syncRingtoneLyricAnchorsFromRange(picker);
  event.preventDefault();
  renderRingtoneRangePicker();
}

function beginRingtoneResize(event){
  const picker=ringtonePickerState;
  if(!picker||event.pointerType==='mouse'&&event.button!==0)return;
  const rect=$('ringtone-range-panel').getBoundingClientRect();
  picker.resize={
    pointerId:event.pointerId,
    startX:event.clientX,
    startY:event.clientY,
    width:rect.width,
    height:rect.height
  };
  $('ringtone-range-backdrop').classList.add('is-resizing');
  event.preventDefault();
  event.stopPropagation();
}

function updateRingtoneResize(event){
  const picker=ringtonePickerState;
  if(!picker?.resize||picker.resize.pointerId!==event.pointerId)return;
  const maxWidth=Math.max(300,window.innerWidth-24);
  const maxHeight=Math.max(250,window.innerHeight-24);
  const width=Math.max(Math.min(300,maxWidth),Math.min(maxWidth,picker.resize.width+event.clientX-picker.resize.startX));
  const height=Math.max(Math.min(250,maxHeight),Math.min(maxHeight,picker.resize.height+event.clientY-picker.resize.startY));
  ringtonePanelSize={width,height};
  $('ringtone-range-panel').style.setProperty('--ringtone-panel-width',`${width}px`);
  $('ringtone-range-panel').style.setProperty('--ringtone-panel-height',`${height}px`);
  event.preventDefault();
}

function finishRingtoneResize(event){
  const picker=ringtonePickerState;
  if(!picker?.resize||picker.resize.pointerId!==event.pointerId)return;
  picker.resize=null;
  $('ringtone-range-backdrop').classList.remove('is-resizing');
}

function saveRingtoneAttachment(track,ringtoneUri,startMs,endMs,retainedRingtoneUris=[]){
  if(!track?.uid||!ringtoneUri)return;
  const copies=[
    track,
    state.trackMap.get(track.uid),
    state.currentTrack,
    ...state.favorites,
    ...state.searchResults,
    ...state.playlists.flatMap(playlist=>playlist.tracks||[])
  ].filter(item=>item?.uid===track.uid);
  new Set(copies).forEach(item=>{
    item.ringtoneUri=ringtoneUri;
    item.ringtoneCopyUris=[...new Set([ringtoneUri,...retainedRingtoneUris].filter(Boolean))];
    item.ringtoneStartMs=startMs;
    item.ringtoneEndMs=endMs;
    item.ringtoneCreatedAt=Date.now();
  });
  saveLibraryToStorage();
}

async function confirmRingtoneRange(){
  const picker=ringtonePickerState;
  if(!picker||picker.busy)return;
  const minLength=Math.min(1000,picker.durationMs);
  if(picker.endMs-picker.startMs<minLength){
    showToast('铃声片段至少需要 1 秒');
    return;
  }
  const native=getNativeMusicSquare();
  if(!native?.setAsRingtone)return showToast('当前环境不支持设置来电铃声');
  picker.busy=true;
  picker.message='正在从本地音频生成铃声，原歌曲文件不会修改…';
  renderRingtoneRangePicker();
  try{
    const previousRingtoneUri=picker.track.ringtoneUri||'';
    const previousCopies=[...new Set([
      previousRingtoneUri,
      ...(picker.track.ringtoneCopyUris||[])
    ].filter(Boolean))];
    const result=await native.setAsRingtone({
      uri:picker.track.nativeUri,
      title:picker.track.title||'六日来电铃声',
      startMs:picker.startMs,
      endMs:picker.endMs,
      replaceRingtoneUri:previousRingtoneUri,
      replaceRingtoneUris:previousCopies
    });
    if(!result?.uri)throw new Error('系统未返回铃声副本地址，请重试');
    const applied=result.applied===true&&result.verified===true;
    if(result?.uri)saveRingtoneAttachment(
      picker.track,
      result.uri,
      picker.startMs,
      picker.endMs,
      Array.isArray(result.retainedRingtoneUris)?result.retainedRingtoneUris:previousCopies
    );
    if(ringtonePickerState===picker)closeRingtoneRangePicker();
    showToast(applied
      ?`已设为来电铃声：${ringtoneTime(picker.startMs)} - ${ringtoneTime(picker.endMs)}，原歌曲未修改`
      :'铃声副本已保存，但系统未确认应用；可到系统设置中选择该铃声');
  }catch(error){
    if(ringtonePickerState===picker){
      picker.busy=false;
      picker.message=error?.message||'裁剪铃声失败，请重试。';
      renderRingtoneRangePicker();
    }
    showToast(error?.message||'设置来电铃声失败');
  }
}

function openLocalDeleteDialog(track,tab){
  if(!track)return;
  pendingLocalDelete={track,tab};
  const hasDeviceFile=track.source==='local'&&Boolean(track.nativeUri)&&
    typeof nativeMusicSquare?.deleteLocalAudio==='function';
  $('local-delete-track-name').textContent=[track.title,track.artist].filter(Boolean).join(' · ')||'本地歌曲';
  const fileName=track.localFileName||track.localRelativePath||'';
  $('local-delete-file-name').textContent=fileName
    ?`文件：${fileName}。仅从列表移除时，手机中的文件会保留。`
    :'仅从列表移除时，手机中的文件会保留。';
  const fileButton=$('local-delete-with-file');
  fileButton.disabled=!hasDeviceFile;
  const hasRingtone=Boolean(track.ringtoneUri);
  const ringtoneButton=$('local-delete-ringtone');
  const canDeleteRingtone=hasRingtone&&
    typeof nativeMusicSquare?.deleteRingtoneCopy==='function';
  ringtoneButton.hidden=!canDeleteRingtone;
  ringtoneButton.disabled=false;
  $('local-delete-file-hint').textContent=hasDeviceFile
    ?hasRingtone
      ?'删除手机中对应的歌曲文件及已生成的铃声副本，无法撤销。'
      :'删除手机中对应的歌曲文件，无法撤销。'
    :'当前歌曲没有可删除的手机原文件，只会清理应用内记录。';
  $('local-delete-modal').classList.add('show');
}

function closeLocalDeleteDialog(){
  pendingLocalDelete=null;
  $('local-delete-modal').classList.remove('show');
}

function removeTrackFromActiveList(track,tab){
  if(!track)return;
  if(tab==='playlists'){
    removeTrackFromCurrentPlaylist(track.uid,false);
  }else if(tab==='favorites'){
    state.favorites=state.favorites.filter(item=>item.uid!==track.uid);
    saveLibraryToStorage();
    renderPlaylistList();
  }else{
    state.searchResults=state.searchResults.filter(item=>item.uid!==track.uid);
    dom.searchCount.textContent=state.searchResults.length;
    renderMiniSearchList();
    renderPlaylistList();
  }
}

function removeTrackEverywhere(track){
  if(!track)return;
  state.searchResults=state.searchResults.filter(item=>item.uid!==track.uid);
  state.favorites=state.favorites.filter(item=>item.uid!==track.uid);
  state.playlists.forEach(playlist=>{
    playlist.tracks=(playlist.tracks||[]).filter(item=>item.uid!==track.uid);
  });
  state.selectedTracks.delete(track.uid);
  state.trackMap.delete(track.uid);
  if(state.playContext.type==='playlist'){
    const playlist=state.playlists.find(item=>item.id===state.playContext.playlistId);
    state.playContext.index=playlist?.tracks.findIndex(item=>item.uid===state.currentTrack?.uid)??-1;
  }else if(state.playContext.type==='favorites'){
    state.playContext.index=state.favorites.findIndex(item=>item.uid===state.currentTrack?.uid);
  }else{
    state.playContext.index=state.searchResults.findIndex(item=>item.uid===state.currentTrack?.uid);
  }
  saveLibraryToStorage();
  renderPlaylistOptions();
  renderPlaylistList();
  dom.searchCount.textContent=state.searchResults.length;
}

function trackStillReferenced(track){
  if(!track)return false;
  if(state.currentTrack?.uid===track.uid)return true;
  if(state.searchResults.some(item=>item.uid===track.uid))return true;
  if(state.favorites.some(item=>item.uid===track.uid))return true;
  return state.playlists.some(playlist=>(playlist.tracks||[]).some(item=>item.uid===track.uid));
}

async function cleanupLocalTrackCache(track){
  if(!track)return;
  if(track.audioUrl?.startsWith('blob:')){
    try{URL.revokeObjectURL(track.audioUrl);}catch(error){}
  }
  const keys=[track.localFileKey,track.lrcFileKey].filter(Boolean);
  for(const key of new Set(keys)){
    try{await deleteLocalFile(key);}catch(error){console.warn('local cache cleanup failed',error);}
  }
}

function removeLocalTrackFromList(){
  const pending=pendingLocalDelete;
  if(!pending)return;
  const {track,tab}=pending;
  removeTrackFromActiveList(track,tab);
  closeLocalDeleteDialog();
  if(!trackStillReferenced(track))void cleanupLocalTrackCache(track);
  showToast('已从歌曲列表移除，手机原文件已保留');
}

function clearRingtoneAttachment(track){
  if(!track?.uid)return;
  const copies=[
    track,
    state.trackMap.get(track.uid),
    state.currentTrack,
    ...state.favorites,
    ...state.searchResults,
    ...state.playlists.flatMap(playlist=>playlist.tracks||[])
  ].filter(item=>item?.uid===track.uid);
  new Set(copies).forEach(item=>{
    delete item.ringtoneUri;
    delete item.ringtoneCopyUris;
    delete item.ringtoneStartMs;
    delete item.ringtoneEndMs;
    delete item.ringtoneCreatedAt;
  });
  saveLibraryToStorage();
}

async function removeLocalTrackRingtoneOnly(){
  const pending=pendingLocalDelete;
  const track=pending?.track;
  if(!track?.ringtoneUri)return;
  const native=getNativeMusicSquare();
  if(!native?.deleteRingtoneCopy){
    showToast('当前环境不支持单独删除铃声副本');
    return;
  }
  const button=$('local-delete-ringtone');
  button.disabled=true;
  const hint=button.querySelector('small');
  if(hint)hint.textContent='正在删除此歌铃声副本…';
  try{
    const ringtoneUris=[track.ringtoneUri,...(track.ringtoneCopyUris||[])]
      .filter((uri,index,all)=>uri&&all.indexOf(uri)===index);
    for(const uri of ringtoneUris){
      const result=await native.deleteRingtoneCopy({uri});
      if(!result?.deleted)throw new Error('系统未删除铃声副本');
    }
    clearRingtoneAttachment(track);
    closeLocalDeleteDialog();
    showToast('已单独删除此歌铃声副本，原歌曲仍在');
  }catch(error){
    button.disabled=false;
    if(hint)hint.textContent='只删除由这首歌生成的铃声，保留原歌曲和歌曲记录。';
    showToast(error?.message||'删除铃声副本失败');
  }
}

async function removeLocalTrackWithFile(){
  const pending=pendingLocalDelete;
  if(!pending?.track?.nativeUri)return;
  const native=getNativeMusicSquare();
  if(!native?.deleteLocalAudio){
    showToast('当前环境不支持删除手机文件');
    return;
  }
  const button=$('local-delete-with-file');
  button.disabled=true;
  $('local-delete-file-hint').textContent='正在删除手机文件…';
  try{
    const deletePayload={
      uri:pending.track.nativeUri,
      ringtoneUri:pending.track.ringtoneUri||''
    };
    if(pending.track.ringtoneCopyUris?.length)deletePayload.ringtoneCopyUris=pending.track.ringtoneCopyUris;
    const result=await native.deleteLocalAudio(deletePayload);
    if(!result?.deleted)throw new Error('系统未删除该文件');
    const removedCurrent=pending.track.uid===state.currentTrack?.uid;
    removeTrackEverywhere(pending.track);
    await cleanupLocalTrackCache(pending.track);
    if(removedCurrent){
      state.isPlaying=false;
      state.nativePlayback=false;
      state.currentTrack=null;
      dom.audio.pause();
      nativeMusicSquare?.stop?.();
      dom.trackTitle.textContent='暂未选择歌曲';
      dom.trackArtist.textContent='';
      dom.playerStatus.textContent=t('playerStatusIdle');
    }
    closeLocalDeleteDialog();
    const ringtoneFailed=pending.track.ringtoneUri&&result.ringtoneDeleted===false;
    showToast(ringtoneFailed
      ?'歌曲文件已删除，但关联铃声副本未能删除'
      :pending.track.ringtoneUri
        ?'已删除手机文件、关联铃声和歌曲记录'
        :'已删除手机文件和歌曲记录');
  }catch(error){
    button.disabled=false;
    $('local-delete-file-hint').textContent='删除失败，文件仍保留。可改为仅从列表移除。';
    showToast(error?.message||'删除手机文件失败');
  }
}

function openTrackActions(track){
  activeMenuTrack=track;
  $('sheet-track-title').textContent=[track.title,track.artist].filter(Boolean).join(' · ');
  $('sheet-ringtone').hidden=!(track.source==='local'&&track.nativeUri&&
    typeof nativeMusicSquare?.setAsRingtone==='function');
  $('sheet-refresh-source').hidden=track.source==='local';
  $('sheet-remove').querySelector('span').textContent=track.source==='local'
    ?'删除本地歌曲'
    :'从当前歌单删除';
  const select=$('sheet-playlist-target');
  select.innerHTML='';
  state.playlists.forEach(playlist=>{
    const option=document.createElement('option');
    option.value=playlist.id;
    option.textContent=playlist.name;
    select.appendChild(option);
  });
  if(!state.playlists.length){
    const option=document.createElement('option');
    option.value='';
    option.textContent='先新建歌单';
    select.appendChild(option);
  }
  $('song-actions-backdrop').classList.add('show');
}

function pinActiveTrack(){
  if(!activeMenuTrack)return;
  const tab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  if(tab==='results'){
    activeMenuTrack.pinned=true;
  }else{
    const list=tab==='favorites'
      ? state.favorites
      : (state.playlists.find(pl=>pl.id===state.selectedPlaylistId)?.tracks||[]);
    const index=list.findIndex(track=>track.uid===activeMenuTrack.uid);
    if(index>0)list.unshift(list.splice(index,1)[0]);
  }
  saveLibraryToStorage();
  closeTrackActions();
  renderPlaylistList();
  showToast('已置顶');
}

function addMenuTrackToPlaylist(){
  if(!activeMenuTrack)return;
  const playlist=state.playlists.find(pl=>pl.id===$('sheet-playlist-target').value);
  if(!playlist){showToast('请先新建歌单');return;}
  if(playlist.tracks.some(track=>track.uid===activeMenuTrack.uid)){
    showToast(t('toastAlreadyInList'));
    closeTrackActions();
    return;
  }
  playlist.tracks.push(cloneTrackForPlaylist(activeMenuTrack));
  saveLibraryToStorage();
  closeTrackActions();
  renderPlaylistList();
  showToast(t('toastAddedToPlaylist'));
}

function removeMenuTrack(){
  if(!activeMenuTrack)return;
  const track=activeMenuTrack;
  const tab=document.querySelector('.playlist-tab.active')?.dataset.tab||'results';
  closeTrackActions();
  if(track.source==='local'){
    openLocalDeleteDialog(track,tab);
    return;
  }
  removeTrackFromActiveList(track,tab);
  showToast(t('toastTrackRemovedFromPlaylist'));
}

function closeTrackActions(){
  $('song-actions-backdrop').classList.remove('show');
  activeMenuTrack=null;
}

function syncPlaylistHeaderSelectWidth(){
  const select=dom.playlistHeaderSelect||$('playlist-header-select');
  if(!select)return;
  const option=select.options[select.selectedIndex];
  const label=(option?.textContent||'').trim()||'选择歌单';
  const style=getComputedStyle(select);
  let textWidth=0;
  try{
    const canvas=document.createElement('canvas');
    const context=canvas.getContext('2d');
    if(context){
      const fontStyle=style.fontStyle&&style.fontStyle!=='normal'?`${style.fontStyle} `:'';
      const fontWeight=style.fontWeight||'400';
      const fontSize=style.fontSize||'15px';
      const fontFamily=style.fontFamily||'sans-serif';
      context.font=`${fontStyle}${fontWeight} ${fontSize} ${fontFamily}`;
      textWidth=context.measureText(label).width;
    }
  }catch(error){}
  if(!textWidth)textWidth=label.length*(parseFloat(style.fontSize)||15)*.9;
  const titleWrap=select.closest('.panel-title');
  const toggle=titleWrap?.querySelector('#library-toggle-btn');
  const chevron=select.parentElement?.querySelector('.playlist-select-chevron');
  const titleWidth=titleWrap?.clientWidth||0;
  const toggleWidth=toggle?.getBoundingClientRect().width||0;
  const chevronWidth=chevron?.getBoundingClientRect().width||14;
  const gap=10;
  const available=titleWidth>0?Math.max(54,titleWidth-toggleWidth-chevronWidth-gap):Infinity;
  const width=Math.min(Math.ceil(textWidth)+4,available);
  select.style.width=`${width}px`;
}

function renderPlaylistOptions(){
  if(!dom.playlistHeaderSelect) return;
  const currentPlaylist=state.playlists.some(pl=>pl.id===state.selectedPlaylistId)
    ?state.selectedPlaylistId
    :state.playContext.type==='playlist'&&state.playlists.some(pl=>pl.id===state.playContext.playlistId)
      ?state.playContext.playlistId
      :state.playlists[0]?.id||'';
  if(currentPlaylist)state.selectedPlaylistId=currentPlaylist;
  const select=dom.playlistHeaderSelect;
  select.innerHTML='';
  const activeTab=document.querySelector('.playlist-tab.active')?.dataset.tab||
    (state.playContext.type==='favorites'?'favorites':state.playContext.type==='playlist'?'playlists':'results');

  const resultsOption=document.createElement('option');
  resultsOption.value='';
  resultsOption.textContent=state.language==='zh'?'搜索结果列表':'Search results';
  select.appendChild(resultsOption);
  const favoritesOption=document.createElement('option');
  favoritesOption.value=FAVORITES_PLAYLIST_ID;
  favoritesOption.textContent=state.language==='zh'?'我喜欢的':'Favorites';
  select.appendChild(favoritesOption);

  state.playlists.forEach(pl=>{
    const opt=document.createElement('option');
    opt.value=pl.id;
    opt.textContent=pl.name;
    select.appendChild(opt);
  });

  select.value=activeTab==='favorites'||state.playContext.type==='favorites'
    ?FAVORITES_PLAYLIST_ID
    :activeTab==='playlists'||state.playContext.type==='playlist'
      ?currentPlaylist:'';
  syncPlaylistHeaderSelectWidth();
}

// ===================== 各平台搜索 =====================

// 网易云搜索：qijieya meting search
