// SPDX-License-Identifier: BSD-3-Clause
import {compileEffect,effectLines} from './effects.js';
import {convertedScript} from './paths.js';

function record(ch,ticks,args){
  const bytes=args.map(v=>parseInt(v,16));
  const env=bytes[ch==='CH1'?2:0];
  const envelope={volume:env>>4,direction:env&8?'up':'down',pace:env&7};
  if(ch==='CH4'){
    const poly=bytes[1];
    return {ticks,...envelope,shift:poly>>4,width:poly&8?7:15,divisor:poly&7};
  }
  const [sweep,duty,,lo,hi]=bytes;
  const pulse={ticks,sweep,duty,...envelope,frequency:lo|((hi&7)<<8),
    trigger:!!(hi&128),lengthEnable:!!(hi&64)};
  // Keep unused bits for byte-exact NR14 writes without cluttering normal rows.
  if(hi&56)pulse.nr14Unused=(hi>>3)&7;
  return pulse;
}

export function convertEffect(fs,profile,path,text){
  compileEffect(text,profile);
  const channels={CH1:[],CH4:[]};
  for(const {ch,ticks,args} of effectLines(text)){
    const rows=channels[ch];
    if(ticks==='LOOP')rows.push({loop:args[0]==='FOREVER'?'FOREVER':Number(args[0])});
    else if(ticks==='ENDLOOP'||ticks==='END')rows.push(ticks);
    else rows.push(record(ch,Number(ticks),args));
  }
  const out=['const gb = await useSoundChip("square-gb");','await gb.playSfx({'];
  for(const [ch,rows] of Object.entries(channels)){
    if(!rows.length)continue;
    out.push('  '+ch.toLowerCase()+': [');
    let indent='    ';
    for(const row of rows){
      if(row==='ENDLOOP')indent='    ';
      const line=typeof row==='string'?JSON.stringify(row):
        '{ '+Object.entries(row).map(([k,v])=>k+': '+JSON.stringify(v)).join(', ')+' }';
      out.push(indent+line+',');
      if(row.loop)indent='      ';
    }
    out.push('  ],');
  }
  out.push('});','');
  return convertedScript(fs,path||'/sfx/effect.sfx',out.join('\n'));
}
