/* Lyric parsing, synchronization, layout, and fetching. */
function isLyricCreditLine(text){
  const value=String(text||'').trim();
  if(!value)return true;
  if(/^(作词|作詞|词|詞|作曲|曲|编曲|編曲|制作人|製作人|出品人|監制|监制|合声|合聲|和声|和聲|合声编写|合聲編寫|和声编写|和聲編寫|吉他|贝斯|貝斯|鼓|录音师|錄音師|录音助理|錄音助理|录音工程|錄音工程|混音|混音工程|母带|母帶|OP|SP)\s*[：:]/i.test(value))return true;
  return /^.+?\s+-\s+.+\s+\([^)]+\)$/.test(value);
}

function parseLRC(txt){
  if(!txt)return[];
  const lines=txt.split(/\r?\n/);
  const reg=/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const out=[];
  const lyricSeconds=(minute,second,fraction)=>{
    const ms=fraction?parseInt(fraction.padEnd(3,'0'),10):0;
    return (parseInt(minute,10)||0)*60+(parseInt(second,10)||0)+ms/1000;
  };

  const parseQrcSegments=(text,lineStart)=>{
    const segments=[];
    const segmentReg=/([^()]+?)\((\d+),(\d+)\)/g;
    let match;
    while((match=segmentReg.exec(text))){
      const segmentText=match[1];
      if(!segmentText)continue;
      const start=lineStart+(parseInt(match[2],10)||0)/1000;
      const end=start+(parseInt(match[3],10)||0)/1000;
      segments.push({text:segmentText,start,end:Math.max(start,end)});
    }
    const plain=segments.length
      ?segments.map(segment=>segment.text).join('')
      :text.replace(/\(\d+,\d+\)/g,'');
    return {plain,segments};
  };

  const parseKrcSegments=(text,lineStart)=>{
    const segments=[];
    const segmentReg=/<(\d+),(\d+)(?:,\d+)?>([^<]*)/g;
    let match;
    while((match=segmentReg.exec(text))){
      const segmentText=match[3];
      if(!segmentText)continue;
      const start=lineStart+(parseInt(match[1],10)||0)/1000;
      const end=start+(parseInt(match[2],10)||0)/1000;
      segments.push({text:segmentText,start,end:Math.max(start,end)});
    }
    return {plain:segments.map(segment=>segment.text).join(''),segments};
  };

  const parseEnhancedSegments=(raw,lineStart,lineEnd)=>{
    const markerReg=/<(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
    const markers=[...raw.matchAll(markerReg)];
    if(!markers.length){
      return {plain:raw.replace(/<[^>]+>/g,''),segments:[]};
    }
    const segments=[];
    let cursor=0;
    let segmentStart=lineStart;
    markers.forEach(marker=>{
      const segmentText=raw.slice(cursor,marker.index).replace(/<[^>]+>/g,'');
      if(segmentText){
        segments.push({
          text:segmentText,
          start:segmentStart,
          end:Math.max(segmentStart,lyricSeconds(marker[1],marker[2],marker[3]))
        });
      }
      segmentStart=lyricSeconds(marker[1],marker[2],marker[3]);
      cursor=marker.index+marker[0].length;
    });
    const tail=raw.slice(cursor).replace(/<[^>]+>/g,'');
    if(tail){
      segments.push({text:tail,start:segmentStart,end:Math.max(segmentStart,lineEnd)});
    }
    return {plain:segments.map(segment=>segment.text).join(''),segments};
  };

  const offsetMatch=txt.match(/\[offset\s*:\s*([+-]?\d+)\]/i);
  const lyricOffsetSeconds=offsetMatch
    ?Math.max(-30,Math.min(30,Number(offsetMatch[1])/1000))
    :0;
  const adjustedLyricTime=time=>Math.max(0,time-lyricOffsetSeconds);

  for(const line of lines){
    const qrcMatch=line.match(/^\[(\d+),(\d+)\](.*)$/);
    if(qrcMatch){
      const time=adjustedLyricTime((parseInt(qrcMatch[1],10)||0)/1000);
      const duration=Math.max(.2,(parseInt(qrcMatch[2],10)||0)/1000);
      const body=qrcMatch[3].trim();
      const parsed=/<\d+,\d+(?:,\d+)?>/.test(body)
        ?parseKrcSegments(body,time)
        :parseQrcSegments(body,time);
      if(parsed.plain.trim())out.push({time,text:parsed.plain,duration,segments:parsed.segments});
      continue;
    }
    const matches=[...line.matchAll(reg)];
    if(!matches.length)continue;
    const rawText=line.replace(reg,'').trim();
    if(!rawText)continue;
    matches.forEach(match=>{
      const time=adjustedLyricTime(lyricSeconds(match[1],match[2],match[3]));
      const parsed=parseEnhancedSegments(rawText,time,time+6);
      if(parsed.plain.trim())out.push({time,text:parsed.plain,segments:parsed.segments});
    });
  }
  if(!out.length){
    lines.map(line=>line.trim()).filter(line=>
      line&&!/^\[(?:ar|ti|al|by|offset|re|ve|length):/i.test(line)&&!isLyricCreditLine(line)
    ).forEach((text,index)=>out.push({time:adjustedLyricTime(index*4),text}));
  }
  out.sort((a,b)=>a.time-b.time);
  const filtered=out.filter(line=>!isLyricCreditLine(line.text.trim()));

  const charWeight=char=>{
    if(/\s/u.test(char))return .25;
    if(/[，。！？、；：,.!?;:'"“”‘’（）()\-—…]/u.test(char))return .55;
    return 1;
  };
  const timedChars=(text,start,end,segments)=>{
    const rangeStart=Math.max(0,start);
    const rangeEnd=Math.max(rangeStart+.08,end);
    const usableSegments=Array.isArray(segments)&&segments.length
      ?segments.filter(segment=>segment.text)
      :[{text,start:rangeStart,end:rangeEnd}];
    const chars=[];
    let offset=0;
    usableSegments.forEach(segment=>{
      const segmentChars=Array.from(segment.text);
      const totalWeight=segmentChars.reduce((sum,char)=>sum+charWeight(char),0)||segmentChars.length||1;
      let cursor=Math.max(rangeStart,Number(segment.start)||rangeStart);
      const segmentEnd=Math.max(cursor+.05,Number(segment.end)||rangeEnd);
      segmentChars.forEach(char=>{
        const span=(segmentEnd-cursor)*(charWeight(char)/Math.max(.001,totalWeight));
        const charEnd=Math.min(segmentEnd,cursor+Math.max(.035,span));
        chars.push({char,start:cursor,end:charEnd,offset,length:char.length});
        cursor=charEnd;
        offset+=char.length;
      });
    });
    while(chars.length&&/^\s$/u.test(chars[0].char))chars.shift();
    while(chars.length&&/^\s$/u.test(chars[chars.length-1].char))chars.pop();
    let safeOffset=0;
    chars.forEach(char=>{
      char.offset=safeOffset;
      safeOffset+=char.length;
    });
    return chars;
  };

  filtered.forEach((line,index)=>{
    const nextTime=filtered[index+1]?.time;
    let lineEnd=line.duration?line.time+line.duration:
      Number.isFinite(nextTime)&&nextTime>line.time?nextTime:line.time+Math.max(2.4,line.text.length*.24);
    if(!line.duration&&lineEnd-line.time>12){
      lineEnd=line.time+Math.min(9,Math.max(2.2,line.text.length*.28));
    }
    const chars=timedChars(line.text,line.time,lineEnd,line.segments);
    line.text=chars.map(char=>char.char).join('')||line.text.trim();
    line.endTime=Math.max(line.time+.08,lineEnd);
    line.chars=chars;
    delete line.segments;
    delete line.duration;
  });
  return filtered;
}

function selectLyricIndex(index){
  if(lyricSelectionResetTimer){clearTimeout(lyricSelectionResetTimer);lyricSelectionResetTimer=null;}
  const safeIndex=Math.max(0,Math.min(state.lyricLines.length-1,Math.round(Number(index))));
  if(!Number.isFinite(safeIndex)||!state.lyricLines.length)return;
  state.selectedLyricIndex=safeIndex;
  dom.lyricsLines.querySelectorAll('.lyrics-line.selected').forEach(line=>{
    line.classList.remove('selected');
    fitLyricLineToAvailableSpace(line);
  });
  const selected=dom.lyricsLines.querySelector(`.lyrics-line[data-index="${safeIndex}"]`);
  if(selected){
    selected.classList.add('selected');
    selected.setAttribute('aria-selected','true');
    fitLyricLineToAvailableSpace(selected);
  }
  dom.lyricsLines.querySelectorAll('.lyrics-line').forEach(line=>{
    if(line!==selected)line.setAttribute('aria-selected','false');
  });
  dom.lyricsJumpBtn.disabled=false;
}

function clearLyricSelection(reposition=true){
  if(lyricSelectionResetTimer){clearTimeout(lyricSelectionResetTimer);lyricSelectionResetTimer=null;}
  state.selectedLyricIndex=-1;
  dom.lyricsLines.querySelectorAll('.lyrics-line').forEach(line=>{
    line.classList.remove('selected');
    line.setAttribute('aria-selected','false');
  });
  dom.lyricsJumpBtn.disabled=true;
  if(reposition&&document.body.dataset.view==='player')positionLyricsRing();
}

function scheduleLyricSelectionReset(delay=2200){
  if(lyricSelectionResetTimer)clearTimeout(lyricSelectionResetTimer);
  lyricSelectionResetTimer=window.setTimeout(()=>{
    lyricSelectionResetTimer=null;
    clearLyricSelection(true);
  },delay);
}

function serializeLyricTimeline(lines){
  return JSON.stringify((lines||[]).map(line=>[
    Math.round(Number(line.time||0)*1000),
    Math.round(Number(line.endTime||line.time||0)*1000),
    line.text||'',
    (line.chars||[]).map(char=>[
      char.char,
      Math.round(Number(char.start||line.time||0)*1000),
      Math.round(Number(char.end||line.endTime||line.time||0)*1000)
    ])
  ]));
}

function renderLyrics(){
  const wrap=dom.lyricsLines;
  updateFloatingLyricsStatus();
  if(lyricSelectionResetTimer){clearTimeout(lyricSelectionResetTimer);lyricSelectionResetTimer=null;}
  wrap.replaceChildren();
  state.currentLyricIndex=-1;
  state.selectedLyricIndex=-1;
  state.lyricTimelineJson='';
  recentLyricJump={index:-1,at:0};
  lyricCharacterGlyph=null;
  dom.lyricsJumpBtn.disabled=true;

  const arr=state.lyricLines;
  lyricCharacterLineIndex=-2;
  lyricCharacterIndex=-2;
  lyricRowsCache=[];
  lyricGlyphRowsCache=[];
  if(!arr.length){
    const empty=document.createElement('div');
    empty.id='lyrics-empty';
    empty.className='lyrics-empty';
    const message=document.createElement('span');
    message.textContent=t('lyricsEmpty');
    const fetchButton=document.createElement('button');
    fetchButton.className='lyrics-fetch-button';
    fetchButton.type='button';
    fetchButton.textContent='获取歌词';
    fetchButton.disabled=!state.currentTrack;
    fetchButton.addEventListener('click',()=>fetchTrackLyrics(state.currentTrack));
    empty.append(message,fetchButton);
    wrap.appendChild(empty);
    positionLyricsRing();
    return;
  }
  state.lyricTimelineJson=serializeLyricTimeline(arr);
  arr.forEach((ln,i)=>{
    const div=document.createElement('div');
    div.className='lyrics-line';
    div.dataset.index=i;
    div.title='上下滑动选择歌词';
    div.setAttribute('aria-selected','false');

    const lyricTime=document.createElement('span');
    lyricTime.className='lyric-time';
    lyricTime.textContent=formatTime(ln.time);

    const lyricText=document.createElement('span');
    lyricText.className='lyric-text';
    lyricText.dataset.text=ln.text;
    const chars=Array.isArray(ln.chars)&&ln.chars.length
      ?ln.chars
      :Array.from(ln.text).map((char,index,all)=>({
        char,
        start:ln.time+(Math.max(0,(ln.endTime||ln.time+all.length*.2)-ln.time)*index/Math.max(1,all.length)),
        end:ln.time+(Math.max(0,(ln.endTime||ln.time+all.length*.2)-ln.time)*(index+1)/Math.max(1,all.length))
      }));
    chars.forEach(char=>{
      const glyph=document.createElement('span');
      glyph.className='lyric-char';
      glyph.textContent=char.char;
      glyph.dataset.char=char.char;
      glyph.dataset.lyricStart=String(Number(char.start)||ln.time||0);
      glyph.dataset.lyricEnd=String(Number(char.end)||ln.endTime||ln.time||0);
      lyricText.appendChild(glyph);
    });

    const playButton=document.createElement('button');
    playButton.className='lyrics-line-play';
    playButton.type='button';
    playButton.title=`播放到 ${formatTime(ln.time)}`;
    playButton.setAttribute('aria-label',`从 ${formatTime(ln.time)} 播放这句歌词`);
    playButton.innerHTML=iconMarkup('play');
    playButton.addEventListener('pointerdown',event=>event.stopPropagation());
    playButton.addEventListener('click',event=>{
      event.preventDefault();
      event.stopPropagation();
      jumpToLyricIndex(i);
    });

    div.append(lyricTime,lyricText,playButton);
    wrap.appendChild(div);
  });
  lyricRowsCache=Array.from(wrap.querySelectorAll('.lyrics-line'));
  lyricGlyphRowsCache=lyricRowsCache.map(row=>
    Array.from(row.querySelectorAll('.lyric-char'))
  );
  positionLyricsRing();
  updateLyricsHighlight(currentPlaybackTime(),false);
  ensureLyricSyncTicker();
  if(state.nativePlayback)syncNativePlayback();
}

function fitLyricLineToAvailableSpace(line){
  // The configured lyric size is authoritative. Long rows wrap instead of
  // shrinking or being squeezed horizontally to fit a single line.
  line.style.removeProperty('font-size');
  line.style.setProperty('--lyric-fit-scale','1');
}

function updateLyricCharacterProgress(playbackTime,lineIndex,force=false){
  const rows=lyricRowsCache;
  if(!rows.length)return;
  const activeRowChanged=lineIndex!==lyricCharacterLineIndex;
  const previousCharacterIndex=lyricCharacterIndex;
  const activeGlyphs=lineIndex>=0?lyricGlyphRowsCache[lineIndex]||[]:[];
  const activeLine=lineIndex>=0?state.lyricLines[lineIndex]:null;
  const timedChars=activeLine?.chars||[];
  let currentCharacterIndex=-1;
  for(let index=0;index<timedChars.length;index+=1){
    const item=timedChars[index];
    if(playbackTime>=Number(item.start)&&playbackTime<Number(item.end)){
      currentCharacterIndex=index;
      break;
    }
  }
  const characterChanged=activeRowChanged||currentCharacterIndex!==lyricCharacterIndex;

  const updateRowClasses=rowIndex=>{
    const row=rows[rowIndex];
    if(!row)return;
    lyricGlyphRowsCache[rowIndex]?.forEach((glyph,index)=>{
      const item=timedChars[index];
      const start=Number(item?.start)||0;
      const end=Number(item?.end)||start;
      const isCurrent=rowIndex===lineIndex&&playbackTime>=start&&playbackTime<end;
      glyph.classList.toggle('is-current',isCurrent);
      glyph.classList.toggle('is-played',!isCurrent&&playbackTime>=end);
    });
  };
  if(activeRowChanged&&lyricCharacterLineIndex>=0){
    lyricGlyphRowsCache[lyricCharacterLineIndex]?.forEach(glyph=>{
      glyph.classList.remove('is-current','is-played');
      glyph.style.removeProperty('--lyric-fill-start');
      glyph.style.removeProperty('--lyric-fill-end');
    });
  }
  if(!activeRowChanged&&currentCharacterIndex!==previousCharacterIndex&&previousCharacterIndex>=0){
    const previousGlyph=activeGlyphs[previousCharacterIndex];
    previousGlyph?.style.removeProperty('--lyric-fill-start');
    previousGlyph?.style.removeProperty('--lyric-fill-end');
  }
  if(force||characterChanged)updateRowClasses(lineIndex);

  if(currentCharacterIndex>=0){
    const glyph=activeGlyphs[currentCharacterIndex];
    const item=timedChars[currentCharacterIndex];
    if(glyph&&item){
      const start=Number(item.start)||0;
      const end=Math.max(start+.001,Number(item.end)||start+.001);
      const progress=Math.max(0,Math.min(1,(playbackTime-start)/(end-start)));
      const feather=Math.min(.12,progress,1-progress);
      glyph.style.setProperty('--lyric-fill-start',`${((progress-feather)*100).toFixed(3)}%`);
      glyph.style.setProperty('--lyric-fill-end',`${((progress+feather)*100).toFixed(3)}%`);
    }
  }else if(!activeRowChanged&&previousCharacterIndex>=0){
    const previousGlyph=activeGlyphs[previousCharacterIndex];
    previousGlyph?.style.removeProperty('--lyric-fill-start');
    previousGlyph?.style.removeProperty('--lyric-fill-end');
  }
  lyricCharacterLineIndex=lineIndex;
  lyricCharacterIndex=currentCharacterIndex;
}

function lyricLineGap(){
  return Math.max(50,Math.min(68,state.lyricsFontSize*2.05+16));
}

function positionLyricsRing(){
  if(document.body.dataset.view!=='player'||!dom.lyricsInner||!dom.lyricsLines)return;
  const lines=Array.from(dom.lyricsLines.querySelectorAll('.lyrics-line'));
  if(!lines.length)return;
  const wrap=dom.lyricsInner;
  const width=Math.max(1,wrap.clientWidth);
  const height=Math.max(1,wrap.clientHeight);
  const wrapRect=wrap.getBoundingClientRect();
  const coverRect=dom.trackInfoTile?.querySelector('.cover-wrapper')?.getBoundingClientRect();
  const coverWidth=coverRect?coverRect.width:width*.3;
  const coverCenterX=coverRect?coverRect.left-wrapRect.left+coverWidth/2:width*.84;
  const coverCenterY=coverRect?coverRect.top-wrapRect.top+coverWidth/2:height*.5;
  const centerY=height*.5;
  const waveformDiameter=coverWidth*.82;
  const coverWaveScale=Math.max(1,coverWidth/88);
  const waveformReach=(appSettings.waveformBroken
    ?61
    :73*COVER_WAVEFORM_STEADY_MAX_SCALE)*coverWaveScale;
  const waveformLeft=coverCenterX-waveformDiameter/2-waveformReach-6;
  const leftSafe=Math.max(8,Math.min(18,width*.025));
  const coverGap=Math.max(4,Math.min(8,width*.014));
  const availableWidth=Math.max(132,waveformLeft-coverGap-leftSafe);
  const lineWidth=Math.min(760,availableWidth);
  const lineGap=lyricLineGap();
  const coverHalfSpan=(coverRect?coverWidth*.5:height*.2)+waveformReach+12;
  const anchor=state.selectedLyricIndex>=0
    ?state.selectedLyricIndex
    :state.currentLyricIndex>=0?state.currentLyricIndex:0;
  const visibleTop=28;
  const visibleBottom=Math.max(visibleTop,height-28);
  const activeNeighborGap=Math.max(18,Math.min(28,lineGap*.34));
  dom.lyricsInner.style.setProperty('--ring-cover-width',`${coverWidth.toFixed(2)}px`);
  dom.lyricsInner.style.setProperty('--ring-perspective-x',`${Math.max(0,Math.min(100,coverCenterX/width*100)).toFixed(2)}%`);
  dom.lyricsInner.style.setProperty('--ring-perspective-y',`${Math.max(0,Math.min(100,coverCenterY/height*100)).toFixed(2)}%`);
  dom.lyricsLines.style.setProperty('--ring-line-width',`${lineWidth}px`);
  dom.lyricsLines.style.setProperty('--ring-center-y',`${(centerY-height/2).toFixed(2)}px`);
  dom.lyricsLines.classList.add('is-ring-positioning');
  lines.forEach((line,index)=>{
    const distance=index-anchor;
    const directedDistance=distance===0?0:
      Math.sign(distance)*(Math.abs(distance)*lineGap+activeNeighborGap);
    const rowY=centerY+directedDistance;
    const visible=rowY>=visibleTop&&rowY<=visibleBottom;
    line.classList.toggle('ring-visible',visible);
    if(!visible){
      line.style.setProperty('--ring-opacity','0');
      return;
    }
    // Keep every lyric lane outside the circular cover/waveform field.
    // Use the active row's horizontal axis for symmetry so matching rows
    // above and below share exactly the same right edge.
    const circleDeltaY=Math.abs(rowY-centerY);
    const orbitRadiusY=Math.max(1,coverHalfSpan);
    const orbitRadiusX=Math.max(coverWidth*.5,coverHalfSpan*.96);
    const orbitHalfWidth=circleDeltaY<orbitRadiusY
      ?orbitRadiusX*Math.sqrt(Math.max(0,1-Math.pow(circleDeltaY/orbitRadiusY,2)))
      :0;
    const circularRight=coverCenterX-orbitHalfWidth-coverGap;
    const fullRight=width-leftSafe-8;
    const rowRight=Math.max(leftSafe+132,Math.min(fullRight,circularRight));
    const rowWidth=Math.max(132,Math.min(760,rowRight-leftSafe));
    line.style.setProperty('--ring-line-width',`${rowWidth}px`);
    line.style.setProperty('--ring-center-x',`${(leftSafe+rowWidth/2-width/2).toFixed(2)}px`);
    // Equal absolute distances share one diagonal offset; the signed value only sets the base row.
    const dist=Math.min(6,Math.abs(distance));
    const distanceRatio=Math.min(1,dist/5.5);
    const coverDistanceRatio=Math.max(0,Math.min(1,
      circleDeltaY/Math.max(1,height*.42)
    ));
    const coverProximity=1-coverDistanceRatio;
    const depthCurve=Math.pow(distanceRatio,.82);
    const y=directedDistance;
    // The active row is closest to the viewer. Every other row recedes on
    // the same plane, while the diagonal CSS offset uses the absolute
    // distance so matching rows above and below stay aligned.
    const z=distance===0?86:26-depthCurve*236;
    const depthScale=distance===0?1.035:Math.max(.72,.99-depthCurve*.22);
    const coverScale=distance===0?1:Math.max(.82,.84+coverDistanceRatio*.16);
    const scale=Math.max(.7,Math.min(1.06,depthScale*coverScale));
    const opacity=distance===0?1:Math.max(.2,.9-depthCurve*.68);
    const tiltX=distance===0?.8:1.1+depthCurve*2.8;
    const tiltY=distance===0?1.2:1.8+depthCurve*6.2;
    const tiltZ=distance===0?1.2:2.4+depthCurve*5.4;
    const diagonalOffset=distance===0?0:5+depthCurve*19;
    const coverFontScale=.74+coverDistanceRatio*.28;
    const normalFontSize=Math.max(10.5,Math.min(17.5,
      state.lyricsFontSize*.74*coverFontScale
    ));
    const activeFontSize=Math.max(12,state.lyricsFontSize);
    line.style.setProperty('--dist',`${diagonalOffset.toFixed(2)}px`);
    line.style.setProperty('--cover-distance',coverDistanceRatio.toFixed(3));
    line.style.setProperty('--cover-proximity',coverProximity.toFixed(3));
    line.style.setProperty('--ring-x','0px');
    line.style.setProperty('--ring-y',`${y.toFixed(2)}px`);
    line.style.setProperty('--ring-z',`${z.toFixed(2)}px`);
    line.style.setProperty('--ring-tilt-x',`${tiltX.toFixed(2)}deg`);
    line.style.setProperty('--ring-rotate',`${tiltY.toFixed(2)}deg`);
    line.style.setProperty('--ring-tilt-z',`${tiltZ.toFixed(2)}deg`);
    line.style.setProperty('--ring-origin-x','50%');
    line.style.setProperty('--ring-origin-y','50%');
    line.style.setProperty(distance===0?'--ring-active-font-size':'--ring-font-size',`${(distance===0?activeFontSize:normalFontSize).toFixed(2)}px`);
    line.style.setProperty('--ring-scale',scale.toFixed(3));
    line.style.setProperty('--ring-opacity',opacity.toFixed(3));
    line.style.zIndex=String(Math.max(1,8-Math.abs(distance)));
    fitLyricLineToAvailableSpace(line);
    const text=line.querySelector('.lyric-text');
    if(text){
      // The parent perspective changes horizontal projection differently
      // above and below the vanishing point. Measure the rendered text and
      // correct its right edge back onto the shared circular boundary.
      const baseCenterX=leftSafe+rowWidth/2-width/2;
      const targetTextRight=wrapRect.left+Math.max(leftSafe+126,rowRight);
      let centerX=baseCenterX;
      for(let pass=0;pass<2;pass+=1){
        line.style.setProperty('--ring-center-x',`${centerX.toFixed(2)}px`);
        const delta=targetTextRight-text.getBoundingClientRect().right;
        if(Math.abs(delta)<.2)break;
        centerX+=delta;
      }
    }
  });
  const rowYs=new Map([[anchor,0]]);
  for(let index=anchor+1;index<lines.length;index+=1){
    const previousHeight=Math.max(1,lines[index-1].offsetHeight);
    const rowHeight=Math.max(1,lines[index].offsetHeight);
    const baseGap=index-anchor===1?lineGap+activeNeighborGap:lineGap;
    const clearGap=(previousHeight+rowHeight)/2+12;
    rowYs.set(index,rowYs.get(index-1)+Math.max(baseGap,clearGap));
  }
  for(let index=anchor-1;index>=0;index-=1){
    const previousHeight=Math.max(1,lines[index+1].offsetHeight);
    const rowHeight=Math.max(1,lines[index].offsetHeight);
    const baseGap=anchor-index===1?lineGap+activeNeighborGap:lineGap;
    const clearGap=(previousHeight+rowHeight)/2+12;
    rowYs.set(index,rowYs.get(index+1)-Math.max(baseGap,clearGap));
  }
  lines.forEach((line,index)=>{
    const rowY=rowYs.get(index)||0;
    const absoluteY=centerY+rowY;
    const visible=absoluteY>=visibleTop&&absoluteY<=visibleBottom;
    line.classList.toggle('ring-visible',visible);
    line.style.setProperty('--ring-y',`${rowY.toFixed(2)}px`);
    if(!visible)line.style.setProperty('--ring-opacity','0');
  });
  // Perspective and rotation can make a row box taller on one side of the
  // cover. Apply the same conservative circular boundary to matching
  // distances so neither side drifts inward independently.
  const collidingDistances=new Set();
  lines.forEach((line,index)=>{
    if(!line.classList.contains('ring-visible'))return;
    const glyphBoxes=[...line.querySelectorAll('.lyric-char')]
      .map(glyph=>glyph.getBoundingClientRect())
      .filter(box=>box.width>0&&box.height>0);
    if(!glyphBoxes.length||!coverRect)return;
    const glyphTop=Math.min(...glyphBoxes.map(box=>box.top));
    const glyphBottom=Math.max(...glyphBoxes.map(box=>box.bottom));
    const glyphRight=Math.max(...glyphBoxes.map(box=>box.right));
    const overlapsCoverVertically=glyphBottom>coverRect.top-coverGap&&
      glyphTop<coverRect.bottom+coverGap;
    if(overlapsCoverVertically&&glyphRight>coverRect.left-coverGap){
      collidingDistances.add(Math.abs(index-anchor));
    }
  });
  if(coverRect&&collidingDistances.size){
    const targetRight=coverRect.left-coverGap;
    for(let pass=0;pass<2;pass+=1){
      lines.forEach((line,index)=>{
        if(!collidingDistances.has(Math.abs(index-anchor))||
          !line.classList.contains('ring-visible'))return;
        const text=line.querySelector('.lyric-text');
        if(!text)return;
        const currentRight=text.getBoundingClientRect().right;
        const delta=targetRight-currentRight;
        if(Math.abs(delta)<.2)return;
        const centerX=parseFloat(line.style.getPropertyValue('--ring-center-x'))||0;
        line.style.setProperty('--ring-center-x',`${(centerX+delta).toFixed(2)}px`);
      });
    }
  }
  dom.lyricsLines.classList.remove('is-ring-positioning');
}

function scrollLyricsToIndex(index,behavior='smooth'){
  if(!dom.lyricsInner)return;
  const line=dom.lyricsLines?.querySelector(`.lyrics-line[data-index="${Number(index)}"]`);
  if(!line)return;
  const box=dom.lyricsInner;
  const lineTop=line.offsetTop;
  const targetTop=Math.max(0,lineTop-(box.clientHeight-line.offsetHeight)/2);
  box.scrollTo({top:targetTop,behavior});
}

const COVER_WAVEFORM_STEADY_MIN_SCALE=.14;
const COVER_WAVEFORM_STEADY_MAX_SCALE=.19;
const COVER_WAVEFORM_NORMALIZED_BASE_MIN=38;
const COVER_WAVEFORM_NORMALIZED_BASE_RANGE=35;

function setupCoverWaveform(force=false){
  const waveform=$('cover-waveform');
  if(!waveform)return;
  const mobile=window.innerWidth<=560;
  const count=appSettings.waveformBroken
    ?(mobile?42:72)
    :(mobile?64:112);
  const renderKey=`${appSettings.waveformBroken?'broken':'steady'}-${mobile?'mobile':'desktop'}`;
  if(!force&&waveform.dataset.renderKey===renderKey&&waveform.childElementCount)return;
  waveform.replaceChildren();
  waveform.dataset.renderKey=renderKey;
  const fragment=document.createDocumentFragment();
  for(let index=0;index<count;index+=1){
    const angle=(index/count)*Math.PI*2;
    const bar=document.createElement('span');
    const height=appSettings.waveformBroken
      ?25+((index*9)%16)+((index%3)*2)
      :38+((index*11)%24)+((index%4)*4);
    const duration=.58+(index%8)*.065;
    const delay=-Math.abs(((index*23)%100)/100)*duration;
    bar.className='cover-wave-bar';
    bar.dataset.angle=String(angle);
    bar.dataset.height=String(height);
    bar.style.setProperty('--bar-angle',`${(angle*180/Math.PI+90).toFixed(2)}deg`);
    bar.style.setProperty('--bar-height',`${height}px`);
    bar.style.setProperty('--bar-duration',`${duration.toFixed(3)}s`);
    bar.style.setProperty('--bar-delay',`${delay.toFixed(3)}s`);
    bar.style.setProperty('--bar-idle',String(.52+(index%6)*.07));
    fragment.appendChild(bar);
  }
  waveform.appendChild(fragment);
  requestAnimationFrame(positionCoverWaveform);
}

function positionCoverWaveform(){
  const waveform=$('cover-waveform');
  if(!waveform)return;
  const diameter=waveform.clientWidth;
  if(!diameter)return;
  const coverWaveScale=document.body.dataset.desktopWeb==='true'
    ?Math.max(1,Math.min(4.2,diameter/(88*.82))):1;
  const barCount=waveform.querySelectorAll('.cover-wave-bar').length;
  const brokenBaseCount=window.innerWidth<=560?48:80;
  const brokenBaseWidth=window.innerWidth<=560
    ?1.7
    :Math.max(1.6,Math.min(2.35,window.innerWidth*.0034));
  const brokenBaseGap=Math.PI*diameter/brokenBaseCount-brokenBaseWidth;
  const steadyBarWidth=Math.max(1.45,Math.min(2.7,
    (Math.PI*diameter/barCount)-1.05
  ));
  waveform.style.setProperty('--cover-wave-scale',coverWaveScale.toFixed(3));
  waveform.querySelectorAll('.cover-wave-bar').forEach(bar=>{
    const angle=Number(bar.dataset.angle)||0;
    const baseHeight=Number(bar.dataset.height)||24;
    const normalizedHeight=Math.max(0,Math.min(1,
      (baseHeight-COVER_WAVEFORM_NORMALIZED_BASE_MIN)/COVER_WAVEFORM_NORMALIZED_BASE_RANGE
    ));
    const steadyScale=COVER_WAVEFORM_STEADY_MIN_SCALE+
      normalizedHeight*(COVER_WAVEFORM_STEADY_MAX_SCALE-COVER_WAVEFORM_STEADY_MIN_SCALE);
    const height=(appSettings.waveformBroken?baseHeight:baseHeight*steadyScale)*coverWaveScale;
    if(!appSettings.waveformBroken)bar.style.width=`${steadyBarWidth.toFixed(2)}px`;
    else{
      const barWidth=Math.PI*diameter/barCount-brokenBaseGap;
      bar.style.width=`${Math.max(brokenBaseWidth+.35,barWidth).toFixed(2)}px`;
    }
    bar.style.setProperty('--bar-height',`${height.toFixed(2)}px`);
    const radius=diameter/2+height/2-2;
    const radialPercent=radius/diameter*100;
    bar.style.left=`${(50+Math.cos(angle)*radialPercent).toFixed(3)}%`;
    bar.style.top=`${(50+Math.sin(angle)*radialPercent).toFixed(3)}%`;
  });
}

let playerLayoutSyncFrame=null;
let playerLayoutObserver=null;
let playerLayoutSyncReady=false;

function schedulePlayerLayoutSync(){
  if(playerLayoutSyncFrame!==null)return;
  playerLayoutSyncFrame=requestAnimationFrame(()=>{
    playerLayoutSyncFrame=null;
    setupCoverWaveform();
    positionCoverWaveform();
    if(document.body.dataset.view==='player')positionLyricsRing();
  });
}

function setupPlayerLayoutObserver(){
  if(playerLayoutSyncReady)return;
  playerLayoutSyncReady=true;
  window.addEventListener('resize',schedulePlayerLayoutSync,{passive:true});
  const cover=dom.trackInfoTile?.querySelector('.cover-wrapper');
  const waveform=dom.trackInfoTile?.querySelector('#cover-waveform');
  if(typeof ResizeObserver!=='function'){
    schedulePlayerLayoutSync();
    return;
  }
  playerLayoutObserver=new ResizeObserver(schedulePlayerLayoutSync);
  if(dom.trackInfoTile)playerLayoutObserver.observe(dom.trackInfoTile);
  if(cover)playerLayoutObserver.observe(cover);
  if(waveform)playerLayoutObserver.observe(waveform);
  schedulePlayerLayoutSync();
}

async function fetchTrackLyrics(track,quiet=false){
  if(!track||track.lyricsLoading)return false;
  track.lyricsLoading=true;
  const button=dom.lyricsLines.querySelector('.lyrics-fetch-button');
  if(button){
    button.disabled=true;
    button.textContent='正在获取…';
  }
  try{
    let lyrics=track.lrc||'';
    if(!lyrics){
      const cached=state.searchResults.find(candidate=>
        candidate.uid!==track.uid&&sameTrackRecording(track,candidate)&&candidate.lrc
      );
      if(cached)lyrics=cached.lrc;
    }
    if(!lyrics){
      const query=[track.title,track.artist].filter(Boolean).join(' ').trim();
      if(!query)throw new Error('歌曲名称为空');
      const searchUrl=`https://api.qijieya.cn/meting/?type=search&id=${encodeURIComponent(query)}&limit=20&server=netease`;
      const searchResponse=await appFetch(searchUrl);
      if(!searchResponse.ok)throw new Error(`HTTP ${searchResponse.status}`);
      const results=await searchResponse.json();
      const normalize=value=>normalizedTrackText(value||'');
      const title=normalize(track.title);
      const artist=normalize(track.artist);
      const matched=(Array.isArray(results)?results:[]).find(item=>
        normalize(item.name)===title&&(!artist||!item.artist||normalize(item.artist)===artist)
      )||(Array.isArray(results)?results:[]).find(item=>normalize(item.name)===title);
      if(!matched)throw new Error('未找到匹配歌曲');
      const embedded=String(matched.lrc||'');
      if(embedded.includes('[')&&parseLRC(embedded).length)lyrics=embedded;
      else if(/^https?:/i.test(embedded)){
        const response=await appFetch(embedded);
        if(response.ok)lyrics=await response.text();
      }
      if(!lyrics){
        const songId=(()=>{
          try{return new URL(matched.url,location.href).searchParams.get('id')||'';}
          catch(error){return '';}
        })();
        if(songId){
          const response=await appFetch(`https://api.qijieya.cn/meting/?type=lrc&id=${encodeURIComponent(songId)}&server=netease`);
          if(response.ok){
            const body=await response.text();
            try{
              const payload=JSON.parse(body);
              lyrics=typeof payload==='string'?payload:
                payload?.lrc||payload?.lyric||payload?.data?.lrc||payload?.data?.lyric||
                (typeof payload?.data==='string'?payload.data:'');
            }catch(error){lyrics=body;}
          }
        }
      }
    }
    if(!lyrics||!parseLRC(lyrics).length)throw new Error('没有可显示的歌词');
    track.lrc=lyrics;
    if(state.currentTrack?.uid===track.uid){
      state.currentTrack.lrc=lyrics;
      state.lyricLines=parseLRC(lyrics);
      renderLyrics();
    }
    if(track.source==='local'||track.source==='local-download')saveLibraryToStorage();
    if(!quiet)showToast('歌词已获取');
    return true;
  }catch(error){
    if(!quiet)showToast(`歌词获取失败：${error.message||'请重试'}`);
    return false;
  }finally{
    track.lyricsLoading=false;
    const activeButton=dom.lyricsLines.querySelector('.lyrics-fetch-button');
    if(activeButton){
      activeButton.disabled=!state.currentTrack;
      activeButton.textContent='获取歌词';
    }
  }
}

function updateLyricsHighlight(time,syncNative=true){
  const lines=state.lyricLines; if(!lines.length)return;
  const playbackTime=Math.max(0,Number(time)||0);
  let idx=state.currentLyricIndex;
  if(idx<0||idx>=lines.length||playbackTime<lines[idx].time|| (idx+1<lines.length && playbackTime>=lines[idx+1].time)){
    idx=lines.findIndex((l,i)=>{
      const nxt=lines[i+1];
      if(!nxt)return playbackTime>=l.time;
      return playbackTime>=l.time && playbackTime<nxt.time;
    });
  }
  updateLyricCharacterProgress(playbackTime,idx);
  if(idx<0||idx===state.currentLyricIndex)return;
  state.currentLyricIndex=idx;
  const wrap=dom.lyricsLines;
  wrap.querySelectorAll('.lyrics-line.active').forEach(el=>el.classList.remove('active'));
  const act=wrap.querySelector(`.lyrics-line[data-index="${idx}"]`);
  if(act){
    act.classList.add('active');
    if(document.body.dataset.view==='player'){
      positionLyricsRing();
    }else{
      scrollLyricsToIndex(idx);
    }
    if(syncNative)syncNativePlayback();
  }
}

function jumpToLyricIndex(index){
  const safeIndex=Number(index);
  const line=state.lyricLines[safeIndex];
  if(!line)return;
  const now=performance.now();
  if(recentLyricJump.index===safeIndex&&now-recentLyricJump.at<500)return;
  if(!state.currentTrack||(!state.nativePlayback&&!dom.audio.src)){
    showToast('当前歌曲还没有可定位的播放进度');
    return;
  }
  try{
    recentLyricJump={index:safeIndex,at:now};
    if(!requestPlaybackSeek(Math.max(0,line.time*1000)))throw new Error('播放进度不可用');
    if(state.nativePlayback){
      if(!state.isPlaying)nativeMusicSquare.resume?.();
    }else if(dom.audio.paused){
      dom.audio.play().catch(()=>showToast('请点击播放继续'));
    }
    clearLyricSelection(false);
    state.currentLyricIndex=-1;
    updateLyricsHighlight(line.time+0.01,false);
  }catch(error){
    showToast('歌词定位失败，请等待歌曲加载完成');
  }
  if(document.body.dataset.view!=='player')scrollLyricsToIndex(safeIndex);
}

function jumpToSelectedLyric(){
  jumpToLyricIndex(state.selectedLyricIndex);
}

function setLyricsFontSize(value,save=true){
  state.lyricsFontSize=Math.max(12,Math.min(32,Number(value)||18));
  appSettings.lyricsFontSize=state.lyricsFontSize;
  document.documentElement.style.setProperty('--lyrics-font-size',`${state.lyricsFontSize}px`);
  document.documentElement.style.setProperty('--app-font-scale',String(state.lyricsFontSize/18));
  document.body.dataset.largeText=String(state.lyricsFontSize>=24);
  if(dom.lyricsFontSlider)dom.lyricsFontSlider.value=String(state.lyricsFontSize);
  if(dom.lyricsFontValue)dom.lyricsFontValue.textContent=`${state.lyricsFontSize}px`;
  if(document.body?.dataset.view==='player')requestAnimationFrame(positionLyricsRing);
  if(save)saveAppSettings();
}

// ===================== 收藏 / 播放 =====================
