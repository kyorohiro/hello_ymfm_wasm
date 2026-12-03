// SPDX-License-Identifier: BSD-3-Clause
import {frequencies,pack} from './frames.js';

export const japaneseReadme={
  path:'/presets/jp/README.md',
  data:`# Japanese speech presets

Files use romaji. Try a.json, i.json, u.json, e.json and o.json for the five vowels.
Open /examples/jp-phrase.js to play sa, ku and ra together. The onsets/ folder
contains consonant beginnings you can join to a vowel in JavaScript.

## How the sounds were made

The starting F1, F2 and F3 for each vowel use one speaker's measured frequencies
from Table 3, rounded to the nearest available MEA8000 setting. F4 stays at the
chip's fixed 3500 Hz. The bandwidths, excitation, levels, durations and consonant
transitions are synthesis estimates. Pronunciation has yet to be listening-tested.

## Reference

Kitamura et al. (2009), Table 3.
[Transfer functions of solid vocal-tract models constructed from ATR MRI database of Japanese vowel production](https://www.jstage.jst.go.jp/article/ast/30/4/30_4_288/_article)
`
};

// F1–F3 nearest chip steps to Kitamura et al. (2009), Table 3.
// The excitation, levels, bandwidths and consonant transitions are synthesis choices.
const vowelHz={a:[516,1055,2250],i:[234,2039,2672],u:[304,984,2203],e:[375,1641,2320],o:[375,656,2227]};
function nearest(table,hz) {
  return table.reduce((best,value,i)=>Math.abs(value-hz)<Math.abs(table[best]-hz)?i:best,0);
}
function vowel(name) {
  const [f1,f2,f3]=vowelHz[name].map((hz,i)=>nearest(frequencies[i],hz));
  return {f1,f2,f3,bw:[1,1,1,1],amp:8,duration:3,delta:0,noise:false};
}
function onset(c,v) {
  const short={...v,duration:0,amp:3};
  const hiss={...short,noise:true,bw:[0,0,0,0],duration:2};
  switch(c) {
    case 'k': case 'g': case 't': case 'd': case 'p': case 'b': {
      const place={k:22,g:22,t:27,d:27,p:9,b:9}[c];
      const voiced='gdb'.includes(c);
      return [{...short,amp:voiced?4:0,duration:1,f1:3},
        {...hiss,f2:place,duration:0},{...short,f1:4,f2:place}];
    }
    case 'ch': case 'ts': case 'j': case 'z': case 'sh': case 's': {
      const palatal=['ch','sh','j'].includes(c);
      const lead=['ch','ts','j','z'].includes(c)?[{...short,amp:['j','z'].includes(c)?4:0}]:[];
      return [...lead,{...hiss,f2:palatal?25:29,f3:palatal?6:7,duration:c==='s'||c==='sh'?3:2}];
    }
    case 'h': case 'f': return [{...hiss,f2:c==='f'?12:v.f2}];
    case 'm': case 'n': return [{...short,f1:4,f2:c==='m'?8:18,amp:6,duration:2}];
    case 'r':
      // Keep voicing through a brief dip, then move toward the vowel over 16 ms.
      return [{...short,f1:9,f2:21,amp:7,duration:1},
        {...short,f1:6,f2:21,amp:5},
        {...short,f1:v.f1,f2:v.f2,amp:8,duration:1}];
    case 'y': case 'w': return [{...vowel(c==='y'?'i':'u'),duration:2,amp:6}];
    default: return [];
  }
}
export function japanesePresetFiles() {
  const syllables='a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa wo n ga gi gu ge go za ji zu ze zo da di du de do ba bi bu be bo pa pi pu pe po';
  const files=syllables.split(' ').map(name=>{
    const ending=name==='n'?{...vowel('u'),f1:4,f2:12,amp:6}:vowel(name.at(-1));
    // Common pronunciations merge wo/o, di/ji and du/zu.
    const consonant=({wo:'',di:'j',du:'z',n:''})[name]??name.slice(0,-1);
    const frames=[...onset(consonant,ending),ending].map(pack);
    return {path:'/presets/jp/'+name+'.json',data:JSON.stringify({version:1,pitch:65,frames})};
  });
  for(const c of 'k g s sh z j t ch ts d n h f b p m y r w'.split(' ')) {
    const following='sh ch j'.split(' ').includes(c)?'i':['ts','f'].includes(c)?'u':'a';
    const frames=onset(c,vowel(following)).map(pack);
    files.push({path:'/presets/jp/onsets/'+c+'.json',data:JSON.stringify({version:1,pitch:65,frames})});
  }
  return files;
}
