// SPDX-License-Identifier: BSD-3-Clause
import {hex} from './driver.js';

export const guide={
  DURATION:'ticks 0–127 · Repeat the previous event with a new duration.',
  NOTE:'C0–A#7 or $81–$DF [, ticks 0–127] · Play a pitch before transpose.',
  REST:'[ticks 0–127] · Rest. Omit ticks to reuse the last duration.',
  DRUM:'ID $81–$DF [, ticks 0–127] · Trigger a mapped DAC drum.',
  DATA:'bytes 0–255 · Preserve raw data outside executable paths.',
  PAN:'byte 0–255 · FM/DAC routing. $80 left, $40 right, $C0 both.',
  DETUNE:'signed byte (0–255, $FF = −1) · Set a pitch offset in FM frequency or PSG period units.',
  COMM:'byte 0–255 · Decoded only. No host communication in this player.',
  RETURN:'Resume after the most recent CALL.',
  RESTORE:'Request the saved song after a jingle. Halt if none was saved.',
  DIVIDER:'byte 0–255 · Multiply new durations on this track, wrapping at 256.',
  FM_VOL:'signed byte (0–255, $FF = −1) · Add attenuation. Positive values make the track quieter.',
  HOLD:'Tie the next event without a fresh attack.',
  NOTE_FILL:'updates 0–255 · Cut the gate early. Zero disables the cut.',
  TRANSPOSE:'signed byte (0–255, $FF = −1) · Add semitones to this track.',
  TEMPO:'byte 0–255 · Set the global tick accumulator increment.',
  ALL_DIV:'byte 0–255 · Set the duration multiplier for all tracks.',
  PSG_VOL:'signed byte (0–255, $FF = −1) · Add PSG attenuation. Positive values are quieter.',
  UNUSED_ED:'byte 0–255 · Unused. No effect implemented.',
  UNUSED_EE:'Unused. No effect implemented.',
  VOICE:'ID $00–$FF · Load an FM patch from fm/.',
  MOD:'delay, speed, signed delta, steps · Each 0–255, $FF = −1 for delta. Start pitch modulation.',
  MOD_ON:'Enable the configured pitch modulation.',
  END:'Stop this track.',
  PSG_NOISE:'byte 0–255 · Send noise control to the PSG and switch to noise.',
  MOD_OFF:'Disable pitch modulation.',
  PSG_ENV:'ID $00–$FF · Select a PSG envelope. $00 turns it off.',
  JUMP:'target · Continue at the target without saving a return address.',
  LOOP:'slot 0–255, count 0–255, target · Count includes the first pass. Zero means 256.',
  CALL:'target · Save the next address and enter a subroutine.',
  FM_RR_WRITE:'Write $0F to YM2612 release registers $88 and $8C.'
};

export const sonic1Guide={...guide,
  TEMPO:'byte 0–255 · Reload the countdown. Skip one tick every N frames (0 means 256).',
  CLEAR_PUSH:'Clear push flag. Decoded only in this music player.',
  STOP_SPECIAL_FM4:'Stop the special FM4 track. SFX restoration is not modeled.'
};

export function lineGuide(line,source,commands=guide) {
  const code=line.split(';',1)[0].trim().toUpperCase();
  const [name]=(source?code.replace(/^[A-Z_]\w*:\s*/,''):code.replace(/^\$[A-F0-9]{4}\s+/,'')).split(/[\s,]/);
  if(!Object.hasOwn(commands,name)) return '';
  const hint=commands[name];
  return name+' · '+hint+(/^(CALL|LOOP|JUMP)$/.test(name)?(source?' Use a label.':' Use a $0000–$FFFF address.'):'');
}

export function bindGuide(root,editor,listing,song,hint) {
  const tracks=song.tracks;
  const select=root.querySelector('select'), follow=root.querySelector('input'), output=root.querySelector('output');
  const source=listing?.label==='Source';
  root.hidden=!listing;
  editor.style.backgroundImage='';
  editor.onselectionchange=editor.onscroll=null;
  select.onchange=follow.onchange=null;
  if(!listing) return null;
  const previous=select.value;
  select.replaceChildren(...tracks.map(t=>new Option(t.label)));
  select.value=source?(tracks.find(t=>t.label===previous)?.label ?? tracks.find(t=>t.label==='FM1')?.label ?? tracks[0].label):listing.label;
  select.disabled=!source;
  const height=parseFloat(getComputedStyle(editor).lineHeight);
  const padding=parseFloat(getComputedStyle(editor).paddingTop);
  let last, line, errorLine, snapshot;
  function paint() {
    const active=errorLine ?? line;
    if(!active) {editor.style.backgroundImage='';return;}
    const y=padding+(active-1)*height-editor.scrollTop;
    const color=errorLine?'#843d39':'#225751';
    editor.style.backgroundImage='linear-gradient(transparent '+y+'px, '+color+' '+y+'px '+(y+height)+'px, transparent '+(y+height)+'px)';
  }
  function reveal(n) {
    const y=padding+(n-1)*height;
    if(y<editor.scrollTop || y+height>editor.scrollTop+editor.clientHeight)
      editor.scrollTop=y-editor.clientHeight/3;
  }
  function update(clock,force=false) {
    snapshot=clock;
    const track=clock?.tracks.find(t=>t.label===select.value);
    const pc=track?.last?.pc;
    const suspended=listing.draft!==listing.text?'Draft · Apply to follow':
      clock?.oneUp && song.musicId!==0x98?'1UP':null;
    const marker=suspended ?? pc;
    if(!force && last===marker) return;
    last=marker;
    line=suspended?null:listing.linesByPC.get(pc);
    output.textContent=suspended ?? (line?'L'+line+' · $'+hex(pc,4)+' · '+track.last.name:'—');
    if(line && follow.checked && !errorLine && editor.clientHeight) reveal(line);
    paint();
  }
  function explain() {
    const pos=editor.selectionStart, text=editor.value;
    const end=text.indexOf('\n',pos);
    const help=root.querySelector('span');
    const description=lineGuide(text.slice(text.lastIndexOf('\n',pos-1)+1,end<0?text.length:end),source,song.profile==='sonic1'?sonic1Guide:guide)
      || hint;
    if(help.textContent!==description) {
      help.title=help.textContent=description;
      help.scrollLeft=0;
    }
  }
  editor.onselectionchange=explain;
  editor.onscroll=paint;
  select.onchange=follow.onchange=()=>update(snapshot,true);
  explain();
  return {update,refresh(){
    errorLine=null;
    explain();
    update(snapshot,true);
  },error(message){
    const match=/^Line (\d+) ·/.exec(message);
    if(!match) return;
    errorLine=Number(match[1]);
    const rows=editor.value.split('\n');
    const start=rows.slice(0,errorLine-1).reduce((n,row)=>n+row.length+1,0);
    editor.focus();
    editor.setSelectionRange(start,start+rows[errorLine-1].length);
    editor.scrollLeft=0;
    reveal(errorLine);
    paint();
    explain();
  }};
}
