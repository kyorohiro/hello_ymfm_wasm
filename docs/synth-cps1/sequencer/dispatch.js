// SPDX-License-Identifier: BSD-3-Clause
import {auditionPatch, driverPatch425, silenceFmChannel} from './fm-audition.js';
import {okiStartBytes,okiStopByte,effectRetryClocks} from './oki-audition.js';

export const duetTable = Uint8Array.of(0x80,1,0,0, 0x80,11,0,0);

export function eventsForTick(frame) {
  const releases = frame.gateReleases.map(({slot,notePc,noteTick,write,tick,timeMs}) => ({
    slot, tick, timeMs, pc:notePc, mnemonic:'Gate end', operands:['(note at tick '+noteTick+')'], fmPreview:{writes:[write]}
  }));
  if (frame.executionOrder) {
    const rank = event => frame.executionOrder.indexOf(event.slot);
    return [...releases,...(frame.updates ?? []),...frame.instructions].sort((a,b)=>
      (a.tick ?? frame.tick)-(b.tick ?? frame.tick) ||
      (a.timeMs ?? frame.timeMs)-(b.timeMs ?? frame.timeMs) || rank(a)-rank(b));
  }
  const timed = frame.updates ? [...releases,...frame.updates].sort((a,b)=>a.tick-b.tick || (a.timeMs ?? 0)-(b.timeMs ?? 0)) : releases;
  return [...timed, ...frame.instructions];
}

// Both editors audition only initialized FM slots and populated OKI phrases.
export function dispatch(item, audible, version, phrases, voice, attenuation, slots) {
  const {slot, mnemonic, bytes} = item;
  const writes = [], commands = [];
  if (item.okiPreview?.blocked) return {writes,commands,blocked:true};
  let patch;
  if (slot.startsWith('FM') && mnemonic === 'INSTR') {
    const channel = Number(slot.slice(2)) - 1;
    patch = version === '4.25' || item.fmPatch !== undefined ? item.fmPatch?.writes : auditionPatch(channel, bytes[1]);
    if (patch) {
      audible.add(slot);
      writes.push(...(item.fmPatch && ['3.50','4.25'].includes(version) ? driverPatch425(channel,item.fmPatch) : patch));
    } else if (audible.delete(slot)) writes.push({register:8,value:channel});
  } else if (version==='2.00' && mnemonic==='END' && slot.startsWith('FM') && audible.delete(slot)) {
    writes.push(...silenceFmChannel(Number(slot.slice(2))-1));
  } else if (item.fmPreview?.writes && (audible.has(slot) || (version === '2.00' && ['VOL','PAN'].includes(mnemonic)))) {
    writes.push(...item.fmPreview.writes);
  } else if (item.okiPreview?.phrase != null && phrases.includes(item.okiPreview.phrase)) {
    if (item.okiStop) commands.push(okiStopByte(Number(slot.slice(3))));
    else if (item.okiStart) commands.push(item.okiPreview.selectByte,item.okiTrigger);
    else if (slots) {
      const target = Number(slot.slice(3));
      if (item.okiAttenuation === null) return {writes,commands,volumeSkipped:true};
      commands.push(...slots.music(target,item.okiPreview.phrase,item.okiAttenuation ?? 0));
      if (!commands.length) return {writes,commands,blocked:true};
    } else commands.push(...okiStartBytes(item.okiPreview.phrase,voice,attenuation));
  }
  return {patch,writes,commands};
}

// SF2CE effect records send two pairs, optionally preceded by Stop.
export function effectRetries(groups,score) {
  if (score?.version==='3.50') return [];
  let offset=0;
  const retries=[];
  for (const {commands,voice,activeTracks} of groups) {
    offset+=commands.length;
    if (commands.length===4 || commands.length===5) retries.push({offset:offset-2,clocks:effectRetryClocks(activeTracks ?? score?.effectTrackCount(voice))});
  }
  return retries;
}

// Measured paths without timer service. Unclassified FM paths retain
// the short baseline rather than extrapolating a cost per register.
function fmWorkClocks(registers,ch,gates,tick,loopReturn=false) {
  const gate=gates?.get(ch);
  // Between attacks the driver still visits a waiting FM slot. The
  // last release clears its gate, taking two extra Z80 clocks.
  if (gate && tick<gate.end) {
    if (!registers.length) return 376;
    if (registers.length===1 && registers[0]===8) return tick>gate.release ? 563 : 561;
  }
  const note=[96+ch,104+ch,112+ch,120+ch,40+ch,48+ch,8];
  const keyOff=registers.length===8 && registers[0]===8;
  const offset=keyOff ? 1 : 0;
  if(registers.length===7+offset && note.every((r,i)=>registers[i+offset]===r))
    return (keyOff ? 7447 : 7201)+(gate?.extra ?? 0)-(loopReturn ? 13 : 0);
  return 0;
}

// Measured SF2CE $D047 update intervals, excluding timer service.
// See VERIFICATION.md "SF2CE polling between attacks". The idle loop
// advances in whole 42-clock passes, retaining the remainder across notes.
const timerWork=14336-570;
function poll425(work) {
  return work+42*Math.max(0,Math.ceil((745-work)/42));
}

// Count driver updates from the last TEMPO reset. Rounding a single
// note length independently discards fractional ticks at e.g. TEMPO 224.
function update425(tick,tempo) {
  return Math.ceil(tick*256/tempo);
}

// Relative to GATE 192, the measured multiply path
// costs six clocks per additional set bit, even for equal gate lengths.
function gate425(factor,duration,previous,afterZeroWait) {
  let bits=0;
  for(let v=factor;v;v>>>=1)bits+=v&1;
  // The preceding note determines whether a final Key Off shares this
  // attack. The current factor affects the multiply and the next release.
  const keyOff=previous?.lastAtAttack ?? false;
  const ticks=(duration*factor)>>8;
  return {ticks,keyOff,lastAtAttack:ticks===duration-1,
    // After a zero wait the driver takes the zero-mask path instead
    // of a normal first attack or the 59-clock repeated attack.
    extra:6*(bits-2)+(afterZeroWait?-223:previous && !previous.restUntil && !keyOff?59:0)};
}

function regular425(rows,fmCount,tempo) {
  const gates=new Map();
  const tracks=new Set(rows.map(row=>row.slot));
  const okiCount=tracks.size-fmCount;
  if(!tracks.has('OKI1') || okiCount<3 || okiCount>4)return null;
  for(const slot of tracks) {
    const setup=rows.filter(r=>r.slot===slot);
    const opcodes=slot.startsWith('FM')?'TEMPO INSTR OCTAVE GATE REST':'TEMPO INSTR REST';
    if(setup.map(r=>r.mnemonic).join(' ')!==opcodes || setup.at(-1).bytes[0]!==32)return null;
  }
  const f=8-fmCount, o=4-okiCount;
  const origin=13519-114*(f+o);
  const load=104002-8915*f-2238*o;
  const wait=28362-431*f-296*o;
  const lead=update425(3,tempo);
  const phase=poll425(origin+load+(lead-1)*wait-(4*lead-1)*timerWork);
  return {tracks,gates,f,o,tempo,next:3,phase,resetTick:0};
}

// Use the resolved wait, since identical selectors can use different tables.
function prepareAttack425(state,rows) {
  let wait;
  const pending=new Set(state.tracks);
  for(const row of rows) {
    if(!pending.has(row.slot))return false;
    if(row.mnemonic==='TEMPO') {
      const tempo=row.bytes[1]*256+row.bytes[2];
      if(tempo<96 || tempo>256)return false;
      state.tempo=tempo;
      state.resetTick=state.next;
    } else if(row.mnemonic==='NEXT_TABLE' || row.mnemonic==='TOGGLE_TABLE' ||
              (row.mnemonic==='GATE' && row.slot.startsWith('FM'))) {
      // NOTE already carries the resolved table and gate.
      continue;
    } else if(row.mnemonic==='NOTE') {
      wait ??= row.durationTicks;
      if(wait===undefined || row.durationTicks!==wait)return false;
      if(row.slot.startsWith('FM')) {
        if(!row.fmGate || (!row.fmGate.enabled && wait!==0))return false;
        const ch=Number(row.slot.slice(2))-1;
        const {factor,duration}=row.fmGate;
        state.duration=duration;
        const gate=gate425(factor,duration,state.gates.get(ch),row.afterZeroWait);
        state.gates.set(ch,gate);
      }
      pending.delete(row.slot);
    } else return false;
  }
  return !pending.size;
}

function advance425(state,stops,controlWork,continuesTick) {
  const {f,o}=state;
  const tick=state.next-state.resetTick;
  const start=state.resumeUpdate ?? update425(tick,state.tempo);
  const end=state.duration ? update425(tick+state.duration,state.tempo) : start+1;
  state.resumeUpdate=state.duration ? undefined : end;
  const idle=28834-490*f-296*o;
  let work=87154-7315*f-1226*o+44*stops+controlWork+(end-start-1)*idle;
  for(const gate of state.gates.values()) {
    work+=gate.extra;
    if(gate.keyOff)work+=246;
    if(!state.duration)continue;
    // The final Key Off costs two more clocks. For a gate ending one tick before retrigger
    // it falls on the next attack, already counted in that attack.
    const off=Math.max(start+1,update425(tick+gate.ticks,state.tempo));
    const last=update425(tick+gate.ticks+1,state.tempo);
    work+=(Math.min(last+1,end)-off)*185;
    if(last<end)work+=2;
  }
  state.phase=poll425(state.phase+work-4*(end-start)*timerWork);
  state.next+=state.duration || (continuesTick?0:1);
}

function regularPhase425(state,stop) {
  // $D047 to V1 select is 1557 clocks. Align the unrounded origin
  // with the elapsed helper's timer threshold (13936 vs fitted 13932).
  const alignment=13936-13932;
  return (state.phase+1557+alignment-(stop?116:0))%timerWork;
}

// Regular attacks use the tempo accumulator. The startup-only fallback requires TEMPO 256.
// Keep the normal phase outside the dense initial FM setup path.
function startup425(rows) {
  const fm=new Set(), rests=new Set(), gates=new Set(), octaves=new Set();
  let setup=0,tempo;
  for(const {slot,mnemonic,bytes} of rows) {
    if(mnemonic==='TEMPO') {
      const value=bytes[1]*256+bytes[2];
      if(value<96 || value>256 || (tempo!==undefined && tempo!==value))return null;
      tempo=value;
    }
    if(slot.startsWith('FM')) {
      if(mnemonic==='INSTR')fm.add(slot);
      if(mnemonic==='GATE')gates.add(slot);
      if(mnemonic==='OCTAVE' && bytes[1]===3)octaves.add(slot);
      if(mnemonic==='REST' && bytes[0]===32)rests.add(slot);
    } else {
      setup+=({REST:1312,INSTR:727,TEMPO:907,TOGGLE_TIE:437})[mnemonic] ?? 0;
    }
  }
  if(fm.size<6 || tempo===undefined ||
      [...fm].some(slot=>!rests.has(slot) || !gates.has(slot) || !octaves.has(slot)))return null;
  // Six loaded FM channels and four initialized OKI tracks give 4592.
  const regular=regular425(rows,fm.size,tempo);
  const fallback=tempo===256 && rows.every(r=>r.mnemonic!=='GATE' || r.bytes[1]===192);
  if(!fallback && !regular)return null;
  return {fm,regular,fallback,phase:4592+(fm.size-6)*9893+setup-4*2946};
}

function entryPhase425(frame,slots,target,stop) {
  const startup=slots.startup;
  if(startup?.regular && target===1)return regularPhase425(startup.regular,stop);
  if(!startup?.fallback || target>2 || (frame.tick!==3 && frame.tick!==6))return;
  const {fm,phase}=startup;
  // Two FM tracks are visited before V2. The second attack includes Key Off.
  let clocks=Math.max(2320,phase)-(stop?116:0);
  if(target===2) {
    clocks+=1333;
    for(const slot of ['FM1','FM2'])if(fm.has(slot))clocks+=frame.tick===3?320:566;
  }
  return clocks%timerWork;
}

// The worklet consumes relative clock delays at command byte offsets.
export function appendOkiBatch(commands,delays,group) {
  const offset=commands.length;
  if(group.delayClocks) delays.push({offset,clocks:group.delayClocks});
  if(group.restartClocks) delays.push({offset:offset+1,clocks:group.restartClocks});
  // Store the batch origin once, including when a Stop precedes the pair.
  if(group.phase!==undefined && delays.length)delays[0].phase=group.phase;
  commands.push(...group.commands);
}

// Music work relative to an absent track on an SF2CE loop scan.
// REST and a tied continuation still consume time without a chip write.
function loopOkiClocks(item,result) {
  if(item.mnemonic==='REST')return 588;
  if(item.mnemonic!=='NOTE')return null;
  if(item.okiPreview?.tied)return 668;
  if(result.blocked)return 732;
  if(result.volumeSkipped)return 808;
  if(result.commands.length===3)return 1156; // Stop before start
  if(result.commands.length===2)return 1112;
  return null;
}

// SF2CE polls once, then visits OKI1, FM1, retry 1, FM2, OKI2, ...
// Measured additional SF2CE work between writes. Repeated table
// commands each cost time, but only one lookup occurs per note.
function controlClocks425(item) {
  switch(item.mnemonic) {
    case 'TEMPO': return item.slot.startsWith('FM')?894:904;
    case 'GATE': return 625;
    case 'TOGGLE_TABLE': return 437;
    case 'NEXT_TABLE': return 415;
    case 'NOTE': return [32,0,48][item.durationTable]-(item.afterZeroWait && item.slot.startsWith('OKI')?95:0);
    default: return 0;
  }
}

// A retry is a second select/trigger pair, never another stop or score fetch.
// SF2CE startup with a sustained FM1 and resting FM pairs.
// See VERIFICATION.md, SF2CE repeated attacks with fewer FM tracks.
function pollGrid425(count,tick) {
  return tick*4*14336-27092+114*(8-count);
}
function nibble425(count,clocks) {
  const phase=[0.45936,0.7006,0.94185,0.1831,0.42435,0.6656,0.90684,0.1481][count-1];
  return Math.floor(phase+clocks*7575/3579545);
}
export function densePollTicks425(updates,count=8,second=false,stopMask=0,tied=false) {
  const grid=t=>pollGrid425(count,t);
  // Elapsed clocks from the first poll. An unmatched FM track
  // changes both the OKI trigger schedule and the idle-loop phase.
  const nibble=clocks=>nibble425(count,clocks);
  // Residual from the 42-clock idle passes, measured before any Stops.
  // Rows: FM counts 1..8, columns: 3/6/12 updates. At 3 updates
  // the last three rows are still paying off the initial load.
  const residual=[[-11,7,1],[3,12,-12],[17,17,17],[-11,22,4],
    [3,-15,-9],[6863,-10,20],[16351,-5,7],[25269,0,-6]];
  const poll=grid(updates)+(tied?5:0)+(residual[count-1][[3,6,12].indexOf(updates)] ?? 0);
  if(second){
    const starts=[1762,count===1?4583:12081,
      [7028,15096,22594,30662][Math.min(3,count-1)],
      [9473,17541,25039,33107,40605,48673][Math.min(5,count-1)]];
    if(updates===3 && count>=6)starts[1]+=570;
    if(updates===3 && count===8)starts[3]+=570;
    let extra=0;
    return starts.map((start,i)=>{
      if(stopMask & (1<<i))extra+=44;
      return nibble(grid(updates+12)+(tied?-11:0))-nibble(poll+start+extra-(tied && i?59:0));
    });
  }
  const starts=[3868,count===1?24460:32858,
    [28441,36839,45237,53065][Math.min(3,count-1)],
    [32992,40820,49218,57046,65444,73842][Math.min(5,count-1)]];
  return starts.map((start,i)=>nibble(poll)-nibble(start+(tied && i?6:0)));
}

// SF2CE alternating OKI slots. See VERIFICATION.md, tempo and FM load.
// Residues modulo the 42-clock idle loop measured at $05D9, indexed by
// tempo and number of consecutive FM tracks starting with FM1.
// [initial phase, repeating attack, first rest, continued rest, resume]
const alternatingPhases={
  64: {0:[32,16,38,38,16],1:[15,15,36,0,21],2:[40,14,34,4,26],8:[10,38,22,28,2]},
  96: {0:[24,8,30,30,8],1:[29,29,26,32,35],2:[34,8,22,34,20],8:[10,38,40,4,2]},
  128:{0:[20,4,26,26,4],1:[11,11,0,6,17],2:[2,18,16,28,30],8:[20,6,28,34,12]}
};

// Two FM attacks at TEMPO 96. Gate changes both the idle-loop
// residue and the work done before the second OKI trigger.
const pairPhases425={
  '64,64':[18,38,26,34,4], '128,128':[10,30,26,34,38],
  '255,255':[22,38,22,34,8], '64,128':[35,13,26,34,21],
  '128,192':[22,19,3,34,8], '192,128':[22,19,3,34,8]
};

function alternatingFm425(instruments,tempo){
  const channels=instruments.filter(r=>r.mnemonic==='INSTR').map(r=>r.slot);
  const fm=channels.length;
  const gates=channels.map(slot=>instruments.find(r=>r.slot===slot && r.mnemonic==='GATE')?.bytes[1]);
  const standard=channels.every((slot,i)=>slot==='FM'+(i+1) && gates[i]===192);
  let profile=alternatingPhases[tempo]?.[fm];
  if(!profile || new Set(channels).size!==fm)return null;
  if(!standard){
    if(tempo!==96 || fm>2)return null;
    if(gates.some(g=>g!==192)){
      if(!['FM1,FM2','FM1,FM8'].includes(channels.join()))return null;
      profile=pairPhases425[gates.join()];
      if(!profile)return null;
    }
  }
  // Only FM1 and FM2 precede OKI2. With both, one timer service intervenes.
  const costs={64:7254,128:7254,192:7447,255:7483};
  const before=channels.filter(slot=>slot==='FM1' || slot==='FM2');
  const lead=before.reduce((sum,slot)=>sum+costs[gates[channels.indexOf(slot)]],before.length===2?570:0);
  return {fm,channels,gates,standard,profile,lead};
}

const pairCount=[0,1,1,2];
function independentPair425(state){
  return state.tempo===96 && state.gates.every(g=>g===192) &&
    ['FM1,FM2','FM1,FM8'].includes(state.channels.join());
}

// TEMPO 96, two GATE 192 FM tracks. One bit per track in score order.
// A rest still costs 693 clocks. The previous attack adds a Key Off
// even when the current instruction is a rest.
function independentFm425(state,mask,rest,initial){
  const previous=state.fmMask;
  const before=state.channels[1]==='FM2'?3:1;
  const attacks=pairCount[mask&before];
  const lead=693*pairCount[before]+6508*attacks+246*pairCount[previous&before]+(attacks===2?570:0);
  // Phase at the next poll, modulo the 42-clock idle loop. FM8 affects
  // this residue even though it executes after the OKI2 trigger.
  const phase=initial?26+25*pairCount[mask]:(rest?34:12)+25*pairCount[mask]-6*pairCount[previous];
  return {lead,phase:phase%42};
}

// SF2CE, TEMPO 96. Each FM track starts with its own table-0 rest.
// Only update the tracks due on this tick, retaining the other gate.
function offsetFm425(state,frame){
  let consumed=0;
  for(const [i,slot] of state.channels.entries()){
    const offset=state.offsets[i];
    if(frame.tick<state.nextFm[i])continue;
    if(frame.tick!==state.nextFm[i])return null;
    const first=frame.tick===offset;
    const track=frame.instructions.filter(r=>r.slot===slot);
    if(track.length!==(first?2:1) || (first && track[0].mnemonic!=='TOGGLE_TABLE'))return null;
    const row=track.at(-1);
    if(row.durationTicks!==3)return null;
    const attack=row.mnemonic==='NOTE';
    if(attack?row.fmGate?.factor!==192:row.mnemonic!=='REST')return null;
    const bit=1<<i,previous=Number(!!(state.fmMask&bit));
    // Measured residues modulo the 42-clock idle loop. The first
    // table switch after a four-tick rest adds 17 per track.
    const delta=offset===2?15*attack-21*previous:12*previous-18*attack+(first?17:0);
    state.phase=(state.phase+delta+42)%42;
    state.fmMask=attack?state.fmMask|bit:state.fmMask&~bit;
    state.nextFm[i]+=3;
    consumed+=track.length;
  }
  return consumed===frame.instructions.length?state:null;
}

function alternatingPoll425(frame,slots,phrases) {
  if(!frame.tickComplete || slots.mask || !slots.rom)return null;
  const update=frame.timeMs/16;
  let state=slots.alternatingPoll;
  const rows=frame.instructions;
  if(state && update<state.next && frame.tick!==0){
    if(state.offsets)return offsetFm425(state,frame);
    return rows.length?null:state;
  }
  if(!state && frame.tick!==0)return null;
  const oki=rows.filter(r=>r.slot.startsWith('OKI'));
  const tempo=oki[0]?.mnemonic==='TEMPO' && oki[0].slot==='OKI1' && oki[0].bytes[1]===0
    ? oki[0].bytes[2] : 0;
  const instruments=rows.filter(r=>r.slot.startsWith('FM'));
  const initial=frame.tick===0;
  if(initial){
    const layout=alternatingFm425(instruments,tempo);
    if(!layout || slots.busy || oki.length!==5 ||
       oki[1].mnemonic!=='INSTR' || oki[3].mnemonic!=='INSTR')return null;
    state={...layout,next:0,ends:[0,0],voice:0,fmMask:0,phase:layout.profile[0],tempo,rest:false};
    if(instruments[3]?.mnemonic==='TOGGLE_TABLE'){
      if(!independentPair425(state))return null;
      state.offsets=state.channels.map(slot=>instruments.find(r=>r.slot===slot && r.mnemonic==='REST')?.durationTicks);
      if(!state.offsets.every(n=>n===2 || n===4))return null;
      state.nextFm=state.offsets.slice();
      state.phase=(40+15*state.offsets.filter(n=>n===2).length)%42;
    }
  }
  if(update!==state.next || frame.tick>48)return null;
  const {fm}=state;
  const change=!initial && tempo!==0;
  if(change){
    if(state.offsets || state.independent || !state.standard || state.tempo!==96 || tempo!==128 || state.voice!==0 || state.rest)return null;
    state.tempo=tempo;
    state.profile=alternatingPhases[tempo][fm];
  }
  if(!initial && oki.length!==2+Number(change))return null;
  const pair=initial?[oki[2],oki[4]]:oki.slice(Number(change));
  if(!pair.every((r,i)=>r.slot==='OKI'+(i+1) && r.durationTicks===3))return null;
  const rest=pair.every(r=>r.mnemonic==='REST');
  const trackSize=state.offsets?(initial?5:0):(initial?4:1);
  if(instruments.length!==fm*trackSize || (state.offsets && state.nextFm.some(t=>t<=frame.tick)))return null;
  let mask=0;
  for(let i=0;trackSize && i<fm;i++){
    const track=instruments.filter(r=>r.slot===state.channels[i]);
    if(track.length!==trackSize)return null;
    if(initial && (!track[0]?.fmPatch || track[1]?.mnemonic!=='OCTAVE' ||
       track[2]?.mnemonic!=='GATE'))return null;
    const row=track.at(-1);
    if(state.offsets){
      if(track[3].mnemonic!=='TOGGLE_TABLE' || row.mnemonic!=='REST' || row.durationTicks!==state.offsets[i])return null;
      continue;
    }
    if(row?.durationTicks!==3)return null;
    if(row.mnemonic==='REST')continue;
    if(row.mnemonic!=='NOTE' || row.fmGate?.factor!==state.gates[i])return null;
    mask|=1<<i;
  }
  state.next+=768/state.tempo;
  const [,attack,release,waiting,resume]=state.profile;
  let lead=state.lead;
  let advance=state.rest?(rest?waiting:resume):(rest?release:attack);
  if(state.offsets){
    // Waiting FM tracks before OKI2 cost 317 clocks, plus 59 while
    // sounding or 244 when the gate expires on this update.
    lead=0;
    for(const [i,slot] of state.channels.entries()){
      if(slot==='FM8')continue;
      lead+=317;
      if(state.fmMask&(1<<i))lead+=state.offsets[i]===2?59:244;
    }
    advance=rest?34:12;
  }else if(state.independent || mask!==(rest?0:(1<<fm)-1)){
    state.independent=true;
    if(change || !independentPair425(state))return null;
    const timing=independentFm425(state,mask,rest,initial);
    lead=timing.lead;
    if(initial)state.phase=timing.phase;
    else advance=timing.phase;
  }
  if(!state.offsets)state.fmMask=mask;
  if(rest){
    if(initial || change)return null;
    state.phase=(state.phase+advance)%42;
    state.rest=true;
    return state;
  }
  const v=state.voice, note=pair[v], id=note.okiPreview?.phrase;
  if(pair[1-v].mnemonic!=='REST' || note.mnemonic!=='NOTE' || !id ||
     note.okiPreview.tied || note.okiAttenuation===null || !phrases.includes(id))return null;
  const length=slots.phraseLength(id);
  if(!length)return null;
  const nibble=clocks=>Math.floor(0.73563+(clocks+114*fm)*7575/3579545);
  const poll=update?update*4*14336-25970-114*fm+state.phase:0;
  const busy=state.ends[v]>nibble(poll);
  const bit=1<<v;
  slots.savedBusy=(slots.savedBusy&~bit)|(busy?bit:0);
  const latency=initial?3868:v===0?1762:3683+lead;
  const extra=(busy?44:0)+(change?904:0);
  state.pollClock=poll;
  state.triggerClock=poll+latency+extra;
  state.ends[v]=nibble(state.triggerClock)+2*length;
  if(!initial)state.phase=(state.phase+advance+extra)%42;
  state.rest=false;
  state.voice=1-v;
  return state;
}

function pollMask425(rows,slots,phrases,elapsed,duration) {
  let mask=0;
  for(let i=0;i<4;i++){
    const note=rows.find(item=>item.slot==='OKI'+(i+1) && item.mnemonic==='NOTE');
    const id=note?.okiPreview?.phrase;
    if(!id || note.durationTicks!==duration || note.okiAttenuation===null ||
        note.okiPreview.tied || !phrases.includes(id))return null;
    if(2*slots.phraseLength(id)>elapsed[i])mask|=1<<i;
  }
  return mask;
}

function denseStartup425(rows,slots,phrases) {
  const tied=rows.some(r=>r.slot==='FM1' && r.mnemonic==='TOGGLE_TIE');
  const count=(rows.length-13-Number(tied))/4;
  if(!slots.rom || slots.mask || slots.busy || !Number.isInteger(count) || count<1 || count>8)return null;
  const track=name=>rows.filter(item=>item.slot===name);
  const lead=track('FM1');
  const duration=track('OKI1')[2]?.durationTicks;
  if(![3,6,12,24].includes(duration))return null;
  const tempo=item=>item?.mnemonic==='TEMPO' && item.bytes[1]===1 && item.bytes[2]===0;
  const setup=(items,gate,count)=>tempo(items[0]) && items[1]?.mnemonic==='GATE' &&
    items[1].bytes[1]===gate && items[2]?.fmPatch?.writes.length===count;
  if(tied){
    if(count!==8 || duration!==6 || lead[4]?.mnemonic!=='TOGGLE_TIE' || lead[5]?.bytes[0]!==0xaa)return null;
    lead.splice(4,1);
  }
  if(!setup(lead,255,26) || lead[3]?.mnemonic!=='OCTAVE' || lead[4]?.mnemonic!=='NOTE' ||
      lead[4].durationTicks!==48)return null;
  for(let ch=2;ch<=count;ch++){
    const fm=track('FM'+ch);
    if(!setup(fm,192,21) || fm[3]?.mnemonic!=='REST' || fm[3].durationTicks!==duration)return null;
  }
  for(let i=1;i<=4;i++){
    const [speed,instr]=track('OKI'+i);
    if(!tempo(speed) || instr?.mnemonic!=='INSTR')return null;
  }
  const mask=pollMask425(rows,slots,phrases,densePollTicks425(duration,count,false,0,tied),duration);
  return mask===null ? null : {duration,mask,count,tied};
}

// FM1 tied NOTE 10 -> 8 or 12. Measured against the same-key path.
// Residues are differences modulo 42 for successive three-tick waits.
// Only at 224/32 does the glide still run before OKI2 at tick 54.
function tiedPitch425(note,rate,tempo){
  const down=note===0xa8;
  if(!down && note!==0xac)return null;
  if(!rate)return {attack:down?4:0,residues:[down?4:0]};
  if(rate===128)return {attack:down?734:741,residues:[down?-14:-15],updates:down?3:2};
  if(rate!==32)return null;
  const fast=tempo===224;
  return {
    attack:down?734:741,updates:down?9:8,
    later:fast?(down?682:661):0,
    residues:fast?(down?[8,-12,8]:[-6,9]):(down?[18,-14]:[-17,-22]),
  };
}

// Tied NOTE 10 -> 8/12 for three ticks, then back to 10. At tick 48
// only the first leg is known. Confirm the return before using later costs.
function shortGlide425(note,tempo){
  const down=note===0x28,fast=tempo===224;
  return {redirect:true,returnTick:51,attack:down?-134:-127,later:down?661:682,
    updates:(fast?4:5)+(down?8:9),
    residues:fast?(down?[13,18,-2]:[-1,7,-2,8]):(down?[6,-4,-22]:[13,-15,-14])};
}

// SF2CE, FM1 tied 10 -> 8/12 -> 10. Accumulate measured FM work
// between OKI polls, including driver updates without a score tick.
function reversal425(note,rate,tempo){
  const wait=note.durationTicks,down=(note.bytes[0]&31)===8;
  if(wait===3 && rate===32)return shortGlide425(note.bytes[0],tempo);
  if(![6,12].includes(wait) || ![8,12,16,24,32,48,64,96].includes(rate) || ![160,224].includes(tempo))return null;
  const reverse=Math.ceil(wait*256/tempo);
  // Match nextSlide in fm-note.js. Up stops at >=, down at <.
  // Only an exact hit needs the extra descending update.
  const rising=Math.ceil(256/rate),falling=Math.floor(256/rate)+1;
  const updates=reverse+(down?rising:falling);
  function glide(elapsed,descending){
    const end=descending?falling:rising;
    if(elapsed>end)return 0;
    if(elapsed===end)return descending?702:683;
    return descending?682:661;
  }
  function cost(elapsed){
    if(!elapsed)return down?-134:-127;
    if(elapsed<reverse)return -59+glide(elapsed,down);
    if(elapsed===reverse)return down?7180:7169;
    return glide(elapsed-reverse,!down);
  }
  // Before the return, a tied wait also changes the idle-loop remainder.
  // TEMPO returns to 256 after 24 score ticks.
  const at=t=>Math.ceil(Math.min(t,24)*256/tempo)+Math.max(t-24,0);
  const residues=[];
  for(let t=0;t<39;t+=3){
    const first=at(t),next=at(t+3),steps=next-first;
    let work=0;
    if(t===0)work=(tempo===160?8:-17)+(down?0:7);
    else if(t===wait)work=down?-2:-13;
    else if(t<wait)work=({3:-9,4:16,5:-1})[steps];
    for(let u=first;u<next;u++){
      if(u!==0 && u!==reverse)work+=u<reverse?glide(u,down):glide(u-reverse,!down);
    }
    residues.push(work%42);
  }
  return {redirect:true,returnTick:48+wait,updates,residues,cost};
}

// Timed on SF2CE before FM2 END. Do not extend these costs to OKI.
const fmEndCosts425={GATE:625,TOGGLE_TABLE:437,NEXT_TABLE:415,TEMPO:894,
  OCTAVE:979,NOTE_STATE:659,PAN:606};

// After FM2 and up end at update 18, FM1 sustains until update 48.
// Store separate end times so a later trigger only replaces its own voice.
function rhythmPoll425(rows,slots,phrases,state) {
  const {duration,mask,count}=state;
  if(duration>=87 || (duration===18 && state.skew < -2))return null;
  const voices=state.voices?.slice() ?? Array(4).fill(null);
  const notes=rows.filter(r=>r.slot.startsWith('OKI') && r.mnemonic==='NOTE');
  const update=state.update ?? duration;
  let {tempo=256,restoreTick,tempoVoice,fraction=0}=state;
  let fmWork=0;
  if(duration===18 && count===8 && !state.tied && state.skew===-2 && mask===12){
    const setup=rows.filter(r=>r.slot==='FM2' && r.mnemonic!=='END');
    if(setup.length && setup.every(r=>Object.hasOwn(fmEndCosts425,r.mnemonic) &&
        (r.mnemonic!=='TEMPO' || (r.bytes[1]===1 && r.bytes[2]===0)))){
      fmWork=setup.reduce((n,r)=>n+fmEndCosts425[r.mnemonic],0);
      if(fmWork>3937)return null;
      rows=rows.filter(r=>!setup.includes(r));
    }
  }
  const changes=rows.filter(r=>r.mnemonic==='TEMPO');
  // OKI1, FM1–2, OKI2, FM3–4, OKI3, FM5–6, OKI4, FM7–8.
  const fmChanges=changes.filter(r=>r.slot.startsWith('FM'));
  const fmWriters=fmChanges.map(r=>Number(r.slot.slice(2)));
  const tied=state.tied && duration<=48;
  const continuation=tied && duration===48;
  const writers=changes.filter(r=>r.slot.startsWith('OKI')).map(r=>Number(r.slot.slice(3)));
  const early=duration===18 && count===8 && fmWriters.length>0 && fmWriters.every(n=>n>=2);
  let sustaining=state.sustaining,slide=state.slide;
  const portamento=continuation && rows.find(r=>r.slot==='FM1' && r.mnemonic==='PORTAMENTO');
  if(changes.length){
    if(!state.cycling && !early)return null;
    if(fmChanges.length>1 && (!early || tied))return null;
    for(const change of changes){
      let index=rows.indexOf(change)+1;
      if(continuation && change.slot==='FM1'){
        if(portamento && rows[index++]!==portamento)return null;
        if(portamento && [0x28,0x2c,0x48,0x4c,0x68,0x6c].includes(rows[index]?.bytes[0])){
          if(count!==8 || writers.length!==1 || writers[0]>2 ||
              !voices.every((v,i)=>v?.wait===(3<<i)))return null;
          const last=changes.at(-1).bytes;
          slide=reversal425(rows[index],portamento.bytes[1],last[1]*256+last[2]);
          if(!slide)return null;
        }else{
          if(rows[index]?.mnemonic!=='TOGGLE_TIE' || rows[index].slot!=='FM1')return null;
          index++;
        }
      }
      const following=rows[index];
      if(following?.slot!==change.slot)return null;
      if(fmChanges.includes(change)){
        if(!writers.length && fmChanges.length<2)return null;
        if(!early && (duration!==48 || fmWriters[0]!==1))return null;
        if(continuation && slide?.redirect && following.mnemonic==='NOTE' && duration+following.durationTicks===slide.returnTick){
          sustaining=true;
        }else if(!early && count===8 && following.mnemonic==='NOTE' && following.durationTicks===48){
          if(portamento || following.bytes[0]!==0xaa){
            if(!continuation || writers.length!==1 || writers[0]>2 ||
                !voices.every((v,i)=>v?.wait===(3<<i)))return null;
            const last=changes.at(-1).bytes;
            slide=tiedPitch425(following.bytes[0],portamento?.bytes[1],last[1]*256+last[2]);
            if(!slide)return null;
          }
          sustaining=true;
        }else if(following.mnemonic!=='END')return null;
      }else if(!notes.includes(following))return null;
    }
    // The last write sets the shared tempo. Every write takes Z80 time.
    const change=changes.at(-1);
    const value=change.bytes[1]*256+change.bytes[2];
    const writer=writers.at(-1);
    const handoff=tempo===256 ? (duration===42 || fmChanges.length>0) && [160,224].includes(value) :
      [42,66,72].includes(restoreTick) && [160,224].includes(tempo);
    if(changes.length>1 && !handoff)return null;
    if(tempo===256){
      const supported=handoff || (duration===42 && [176,208,240].includes(value));
      const firstOnly=writer===1 && ((value===224 && [30,54].includes(duration)) ||
        (duration===42 && [192,128].includes(value)));
      if(!supported && !firstOnly)return null;
      tempoVoice=writer;
      restoreTick=duration+24;
    }else if(duration!==restoreTick || value!==256 || (!handoff && writer!==tempoVoice))return null;
    tempo=value;
    fraction=0;
  }else if(duration===restoreTick)return null;
  const cycling=early || state.cycling || (duration===21 && notes.length===1 && notes[0].durationTicks===3);
  if(duration===18){
    const ends=rows.filter(r=>r.mnemonic==='END' && r.slot.startsWith('FM') && r.slot!=='FM1');
    if(ends.length!==count-1 || rows.length!==count+3+changes.length || notes.length!==4)return null;
    const waits=notes.map(r=>r.durationTicks);
    if((early || !waits.every(t=>t===12)) && ![3,6,12,24].every(t=>waits.includes(t)))return null;
  }else if(cycling){
    const returning=duration===slide?.returnTick;
    if(returning){
      const fm=rows.filter(r=>r.slot==='FM1');
      if(fm[0]?.mnemonic!=='TOGGLE_TIE' || fm[1]?.bytes[0]!==0xaa || fm[1].durationTicks!==48)return null;
    }
    const end=duration===48 ? 1+Number(continuation && !slide?.redirect)+Number(!!portamento) : returning?2:0;
    if(rows.length!==notes.length+end+changes.length || (end && !rows.some(r=>r.slot==='FM1' && r.mnemonic===(sustaining?'NOTE':'END'))))
      return null;
  }else if(!state.voices || notes.length!==rows.length ||
      notes.some(r=>r.durationTicks!==(notes.length===4?12:48)))return null;
  // At update 18 the first retrigger's Stops shift the idle pass
  // by 44 mod 42 clocks each (measured at three and four Stops).
  const residual=duration===18 ? (tied?-11:[-15,8,-11,12,-7,16,-3,20][count-1])+state.skew : cycling ? state.residual : 0;
  let extra=0;
  for(let i=0;i<4;i++){
    const note=notes.find(r=>r.slot==='OKI'+(i+1));
    if(voices[i] && (voices[i].due===duration)!==Boolean(note))return null;
    if(!note){
      if(!voices[i])return null;
      continue;
    }
    const id=note.okiPreview?.phrase;
    if(note.mnemonic!=='NOTE' || note.okiPreview?.tied || note.okiAttenuation===null ||
        !id || !phrases.includes(id) || ![3,6,12,24,48].includes(note.durationTicks))return null;
    if(cycling && !early && voices[i]?.wait!==note.durationTicks)return null;
    if(mask&(1<<i))extra+=44;
    // FM END adds 784 clocks per intervening track. With 7 or 8
    // tracks a timer service also intervenes before voice four.
    const ended=duration===18 ? Math.min(Math.max(0,2*i-1),count-1) : 0;
    // Each preceding start costs 930 clocks beyond the waiting path.
    // FM1 contributes 376 while held, 971 at END or 8049 for the
    // measured second NOTE 10,5. TEMPO is accounted for separately.
    const earlier=notes.filter(r=>Number(r.slot.slice(3))<=i).length;
    const lead=i===0 || (duration>48 && !sustaining) ? 0 :
      duration===48 ? (continuation?8006:sustaining?8049:971) : tied?317:376;
    // TEMPO delays only the starts not yet serviced in this pass.
    const writes=writers.filter(v=>v<=i+1).length;
    const pitchCost=i && slide ? slide.cost?.(update-48) ?? (duration===48?slide.attack:duration===54?slide.later??0:0) : 0;
    const fmWrites=fmWriters.filter(n=>n<=2*i).length;
    const beforeService=1762+pitchCost+904*writes+894*fmWrites+1515*i+lead+930*earlier+
      784*ended+extra+(i?fmWork:0);
    // Tick 18, eight FM tracks and one Stop at tick 6. Service
    // moves ahead of OKI3 at 13356, and is counted only once on OKI4.
    const service=ended===5 || (i===2 && duration===54 && slide?.returnTick===54) || (i===2 && duration===18 && count===8 &&
      (state.skew===-2 ? beforeService>=13356 : early && writes+fmWrites>=5));
    const start=beforeService+(service?570:0);
    voices[i]={due:duration+note.durationTicks,wait:note.durationTicks,start,
      end:nibble425(count,pollGrid425(count,update)+residual+start)+2*slots.phraseLength(id)};
  }
  const next=Math.min(...voices.map(v=>v.due));
  if(next>(cycling?87:42))return null;
  // Preserve surplus tempo units between polls. Only a TEMPO write
  // clears the accumulator, as in PlaybackClock.
  const units=(next-duration)*256-fraction;
  const steps=Math.ceil(units/tempo);
  const nextUpdate=update+steps;
  fraction=steps*tempo-units;
  const carry=duration===18 ? [0,-14,14][(count-1)%3] : 0;
  // Observed modulo the 42-clock idle loop. Extra driver updates
  // have different residues before and after FM1 releases.
  // Tied FM1 skips the release pass and continues without a second key-on.
  const release=tied?(continuation?4:-9):duration===45?17:duration===48?5:0;
  const wait=(steps-3)*(duration<48 || sustaining?-8:6);
  const work=tempo===128 ? {42:40,45:10,48:23}[duration] ?? 18 :
    duration===45 && steps===5 ? 18 : release+wait+22*writers.length+12*fmWriters.length;
  const advance=18+fmWork+6*notes.length+extra+work+carry+(slide?.residues[(duration-48)/3]??0);
  // A negative remainder would move the poll one idle loop too early.
  const phase=(residual+advance+18)%42;
  const nextResidual=next-duration===3 ? (phase<0?phase+42:phase)-18 : 0;
  const at=nibble425(count,pollGrid425(count,nextUpdate)+nextResidual);
  const busy=voices.reduce((bits,v,i)=>v.end>at?bits|(1<<i):bits,0);
  if(!slide?.cost && duration>=(slide?.redirect?60:57))slide=null;
  return {duration:next,update:nextUpdate,tempo,fraction,restoreTick,tempoVoice,sustaining,slide,tied:tied && !continuation,mask:busy,count,voices,second:true,cycling,residual:nextResidual,
    pollClocks:pollGrid425(count,nextUpdate)+nextResidual};
}

function followingPoll425(rows,slots,phrases,state) {
  const {duration,mask,count,second}=state;
  if(second)return rhythmPoll425(rows,slots,phrases,state);
  const supported=duration!==24 || mask===0;
  if(!supported || rows.length!==count+3 ||
      !rows.every(r=>r.mnemonic==='NOTE' && r.durationTicks===12))return null;
  const next=pollMask425(rows,slots,phrases,densePollTicks425(duration,count,true,mask,state.tied),12);
  const stops=[1,2,4,8].filter(bit=>mask&bit).length;
  return next===null ? null : {duration:duration+12,mask:next,count,second:true,tied:state.tied,skew:2*(stops-4)};
}

// Magic Sword builds one stop mask, then issues the selected pairs twice
// in physical slot order. Manual instruction stepping flushes a partial frame.
function* dispatch350(frame,audible,phrases,voice,attenuation) {
  let first, mask=0;
  const groups=[];
  for (const item of eventsForTick(frame)) {
    if (!item.okiPreview?.phrase || !phrases.includes(item.okiPreview.phrase)) {
      groups.push([item,dispatch(item,audible,'3.50',phrases,voice,attenuation)]);
      continue;
    }
    const target=Number(item.slot.slice(3));
    const bit=1<<(target-1);
    const result={writes:[],commands:[]};
    if (!item.priority && (frame.effectMask & bit)) result.blocked=true;
    else if (item.okiAttenuation===null) result.volumeSkipped=true;
    else {
      first ??= result;
      mask |= bit;
      const pair=okiStartBytes(item.okiPreview.phrase,target,item.okiAttenuation);
      result.commands.push(...pair,...pair);
    }
    groups.push([item,result]);
  }
  if (first) first.commands.unshift(mask<<3);
  yield* groups;
}

export function* dispatchTick(frame,audible,version,phrases,voice,attenuation,slots,mode) {
  if (version.startsWith('5.') && mode==='driver') {
    for (const item of eventsForTick(frame)) {
      if(item.fadeSkipped)yield [item,{commands:[],writes:[],fadeSkipped:true}];
      else if (item.okiTrigger!==undefined && phrases.includes(item.okiPreview.phrase))
        yield [item,{commands:[item.okiPreview.selectByte,item.okiTrigger],writes:[],request5:Number(item.slot.slice(3))-1}];
      else yield [item,dispatch(item,audible,version,phrases,voice,attenuation)];
    }
    return;
  }
  if (version==='3.50' && mode==='driver')
    return yield* dispatch350(frame,audible,phrases,voice,attenuation);
  // A manual Step may have sent the first pair in a previous batch.
  let intervening, previousRetry, phase, blockedLead, stops=0, starts=0;
  if(slots && !frame.subtick) {
    if(!frame.tickComplete)slots.startup=null;
    else if(frame.tick===0)slots.startup=startup425(frame.instructions);
    else if(slots.startup) {
      const regular=slots.startup.regular;
      if(regular) {
        const due=frame.tick===regular.next;
        const valid=due ? prepareAttack425(regular,frame.instructions) : !frame.instructions.length;
        if(!valid || slots.mask)slots.startup.regular=null;
      }
      if((frame.tick>6 || !slots.startup.fallback) && !slots.startup.regular)slots.startup=null;
      else if(frame.tick===3 && slots.mask)slots.startup.phase+=2730;
    }
  }
  const regular=slots?.startup?.regular;
  // Keep per-slot history when independent rhythms break the shared
  // polling-phase model. A wait can span several OKI attacks.
  const gates=slots?.fmGates;
  const captureLoopWork=slots?.hasLoops && frame.tickComplete && !frame.subtick;
  const loopFm=captureLoopWork ? new Map() : null;
  let attackWork;
  if(slots)slots.loopOki.clear();
  if(slots && !loopFm) {
    slots.loopTick=null;
    slots.loopFm.clear();
  }
  let controlWork=0, pendingControl=0;
  function takeRetry() {
    const {item,commands,voice:target} = slots.retry;
    const delayClocks=intervening && 582+fmWorkClocks(intervening,2*target-2,gates,frame.tick)+pendingControl;
    pendingControl=0;
    previousRetry={target,fm:new Map(),oki:[],setup:[]};
    intervening=undefined;
    slots.retry = null;
    const retry={writes:[],commands,delayClocks,phase};
    phase=undefined;
    return [{...item,mnemonic:'OKI retry',bytes:null,operands:[]},retry];
  }
  // At tempo 128, FM1 releases between score ticks 47 and 48.
  const gateOnly=frame.subtick && frame.gateReleases.length && !frame.instructions.length && !frame.updates?.length;
  const glideOnly=slots?.firstPoll?.slide?.updates && frame.timeMs<=16*(48+slots.firstPoll.slide.updates) &&
    !frame.instructions.length && frame.updates?.length===1 &&
    frame.updates[0].slot==='FM1' && frame.updates[0].mnemonic==='Glide';
  if(slots && !frame.tickComplete && !gateOnly && !glideOnly)slots.firstPoll=null;
  if (slots && !frame.subtick) {
    slots.beginUpdate(frame.timeMs ?? frame.tick);
    if(version==='4.25')slots.alternatingPoll=alternatingPoll425(frame,slots,phrases);
    if(frame.tickComplete && frame.tick===0)slots.firstPoll=denseStartup425(frame.instructions,slots,phrases);
    else if(slots.firstPoll){
      const {duration,mask}=slots.firstPoll;
      if(frame.tick===duration && !slots.mask && frame.timeMs===16*(slots.firstPoll.update ?? duration)){
        slots.savedBusy=mask;
        slots.firstPoll=followingPoll425(frame.instructions,slots,phrases,slots.firstPoll);
      }else if(frame.tick>=duration || slots.mask || frame.instructions.length || (frame.updates?.length && !glideOnly))
        slots.firstPoll=null;
    }
  }
  for (const item of eventsForTick(frame)) {
    if (slots?.retry && frame.executionOrder.indexOf(item.slot) >=
        frame.executionOrder.indexOf('FM'+(2*slots.retry.voice))) yield takeRetry();
    if(gates && item.slot.startsWith('FM')) {
      const ch=Number(item.slot.slice(2))-1;
      // GATE and TOGGLE_TABLE delay the attack without a chip write.
      if(loopFm && (item.mnemonic==='GATE' || item.mnemonic==='TOGGLE_TABLE')) {
        attackWork ??= new Map();
        attackWork.set(ch,(attackWork.get(ch) ?? 0)+controlClocks425(item));
      }
      if(item.mnemonic==='REST' || item.mnemonic==='END')gates.delete(ch);
      // Keep the silent interval distinct from a sustained gate. Measured
      // with table zero selectors 1–3 in the SF2CE loop probe.
      if(loopFm && item.mnemonic==='REST' && item.durationTable===0 && item.durationTicks<=8)
        gates.set(ch,{restStart:frame.tick,restUntil:frame.tick+item.durationTicks});
      if(item.fmGate) {
        const {factor,duration}=item.fmGate;
        const gate=regular?.gates.get(ch) ?? gate425(factor,duration,gates.get(ch),item.afterZeroWait);
        gates.set(ch,{...gate,tableZero:item.durationTable===0 && duration<=8,end:frame.tick+duration,release:frame.tick+gate.ticks});
      }
    }
    if((!regular && intervening) || (regular && frame.tick===regular.next)) {
      // Charge only the next write gap, and the complete update once.
      const clocks=controlClocks425(item);
      pendingControl+=clocks;
      controlWork+=clocks;
    }
    const result = dispatch(item,audible,version,phrases,voice,attenuation,slots);
    if(captureLoopWork && item.slot.startsWith('OKI')) {
      const cost=loopOkiClocks(item,result);
      if(cost!==null)slots.loopOki.set(Number(item.slot.slice(3)),cost);
    }
    if (result.blocked && item.slot==='OKI1') blockedLead=[[],[]];
    if (result.writes.length && item.slot.startsWith('FM')) {
      const ch=Number(item.slot.slice(2))-1;
      if(loopFm) {
        if(!loopFm.has(ch))loopFm.set(ch,[]);
        for(const w of result.writes)loopFm.get(ch).push(w.register);
      }
      if(previousRetry && !previousRetry.fm.has(ch))previousRetry.fm.set(ch,[]);
      const registers=intervening ?? previousRetry?.fm.get(ch) ?? blockedLead?.[ch];
      if(registers) for(const w of result.writes)registers.push(w.register);
    }
    // A silent slot still consumes driver time. Record the terminal
    // instruction separately from a wait counter already in progress.
    if(previousRetry && item.slot.startsWith('OKI') && !result.commands.length) {
      const v=Number(item.slot.slice(3));
      if(item.mnemonic==='INSTR' || item.mnemonic==='VOL')
        previousRetry.setup[v]=(previousRetry.setup[v] ?? 0)+(item.mnemonic==='INSTR'?727:640);
      else if(item.mnemonic==='REST') previousRetry.oki[v]=1921+(previousRetry.setup[v] ?? 0);
      else if(item.okiPreview?.tied) previousRetry.oki[v]=(slots.mask & (1<<(v-1)))?2112:2001;
      else if(result.blocked) previousRetry.oki[v]=2176;
    }
    if (slots && result.commands.length) {
      const target=Number(item.slot.slice(3));
      // The next write is either Stop ($06BD) or an idle start ($06E1).
      // A busy start follows its Stop even for the first slot in a batch.
      const stop=result.commands.length===3;
      if(!previousRetry)phase=entryPhase425(frame,slots,target,stop);
      // V2 is the first audible slot after an effect blocks V1. FM1
      // and FM2 still advance the timer phase before the first write.
      if(!previousRetry && blockedLead && target===2 && phase===undefined) {
        phase=(stop?2200:2320)+2176;
        blockedLead.forEach((regs,ch)=>{phase+=fmWorkClocks(regs,ch,gates,frame.tick);});
      }
      blockedLead=undefined;
      if(phase!==undefined)phase=(phase+pendingControl)%timerWork;
      starts++;
      if(stop){stops++; result.restartClocks=160;}
      if(previousRetry && previousRetry.target<target) {
        let clocks=stop?1747:1863;
        // After retry V1 the driver visits FM2, OKI2, FM3, FM4, OKI3...
        // SF2CE checks effect ownership even when a BGM slot is waiting.
        // Releasing the slot also costs work on the first free update.
        for(let v=previousRetry.target+1;v<target;v++) {
          const bit=1<<(v-1);
          const wait=(slots.mask & bit) ? 1626 : 1515;
          clocks+=previousRetry.oki[v] ?? ((frame.waitingOki & bit) ? wait : 1333);
        }
        for(let v=previousRetry.target+1;v<=target;v++)
          if(slots.releasedMask & (1<<(v-1)))clocks+=231;
        // The driver visits waiting FM tracks even when they write nothing.
        // V1 → V2 covers FM2, V1 → V3 also includes FM3 and FM4.
        for(let ch=2*previousRetry.target-1;ch<2*(target-1);ch++)
          clocks+=fmWorkClocks(previousRetry.fm.get(ch) ?? [],ch,gates,frame.tick);
        result.delayClocks=clocks+pendingControl;
      }
      pendingControl=0;
      previousRetry=undefined;
      intervening=[];
      slots.retry = {item:{...item,tick:frame.tick,timeMs:frame.timeMs},
        voice:target,commands:result.commands.slice(-2)};
    }
    yield [item,result];
  }
  if (slots?.retry && frame.tickComplete) yield takeRetry();
  if(loopFm) {
    slots.loopTick=frame.tick;
    slots.loopFm.clear();
    for(const [ch,gate] of gates) {
      if(gate.restStart===frame.tick) {
        // The previous gate can issue its final Key Off on the REST
        // update. Its measured overhead is 563 - 376 clocks.
        const regs=loopFm.get(ch);
        const keyOff=regs?.length===1 && regs[0]===8;
        slots.loopFm.set(ch,784+(keyOff ? 187 : 0));
      } else if(gate.restUntil>frame.tick)slots.loopFm.set(ch,317);
    }
    for(const [ch,regs] of loopFm) {
      const work=fmWorkClocks(regs,ch,gates,frame.tick,true);
      // Repeated attacks in the SF2CE loop probe cost 13 clocks less
      // than the corresponding inter-OKI estimate. See VERIFICATION.md.
      // Both the seven-write attack and one preceded by Key Off
      // pay for the table lookup. A standalone Key Off does not.
      if(!work)continue;
      const attack=regs.length===7 || regs.length===8;
      const extra=attack ? (gates.get(ch)?.tableZero ? 32 : 0)+(attackWork?.get(ch) ?? 0) : 0;
      slots.loopFm.set(ch,work+extra);
    }
  }
  if(regular && !frame.subtick && frame.tick===regular.next) {
    if(starts===4-regular.o)advance425(regular,stops,controlWork,frame.continuesTick);
    else slots.startup.regular=null;
  }
  if(slots?.startup && !slots.startup.regular && !frame.subtick && frame.tick===3) {
    // Only the eight-FM case still exhibited backlog at the second attack.
    const state=slots.startup;
    if(state.fm.size<8)slots.startup=null;
    else {
      let cost=0;
      for(const row of frame.instructions)if(row.slot.startsWith('OKI')){
        if(row.mnemonic==='REST')cost+=1921;
        if(row.mnemonic==='NOTE'){
          const owned=slots.mask & (1<<(Number(row.slot.slice(3))-1));
          cost+=owned ? 2176 : 2445;
        }
      }
      state.phase+=cost-4*2445-18894+(slots.mask?1220:0);
    }
  }
}
