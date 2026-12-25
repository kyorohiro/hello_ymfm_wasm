// SPDX-License-Identifier: BSD-3-Clause
// Audio-only CUE to the existing half-open WAV track manifest.
export function parseCddaCue(bytes,resolve=name=>name){
  if(bytes.byteLength>1024*1024)throw RangeError('CUE exceeds 1 MiB');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),tracks=[];
  let file,track,previous;
  function finish(){
    if(track&&track.startFrame===undefined)throw Error('CUE track '+track.number+' needs INDEX 01');
  }
  for(const [index,raw] of text.split(/\r\n?|\n/).entries()){
    const line=raw.trim(),fail=reason=>{throw Error('CUE line '+(index+1)+': '+reason);};
    if(!line||/^(REM|PERFORMER|SONGWRITER|CATALOG|ISRC|FLAGS|CDTEXTFILE)\b/i.test(line))continue;
    let m;
    if((m=/^FILE\s+(?:"([^"]+)"|(\S+))\s+WAVE$/i.exec(line))){
      finish();track=previous=null;
      const name=(m[1]??m[2]).replaceAll('\\','/');
      if(!/\.wav$/i.test(name)||/^(?:\/|\w+:)|(?:^|\/)\.\.(?:\/|$)/.test(name))fail('use a relative WAV path');
      file=resolve(name);
    }else if((m=/^TRACK\s+(\d{1,2})\s+AUDIO$/i.exec(line))){
      finish();
      if(!file||+m[1]<1||+m[1]<=(tracks.at(-1)?.number??0))fail('expected FILE and increasing AUDIO tracks 01–99');
      previous=track;track={number:+m[1],file};tracks.push(track);
    }else if((m=/^TITLE\s+(.+)$/i.exec(line))){
      if(track)track.title=m[1].replace(/^"(.*)"$/,'$1');
    }else if((m=/^INDEX\s+(00|01)\s+(\d{1,3}):(\d\d):(\d\d)$/i.exec(line))){
      if(!track||+m[3]>=60||+m[4]>=75||track.startFrame!==undefined)fail('invalid INDEX or time');
      const frame=((+m[2]*60 + +m[3])*75 + +m[4])*588;
      if(previous&&frame<=previous.startFrame)fail('track starts must increase');
      if(m[1]==='00'){
        if(track.gap!==undefined)fail('duplicate INDEX 00');
        track.gap=frame;
      }else{
        if(frame<track.gap)fail('INDEX 01 before INDEX 00');
        if(previous)previous.endFrame=track.gap??frame;
        delete track.gap;track.startFrame=frame;
      }
    }else fail('expected FILE WAVE, TRACK AUDIO or INDEX 00/01');
  }
  finish();if(!track)throw Error('CUE needs a final AUDIO track');
  return {tracks};
}
