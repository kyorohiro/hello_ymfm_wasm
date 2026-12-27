// SPDX-License-Identifier: BSD-3-Clause
import {bindReference} from '../sequencer/reference_view.js';
import {example} from './code_examples.js';

export const apiGroups=[
  ['square-gb · Sound driver',[
    ['const gb = await useSoundChip("square-gb")','Use the active Project driver. CH1 and CH2 are Pulse, CH3 is Wave. Only Sa・Ga 3 supports CH4 Noise notes.'],
    ['const seq = gb.createSequence(profile?, track?)','Sequence → Convert to JS creates an editable score. Keep the Project driver and table files.'],
    ['const ch = seq.track(CH1, base, bounded?)','Define each channel once. Keep the original address and bounds. Use Sequence Reference commands as methods, e.g. ch.OCTAVE(3). Use ch.label("loop") for a label.'],
    ['seq.play()','Compile and start all channels on the driver clock. Stop ends playback. Run again after editing.'],
    ['gb.setInstrument(ch, source, options?)','Assign settings, a saved instrument object or a path such as "/instruments/Lead.json". Keyboard → Use in Code → Object copies the attack and pending edits. Other tables still come from this Project. Changes apply on the next note. Set releaseMs in settings or options.'],
    ['gb.noteOn(ch, note, {loop: false})','Play a name like "E3" or a MIDI number within the driver range. A new note replaces the previous one on that channel. Set loop to true to repeat inline volume rows.'],
    ['gb.noteOff(ch, {releaseMs: 8})','Release the channel. The optional fade overrides the instrument for this note. Use 0 for immediate REST. The fade is a Tetorica feature.'],
    ['gb.setDuty(ch, duty)','CH1 / CH2 square wave. Codes 0, 1, 2, 3 select 12.5%, 25%, 50%, 75%.'],
    ['gb.setVolume(ch, volume)','Pulse or Noise envelope, e.g. {initial: 9, direction: "down", pace: 6}. Initial volume 0–15, direction "up" or "down", pace 0–7 (0 holds).'],
    ['volume: [{duration, initial, direction, pace}]','Add duration in driver ticks (1–255) to each envelope row. Also accepts a table name, path or duration/byte pairs such as [12, 0x92].'],
    ['gb.setVolume(CH3, level)','Wave level. Sa・Ga 1 uses 0–15. Other drivers use NR32 codes 0, 32, 64, 96 for mute, full, half, quarter.'],
    ['gb.setVibrato(ch, table)','CH1–CH3. Pass a table name, path or duration/value byte pairs, e.g. [3, 0, 3, 3, 3, 0, 3, 253].'],
    ['gb.setWave(CH3, table)','Wave table name, path or 16 packed bytes, two 4-bit samples per byte.'],
    ['gb.setInstrument(CH4, {key: 0})','Sa・Ga 3 Noise key 0–11. For a noise effect on other drivers use playSfx.'],
    ['await gb.playSfx(source)','Play a saved path or {ch1: [...], ch4: [...]}. Resolves when the effect ends or is replaced. Both channels start together.'],
    ['ch1: [{ticks, frequency, sweep, duty}]','Pulse SFX. Frequency is an 11-bit period code (0–2047). Optional sweep and duty are full NR10 and NR11 bytes.'],
    ['ch4: [{ticks, divisor, shift, width}]','Noise SFX. Divisor 0–7, shift 0–15, width 7 or 15. Alternatively supply the NR43 polynomial byte.'],
    ['{loop: 3}, …, "ENDLOOP"','Repeat channel rows 1–15 or 256 times, including the first pass. Adventure also accepts {loop: "FOREVER"}. Use "END" to stop a channel explicitly.'],
    ['SFX · ticks, volume, direction, pace','CH1 / CH4 rows last 1–223 ticks in Sa・Ga 1, 1–238 elsewhere. Set volume 0–15, direction and pace, or one raw envelope byte.'],
    ['const voice = gb.instrument(source?)','Single-note preview. Defaults to CH1. Accepts an instrument path, or named table settings for Adventure and Sa・Ga 2.'],
    ['const attack = voice.noteOn(note)','Replaces the previous preview. Use gb.noteOn for independent channel playback.'],
    ['attack.noteOff() / voice.noteOff()','Release only that attack or the current note owned by this preview.']
  ],[['Live loop',example()],['Noise SFX',example('noise')]]],
  ['Timing, notes and Project files',[
    ['CH1, CH2, CH3, CH4','Channel constants are zero-based (0, 1, 2, 3).'],
    ['setBpm(bpm)','Set the tempo used by beat.'],
    ['liveLoop(name, async () => { … })','Repeat a named function. Include an awaited beat or sleep. Apply updates a loop with the same name.'],
    ['await beat(beats)','Wait in beats. At 120 BPM, beat(1) waits half a second.'],
    ['await sleep(seconds)','Wait in seconds, independent of tempo.'],
    ['scale(root, name, octaves?)','Return note names. Use major, minor, majorPentatonic or minorPentatonic.'],
    ['choose(values)','Pick one item, e.g. choose(scale("E3", "minorPentatonic", 2)).'],
    ['await file(path, options?)','Read Project text or pass {type: "json"} for parsed JSON.'],
    ['log(...values)','Show a message in the Code status area.']
  ]],
  ['gameboy · Direct APU',[
    ['const gb = await useSoundChip("gameboy")','Use the DMG APU directly. Await method calls. Pulse uses CH1 or CH2. Wave and Noise methods omit the channel argument.'],
    ['await gb.noteOn(ch, note)','Set pitch and trigger CH1–CH3. Also gb.pulse.noteOn(CH1, note) and gb.wave.noteOn(note).'],
    ['await gb.keyOn(ch)','Trigger with the current settings. Also pulse.keyOn(ch), wave.keyOn() and noise.keyOn().'],
    ['await gb.keyOff(ch)','Stop a channel. Also pulse.keyOff(ch), wave.keyOff() and noise.keyOff(). noteOff is an alias.'],
    ['await gb.setNote(ch, note)','Change CH1–CH3 pitch without triggering. Also pulse.setNote(ch, note) and wave.setNote(note).'],
    ['await gb.setFrequency(ch, hz)','Set frequency in Hz. Also pulse.setFrequency(ch, hz) and wave.setFrequency(hz).'],
    ['await gb.pulse.setVoice(ch, voice)','Set duty, volume and envelope together.'],
    ['await gb.pulse.setDuty(ch, duty)','Use fractions 0.125, 0.25, 0.5 or 0.75.'],
    ['await gb.pulse.setEnvelope(ch, settings)','Volume 0–15, direction "up" or "down", period 0–7.'],
    ['await gb.pulse.setSweep(settings)','CH1 pitch sweep. Set direction, period and shift.'],
    ['await gb.wave.stopAndSetWaveform(samples)','Stop Wave and load 32 samples, each 0–15. gb.wave.setWaveform(samples) also stops Wave.'],
    ['await gb.wave.setLevel(level)','Wave output level 0, 0.25, 0.5 or 1.'],
    ['await gb.noise.setVoice(voice)','Set width, divisor, shift, volume and envelope on CH4.'],
    ['await gb.noise.setParameters(settings)','Noise width 7 or 15, divisor 0–7, shift 0–15.'],
    ['await gb.noise.setEnvelope(settings)','Set volume, direction and period like Pulse.'],
    ['await gb.setPan(ch, left, right)','Use true or false for each speaker.'],
    ['await gb.setMasterVolume(left, right)','APU output levels 0–7, before the Project mixer.'],
    ['await gb.writeRegister(offset, value)','Write a byte at offset 0–47 from FF10.'],
    ['await gb.getState()','Read registers, voice, clock and editorSource. The source follows the Sound Chip channel.'],
    ['gb.clock / gb.channels','Four channels at 4194304 Hz. setClock accepts only this clock.'],
    ['await gb.allNotesOff()','Stop direct APU voices.'],
    ['await gb.initialize() / await gb.reset()','Initialize the APU or reset it. First use initializes automatically.'],
    ['await gb.dispose()','Close the direct APU client.']
  ]]
];

export function bindProjectReference(root){
  const [seq,js]=root.querySelectorAll('.analysisPane');
  const reference=bindReference(seq);
  const buttons=root.querySelectorAll('.modeSwitch button');
  for(const button of buttons)button.onclick=()=>{
    for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
    for(const pane of [seq,js])pane.hidden=pane.id!==button.getAttribute('aria-controls');
  };
  const input=js.querySelector('input'),groups=js.querySelector('.apiGroups');
  function add(parent,tag,text=''){
    const el=document.createElement(tag);
    el.textContent=text;
    parent.append(el);
    return el;
  }
  const sections=apiGroups.map(([title,entries,samples=[]])=>{
    const group=add(groups,'div');
    add(group,'h2',title);
    for(const [label,source] of samples){
      const details=add(group,'details');
      add(details,'summary',label+' example');
      add(details,'pre',source);
    }
    const list=add(group,'dl');
    const rows=entries.map(([syntax,description])=>{
      const row=add(list,'div');
      add(row,'dt',syntax);
      add(row,'dd',description);
      return {row,get text(){return (title+' '+syntax+' '+row.lastChild.textContent).toLowerCase();}};
    });
    return {group,rows};
  });
  input.oninput=()=>{
    const terms=input.value.toLowerCase().trim().split(/\s+/);
    for(const {group,rows} of sections){
      for(const {row,text} of rows)row.hidden=!terms.every(term=>text.includes(term));
      group.hidden=rows.every(({row})=>row.hidden);
    }
    js.querySelector('[role=status]').hidden=sections.some(({group})=>!group.hidden);
    js.scrollTop=0;
  };
  const limits=groups.querySelector('dd');
  const intro=limits.textContent;
  return (profile,ch)=>{
    const pulse=profile==='ffl1'?'36–95':'36–120';
    const wave=profile==='ffl1'?'24–83':profile==='ffl3'?'24–108':pulse;
    limits.textContent=intro+' MIDI range for this Project · Pulse '+pulse+', Wave '+wave+
      (profile==='ffl3'?'. Noise ignores pitch.':'.');
    input.oninput();
    reference(profile,ch);
  };
}
