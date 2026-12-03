// SPDX-License-Identifier: BSD-3-Clause
import {frequencies,pack} from './frames.js';

export function englishPresetFiles() {
  const files=[];
  const base={f1:12,f2:21,f3:5,bw:[1,1,1,1],amp:8,duration:2,delta:0,noise:false};
  function add(name,frames) {
    files.push({path:'/presets/en/'+name+'.json',data:JSON.stringify({version:1,pitch:65,frames:frames.map(pack)})});
  }
  // Hillenbrand et al. (1995), Table V, men's means in Hz.
  const targets={iy:[342,2322,3000],ih:[427,2034,2684],eh:[580,1799,2605],ae:[588,1952,2601]};
  for(const [name,hz] of Object.entries(targets)) {
    const [f1,f2,f3]=hz.map((target,i)=>frequencies[i].reduce((best,n,j,table)=>
      Math.abs(n-target)<Math.abs(table[best]-target)?j:best,0));
    add(name,[{...base,f1,f2,f3}]);
  }
  add('h',[{...base,noise:true,bw:[0,0,0,0],amp:4}]);
  add('d',[{...base,f1:5,amp:4,duration:1},{...base,noise:true,bw:[0,0,0,0],amp:3,duration:0},
    {...base,amp:0,duration:0}]);
  files.push({path:'/presets/en/README.md',data:`# American English vowel sketches

Run /examples/en-vowels.js. Listen first at equal vowel lengths, then with the
measured timing. Both passes use the same pitch and the same h and d frames.
The vowel files are single targets you can also play from the keyboard.

File | Word | IPA | Male mean vowel duration
--- | --- | --- | ---
iy.json | heed | /i/ | 243 ms
ih.json | hid | /ɪ/ | 192 ms
eh.json | head | /ɛ/ | 189 ms
ae.json | had | /æ/ | 278 ms

The F1–F3 targets and durations come from the men's averages in Table V of
[Hillenbrand et al. (1995), Acoustic characteristics of American English vowels](https://doi.org/10.1121/1.411872).
The presets round each formant to a chip setting. The demo rounds durations to
8 ms. F4 is fixed at 3500 Hz. Pitch, bandwidth, level and the h/d gestures are
synthesis choices. The steady targets omit within-vowel movement; in particular,
eh and ae land close together. Word intelligibility still needs listening tests.
`});
  return files;
}

export const englishExample=`const speech = await useSoundChip("mea8000");
const words = [
  {word: "heed", vowel: "iy", ms: 243},
  {word: "hid",  vowel: "ih", ms: 192},
  {word: "head", vowel: "eh", ms: 189},
  {word: "had",  vowel: "ae", ms: 278},
];
const equalMs = 240;
let measured = false;
let index = 0;

liveLoop("en-vowels", async () => {
  const {word, vowel, ms} = words[index];
  const read = name => speech.readPreset("/presets/en/" + name + ".json");
  const h = await read("h");
  const nucleus = await read(vowel);
  const d = await read("d");
  const frames = [...h.frames];
  // Sustain the vowel target using 64, 32, 16 and 8 ms chip frames.
  let ticks = Math.round((measured ? ms : equalMs) / 8);
  for (const code of [3, 2, 1, 0]) {
    while (ticks >= (1 << code)) {
      const row = [...nucleus.frames[0]];
      row[3] = (row[3] & 0x9f) | (code << 5);
      frames.push(row);
      ticks -= 1 << code;
    }
  }
  frames.push(...d.frames);
  log(word + (measured ? " · measured timing" : " · equal timing"));
  speech.noteOn(CH1, "C3", {version: 1, pitch: 65, frames});
  const totalMs = frames.reduce((sum, row) => sum + (8 << ((row[3] >> 5) & 3)), 0);
  await sleep(totalMs / 1000);
  speech.noteOff(CH1);
  await sleep(0.35);
  index = (index + 1) % words.length;
  if (index === 0) measured = !measured;
});
`;
