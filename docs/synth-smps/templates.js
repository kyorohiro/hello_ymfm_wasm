// SPDX-License-Identifier: BSD-3-Clause
// Original instrument banks and score. No driver image or external sample files.
import {SEGAPSG_CLOCK} from '../js/segapsg.js';
import {parseSong} from './driver.js';
import {createProject} from './project.js';
import {dacClock,dacCycles} from './dac.js';

// Operator order 1, 3, 2, 4. Algorithm 4 uses two parallel FM pairs.
const voices=[
  // Glass pluck
  [12, 2,5,1,1, 31,31,29,31, 17,20,12,15, 6,7,5,7, 0x8a,0x9b,0x5a,0x6b, 31,40,14,23],
  // Round bass
  [20, 1,2,1,1, 31,31,31,31, 19,16,10,13, 8,9,3,5, 0x7b,0x8b,0x3b,0x4b, 28,37,12,23],
  // Reed
  [4, 1,3,1,2, 22,24,20,22, 10,12,9,11, 1,2,1,2, 0x38,0x48,0x28,0x38, 32,41,15,26]
];

function psgBank() {
  // Template convention: PSG C0 is concert C3. Use equal temperament.
  const periods=Array.from({length:70},(_,i)=>
    Math.round(SEGAPSG_CLOCK/(32*440*2**((i-21)/12))));
  const envelopes=[null];
  for(const frames of [8,16,32,4,6,10,12,20,24,40,48,56,64]) {
    envelopes.push(Uint8Array.from({length:frames+1},(_,i)=>Math.round(15*i/frames)));
  }
  return {periods,envelopes};
}

function drumBank() {
  const delay=13, rate=dacClock/dacCycles(delay);
  let seed=8731, previous=0;
  function hiss() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const x=seed/2147483648-1;
    const high=(x-previous)/2;
    previous=x;
    return high;
  }
  function pcm(seconds,signal) {
    const n=Math.ceil(rate*seconds);
    return Uint8Array.from({length:n},(_,i)=>{
      const fade=Math.min(1,i/8,(n-1-i)/50);
      return 128+Math.round(fade*signal(i/rate));
    });
  }
  const tau=2*Math.PI;
  const sounds=[
    pcm(.21,t=>68*Math.exp(-19*t)*Math.sin(tau*(54*t+2.8*(1-Math.exp(-52*t))))),
    pcm(.14,t=>Math.exp(-30*t)*(46*hiss()+26*Math.sin(tau*184*t))),
    pcm(.064,t=>34*Math.exp(-65*t)*hiss())
  ];
  // Start with kick, snare and closed hat. Other slots vary playback speed.
  const bank=new Map();
  for(let i=0;i<17;i++) {
    const slot=i%3;
    bank.set(0x81+i,{id:0x81+slot,delay:delay+[0,-3,3,-5,6,9][Math.floor(i/3)],pcm:sounds[slot]});
  }
  return bank;
}

const empty=`FM1:
    ; Add notes here
    VOICE $00
    END

FM2:
    VOICE $01
    END

PSG1:
    PSG_ENV $01
    END

DAC:
    ; $81 kick, $82 snare, $83 closed hat
    END`;

const lanterns=`; Lanterns · 4 bars · 12 ticks per beat
FM1:
    VOICE $00  ; Glass pluck
    REST 6
    NOTE A4, 6
    NOTE E5, 9
    NOTE D5, 3
    NOTE B4, 6
    REST 6
    NOTE G4, 12

    NOTE E4, 12
    REST 6
    NOTE B4, 6
    NOTE D5, 6
    NOTE E5, 12
    REST 6

    VOICE $02  ; Reed
    NOTE G4, 9
    NOTE A4, 3
    NOTE C5, 18
    NOTE B4, 6
    REST 12

    NOTE F#4, 6
    NOTE A4, 6
    NOTE B4, 9
    NOTE G4, 3
    NOTE E4, 18
    REST 6
    END

FM2:
    VOICE $01  ; Round bass
    NOTE A2, 15
    REST 3
    NOTE E3, 6
    NOTE G3, 6
    REST 6
    NOTE E3, 12

    NOTE E2, 18
    NOTE B2, 6
    REST 6
    NOTE D3, 6
    NOTE E3, 12

    NOTE C3, 18
    NOTE G2, 6
    REST 6
    NOTE E3, 6
    NOTE G2, 12

    NOTE D3, 12
    NOTE A2, 6
    REST 6
    NOTE E2, 18
    REST 6
    END

PSG1:
    PSG_ENV $01  ; Short echo
echo:
    REST 15
    NOTE E2, 3
    NOTE B1, 6
    REST 12
    NOTE D2, 6
    REST 6
    LOOP 0, 4, echo
    END

DAC:
    ; $81 kick, $82 snare, $83 closed hat
beat:
    DRUM $81, 6
    DRUM $83, 6
    DRUM $82, 6
    DRUM $83, 3
    DRUM $81, 9
    DRUM $83, 6
    DRUM $82, 6
    DRUM $83, 6
    LOOP 0, 4, beat
    END`;

export function createTemplate(kind) {
  if(kind!=='empty' && kind!=='lanterns') throw Error('Unknown SMPS template.');
  // Bootstrap four END instructions. Let the normal Source assembler relocate
  // the track starts and the FM bank just as it does for user edits.
  const song=parseSong(Uint8Array.of(28,0,3,1,1,102,
    24,0,0,0, 25,0,0,0, 26,0,0,0, 27,0,0,7,0,1,
    0xf2,0xf2,0xf2,0xf2,...voices.flat()),'',0);
  song.psg=psgBank();
  song.dac=drumBank();
  const project=createProject(song);
  project.selectTrack('Source');
  project.listing.draft=kind==='empty'?empty:lanterns;
  project.apply();
  return project;
}
