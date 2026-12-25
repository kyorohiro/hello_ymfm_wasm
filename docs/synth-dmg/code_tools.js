// SPDX-License-Identifier: BSD-3-Clause
import {referenceEntries,setupSynthCodeTools} from '../synth/synth_code_tools.js';

const intro='Run starts fresh (Ctrl/Cmd+Enter). Apply keeps context and named loops (add Shift). The editor and Code share one APU. CH1 and CH2 play Pulse. Sweep uses CH1 only. CH3 plays Wave. CH4 triggers Noise without a pitch.';
const examples={gameboy:`const gb = await useSoundChip("gameboy");
await gb.pulse.noteOn(CH1, "A3");
await beat(1);
await gb.pulse.keyOff(CH1);`};
const calls={
  'gb.pulse.setDuty':'await gb.pulse.setDuty(CH2, 0.25);',
  'gb.wave.setWaveform':'await gb.wave.setWaveform(Array.from({length:32}, (_, i) => i >> 1));',
  'gb.wave.noteOn':'await gb.wave.noteOn("C4");',
  'gb.noise.keyOn':'await gb.noise.keyOn();',
  'gb.setPan':'await gb.setPan(CH3, true, false);',
};

// Flatten nested voice methods for the reference only. The exported declarations
// and Monaco keep their original namespaces and client overrides.
export function apiEntries(types){
  const display=types
    .replace(/^  (pulse|wave|noise):PlaygroundGameboy.*?& \{(noteOff\(.*?\)):(.*?)\};$/gm,'  $1__$2:$3;')
    .replace(/^  (pulse|wave|noise): \{\n([\s\S]*?)^  \};/gm,(_,voice,body)=>
    body.replace(/^    /gm,'  ').replace(/^  (\w+)\(/gm,'  '+voice+'__$1('));
  const rows=referenceEntries(display,{examples,groups:[
    ['gameboy','DMG APU','gb',['PlaygroundGameboy','GameboyCodeClient']],
  ],excluded:{gameboy:['adoptRegisterState']},hints:{
    beat:'Wait in beats at the current tempo.',liveLoop:'Await beat or sleep inside every iteration.',
    keyOn:'Trigger the channel at its current settings.',keyOff:'Release the channel.',
  }});
  for(const row of rows){
    row.title=row.title.replace('__','.');
    row.syntax=row.syntax.replaceAll('__','.');
    if(row.title==='gb.setFrequency'||row.title==='gb.noteOn'||row.title==='gb.setNote')
      row.help='CH1 and CH2 use Pulse. CH3 uses Wave.';
    row.detail=calls[row.title];
  }
  return rows;
}

export function setupCodeTools(select){
  return setupSynthCodeTools(select,{name:'dmg',intro,examples,apiEntries});
}
