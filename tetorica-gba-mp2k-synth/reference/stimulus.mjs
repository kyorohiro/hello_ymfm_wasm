// SPDX-License-Identifier: BSD-3-Clause
// Private in-memory experiments for fingerprinted reference images.
import {demoFiles} from '../pcm-demo.mjs';
import {decodeWav} from '../pcm-wav.mjs';
import {installAllocationSong} from './allocation.mjs';
export const titleHash = '3c9f37ed7a707c140ad83a69603283d47aabc80569f73411c0c19be34c1e5cd1';
// Additional fingerprinted reference, 01 Soul Dealer from AGB-AGXE-USA.
export const guiltyHash = '5ac50aa60a628341af739f6ffd010c69ae7a4aef98aa8116d1199c63dac33340';
const chapterHash = 'caabfbdaa66976bf80488e2612b6ce1935fe275308d0eada3e0d3a4f33399e98';
const emeraldHash = 'b38bb28cecb4660d04e746830926db9c0a9d6d6c683f00e592a8cf5460cdd773';
export const aceHash = 'f2db5b2775161734a693667de371b16dcbf066be6a87bfc8be40d663cc6693c6';
export const returnBends=Array.from({length:127},(_,i)=>i<=63 ? i : 126-i);
export const sweepBends = Array.from({length:65},(_,i)=>-i);
export const wave = Array.from({length:256}, (_, i) => i - 128);
export const loopWave = [-110, 77, 53, -91, 118, 7, -73];
export const loopStart = 2;
export const pitchKeys = new Map([['low',53], ['base',60], ['high',67]]);
// Track waits are sequence ticks; the observed key-off frame is tested separately.
export const envelopeWaits = new Map([['held', null], ['off-attack', 2], ['off-decay', 6], ['off-sustain', 14], ['off-quiet', 22]]);
for (const byte of [0,1,255]) {
  envelopeWaits.set('att-'+byte,6);
  envelopeWaits.set('rel-'+byte,6);
}
export function envelopeBytes(mode) {
  if (mode.startsWith('att-')) return [Number(mode.slice(4)),192,80,128];
  if (mode.startsWith('rel-')) return [255,0,8,Number(mode.slice(4))];
  return [64,192,mode === 'off-quiet' ? 3 : 80,mode === 'off-quiet' ? 192 : 128];
}
// gain-VOLUME-PAN-MASTER[-VELOCITY] for ordinary PCM voices.
export function gainSettings(mode) {
  const match = /^gain-(\d+)-(\d+)-(\d+)(?:-(\d+))?$/.exec(mode);
  if (!match) return null;
  const [volume,pan,master] = match.slice(1,4).map(Number);
  const velocity = Number(match[4] ?? 127);
  if (volume > 127 || pan > 127 || master > 15 || velocity > 127) throw Error('Invalid gain controls');
  return {volume, pan, master, velocity};
}
// echo-DEPTH-PAN-AMPLITUDE, with an optional offset in the one-shot sample.
function echoSettings(mode) {
  const match = /^echo-(\d+)-(\d+)-(-?\d+)(?:-(\d+))?$/.exec(mode);
  if (!match) return null;
  const [depth,pan,amplitude] = match.slice(1,4).map(Number);
  const offset = Number(match[4] ?? 0);
  if (depth > 127 || pan > 127 || amplitude < -128 || amplitude > 127 || offset > 255) throw Error('Invalid echo stimulus');
  return {depth,pan,amplitude,offset};
}
export function stimulus(source, hash, voices, mode = 'fixed') {
  const kick = /^demo-kick-reverb-(0|64)$/.exec(mode);
  if (kick) {
    if (hash !== titleHash || voices !== 1) throw Error('Unexpected kick reference image');
    const {samples, rate} = decodeWav(demoFiles().get('demo-kick.wav'));
    const base = source.length;
    const rom = new Uint8Array(base + 112 + samples.length);
    rom.set(stimulus(source, hash, 1, 'echo-' + kick[1] + '-64-127'));
    const view = new DataView(rom.buffer);
    rom[base + 32] = 0; // Pitched PCM at root C4.
    rom[base + 43] = 160; // Factory kick release.
    view.setUint32(base + 100, rate * 1024, true);
    view.setUint32(base + 108, samples.length - 1, true); // Exclude WAV interpolation guard.
    rom.set(samples, base + 112);
    return rom;
  }
  if (mode==='sonic-tempo-riff') {
    const fixture=stimulus(source,hash,voices,'sonic-plain-0'),base=source.length;
    const rom=new Uint8Array(fixture.length+512);
    rom.set(fixture);
    rom[base]=2;
    rom[base+43]=0;
    const view=new DataView(rom.buffer);
    const setup=[0xbd,0,0xbe,127,0xbf,64];
    // Unroll the reference phrases independently of the text editor's REPT.
    const bass=[0xbb,75,0xeb,48,96,0x87,0xbb,45,0x8b,0xbb,120,0x8d,0xbb,75,0x91];
    const hits=[0x87,0xd2,72,100,0x8b,0xd2,72,100,0x8d,0xd2,72,100,0x85,0xd2,72,100,0x8c];
    for (const [i,phrase] of [bass,hits].entries()) {
      const start=base+256+i*256;
      view.setUint32(base+8+i*4,0x08000000+start,true);
      rom.set([...setup,...Array.from({length:8},()=>phrase).flat(),0xb1],start);
    }
    return rom;
  }
  if (mode==='sonic-gate-clock') {
    const rom=stimulus(source,hash,voices,'sonic-plain-0'),base=source.length;
    const view=new DataView(rom.buffer);
    rom[base]=3;
    rom[base+43]=0;
    view.setUint32(base+12,0x08000000+base+176,true);
    view.setUint32(base+16,0x08000000+base+208,true);
    const setup=[0xbd,0,0xbe,127,0xbf,64];
    const wait139=[0xb0,0x98,0x92,0x81]; // W96 + W24 + W18 + W01
    rom.set([...setup,0xbb,75,0xb0,0xdb,60,96,127,0xb0,0xb0,0xb1],base+64);
    rom.set([...setup,0xb0,0xcf,64,96,...wait139,0xce,64,0xb0,0xb1],base+176);
    rom.set([...setup,0xb0,...wait139,0xd2,67,96,0xb0,0xb1],base+208);
    return rom;
  }
  const gateProfile=/^(chapter|emerald|sonic)-gate-length$/.exec(mode);
  if (gateProfile) {
    const rom=stimulus(source,hash,voices,gateProfile[1]+'-plain-0'),base=source.length;
    rom[base+43]=0; // Zero release makes each gate end observable in the slot trace.
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,64,
      0xdb,60,96,0,0x98,0xdb,60,96,1,0x98,0xdb,60,96,2,0x98,
      0xdb,0x98,0xdb,60,96,127,0xb0,0xb0,0xb1],base+64);
    return rom;
  }
  if (mode==='chapter-operands-full' || mode==='chapter-operands-short') {
    const rom=stimulus(source,hash,voices,'chapter-plain-0'),base=source.length;
    const full=mode==='chapter-operands-full';
    const previous=(key,velocity)=>full?[key,velocity]:[];
    rom[base+43]=0;
    const main=[0xbb,75,0xbd,0,0xbe,127,0xbf,64,
      0xd2,...previous(0,0),0x86,0xd2,60,96,0x86,0xb3];
    rom.set(main,base+64);
    new DataView(rom.buffer).setUint32(base+64+main.length,0x08000000+base+192,true);
    rom.set([0xcf,...previous(67,48),0x86,0xce,0x86,0xb1],base+68+main.length);
    rom.set([0xd2,64,...(full?[96]:[]),0x86,0xd2,67,48,0x86,
      0xd2,...previous(67,48),0x86,0xb4],base+192);
    return rom;
  }
  const competition=/^chapter-prio-(7|8|9|free)$/.exec(mode);
  if (competition) {
    const rom=stimulus(source,hash,voices,'chapter-plain-0');
    const base=source.length;
    rom[base]=2;
    const view=new DataView(rom.buffer);
    view.setUint32(base+8,0x08000000+base+192,true);
    view.setUint32(base+12,0x08000000+base+64,true);
    const chord=Array.from({length:competition[1]==='free'?1:7},(_,i)=>[0xcf,48+i,100]).flat();
    rom.set([0xbd,0,0xbe,96,0xbf,0,0xba,8,0xbb,75,...chord,0xb0,0xb1],base+64);
    rom.set([0xbd,0,0xbe,96,0xbf,127,0x88,0xba,Number(competition[1])||7,0xbb,75,0xcf,72,127,0xb0,0xb1],base+192);
    return rom;
  }
  const lfoReference=/^(emerald|chapter|aria|zero|stones|sonic)-(plain|speed-depth|delay|target|pitch|volume|pan)-(0|1|4)(-repeat)?(?:-(left|right|odd|maximum|quiet))?$/.exec(mode);
  if (lfoReference) {
    const [,profile,modeName,delay,repeat,variant]=lfoReference;
    const [imageHash,entry,header]={
      chapter:[chapterHash,0x6eabd0,0x08b22ef0],
      emerald:[emeraldHash,0x6b5850,0x08950728],
      aria:['2b8b80c5062cae98d12c7838f437ce7f1369b445e064a7c0039915b0a7ca521e',0x27cd38+27*8,0x0848e7b8],
      stones:['dccd9430b2eef338b65d52c1bc2198d40d9b7c3f3b313da1c0d676fb86c27ad4',0x214128,0x08535f38],
      sonic:['e692406febdb759db5cff265c3206124f9c838a7782d18ec0da6d1909a6e6a60',0x6d76bc,0x08797324],
      zero:['89a6fd396fd911854d3f0328124dc786426d50b6a44005d566f0d23032eac3b0',0x8f2c0+4*8,0x0822ccd4]
    }[profile];
    if (hash!==imageHash || voices!==1) throw Error('Unexpected LFO reference image');
    const base=source.length,addr=0x08000000+base;
    const rom=new Uint8Array(base+256);
    rom.set(source);
    const view=new DataView(rom.buffer);
    if (view.getUint32(entry,true)!==header) throw Error('Unexpected song entry');
    view.setUint32(entry,addr,true);
    rom.set([1,0,0,128],base);
    view.setUint32(base+4,addr+32,true);
    view.setUint32(base+8,addr+64,true);
    rom.set([0,60,0,0],base+32);
    view.setUint32(base+36,addr+128,true);
    rom.fill(255,base+40,base+44);
    const target=['pitch','volume','pan'].indexOf(modeName);
    const controls={
      plain:[], 'speed-depth':[0xc2,16,0xc4,32], delay:[0xc3,Number(delay)], target:[0xc5,1]
    };
    const pan=variant==='left'?0:variant==='right'?127:64;
    const speed=variant==='odd'?17:16, depth=variant==='maximum'?127:variant==='odd'?31:32;
    const volume=variant==='maximum'?127:variant==='quiet'?1:95;
    const mod=controls[modeName] ?? [0xc5,target,0xc2,speed,0xc3,Number(delay),0xc4,depth];
    const tail=repeat?[0x88,0xce,60,0x90,0xcf,60,127]:[];
    if (repeat) rom[base+43]=0;
    rom.set([0xbd,0,0xbe,volume,0xbf,pan,...mod,0xcf,60,127,0x98,0xbf,32,...tail,0xb0,0xb1],base+64);
    rom[base+131]=64;
    view.setUint32(base+132,13379*1024,true);
    view.setUint32(base+140,8,true);
    rom.fill(127,base+144,base+153);
    return rom;
  }
  const isolate=/^isolate-(before|held)-(control|speed|delay0|delay4|depth|target0|target1|target2|vibrato|volume|pan)$/.exec(mode);
  if (isolate) {
    if (hash!==guiltyHash || voices!==1) throw Error('Expected AGXE Soul Dealer');
    const rom=stimulus(source,hash,voices,'sweep-60');
    const commands={control:[],speed:[0xc2,16],delay0:[0xc3,0],delay4:[0xc3,4],
      depth:[0xc4,64],target0:[0xc5,0],target1:[0xc5,1],target2:[0xc5,2],
      vibrato:[0xc2,16,0xc4,64],volume:[0xc5,1,0xc2,16,0xc4,64],pan:[0xc5,2,0xc2,16,0xc4,64]};
    const edit=commands[isolate[2]];
    const keyOn=[0xcf,60,127];
    const phrase=isolate[1]==='before'?[...edit,...keyOn,0x88]:[...keyOn,0x88,...edit];
    // A later pan write marks whether the track advanced past the tested command.
    rom.set([0xbd,0,0xbe,95,0xbf,64,0xc1,2,...phrase,0x88,0xbf,17,0xb0,0xb1],source.length+384);
    return rom;
  }
  if (/^square2-prio-[01]-(control|before|after|tie)$/.test(mode)) {
    if (hash!==titleHash) throw Error('Unsupported Square 2 priority reference image');
    const rom=twoPlayers(source,mode.startsWith('square2-prio-0-')?'players-bg-first-psg-2-bg-hold-8':'players-fx-first-psg-2-bg-hold-8'),base=source.length;
    rom[base+2]=4;
    // Same key on both tracks. Opposite pan identifies the audible owner.
    rom.set([0xbd,0,0xbe,127,0xbf,0,0x82,0xcf,67,127,0x88,0xce,67,
      0x90,0xcf,75,127,0x84,0xce,75,0xb0,0xb1],base+96);
    rom.set([0xbd,0,0xbe,127,0xbf,127,0x86,0xcf,67,127,0x88,0xce,67,0xb0,0xb1],base+160);
    return rom;
  }
  const priorityOrder=/^sequence-prio-(control|before|after|ram-before|ram-after|ram-tie|ram-high)$/.exec(mode);
  if (priorityOrder) {
    if (hash!==titleHash) throw Error('Unsupported priority reference image');
    const rom=twoPlayers(source,'players-fx-first-pcm-groups-spare-8'),base=source.length;
    new DataView(rom.buffer).setUint32(0x4ffac,0x94f100,true); // One physical PCM slot.
    const order=priorityOrder[1];
    rom[base+2]=4;
    const prio=[0xba,8];
    const note=[0xcf,48,127];
    const first=order==='before'?[...prio,...note]:order==='after'?[...note,...prio]:note;
    rom.set([0xbd,0,0xbe,127,0xbf,64,0x82,...first,0xbb,75,0x88,0xcf,55,127,
      0x88,0xce,55,0x8a,0xcf,61,127,0x82,0xce,61,0xb0,0xb1],base+96);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0x86,0xcf,72,127,
      0x88,0xce,72,0xb0,0xb1],base+160);
    return rom;
  }
  const transposeDuet=/^sequence-transpose-(pitched|fixed)-(control|up|down)$/.exec(mode);
  if (transposeDuet) {
    const rom=stimulus(source,hash,voices,'player-clocks-bg');
    rom[source.length+32]=transposeDuet[1]==='pitched'?0:8;
    const direction=transposeDuet[2];
    const shift=direction==='control'?[]:[0xbc,direction==='up'?12:244];
    const tune=direction==='control'?[]:[0xc8,direction==='up'?32:96];
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,64,0xcf,48,100,
      0x84,0xbd,1,0xcf,72,127,0x82,...shift,0x84,...tune,
      0x84,0xce,48,0x86,0xce,72,0xb0,0xb1],source.length+96);
    return rom;
  }
  const sequenceLfo=/^sequence-lfo-(solo|duet)-(0|4)$/.exec(mode);
  if (sequenceLfo) {
    const rom=stimulus(source,hash,voices,'player-clocks-bg');
    rom[source.length+32]=0;
    const square=sequenceLfo[1]==='duet'?[0xbd,1,0xcf,72,127]:[];
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,64,0xc2,8,0xc3,Number(sequenceLfo[2]),0xc4,8,
      0xcf,48,100,0x86,...square,0x86,0xc2,17,0x84,0xc4,0,0x86,
      0xce,48,...(square.length?[0xce,72]:[]),0xb0,0xb1],source.length+96);
    return rom;
  }
  const trackBend=/^sequence-bend-(pitched|fixed)-(control|live|implicit)$/.exec(mode);
  if (trackBend) {
    const rom=stimulus(source,hash,voices,'player-clocks-bg');
    rom[source.length+32]=trackBend[1]==='fixed'?8:0;
    const live=trackBend[2]!=='control';
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,64,...(trackBend[2]==='implicit'?[]:[0xc1,2]),
      0xcf,48,100,0x84,0xbd,1,0xcf,72,127,0x82,...(live?[0xc0,96]:[]),
      0x84,...(live?[0xc1,12]:[]),0x84,...(live?[0xc0,64]:[]),
      0x84,0xce,48,0xce,72,0xb0,0xb1],source.length+96);
    return rom;
  }
  const trackMix=/^sequence-mix-(control|pan|volume|both)$/.exec(mode);
  if (trackMix) {
    const rom=stimulus(source,hash,voices,'player-clocks-bg');
    const pan=['pan','both'].includes(trackMix[1])?[0xbf,127]:[];
    const volume=['volume','both'].includes(trackMix[1])?[0xbe,32]:[];
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,0,0xcf,48,100,
      0x84,0xbd,1,0xcf,72,127,0x82,...pan,0x82,0xce,48,
      0x82,...volume,0x86,0xce,72,0xb0,0xb1],source.length+96);
    return rom;
  }
  const voiceOrder=/^voice-order-(before|after)$/.exec(mode);
  if (voiceOrder) {
    const rom=stimulus(source,hash,voices,'player-clocks-bg');
    const program=[0xbd,1], note=[0xcf,72,127];
    const change=voiceOrder[1]==='before'?[...program,...note]:[...note,...program];
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,64,0xcf,48,100,0x84,...change,
      0x84,0xce,48,0x82,0xcf,67,127,0x82,0xce,72,0x84,0xce,67,0xb0,0xb1],source.length+96);
    return rom;
  }
  const clocks=/^player-clocks-(bg|fx|both)$/.exec(mode);
  if (clocks) {
    if (hash!==titleHash) throw Error('Unsupported player clock reference image');
    const base=source.length, template=twoPlayers(source,'players-bg-first-groups-mixed-2-8');
    const rom=new Uint8Array(template.length+257);
    rom.set(template);
    const view=new DataView(rom.buffer);
    view.setUint32(base+36,0x08000000+template.length-16,true);
    rom[template.length-13]=64;
    view.setUint32(template.length-12,13379*1024,true);
    view.setUint32(template.length-4,256,true);
    for (let i=0;i<256;i++) rom[template.length+i]=i-128;
    rom.set([2,0,0,0,0,0,8,0],base+48); // Square duty 2, immediate release.
    const bass=[0xbb,75,0xbd,0,0xbe,127,0xbf,40,0xcf,48,100,
      0x84,0xbb,45,0x84,0xbb,75,0x84,0xce,48,0xb0,0xb1];
    const effect=[0xbb,75,0xbd,0,0xbe,127,0xbf,127,0x86,0xcf,72,127,
      0x84,0xce,72,0x84,0xcf,67,127,0x83,0xce,67,0xb0,0xb1];
    rom.set(clocks[1]==='fx'?[0xb1]:bass,base+96);
    rom.set(clocks[1]==='bg'?[0xb1]:effect,base+160);
    return rom;
  }
  const repeatDuet=/^repeat-duet-(0|1|2|4|written|goto)$/.exec(mode);
  if (repeatDuet) {
    if (hash!==titleHash && hash!==guiltyHash) throw Error('Unsupported repeat duet reference image');
    const rom=stimulus(source,hash,voices,'balance-2-127');
    const start=source.length+64;
    const header=[0xbb,75,0xbd,0,0xbe,96];
    const riff=[0xd2,48,96,0x86]; // N03 C, W06
    const ending=[0xd2,55,96,0x86,0xb1];
    if (repeatDuet[1]==='written') rom.set([...header,...riff,...riff,...riff,...riff,...ending],start);
    else {
      const branch=repeatDuet[1]==='goto'?[0xb2]:[0xb5,Number(repeatDuet[1])];
      rom.set([...header,...riff,...branch,0,0,0,0,...ending],start);
      new DataView(rom.buffer).setUint32(start+header.length+riff.length+branch.length,0x08000000+start+header.length,true);
    }
    rom.set([0xbd,0,0xbe,96,0x82,0xd2,72,96,0x88,0xd2,76,96,0x88,0xd2,79,96,0x88,0xb1],source.length+384);
    return rom;
  }
  const tempoDuet=/^tempo-duet-(steady|slower|faster)(-square)?$/.exec(mode);
  if (tempoDuet) {
    if (hash!==titleHash) throw Error('Unsupported tempo duet reference image');
    const rom=stimulus(source,hash,voices,'balance-2-127');
    const tempo={steady:75,slower:45,faster:120}[tempoDuet[1]];
    rom.set([0xbb,75,0xbd,0,0xbe,127,0xbf,40,0xcf,48,100,0x84,
      0xbb,tempo,0x88,0xce,48,0xb0,0xb1],source.length+64);
    rom.set([0xbd,1,0xbe,127,0xbf,127,0x86,0xcf,72,127,
      0x84,0xce,72,0x84,0xcf,67,127,0x83,0xce,67,0xb0,0xb1],source.length+384);
    return rom;
  }
  if (mode==='song-duet' || mode==='song-duet-square') {
    const rom=stimulus(source,hash,voices,'balance-2-127');
    // Fixed-rate PCM left of centre, two overlapping bass notes.
    rom.set([0xbd,0,0xbe,127,0xbf,40,0xcf,48,100,0x84,0xcf,55,80,
      0x82,0xce,48,0x86,0xce,55,0x90,0xb1],source.length+64);
    // Square 2 answers, rests, then returns to the octave.
    rom.set([0xbd,1,0xbe,127,0xbf,127,0xcf,72,127,0x84,0xce,72,
      0x84,0xcf,67,127,0x87,0xce,67,0x81,0xcf,72,127,0x84,0xce,72,0x88,0xb1],source.length+384);
    return rom;
  }
  if (/^pcm-master-(control|live)-(dry|wet)$/.test(mode)) {
    const rom=stimulus(source,hash,voices,mode.endsWith('wet')?'shared-reverb-wet':'shared-reverb-dry');
    rom[source.length+55]=128; // Keep the effect releasing through the second master change.
    rom.set([0xbd,0,0xbe,100,0xbf,20,0xcf,48,127,0x85,0xbf,80,
      0x87,0xce,48,0xb0,0xb1],source.length+96);
    return rom;
  }
  if (/^shared-reverb-(dry|wet|live|late)$/.test(mode)) {
    if (hash!==titleHash) throw Error('Unsupported shared reverb reference image');
    const rom=twoPlayers(source,'players-bg-first-pcm-groups-spare-8'),base=source.length;
    const depth=mode.endsWith('late') || mode.endsWith('dry') ? 0 : 64;
    rom[base+3]=rom[base+19]=128+depth;
    // Stop the dry envelopes immediately so the post-release signal is only reverb.
    rom[base+43]=rom[base+55]=0;
    rom.set([0xbd,0,0xbe,100,0xbf,20,0xcf,48,127,0x8a,0xce,48,0xb0,0xb1],base+96);
    rom.set([0xbd,0,0xbe,90,0xbf,109,0x84,0xcf,72,127,0x84,0xce,72,0xb0,0xb1],base+160);
    return rom;
  }
  if (/^native-note-echo-\d+-\d+-\d+-\d+$/.test(mode)) {
    const rom=stimulus(source,hash,voices,'kit-native-older');
    // Allow two sequence ticks for the probe to set the first track values.
    rom.set([0xbd,0,0xbe,127,0xbf,64,0x82,0xcf,60,127,0x84,0xcf,62,127,
      0x84,0xce,60,0x84,0xce,62,0xb0,0xb1],source.length+1250);
    return rom;
  }
  const psgKit=/^native-psg-kit-([1-4])-(neutral|stereo|reverse|hold)$/.exec(mode);
  if (psgKit) {
    const type=Number(psgKit[1]), variant=psgKit[2];
    const base=source.length,rom=stimulus(source,hash,voices,'kit-native-older');
    const view=new DataView(rom.buffer);
    for (const [i,key] of [60,62].entries()) {
      const child=base+384+12*key;
      const pan=variant==='neutral'?0:(i===Number(variant==='reverse')?160:224);
      rom.set([type,i===0?60:67,0,pan],child);
      view.setUint32(child+4,type===3?0x08000000+base+1200:type===4?0:2,true);
      rom.set([0,0,8,2],child+8);
    }
    for (let i=0;i<16;i++) rom[base+1200+i]=17*i;
    const staleOff=variant==='hold'?[]:[0xce,60];
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,60,127,0x84,0xcf,62,127,0x82,
      0xbf,48,0x82,...staleOff,0x82,0xbf,64,0x82,0xce,62,0xb0,0xb1],base+1250);
    return rom;
  }
  const kitPan=/^kit-native-pan-(default|disabled|stereo|reverse)$/.exec(mode);
  if (kitPan) {
    const rom=stimulus(source,hash,voices,'kit-native-older');
    const pans={default:[0,0],disabled:[32,96],stereo:[160,224],reverse:[224,160]}[kitPan[1]];
    for (const [i,key] of [60,62].entries()) rom[source.length+384+12*key+3]=pans[i];
    // PAN writes at updates 2, 6, 10 and 14 span held notes and release tails.
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,60,127,0x82,0xbf,32,
      0x82,0xcf,62,127,0x82,0xbf,96,0x82,0xce,60,0x82,0xbf,48,
      0x82,0xce,62,0x82,0xbf,80,0xb0,0xb1],source.length+1250);
    return rom;
  }
  if (['kit-native-older','kit-native-newer','kit-native-neighbor'].includes(mode)) {
    const base=source.length, rom=new Uint8Array(base+1300);
    rom.set(stimulus(source,hash,voices,'kit-62-67'));
    const view=new DataView(rom.buffer), child=key=>base+384+12*key;
    rom[child(60)+1]=67;
    rom.copyWithin(child(63),child(62),child(62)+12);
    rom[child(63)+1]=72;
    rom.copyWithin(base+1220,base+96,base+120);
    for (let i=0;i<8;i++) rom[base+1236+i]=-rom[base+112+i];
    view.setUint32(child(63)+4,0x08000000+base+1220,true);
    const first=mode==='kit-native-older'?60:62;
    const notes=mode==='kit-native-neighbor' ? [0xcf,63,127,0x84,0xce,63] :
      [0xcf,60,127,0x84,0xcf,62,127,0x84,0xce,first,0x84,0xce,first===60?62:60,
       0x84,0xcf,63,127,0x84,0xce,63];
    rom.set([0xbd,0,0xbe,127,0xbf,64,...notes,0xb0,0xb1],base+1250);
    view.setUint32(base+8,0x08000000+base+1250,true);
    return rom;
  }
  const tuning=/^transpose-(low|wave|drum|fixed|root|retrigger)(-regs)?$/.exec(mode);
  if (tuning) {
    // Reuse our split and drum fixtures; append a new track after their sample data.
    const drum=tuning[1]==='drum',key=drum ? 62 : tuning[1]==='wave' ? 60 : 59;
    const base=stimulus(source,hash,voices,drum ? 'kit-62-67' : 'regions-59');
    const events=[0xbd,0,0xbe,127,0xbf,64,0xc1,2,0xbc,1,0xc8,64,0xcf,key,127,
      0x88,0xc8,80,0x88,0xbc,254,0xc8,32,0xc0,96,0x88,0xbc,tuning[1]==='retrigger'?12:0,0xc8,tuning[1]==='retrigger'?96:64,0xc0,64,
      0x88,0xce,key,...(tuning[1]==='retrigger'?[0x82,0xcf,key,127,0x84,0xce,key]:[]),0xb0,0xb1];
    const rom=new Uint8Array(base.length+events.length);
    rom.set(base);rom.set(events,base.length);
    const view=new DataView(rom.buffer);
    view.setUint32(source.length+8,0x08000000+base.length,true);
    if (tuning[1]==='fixed') rom[source.length+384]=8;
    if (tuning[1]==='root') view.setUint32(source.length+100,2*13379*1024,true);
    return rom;
  }
  const balance=/^balance-([1-4])-(64|127)$/.exec(mode);
  const wetLoop=mode==='fixed-loop-release-reverb';
  const mixedWave=mode==='mixed-track-wave';
  const mixedTracks=mode==='mixed-track-switch' || mixedWave;
  const programSwitch=mode==='pcm-program-switch';
  const second = hash===guiltyHash;
  const ace=hash===aceHash;
  const shortLoop=/^short-loop-(1|2|3)-(67|72|79)(?:-(512|1024|2048|4096|8192|13379))?$/.exec(mode);
  const psgPriority=/^psg-priority-([1-4])-(hold|release)-(2|8|12)-(first|second)(-same)?$/.exec(mode);
  const psgDelay=/^psg-lfo-(?<type>[1-4])-delay-(?<speed>8|16)-(?<delay>0|1|4|12)-(?<gate>held|overlap)(?<pre>-pre)?$/.exec(mode)?.groups;
  const psgLfo=/^psg-lfo-([1-4])-(8|17|64)-(4|32|63)-(hold|gap)$/.exec(mode);
  const psgBend=/^psg-bend-([1-4])-(\d+)-(\d+)$/.exec(mode);
  const stageGain=/^psg-gain-([1-4])-(attack|decay|release)-(pan|vol)$/.exec(mode);
  const psgGain=/^psg-gain-([1-4])-(pan|vol)-(\d+)-(\d+)-(\d+)(-keys)?$/.exec(mode);
  const squareDrumPair=mode==='kit-square-duet';
  const waveKit=/^kit-wave-(forward|reverse)$/.exec(mode);
  const squareKit=/^kit-square1-(62|64)-(60|67)$/.exec(mode);
  const noiseKit=/^kit-noise-(62|64)-(67|72)-(7|15)(-hats)?$/.exec(mode);
  const noise=/^noise-(\d{1,3})-(0|1)-(short|long|env|again)$/.exec(mode);
  const waveMode=/^wave-(switch|repeat|duet|env-([0-7])-([0-7])-(1[0-5]|[0-9])-([0-7])-(short|long|again)(-marker)?)$/.exec(mode);
  const square=/^square[12]-([0-9]{1,3})-([0-3])(?:-(first|second|together|switch|duet)|-env-([0-7])-([0-7])-(1[0-5]|[0-9])-([0-7])-(short|long|again)|-sweep-([0-9]{1,3})(?:-(bend|lfo))?)?$/.exec(mode);
  const tremolo=/^tremolo(?:-ram)?-([012])-(0|16)-(0|64)-(95|127)-(17|64|127)$/.exec(mode);
  const lfo=/^lfo-(0|8|16)-(0|4|8)-(0|1|4)(?:-(gap|overlap|repeat|controls|write-(0|1|4|12)-(held|overlap)))?$/.exec(mode);
  const lookup=/^lookup-(35|36|37|72|79|80|81)-(2|6|12)(-control)?$/.exec(mode);
  const extraSweep=(second || ace) && /^sweep-(?:up-)?\d+(?:-\d+)?$/.test(mode);
  if ((hash!==titleHash && !(second && (waveMode || noise || balance || mixedTracks || programSwitch || wetLoop || ['fixed-loop-release','live-gain','bend'].includes(mode))) && !((ace || second) && (tremolo || lfo)) && !extraSweep && !(second && (shortLoop || lookup)) && !(second && mode==='tail-48-24')) || ![1,2,3].includes(voices))
    throw Error('Unsupported stimulus or driver image');
  if (mode.startsWith('players-')) return twoPlayers(source,mode);
  const sweep = /^sweep-(?:up-)?(3[3-9]|40|48|60|67|72)(?:-(\d+))?$/.exec(mode);
  const rawRate=shortLoop ? Number(shortLoop[3] ?? 13379)*1024 : Number(sweep?.[2] ?? 13379*1024);
  if (!Number.isInteger(rawRate) || rawRate<1 || rawRate>0xffffffff) throw Error('Invalid sample rate header');
  const alternateRate = /^f(96|132|176|264|304|352|448|528|608|672|704)-/.exec(mode);
  if (alternateRate) mode = mode.slice(alternateRate[0].length);
  const deadline = /^deadline-(fixed|pitched)-(1[0-2]|[1-9])-(1|4|256)-(1|4)(-marker)?$/.exec(mode);
  if (deadline && hash === titleHash) {
    const initial = installAllocationSong(source, 'high', Number(deadline[2]));
    const rom = new Uint8Array(initial.length + 16 + 256 + 1 + (deadline[5] ? 32 : 0));
    rom.set(initial);
    const view = new DataView(rom.buffer);
    const sample = initial.length;
    view.setUint32(source.length + 36, 0x08000000 + sample, true);
    rom[source.length + 32] = deadline[1] === 'fixed' ? 8 : 0;
    rom[sample + 3] = 64;
    view.setUint32(sample + 4, 13379 * 1024 * Number(deadline[4]), true);
    const length = Number(deadline[3]);
    view.setUint32(sample + 12, length, true);
    rom.set(wave, sample + 16);
    rom[sample + 16 + length] = rom[sample + 16];
    if (deadline[5]) {
      // Let all tracks run a repeating volume staircase after their final note.
      const marker = sample + 273;
      const steps = [19, 47, 75, 103, 127, 90, 61];
      let cursor = marker;
      for (const volume of steps) {
        rom.set([0xbe, volume, 0x81], cursor);
        cursor += 3;
      }
      rom[cursor] = 0xb2;
      view.setUint32(cursor + 1, 0x08000000 + marker, true);
      for (let track = 0; track < 3; track++) {
        const start = source.length + 96 + track * 96;
        const end = rom.subarray(start, start + 96).indexOf(0xb0);
        if (end < 0 || end + 5 > 96 || rom[start + end + 1] !== 0xb1)
          throw Error('Unknown allocation track ending');
        rom[start + end] = 0xb2;
        view.setUint32(start + end + 1, 0x08000000 + marker, true);
      }
    }
    if (alternateRate) setTestFrameLength(view, Number(alternateRate[1]));
    return rom;
  }
  const allocation=/^alloc(1[0-2]|[1-9])-(.+)$/.exec(mode);
  if (allocation) {
    const rom=installAllocationSong(source,allocation[2],Number(allocation[1]));
    if (alternateRate) setTestFrameLength(new DataView(rom.buffer),Number(alternateRate[1]));
    return rom;
  }
  if (mode.startsWith('alloc-')) return installAllocationSong(source,mode.slice(6));
  const fixedLoop = mode === 'fixed-loop-release' || wetLoop;
  const oneShot = mode === 'oneshot-short' || mode === 'oneshot-long';
  const pitchedKey = /^key-(36|84)-(held|bend)$/.exec(mode);
  if (pitchedKey) mode = pitchedKey[2];
  const rangeTest = ['range-up','range-down','range-wide'].includes(mode);
  const bend = mode === 'bend' || rangeTest;
  const kit = /^kit-(60|62)-(60|67)(?:-off-(60|62)|-(repeat))?$/.exec(mode);
  const noiseSplit=/^split-noise(7|15)(?:-regs)?$/.exec(mode);
  const squareSplit=/^split-square([12])(?:-regs)?$/.exec(mode);
  const mixedSplit=/^split-wave-(pcm|wave)-off$/.exec(mode);
  const regions=/^regions-(59|60|71|72|boundary-run|pcm-tail|low-first|wave-first|high-first|low-reverse|wave-reverse|high-reverse|reattack-(?:2|10|24)|overlap-(?:older|newer)-off|bend-(?:59|60|71|72)-(?:up|down|center))(?:-balance|-wave-regs|-levels)?$/.exec(mode);
  const splitKey=noiseSplit || squareSplit || mixedSplit || regions ? 59 : Number(/^split-(58|59|60|61)$/.exec(mode)?.[1]);
  const fixedHit=/^fixed-hit-(48|60|72)$/.exec(mode);
  const inputKey = lookup ? Number(lookup[1]) : shortLoop ? Number(shortLoop[2]) : sweep ? Number(sweep[1]) : fixedHit ? Number(fixedHit[1]) : splitKey ? splitKey : kit ? Number(kit[1]) : pitchedKey ? Number(pitchedKey[1]) : pitchKeys.get(mode) ?? (oneShot ? 53 : 60);
  const pitched = mode==='scan-volume-control' || !!tremolo || !!lfo || !!lookup || !!shortLoop || !!sweep || !!pitchedKey || pitchKeys.has(mode) || oneShot || bend || !!kit || !!splitKey;
  const tail = mode.startsWith('tail-');
  const envelope = (!pitchedKey && envelopeWaits.has(mode)) || !!tail;
  const tonePan = /^(direct|drum)-pan-(\d+)$/.exec(mode);
  const pair = /^drum-pair-(left|right|both|keys)$/.exec(mode);
  const drum = tonePan?.[1] === 'drum' || !!kit || !!pair || !!noiseKit || !!squareKit || !!waveKit || squareDrumPair;
  const live = mode === 'live-gain' || !!tonePan;
  const gain = gainSettings(mode);
  const echo = echoSettings(mode === 'live-reverb' ? 'echo-64-64-127' : mode);
  const denseEcho = mode === 'dense-echo';
  if (!mixedTracks && !programSwitch && !squareDrumPair && !waveKit && !squareKit && !noiseKit && !balance && !psgPriority && !psgDelay && !psgLfo && !psgBend && !stageGain && !psgGain && !noise && !waveMode && !square && !fixedLoop && !fixedHit && !denseEcho && !echo && !live && !gain && !envelope && !pair && !pitched && !['fixed','attack','half','impulse','reverb'].includes(mode)) throw Error('Unknown stimulus');
  const base = source.length;
  const rom = new Uint8Array(base + (mixedWave ? 608 : mixedTracks ? 512 : programSwitch ? 656 : balance ? 448 : psgDelay || psgLfo || psgBend || stageGain || psgGain ? 2048 : sweep || lookup ? 800 : fixedHit ? 112+2048+1 : denseEcho ? 112 + 2304 + 1 : regions ? 768 : splitKey ? 576 : waveKit || squareDrumPair ? 1200 : drum ? 384 + (noiseKit || squareKit ? 65 : 63)*12 + (pair ? 32 : 0) : 384));
  rom.set(source);
  const view = new DataView(rom.buffer);
  if (alternateRate) {
    if (view.getUint32(0x4ffac,true)!==0x94f800) throw Error('Unexpected sound mode');
    setTestFrameLength(view,Number(alternateRate[1]));
  }
  const addr = offset => 0x08000000+base+offset;
  const put = (offset, value) => view.setUint32(base+offset,value,true);
  view.setUint32(ace ? 0x30318+8 : second ? 0x744cbc+20*8 : 0x118ae4,addr(0),true); // Song table, entry selected by Title.
  rom[base] = voices;
  rom[base+3] = 128 + (echo?.depth ?? (denseEcho ? 91 : (mode === 'reverb' || wetLoop) ? 64 : 0));
  put(4,addr(32));
  for (let i=0;i<voices;i++) {
    put(8+4*i,addr(64));
  }
  rom.set([pitched || mode === 'half' ? 0 : 8,60,0,0],base+32); // Fixed-rate sample.
  put(36,addr(96));
  rom.set([gain || live ? 37 : mode === 'attack' ? 32 : 255,255,255,128],base+40);
  rom.set([0xbd,0,0xbe,gain?.volume ?? 127,0xbf,echo?.pan ?? gain?.pan ?? 64,0xcf,inputKey,gain?.velocity ?? 127,0xb0,0xb1],base+64);
  if (mode==='scan-volume-control') {
    const notes=[0xbd,0,0xbe,96,0xbf,64,0xcf,60,127];
    for (const volume of [48,96,48,96,48,96]) notes.push(0x82,0xbe,volume);
    rom.set([...notes,0xb0,0xb1],base+64);
  }
  if (square) {
    rom.set([mode.startsWith("square2-") ? 2 : 1,60,0,Number(square[9] ?? 0)],base+32);
    put(36,Number(square[2]));
    rom.set(square[4] ? square.slice(4,8).map(Number) : [0,0,15,0],base+40);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,Number(square[1]),127,square[9] ? 0xb0 : 0x88,0xce,Number(square[1]),0xb0,0xb1],base+64);
  }
  if (tremolo) {
    const [target,speed,depth,volume,pan]=tremolo.slice(1).map(Number);
    rom.set([0xbd,0,0xbe,volume,0xbf,pan,0xc5,target,0xc2,speed,0xc4,depth,...(mode.startsWith('tremolo-ram-')?[0x82]:[]),0xcf,60,127,0xb0,0xb1],base+64);
  }
  if (lfo) {
    const [speed,depth,delay]=lfo.slice(1).map(Number);
    const notes=[0xcf,inputKey,127];
    if (lfo[5]!==undefined) {
      notes.push(0x87,0xc3,Number(lfo[5])); // Update 7.
      if (lfo[6]==='overlap') notes.push(0x86,0xcf,64,127); // Update 13.
    }
    if (lfo[4]==='gap') notes.push(0x84,0xce,inputKey,0x89,0xcf,inputKey,127);
    if (lfo[4]==='overlap') notes.push(0x8d,0xcf,64,127);
    if (lfo[4]==='controls') notes.push(0x87,0xc2,0,0x88,0xc2,speed,0x87,0xc4,0,0x88,0xc4,depth);
    if (lfo[4]==='repeat') notes.push(0x8d,0xce,inputKey,0xcf,inputKey,127);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xc2,speed,0xc3,delay,0xc4,depth,...notes,0xb0,0xb1],base+64);
  }
  if (lookup?.[3]) {
    // Independent intervention in the private test copy: halve one zero-coded endpoint.
    const offset=second ? 0x743a4c+82 : 0x117a74+35;
    if (rom[offset]!==0) throw Error('Unexpected boundary selector');
    rom[offset]=0x10;
  }
  if (sweep || lookup) {
    put(8,addr(384));
    const track=[0xbd,0,0xbe,127,0xbf,64,0xc1,lookup ? Number(lookup[2]) : 2,0xcf,inputKey,127];
    const bends=lookup ? (inputKey>=72 ? returnBends : [...sweepBends,...sweepBends.slice(0,-1).reverse()]) :
      mode.startsWith('sweep-up-') ? returnBends : sweepBends;
    for (const bend of bends.slice(1)) track.push(0x81,0xc0,64+bend);
    rom.set([...track,0xb0,0xb1],base+384);
  }
  if (shortLoop) {
    rom.set([0xc1,12,0x82,0xc0,96,0x82,0xc0,127,0x82,0xc0,47,0x82,0xc0,64,0xb0,0xb1],base+73);
  }
  if (tonePan) {
    if (+tonePan[2]>255) throw Error('Invalid tone pan byte');
    rom[base+35]=Number(tonePan[2]);
  }
  if (drum) {
    for (const key of (kit || pair ? [60,62] : [60])) {
      const child=base+384+key*12;
      rom.copyWithin(child,base+32,base+44);
      if (pair) rom[child+3]=128+(key===60 ? 32 : 96);
      if (kit) rom[child+1]=key===62 ? Number(kit[2]) : 60;
    }
    rom[base+32]=0x80;
    put(36,addr(384));
  }
  if (waveKit) {
    for (const [key,pitch,offset] of [[62,60,1168],[64,67,1184]]) {
      const child=384+key*12;
      rom.set([3,pitch,0,0],base+child);
      put(child+4,addr(offset));
      rom.set([0,0,8,0],base+child+8);
      for (let i=0;i<16;i++) rom[base+offset+i]=17*(key===62 ? i : 15-i);
    }
  }
  if (squareDrumPair) {
    for (const [key,square,pitch,duty] of [[62,1,60,0],[64,2,67,3]]) {
      const child=384+key*12;
      rom.set([square,pitch,0,0],base+child);
      put(child+4,duty);
      rom.set([0,0,15,0],base+child+8);
    }
  }
  if (waveKit || squareDrumPair) {
    const [first,next]=!waveKit || waveKit[1]==='forward' ? [62,64] : [64,62];
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,first,127,0x84,0xcf,next,127,
      0x84,0xce,first,0x84,0xce,next,0xb0,0xb1],base+64);
  }
  if (noiseKit || squareKit) {
    const [,input,playKey,width]=(noiseKit ?? squareKit).map(Number);
    const offset=384+input*12;
    rom.set([squareKit ? 1 : 4,playKey,0,squareKit ? 0x1b : 0],base+offset);
    put(offset+4,squareKit ? 2 : Number(width===7));
    const envelope=noiseKit?.[4] ? (input===62 ? [0,1,0,0] : [0,2,8,3]) : [0,0,15,0];
    rom.set(envelope,base+offset+8);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,input,127,0x88,0xce,input,0xb0,0xb1],base+64);
  }
  if (kit?.[4]) {
    rom.set([48,0x83,0xcf,inputKey,112,0x84,0xce,inputKey,0x83,0xce,inputKey,0xb0,0xb1],base+72);
  }
  if (kit?.[3]) {
    // Try the requested key after three updates, then the input key after nine more.
    rom.set([0x83,0xce,Number(kit[3]),0x89,0xce,inputKey,0xb0,0xb1],base+73);
  }
  if (pair?.[1]==='keys') {
    // One track, one sample pointer, two drum descriptors. Listen to each alone and together.
    rom.set([0xbd,0,0xbe,119,0xbf,64,0xcf,60,117,0x84,0xcf,62,117,
      0x84,0xce,60,0x84,0xce,62,0xb0,0xb1],base+64);
  } else if (pair) {
    const rightTrack = 384+63*12;
    const left = [0xbd,0,0xbe,119,0xbf,64,0xcf,60,117,0x83,0xbf,17,0x84,0xbf,107,0x84,0xbf,64,0xb0,0xb1];
    const right = [0xbd,0,0xbe,119,0xbf,80,0xcf,62,111,0xb0,0xb1];
    // Keep both track positions and command timing identical in the solo runs.
    rom[base]=2;
    put(12,addr(rightTrack));
    if (pair[1]==='left') right[3]=0;
    if (pair[1]==='right') left[3]=0;
    rom.set(left,base+64);
    rom.set(right,base+rightTrack);
  }
  if (splitKey) {
    // Two ordinary tones and a 128-byte MIDI-key-to-tone-index table.
    for (const [index,key,waveOffset] of [[0,53,96],[1,67,544]]) {
      const child=base+384+12*index;
      rom.copyWithin(child,base+32,base+44);
      rom[child+1]=key;
      rom[child+3]=255; // Check whether drum pan applies to a split child.
      put(384+12*index+4,addr(waveOffset));
    }
    rom[base+32]=0x40;
    put(36,addr(384));put(40,addr(408));
    rom.fill(1,base+408+60,base+408+128);
  }
  if (squareSplit || noiseSplit) {
    const [first,second]=noiseSplit ? [72,74] : [60,64];
    rom.set([noiseSplit ? 4 : Number(squareSplit[1]),60,0,0],base+396);
    put(400,noiseSplit ? Number(noiseSplit[1]==='7') : 2);
    rom.set([0,0,8,0],base+404);
    rom[base+395]=0;
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,59,127,0x84,0xcf,first,127,0x84,0xcf,second,127,
      0x84,0xce,first,0x84,0xce,second,0x84,0xce,59,0xb0,0xb1],base+64);
  }
  if (mixedSplit) {
    rom.set([3,60,0,0],base+396);
    put(400,addr(544));
    rom.set([0,0,8,0],base+404);
    rom[base+395]=0; // Immediate PCM release.
    const pcmFirst=mixedSplit[1]==='pcm';
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,59,127,0x88,0xcf,60,127,
      0x88,0xce,pcmFirst?59:60,0x88,0xce,pcmFirst?60:59,0xb0,0xb1],base+64);
  }
  if (fixedLoop) rom.set([0x83,0xce,60,0xb0,0xb1],base+73);
  if (fixedHit) {
    rom.set([0xc1,12,0x82,0xc0,127,0x82,0xc0,0,0xb0,0xb1],base+73);
  }
  if (rangeTest) {
    // After two updates change only BENDR while BEND stays latched.
    rom.set([0xc1,2,0xc0,mode==='range-wide' ? 65 : mode==='range-up' ? 96 : 32,0x82,0xc1,12,
      0x82,0xc1,0,0x82,0xc1,1,0x82,0xc1,mode==='range-wide' ? 127 : 24,0x82,0xc1,2,0xb0,0xb1],base+73);
  } else if (bend) {
    // BENDR 2, then BEND +32, -17, +63, -64 and centre on a held C4.
    rom.set([0xc1,2,0x82,0xc0,96,0x82,0xc0,47,0x82,0xc0,127,0x82,0xc0,0,0x82,0xc0,64,0xb0,0xb1],base+73);
  }
  if (live) {
    // One tied note. Edit volume in attack, then pan at sustain. Mute and
    // restore with two controls in the same tick while the sample keeps looping.
    rom.set([0x82,0xbe,75, 0x86,0xbf,0, 0x81,0xbf,127,
             0x82,0xbe,0, 0x82,0xbe,98,0xbf,46, 0xb0,0xb1],base+73);
  }
  if (envelope) {
    rom.set(envelopeBytes(mode),base+40);
    const wait = envelopeWaits.get(mode);
    if (mode.endsWith('-natural')) rom.set([255,128,0,128],base+40);
    if (tail) rom.set([0x82,0xcf,60,127,mode.endsWith('-natural') ? 0xaf : 0x86,0xce,60,0xb0,0xb1],base+70);
    else if (wait !== null) rom.set([0x80+wait,0xce,60,0xb0,0xb1],base+73);
  }
  const impulse = denseEcho || echo || mode === 'impulse' || mode === 'reverb';
  rom[base+99]=impulse || oneShot || fixedHit ? 0 : 0x40;
  put(100,mode === 'half' ? rawRate/2 : rawRate);
  put(104,shortLoop ? loopWave.length-Number(shortLoop[1]) : pitched || fixedLoop ? loopStart : 0);

  const data = tremolo ? loopWave.map(()=>127) : fixedHit ? Array.from({length:2048},(_,i)=>wave[i%256])
    : denseEcho ? Array.from({length:2304}, (_,i) => wave[i % 256])
    : mode === 'oneshot-long' ? Array.from({length:250}, (_,i) => loopWave[i % loopWave.length])
    : pitched || fixedLoop ? loopWave : impulse ? wave.map((_,i) => i === (echo?.offset ?? 0) ? (echo?.amplitude ?? 127) : 0)
    : pair || gain || envelope || mode === 'attack' ? wave.map(() => 127)
    : mode === 'half' ? wave.map((_,i) => i%2 ? 80 : -80) : wave;
  put(108,data.length);
  rom.set(data,base+112);
  if (pitched || fixedLoop) rom[base+112+data.length] = tremolo ? 127 : 99; // Distinguish physical lookahead from wrapping.
  if (splitKey) {
    rom.copyWithin(base+544,base+96,base+112+loopWave.length+1);
    for (let i=0;i<=loopWave.length;i++) rom[base+560+i]=-rom[base+112+i];
  }
  if (square?.[10]) {
    const key=Number(square[1]);
    const events=[0xbd,0,0xbe,127,0xbf,64,0xc1,12,0xcf,key,127];
    // Bend down, repeat the same command, centre, then retrigger the key.
    if (square[10]==='lfo') events.push(0x84,0xc2,17,0xc4,32);
    else events.push(0x84,0xc0,32);
    events.push(0x84,0xc0,32,0x84,0xc0,64,0x84,0xc4,0,
      0x84,0xcf,key,127,0x88,0xce,key,0xb0,0xb1);
    rom.set(events,base+64);
  }
  if (square?.[4]) {
    const key=Number(square[1]);
    rom.set([square[8]==='short' ? 0x88 : 0xb0,0xce,key,
      ...(square[8]==='again' ? [0x83,0xcf,key,127] : []),0xb0,0xb0,0xb1],base+73);
  }
  if (square?.[3]) {
    // A second instrument has the same oscillator and a different duty.
    rom.copyWithin(base+44,base+32,base+44);
    if (square[3]==='duet') rom[base+44]=2;
    put(48,3);
    if (square[3]==='switch') {
      rom.set([0x84,0xbd,1,0x84,0xce,60,0x82,0xcf,60,127,0xb0,0xb1],base+73);
    } else {
      rom[base]=2;
      put(12,addr(272));
      const sequence=(key,program,wait)=>[0xbd,program,0xbe,127,0xbf,64,...(wait?[0x84]:[]),
        0xcf,key,127,0x88,0xce,key,0xb0,0xb1];
      rom.set(sequence(60,0,square[3]==='second'),base+64);
      rom.set(sequence(72,1,square[3]==='first' || square[3]==='duet'),base+272);
    }
  }
  if (waveMode) {
    const duet=waveMode[1]==='duet';
    rom.set([duet?1:3,60,0,0],base+32);
    put(36,duet?2:addr(304));
    rom.set([0,0,15,0],base+40);
    rom.copyWithin(base+44,base+32,base+44);
    rom[base+44]=3;
    put(48,addr(320));
    for (let i=0;i<16;i++) {
      rom[base+304+i]=i*17;
      rom[base+320+i]=i<8 ? i*34+1 : (15-i)*34+16;
    }
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,60,127,0x84,0xbd,waveMode[1]==='repeat'?0:1,
      0x84,0xce,60,0x82,0xcf,60,127,0x88,0xce,60,0xb0,0xb1],base+64);
    if (duet) {
      rom[base]=2;
      put(12,addr(272));
      rom.set([0xbd,1,0xbe,127,0xbf,64,0x84,0xcf,48,127,0x88,0xce,48,0xb0,0xb1],base+272);
      rom.set([0x88,0xce,60,0xb0,0xb1],base+73);
    }
  }
  if (waveMode?.[7]) {
    // Controlled input in the local capture copy only. Test the lookup causally.
    const level15=second ? 0x743c2f : 0x117c57;
    if (rom[level15]!==0) throw Error('Unexpected reference Wave volume entry');
    rom[level15]=0x20;
  }
  if (waveMode?.[2]) {
    rom.set(waveMode.slice(2,6).map(Number),base+40);
    rom.set([waveMode[6]==='short'?0x88:0xb0,0xce,60,
      ...(waveMode[6]==='again'?[0x83,0xcf,60,127]:[]),0xb0,0xb0,0xb1],base+73);
  }
  if (noise) {
    const key=Number(noise[1]);
    if (key>127) throw Error('Invalid noise key');
    rom.set([4,60,0,0],base+32);
    put(36,Number(noise[2]));
    rom.set(noise[3]==='env' ? [1,2,5,3] : [0,0,15,0],base+40);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,key,127,noise[3]==='env' || noise[3]==='long'?0xb0:0x88,
      0xce,key,...(noise[3]==='again'?[0x81,0xcf,key,127,0x88,0xce,key]:[]),0xb0,0xb1],base+64);
  }
  if (psgPriority) {
    const type=Number(psgPriority[1]),earlyRelease=psgPriority[2]==='release';
    const earlyTrack=psgPriority[4]==='first'?0:1;
    rom[base]=2;
    put(12,addr(272));
    rom.set([type,60,0,0],base+32);
    put(36,type===3 ? addr(320) : type===4 ? 0 : 2);
    for (let i=0;i<16;i++) rom[base+320+i]=17*i;
    rom.set([0,0,8,3],base+40);
    for (let t=0;t<2;t++) {
      const early=t===earlyTrack,key=early || psgPriority[5]?67:72;
      const events=[0xbd,0,0xbe,127,0xbf,early?0:127,0x82];
      if (!early) events.push(0x88);
      events.push(0xcf,key,127,early && earlyRelease?0x84:early?0x8c:0x88,0xce,key,0xb0,0xb1);
      rom.set(events,base+(t?272:64));
    }
  }
  if (psgDelay || psgLfo || psgBend) {
    const [type,key,range]=psgBend ? psgBend.slice(1).map(Number) : psgDelay ? [Number(psgDelay.type),psgDelay.type==='4'?67:60,2] : [Number(psgLfo[1]),67,2];
    if (key>127 || range>127) throw Error('Invalid PSG bend stimulus');
    rom.set([type,60,0,0],base+32);
    put(36,type===3 ? addr(1920) : type===4 ? 0 : 2);
    for (let i=0;i<16;i++) rom[base+1920+i]=17*i;
    rom.set([0,0,8,0],base+40);
    const events=[0xbd,0,0xbe,127,0xbf,64,0xc1,range];
    if (psgDelay) {
      rom.set([2,0,8,2],base+40);
      events.push(0xc2,Number(psgDelay.speed),0xc3,psgDelay.pre?Number(psgDelay.delay):0,0xc4,type===4?32:8,0xcf,key,127,0x87);
      if (!psgDelay.pre) events.push(0xc3,Number(psgDelay.delay));
      if (psgDelay.gate==='overlap') events.push(0x86,0xcf,type===4?72:64,127);
      events.push(0xb0,0xb1);
    } else if (psgLfo) {
      const speed=Number(psgLfo[2]),depth=Number(psgLfo[3]);
      events.push(0xc2,speed,0xc3,0,0xc4,depth,0xcf,key,127,0x85);
      if (psgLfo[4]==='gap') events.push(0xce,key);
      events.push(0x87,0xcf,key,127,0x87,0xc0,87,0x88,0xc4,0,
        0x88,0xc4,depth,0x88,0xc2,0,0x88,0xc2,speed,0xb0,0xb1);
    } else {
      events.push(0xcf,key,127);
      for (const bend of [32,-17,...Array.from({length:128},(_,i)=>i-64),0]) events.push(0x81,0xc0,64+bend);
      // Change the range on the same note with the bend latched.
      events.push(0x81,0xc0,96,0x81,0xc1,12,0x81,0xc1,0,0x81,0xce,key,0xb1);
    }
    rom.set(events,base+64);
  }
  if (psgGain || stageGain) {
    const type=Number((psgGain ?? stageGain)[1]),panSweep=(stageGain?.[3] ?? psgGain?.[2])==='pan';
    const [constant,velocity,sustain]=psgGain ? psgGain.slice(3,6).map(Number) : [panSweep?127:64,127,stageGain[2]==='decay'?4:8];
    if (constant>127 || velocity>127 || sustain>15) throw Error('Invalid PSG gain stimulus');
    rom.set([type,60,0,0],base+32);
    put(36,type===3 ? addr(1920) : type===4 ? 0 : 2);
    for (let i=0;i<16;i++) rom[base+1920+i]=17*i;
    rom.set([stageGain?.[2]==='attack'?3:0,stageGain?.[2]==='decay'?3:0,sustain,stageGain?4:0],base+40);
    const events=[0xbd,0,0xbe,panSweep?constant:127,0xbf,panSweep?64:constant,0xcf,67,velocity];
    if (stageGain) {
      if (stageGain[2]==='release') events.push(0x82,0xce,67);
      events.push(stageGain[2]==='release'?0x83:0x85,panSweep?0xbf:0xbe,panSweep?0:32,
        0x86,panSweep?0xbf:0xbe,panSweep?127:80);
    } else for (let value=0;value<128;value++) {
      events.push(0x82,panSweep?0xbf:0xbe,value);
      if (psgGain[6]) events.push(0xcf,67,velocity);
    }
    rom.set([...events,stageGain?0xb0:0x82,0xce,67,0xb0,0xb1],base+64);
  }
  if (regions) {
    // Private child table at 384: lower PCM, Wave, upper PCM. Move the key map
    // beyond the third descriptor; keep both signed PCM loops from the split probe.
    rom.copyWithin(base+408,base+396,base+408);
    rom[base+395]=rom[base+419]=0;
    rom.set([3,60,0,0],base+396);
    put(400,addr(576));
    rom.set([0,0,8,0],base+404);
    for (let i=0;i<16;i++) rom[base+576+i]=17*i;
    put(40,addr(640));
    for (let key=0;key<128;key++) rom[base+640+key]=key<60 ? 0 : key<72 ? 1 : 2;
    const order={'low-first':[59,60,72],'wave-first':[60,72,59],'high-first':[72,59,60],
      'low-reverse':[59,72,60],'wave-reverse':[60,59,72],'high-reverse':[72,60,59]}[regions[1]];
    const notes=order ? [59,60,72] : [Number(regions[1])];
    const track=[0xbd,0,0xbe,127,0xbf,64];
    const slide=/^bend-(\d+)-(up|down|center)$/.exec(regions[1]);
    if (regions[1].startsWith('reattack-')) {
      const gap=Number(regions[1].slice('reattack-'.length));
      rom.set([2,0,8,2],base+404);
      track.push(0xcf,59,127,0x84,0xcf,60,127,0x90,0xce,60,
        0x80+gap,0xcf,64,127,0x8c,0xce,64,0x94,0xce,59);
    } else if (regions[1].startsWith('overlap-')) {
      const olderFirst=regions[1]==='overlap-older-off';
      track.push(0xcf,59,127,0x84,0xcf,60,127,0x84,0xcf,64,127,
        0x84,0xce,olderFirst?60:64,0x84,0xce,olderFirst?64:60,0x84,0xce,59);
    } else if (slide) {
      const key=Number(slide[1]),bend={up:96,down:32,center:64}[slide[2]];
      track.push(0xc1,2,0xcf,key,127,0x88,0xc0,bend,0x88,0xc0,64,0x88,0xce,key);
    } else if (regions[1]==='pcm-tail') {
      rom[base+395]=128;
      track.push(0xcf,59,127,0xcf,60,127,0x88,0xce,59,0x90,0xce,60);
    } else if (regions[1]==='boundary-run') {
      for (const key of [59,60,71,72]) track.push(0xcf,key,127,0x88,0xce,key);
    } else {
      for (const key of notes) track.push(0xcf,key,127);
      for (const key of order ?? notes) track.push(0x88,0xce,key);
    }
    put(8,addr(592));
    rom.set([...track,0xb0,0xb1],base+592);
  }
  if (mixedSplit) for (let i=0;i<16;i++) rom[base+544+i]=17*i;
  if (programSwitch) {
    // Two fixed-rate loops with opposite signs reveal which descriptor each note retained.
    rom.copyWithin(base+44,base+32,base+44);
    put(48,addr(384));
    rom.copyWithin(base+384,base+96,base+112);
    rom.fill(64,base+112,base+368);
    rom.fill(-96,base+400,base+656);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,60,127,0x84,0xbd,1,0x84,
      0xcf,64,127,0x84,0xce,60,0x84,0xce,64,0xb0,0xb1],base+64);
  }
  if (mixedTracks) {
    rom.fill(64,base+112,base+368);
    // Two tracks, three instruments. Delay releasing the old square until noise is active.
    rom[base]=2;
    put(8,addr(432)); put(12,addr(480));
    rom.set([2,60,0,0,2,0,0,0,0,0,15,0,4,60,0,0,1,0,0,0,0,0,15,0],base+44);
    rom.set([0xbd,0,0xbe,127,0xbf,64,0xcf,48,127,0x90,0xce,48,0xb0,0xb1],base+432);
    rom.set([0xbd,1,0xbe,127,0xbf,64,0xcf,60,127,0x84,0xbd,2,0x84,
      0xcf,67,127,0x84,0xce,60,0x84,0xce,67,0xb0,0xb1],base+480);
  }
  if (mixedWave) {
    rom.set([1,60,0,0x4b,2,0,0,0,0,0,15,0],base+44);
    for (const [offset,ram] of [[56,544],[68,560]]) {
      rom.set([3,60,0,0],base+offset);
      put(offset+4,addr(ram));
      rom.set([0,0,8,0],base+offset+8);
      for (let i=0;i<16;i++) rom[base+ram+i]=ram===544?i*17:255-i*17;
    }
    rom.set([0xbd,1,0xbe,127,0xbf,64,0xcf,60,127,0x84,0xbd,2,0x84,
      0xcf,67,127,0x84,0xce,60,0x84,0xce,67,0x82,0xcf,67,127,0x82,
      0xbd,3,0x82,0xce,67,0x82,0xcf,67,127,0x84,0xce,67,0xb0,0xb1],base+480);
  }
  if (balance) {
    const chip=Number(balance[1]);
    rom[base]=2;
    put(12,addr(384));
    rom.set([chip,60,0,0],base+44);
    put(48,chip===3 ? addr(416) : chip===4 ? 0 : 2);
    rom.set([0,0,8,0],base+52);
    for (let i=0;i<16;i++) rom[base+416+i]=17*i;
    for (const [program,offset] of [64,384].entries()) {
      rom.set([0xbd,program,0xbe,Number(balance[2]),0xbf,program?127:0,0xcf,67,127,0xb0,0xb1],base+offset);
    }
  }
  return rom;
}

// Start two original music players through the rip's song-start entry point.
function twoPlayers(source,mode) {
  const match=/^players-(bg-first|fx-first)-(pcm-shot-(?:fixed|pitched)-(?:447|448|449)-(?:48|60|72)|keys-(?:pitched|fixed|bend|fixedbend|lfo0|lfo4|lfo8|fixedlfo4|fixedplain|lfolive|gain|fixedgain|gainfx)-(?:48|60|61|64|67|72)|groups-(?:mixed|conflict)-[1-4]-(?:2|8|12)|pcm-(?:groups-)?(?:spare|full|release)-(?:1|8|12)|psg-[1-4]-(?:bg|fx)-(?:hold|release)-(?:2|8|12)(?:-same)?|1|8|12|spare|release-(?:5|11|12|13)|pair-[01]-[01]|trio-[0-5]-[01](?:-(?:low-first|low-second|equal))?)$/.exec(mode);
  if (!match) throw Error('Unknown two-player stimulus');
  const base=source.length, rom=new Uint8Array(base+(match[2].startsWith('pcm-shot-') ? 800 : 384));
  rom.set(source);
  const view=new DataView(rom.buffer);
  const word=(offset,value)=>view.setUint32(offset,value,true);
  const address=offset=>0x08000000+base+offset;
  const pair=match[2].startsWith('pair-') ? match[2].split('-').slice(1).map(Number) : null;
  const trio=match[2].startsWith('trio-');
  const comparePriority=trio && match[2].split('-').length>3;
  const release=match[2].startsWith('release-');
  const first=Number(match[1]==='fx-first');
  word(0x4ffac,0x94f400);
  for (let i=0;i<2;i++) {
    const off=i*16;
    word(0x118ae4+i*8,address(off));
    word(0x118ae8+i*8,first^i);
    rom.set([1,0,comparePriority ? (i ? 8 : 0) : i && !pair && !trio ? (release || match[2]==='spare' ? 1 : Number(match[2])) : 8,128],base+off);
    word(base+off+4,address(32));word(base+off+8,address(i ? 160 : 96));
  }
  rom.set([8,60,0,0],base+32);word(base+36,address(64));
  rom.set([255,255,255,128],base+40);rom[base+67]=64;
  word(base+68,13379*1024);word(base+76,4);rom.fill(127,base+80,base+85);
  const controls=[0xbd,0,0xbe,127,0xbf,64];
  rom.set([...controls,0xcf,48,32,0x81,0xcf,49,48,0x81,0xcf,50,64,0x81,...(match[2]==='spare' ? [] : [0xcf,51,80]),...(release ? [0x81,0xce,49] : []),0xb0,0xb1],base+96);
  rom.set([...controls,release ? 0x80+Number(match[2].slice(8)) : 0x85,0xcf,72,127,0xb0,0xb1],base+160);
  if (match[2].startsWith('keys-')) {
    const [,mode,keyText]=match[2].split('-');
    const key=Number(keyText);
    word(base+20,address(44));
    rom.copyWithin(base+44,base+32,base+44);
    word(base+48,address(208));
    rom.copyWithin(base+208,base+64,base+85);
    rom.set([-96,64,-32,16,-96],base+224);
    const fixed=mode.startsWith('fixed');
    rom[base+32]=fixed?8:0;
    word(base+72,2); word(base+76,7);
    rom.set([-110,77,53,-91,118,7,-73,99],base+80);
    rom[base+18]=8;
    rom.set([...controls,0xcf,key,127,0x90,0xce,key,0xb0,0xb1],base+96);
    if (mode.includes('lfo') || mode==='fixedplain') {
      const delay=parseInt(mode.at(-1),10)||0, speed=delay===8?17:8, depth=delay===8?32:8;
      const vibrato=mode==='fixedplain' ? [] : [0xc2,speed,0xc3,delay,0xc4,depth];
      const firstWait=mode==='lfolive' ? [0x82,0xc2,0,0x83,0xc2,speed,0x83] : [0x88];
      const secondWait=mode==='lfolive' ? [0x81,0xc4,0,0x82,0xc4,depth,0x81] : [0x84];
      rom.set([...controls,...vibrato,0xc1,2,0xcf,key,127,...firstWait,0xcf,64,127,
        0x82,0xc0,47,...secondWait,0xce,64,0x82,0xce,key,0xb0,0xb1],base+96);
    }
    if (mode.endsWith('bend')) {
      // Held note: bend up, change only range, bend down, range zero, then centre.
      rom.set([...controls,0xc1,2,0xcf,key,127,0x82,0xc0,96,0x82,0xc1,12,
        0x82,0xc0,47,0x82,0xc1,0,0x82,0xc1,2,0x82,0xc0,64,
        0x84,0xce,key,0xb0,0xb1],base+96);
    }
    rom.set([...controls,0x84,0xcf,key,127,0x84,0xce,key,0xb0,0xb1],base+160);
    if (mode.includes('gain')) {
      const vol=value=>mode==='gainfx'?0:value;
      rom.set([0xbd,0,0xbe,vol(97),0xbf,13,0xcf,key,33,0x82,0xcf,64,110,
        0x82,0xbf,127,0x82,0xbe,0,0x82,0xbe,vol(97),0xbf,0,0x82,0xce,64,
        0x81,0xbe,vol(41),0xbf,91,0x85,0xce,key,0x81,0xbe,vol(119),0xbf,17,0xb0,0xb1],base+96);
      rom.set([0xbd,0,0xbe,90,0xbf,25,0x84,0xcf,key,74,0x84,0xce,key,0xb0,0xb1],base+160);
    }
  }
  if (match[2].startsWith('pcm-shot-')) {
    const [, , kind, size, note]=match[2].split('-');
    const length=Number(size),key=Number(note);
    word(base+20,address(44));
    rom.copyWithin(base+44,base+32,base+44);
    rom[base+44]=kind==='fixed' ? 8 : 0;
    word(base+48,address(320));
    word(base+324,13379*1024);
    word(base+332,length);
    for (let i=0;i<=length;i++) rom[base+336+i]=(37*i+19)&255;
    rom[base+18]=8;
    rom.set([...controls,0xcf,60,127,0xb0,0xb1],base+96);
    rom.set([...controls,0x81,0xcf,key,127,0x81,0xcf,key,127,0x81,0xcf,key,127,
      0x81,0xcf,key,127,0xb0,0xb1],base+160);
  } else if (match[2].startsWith('pcm-')) {
    const parts=match[2].split('-');
    const groups=parts[1]==='groups';
    const [pool,priority]=parts.slice(-2);
    rom[base+18]=Number(priority);
    // Distinguish the effect from the bass even when both players use the same key.
    rom.copyWithin(base+44,base+32,base+44);
    word(base+48,address(208));
    rom.copyWithin(base+208,base+64,base+85);
    rom.fill(-96,base+224,base+229);
    const chord=pool==='spare'?[48,49,50]:[48,49,50,51];
    const key=pool==='release'?49:chord.at(-1);
    const seq=[...controls];
    for (const note of chord) {
      if (note!==48) seq.push(0x81);
      seq.push(0xcf,note,127);
    }
    if (pool==='release') seq.push(0x81,0xce,key,0x84);
    else seq.push(0x80+8-(chord.length-1));
    if (groups) {
      word(base+20,address(44)); // Effect song header: its first program is the second descriptor.
      rom[base+55]=64; // Faster release distinguishes the envelopes too.
    }
    seq.push(0xce,key);
    if (groups) seq.push(0x8d,0xcf,55,127); // BGM reuses its own program after the effect ends.
    rom.set([...seq,0xb0,0xb1],base+96);
    rom.set([0xbd,groups?0:1,...controls.slice(2),0x85,0xcf,key,127,0x87,0xce,key,0xb0,0xb1],base+160);
  }
  if (pair) {
    // The two candidates belong to different players. Independently reverse the
    // onset order and key-off order, keeping both priorities fixed at eight.
    const [firstOn,firstOff]=pair;
    for (let i=0;i<2;i++) {
      const onset=Number(i!==firstOn), held=2+i, off=i===firstOff ? 4 : 6;
      const seq=[...controls];
      if(onset) seq.push(0x81);
      seq.push(0xcf,48+i,40+16*i,0x80+held-onset,0xcf,50+i,80+16*i,0x80+off-held,0xce,48+i);
      if(i===1) seq.push(0x80+8-off,0xcf,72,127);
      rom.set([...seq,0xb0,0xb1],base+(i ? 160 : 96));
    }
  }
  if(trio) {
    const [rotation,reverse]=match[2].slice(5).split('-').map(Number);
    // Player 0 has space for multiple tracks in this reference image.
    if(first!==0) throw Error('Expected the two-track BGM on player 0');
    rom[base]=2; word(base+12,address(208));
    for(let track=0;track<3;track++) {
      const on=((rotation<3 ? track : 2-track)+rotation)%3, off=4+(reverse ? 2-track : track);
      const seq=[...controls];
      if(on) seq.push(0x80+on);
      if(comparePriority) seq.push(0x81);
      seq.push(0xcf,48+track,48+16*track);
      if(track===(comparePriority ? 2 : 0)) seq.push(0x80+3-on,0xcf,51,96,0x80+off-3);
      else seq.push(0x80+off-on);
      seq.push(0xce,48+track);
      if(track===2) seq.push(0x80+8-off,0xcf,72,127,0x81,0xcf,73,110);
      rom.set([...seq,0xb0,0xb1],base+[96,208,160][track]);
    }
  }
  if (match[2].startsWith('groups-')) {
    const [,kind,chip,priority]=match[2].split('-');
    const type=Number(chip);
    word(base+20,address(44));
    for (const song of [0,1]) {
      const patch=32+12*song;
      if (song || kind==='conflict') {
        rom.set([type,60,0,0],base+patch);
        const shape=type===3 ? address(320+16*song) : type===4 ? song : 2-song;
        word(base+patch+4,shape);
        rom.set([0,0,8,1],base+patch+8);
        for (let i=0;i<16;i++) rom[base+320+16*song+i]=song?255-17*i:17*i;
      }
      rom[base+16*song+2]=song?Number(priority):8;
      const seq=[...controls];
      if (song) seq.push(0x88);
      seq.push(0xcf,67,127);
      if (song) seq.push(0x84,0xce,67);
      else if (kind==='mixed') seq.push(0x90,0x84,0xce,67);
      else seq.push(0x8a,0xce,67);
      rom.set([...seq,0xb0,0xb1],base+(song?160:96));
    }
  }
  if (match[2].startsWith('psg-')) {
    const [,chip,earlyRole,gate,priority]=match[2].split('-');
    const type=Number(chip);
    rom.set([type,60,0,0],base+32);
    word(base+36,type===3 ? address(320) : type===4 ? 0 : 2);
    rom.set([0,0,8,1],base+40);
    for (let i=0;i<16;i++) rom[base+320+i]=17*i;
    for (const [song,role] of ['bg','fx'].entries()) {
      const same=match[2].endsWith('-same');
      const early=role===earlyRole,key=same?67:song?72:67;
      rom[base+16*song+2]=early?8:Number(priority);
      const seq=[0xbd,0,0xbe,127,0xbf,song?127:0];
      if (!early) seq.push(0x88);
      seq.push(0xcf,key,127);
      const off=early ? (gate==='release'?4:same?10:24) : 12;
      seq.push(0x80+off-(early?0:8),0xce,key);
      if (role==='bg') {
        // Reach update 32 using waits of at most 16 ticks.
        const wait=32-off;
        if (wait>16) seq.push(0x90);
        seq.push(0x80+(wait>16?wait-16:wait),0xcf,75,127,0x84,0xce,75);
      }
      rom.set([...seq,0xb0,0xb1],base+(song?160:96));
    }
  }
  const entry=0x60eb4+0xd8;
  const songStart=view.getUint32(entry,true);
  if (songStart!==0x0804ffc9) throw Error('Unexpected reference entry');
  word(entry,address(256));
  // Own ARM shim: preserve caller, call songStart(0), songStart(1), return.
  [0xe92d4010,0xe59f4018,0xe3a00000,0xe1a0e00f,0xe12fff14,0xe3a00001,
    0xe1a0e00f,0xe12fff14,0xe8bd8010,songStart].forEach((v,i)=>word(base+256+i*4,v));
  return rom;
}

function setTestFrameLength(view,length) {
  // The rip retains only its active rate table entry. Change the private stimulus copy.
  if (view.getUint16(0x117b5e,true)!==224) throw Error('Unexpected frame length');
  view.setUint16(0x117b5e,length,true);
}
