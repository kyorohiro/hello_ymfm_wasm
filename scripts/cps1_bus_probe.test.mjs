// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

// MAME SF2CE observations for the generated scores, no ROM required.
// See docs/synth-cps1/sequencer/VERIFICATION.md, variable note durations.
const probe=fileURLToPath(new URL('./cps1_bus_probe.mjs',import.meta.url));
const batches=['--duration425','--table425','--table-edge425','--rhythm425','--poly425','--poly-busy425','--poly-effect425','--poly-resume425','--poly-replace425'].flatMap(mode=>
  JSON.parse(execFileSync(process.execPath,[probe,mode],{maxBuffer:4*1024*1024})));
for(const [name,updates,offsets] of [
  ['bus-256-12345678-both-2',[3,6,10,28,37,39,42],[25770,28384,28360,27799,25505,28256,26508]],
  ['bus-224-1234567-triplets',[4,6,11,20,38,75,148,294],[27628,26618,25487,25487,25487,25487,25487,27677]],
  ['bus-224-1234567-dotted',[4,14,35,76,158,323],[27604,27781,27781,27781,27781,25359]],
  ['bus-224-1234567-repeat',[4,14,21,31],[29264,29425,27781,25359]],
  ['bus-256-12345678-FM1-2',[3,9,12,24,30,54,57,63],[25770,26560,26940,26608,26795,26771,26946,25377]],
  ['bus-128-1234567-both-2',[6,12,26,33,43,48,64],[42045,43883,42364,42989,42965,42340,42340]],
  ['bus-224-12345678-long',[4,59,168,388,391],[25200,26608,25600,27414,25781]]
]) test('SF2CE variable duration and third OKI offset '+name,()=>{
  const batch=batches.find(b=>b.name===name);
  assert.deepEqual(batch.attackUpdates,updates);
  assert.deepEqual(batch.elapsed.map(events=>events[2]),offsets);
});

test('a new GATE on FM1 preserves the preceding release before retrigger',()=>{
  const batch=batches.find(b=>b.name==='bus-256-12345678-FM1-2');
  const keys=batch.keyUpdates.filter(([update,value])=>update>=24 && update<=56 && (value&7)===0);
  assert.deepEqual(keys,[[24,120],[29,0],[30,0],[30,120],[53,0],[54,0],[54,120],[55,0],[56,0]]);
});

for (const [kind,updates,clocks] of [
  ['nn',[6,7,12],[8240,7554,7836]],
  ['rn',[7,12],[7554,7836]],
  ['nr',[6,12],[8240,7777]],
  ['rr',[12],[7777]],
  ['chain',[6,7,8],[8240,8017,7554]]
]) test('SF2CE NEXT_TABLE zero wait and retry '+kind,()=>{
  const batch=batches.find(b=>b.name==='zero128'+kind);
  assert.deepEqual(batch.attackUpdates,updates);
  assert.deepEqual(batch.elapsed,clocks.map(n=>[n]));
});

for(const [name,updates,gaps] of [
  ['256-fast-fm',[3,9,15,21],[7783,8029,8029,8029]],
  ['128-fast-oki',[6,12,18,24,30,36,42,48],[7783,958,7842,958,7842,958,7842,958]],
  ['224-cross',[4,11,14,18],[7783,958,7842,958]],
  ['224-long-fm',[4,7,11,14,18,21,24,28],[7783,958,958,1143,7842,958,958,1143]],
  ['256-half',[3,6,9,12,15,18,21,24],[7777,958,1143,958,7836,958,1143,958]],
  ['256-tail',[3,6,9,12,15,18,21,24],[7789,958,1145,958,7848,958,1145,958]]
]) test('SF2CE independent FM1 and OKI1 rhythms '+name,()=>{
  const batch=batches.find(b=>b.name==='rhythm-'+name);
  assert.deepEqual(batch.attackUpdates,updates);
  assert.deepEqual(batch.elapsed,gaps.map(n=>[n]));
});

for(const [name,checks] of [
  ['fm2',[[3,8,5269],[4,2,2239],[5,8,5454]]],
  ['fm4',[[3,4,2239],[5,4,2424],[7,8,10638]]],
  ['fm6',[[3,8,5269],[4,4,3378],[5,8,2239],[6,8,5454]]],
  ['stagger',[[0,4,3784],[1,8,3378],[2,4,3378]]]
]) test('SF2CE inter-slot clocks with independent OKI voices '+name,()=>{
  for (const tempo of [256,224,128]) {
    const batch=batches.find(b=>b.name==='poly-'+tempo+'-'+name);
    for(const [index,mask,clocks] of checks)
      assert.deepEqual(batch.transitions[index],[mask,clocks]);
  }
});

// The stagger score alternates V1/V3 with V2/V4 every three ticks.
// Each voice repeats after six ticks. Only a still busy slot gets Stop.
for (const [bank,tempo,masks] of [
  ['held',128,[1,4,2,8]],
  ['mixed-length',256,[1,4,8]],
  ['mixed-length',224,[1,4,8]],
  ['mixed-length',128,[1,8]]
]) test('SF2CE staggered restarts '+bank+' at '+tempo,()=>{
  const batch=batches.find(b=>b.name===bank+'-'+tempo+'-stagger');
  assert.deepEqual(batch.restarts,Array(3).fill(masks).flat().map(mask=>[mask,160]));
  // V3 is still playing at faster tempos, shortening the gap to Stop.
  assert.deepEqual(batch.transitions[2],[4,masks.includes(4)?3262:3378]);
});

test('SF2CE one-shot ownership and release on four independent tracks',()=>{
  const cases=batches.filter(b=>b.takeover);
  assert.equal(cases.length,32);
  for(const {name,takeover:[voice,size],ownership,okiUpdates} of cases){
    const bit=1<<(voice-1);
    const release=size===400 ? 11 : voice<=2 ? 17 : 18;
    assert.deepEqual(ownership,[[4,bit],[release,0]],name);
    assert.deepEqual(okiUpdates.filter(([u])=>u===4).map(([,v])=>v),
      [bit<<3,0x85,bit<<4,0x85,bit<<4],name);
    assert.ok(!okiUpdates.some(([u,v])=>u>4 && u<release && v===128+voice),name);
  }
});

test('SF2CE effect checks and timer service between OKI voices',()=>{
  const find=name=>batches.find(b=>b.name==='steal-'+name);
  assert.deepEqual(find('outer-400-2').transitions.slice(3,5),[[8,4888],[4,3373]]);
  assert.deepEqual(find('outer-800-4').transitions[6],[8,5124]);
  assert.deepEqual(find('fm2-800-1').elapsed[5],[160,742,3059,3219,3801]);
});

test('SF2CE restores the loop priority and restarts the original sample',()=>{
  const cases=batches.filter(b=>b.resumeLoop && b.challenger===undefined);
  assert.equal(cases.length,32);
  for(const {name,resumeLoop:[voice,size],ownership,priorities,okiUpdates} of cases){
    const mask=1<<(voice-1);
    const resume=size===400?14:19;
    assert.deepEqual(ownership,[[4,mask],[7,mask]],name);
    const expected=[[4,2],[7,5],[resume,2],[resume+34,2],[resume+68,2]];
    assert.deepEqual(priorities,expected,name);
    assert.deepEqual(okiUpdates.filter(([,v])=>v===0x85 || v===0x86),
      expected.flatMap(([u,p])=>Array(2).fill([u,p===5?0x86:0x85])),name);
    assert.ok(!okiUpdates.some(([u,v])=>u>=4 && v===128+voice),name);
  }
});

test('SF2CE competing loops compare the active and saved priorities separately',()=>{
  const cases=batches.filter(b=>b.challenger!==undefined);
  assert.equal(cases.length,48);
  for(const {name,resumeLoop:[voice],challenger:rank,savedWrites,priorities,okiUpdates} of cases){
    const mask=16<<(voice-1);
    const saved=[[4,2,0x85,mask]];
    if(rank>=2)saved.push([10,rank,0x87,mask]);
    assert.deepEqual(savedWrites,saved,name);
    const first=rank>=5?10:14;
    const winner=rank>=2?rank:2;
    assert.deepEqual(priorities,[[4,2],[7,5],[first,winner],[first+34,winner],[first+68,winner]],name);
    assert.deepEqual(okiUpdates.filter(([u,v])=>u>7 && (v===0x85 || v===0x87)),
      [first,first+34,first+68].flatMap(u=>Array(2).fill([u,rank>=2?0x87:0x85])),name);
  }
});

test('SF2CE sustained two-tick attacks accumulate poll debt across the capture',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-sustained-work'],
    {maxBuffer:4*1024*1024}));
  assert.equal(trials.length,20);
  for(const {ch,voice,effectLength,timing} of trials){
    if(ch===7){
      assert.equal(timing[64].interval,59591);
      assert.equal(timing.slice(66,624).filter(e=>!e.busy).length,voice===4?69:70);
      continue;
    }
    // Last poll is incomplete. Compare only intervals with both endpoints.
    const elapsed=timing.slice(64,606).reduce((n,e)=>n+e.interval,0);
    const starts=timing.slice(65,606).filter(e=>!e.busy).length;
    assert.equal(timing[64].interval,67148);
    const totals=effectLength===120 ? [8008016,8008016,8008016,8004740]
      : [8008484,8008484,8009054,8009054];
    assert.equal(elapsed,totals[voice-1]);
    assert.equal(starts,effectLength===120 ? (voice===4?60:67) : 68);
  }
});

test('SF2CE shifted command latch and first OKI pair under sustained load',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-shift-work'],
    {maxBuffer:4*1024*1024}));
  assert.equal(trials.length,64);
  const polls=[65,70,73,77,81,87,89,95,97,103,105,113,113,120,121,128];
  let returns=0;
  for(const {voice,sendFrame,manualPoll,timing} of trials){
    assert.equal(manualPoll,polls[sendFrame-46]);
    assert.equal(timing[manualPoll].busy,false);
    if(sendFrame===57){
      assert.equal(timing[111].interval,6882);
      assert.equal(timing[112].interval,67559+52*(voice-1));
      assert.equal(timing[113].clocks,[746,2155,4134,5543][voice-1]);
    }
    returns+=timing.slice(manualPoll+2,606).filter(e=>!e.busy).length;
  }
  assert.equal(returns,4060);
});

test('SF2CE changes FM update phase when the song request moves',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-song-work'],
    {maxBuffer:8*1024*1024}));
  assert.equal(trials.length,136);
  const pairs={
    57:[105,105,97,97,88,87,80,79],
    61:[159,155,150,145,142,137,134,129,null,121,120,113,113,104,103,96,95,88,85,79,77,71,70],
    68:[94,87,86,79]
  };
  const base={57:31,61:22,68:45};
  let returns=0;
  for(const {songFrame,sendFrame,shift,manualPoll,timing} of trials){
    const first=songFrame<24 ? 2 : songFrame<29 ? 1 : songFrame<35 ? 4
      : songFrame<40 ? 3 : songFrame<45 ? 2 : 1;
    assert.equal(4-shift,first);
    assert.equal(timing[first].interval,71597);
    assert.equal(timing[first+12].interval,70061);
    const elapsed=timing.slice(1,62).reduce((n,e)=>n+e.interval,0);
    assert.equal(elapsed,first===1 ? 916929 : 856659);
    assert.equal(manualPoll,pairs[sendFrame][songFrame-base[sendFrame]]);
    returns+=timing.slice(manualPoll+2,songFrame>=43 ? 512 : 552).filter(e=>!e.busy).length;
  }
  assert.equal(returns,7432);
});

test('SF2CE light FM load follows idle passes and the running MAME sample clock',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-light-work'],
    {maxBuffer:8*1024*1024}));
  assert.equal(trials.length,70);
  const returns=Array(7).fill(0);
  for(const {ch,voice,songFrame,manualPoll,timing} of trials){
    if(songFrame===24){
      assert.equal(timing[1].interval,[14458,22865,30702,39109,46946,55353,63190][ch-1]);
      if(ch===1 && voice===4){
        assert.equal(timing[8].interval,12003);
        // The 126th stream tick precedes a full 16.632 ms since trigger.
        assert.equal(timing[169].busy,true);
        assert.equal(timing[170].busy,false);
        assert.equal(timing[171].busy,true);
      }
    }
    returns[ch-1]+=timing.slice(manualPoll+2,300).filter(e=>!e.busy).length;
  }
  assert.deepEqual(returns,[355,350,335,341,292,291,226]);
});

test('SF2CE sparse FM placement changes OKI command offsets at the same track count',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-sparse-work'],
    {maxBuffer:8*1024*1024}));
  assert.equal(new Set(trials.map(t=>[t.fmMask,t.voice].join(':'))).size,48);
  let returns=0,writes=0;
  for(const {fmMask,voice,manualPoll,timing,fmWrites,shift} of trials){
    const keys=fmWrites[3].filter((_,i)=>i%14===13);
    assert.deepEqual(keys,Array.from({length:8},(_,i)=>0x78+i).filter((_,i)=>fmMask&(1<<i)));
    writes+=fmWrites.slice(0,Math.floor((299+shift)/4)).reduce((n,w)=>n+w.length/2,0);
    returns+=timing.slice(manualPoll+2,300).filter(e=>!e.busy).length;
    if(voice===2 && [7,0x85].includes(fmMask)){
      assert.equal(timing[138].busy,false);
      assert.equal(timing[138].interval,7786);
      assert.equal(timing[138].clocks,fmMask===7 ? 2343 : 2305);
    }
  }
  assert.equal(writes,54516);
  assert.equal(returns,1569);
});

test('SF2CE independent FM durations and silent rests change poll and OKI retry clocks',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-independent-work'],
    {maxBuffer:8*1024*1024}));
  assert.equal(trials.length,40);
  const scans=(mask,voice)=>trials.find(t=>t.fmMask===mask && t.voice===voice).timing;
  // Two longer notes each need the extra 32 clocks on table zero.
  assert.equal(scans(7,1)[85].interval,28992);
  // The fourth part rests for 2, 4 or 8 ticks before its next attack.
  for(const [mask,expected] of [[0x55,[29309,15424]],[0x0f,[21848,21848]],[0x87,[21848,14957]]]){
    const timing=scans(mask,1);
    assert.equal(timing[93].interval,15424);
    assert.equal(timing[97].interval,14343);
    assert.deepEqual([timing[101].interval,timing[109].interval],expected);
  }
  // Only FM7's rest falls between the two V4 trigger writes.
  assert.equal(scans(0x55,4)[94].retry,2073);
  assert.equal(scans(0xaa,4)[94].retry,1289);
  assert.equal(trials.reduce((n,t)=>n+t.timing.slice(t.manualPoll+2,300).filter(e=>!e.busy).length,0),1381);
});

test('SF2CE charges GATE and the table lookup even when Key Off shares an attack',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-gate-work'],
    {maxBuffer:8*1024*1024}));
  assert.equal(trials.length,40);
  const v1=mask=>trials.find(t=>t.fmMask===mask && t.voice===1);
  // Poll 85 includes three GATE commands. At poll 117 all three attack again.
  for(const [mask,first,repeat] of [[7,30993,29118],[0x54,30903,29589],[0x49,31011,29697]]){
    const {timing,fmWrites}=v1(mask);
    assert.equal(timing[85].interval,first);
    assert.equal(timing[117].interval,repeat);
    const data=fmWrites[29];
    const keys=data.filter((_,i)=>i%2===1 && data[i-1]===8);
    const expected=[];
    for(let ch=0;ch<8;ch++)if(mask & (1<<ch)){
      if(mask!==7)expected.push(ch);
      expected.push(0x78+ch);
    }
    assert.deepEqual(keys,expected);
  }
  assert.equal(v1(0x54).timing[93].interval,14833);
  assert.equal(trials.reduce((n,t)=>n+t.timing.slice(t.manualPoll+2,300).filter(e=>!e.busy).length,0),1385);
});

test('SF2CE changing gates use the previous release even on a silent REST',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-changing-gates'],
    {maxBuffer:8*1024*1024}));
  assert.equal(trials.length,56);
  const trial=(mask,voice=1)=>trials.find(t=>t.fmMask===mask && t.voice===voice);
  const keys=(mask,tick)=>{
    const data=trial(mask).fmWrites[tick];
    return data.filter((_,i)=>i%2===1 && data[i-1]===8);
  };
  // FM1 alternates 127/128 or 255/0. The *prior* factor decides
  // whether its second Key Off immediately precedes the new attack.
  assert.deepEqual(keys(7,23).slice(0,1),[120]);
  assert.deepEqual(keys(7,25).slice(0,2),[0,120]);
  assert.deepEqual(keys(0x49,23).slice(0,2),[0,120]);
  assert.deepEqual(keys(0x49,25).slice(0,1),[120]);
  // The last part's second note reaches the next rest with a pending Key Off.
  for(const [mask,tick,interval] of [[0x55,27,16650],[0x0f,29,32085],[0x87,33,23987]]){
    assert.equal(keys(mask,tick).at(-1),Math.floor(Math.log2(mask)));
    assert.equal(trial(mask).timing[4*(tick+1)-3].interval,interval);
  }
  // Moving the rest from FM7 to FM8 moves the work past V4's retry.
  for(const [mask,retry] of [[0x55,1690],[0xaa,719]]){
    const scan=trial(mask,4).timing[110];
    assert.equal(scan.busy,false);
    assert.equal(scan.clocks,14719);
    assert.equal(scan.retry,retry);
    assert.equal(scan.interval,17229);
  }
  assert.equal(trials.reduce((n,t)=>n+t.timing.slice(t.manualPoll+2,300).filter(e=>!e.busy).length,0),1928);
});

test('SF2CE second attack inherits the table switch and eight intervening scan intervals',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=mode=>JSON.parse(execFileSync(process.execPath,[script,'--loop-inherited-'+mode]));
  const stops=trials('stop'), replacements=trials('replace');
  assert.equal(stops.length,28);
  assert.equal(replacements.length,24);
  for(const trial of [...stops,...replacements]){
    assert.deepEqual(trial.intervals,[70407,7211,6641,7211,11569,6641,7211,6641]);
  }
  const first=stops.find(t=>t.idle===15 && t.index===0);
  assert.deepEqual(first.pairs,[[1,1092,9648],[2,18108,26779],[3,35809,43795],[4,52825,60811]]);
  assert.equal(first.stop,71209); // Measured $78 at +71210.
  const high=replacements.find(t=>t.idle===15 && t.voice===4 && t.priority===10);
  assert.deepEqual(high.times,[75875,76035,77362]);
});

test('two SF2CE host requests can share dispatch or start in separate scans',()=>{
  const script=fileURLToPath(new URL('./cps1_fade_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[script,'--loop-joint-effects']));
  assert.equal(trials.length,180);
  assert.equal(trials.filter(t=>t.shared).length,80);
  const starts=(ch,index,voice,priority)=>trials.find(t=>t.ch===ch &&
    t.secondIndex===index && t.voice===voice && t.priority===priority)
    .writes.map(w=>[w.commands[1],...w.times]);
  assert.deepEqual(starts(3,1,1,11),[[138,34350,34510,35267],[137,39120,39280,39999]]);
  assert.deepEqual(starts(3,1,4,9),[[137,38804,38964,39683]]);
  assert.deepEqual(starts(3,1,4,10),[[138,38952,39112,39831]]);
  assert.deepEqual(starts(3,2,4,10),[[137,37620,37780,38499],[138,52748,52908,53627]]);
  assert.deepEqual(starts(8,3,4,10),[[137,75734,75894,76651],[138,83916,84076,84833]]);
});

test('alternating SF2CE voices follow the saved poll at each natural-end boundary',()=>{
  // First sample length in bytes for which MAME issued Stop at this update.
  const edges=[[16,940],[24,968],[32,970],[40,968],[48,970],[56,968],[120,969],[128,968]];
  for(let size=935;size<=981;size++){
    const {expected}=JSON.parse(execFileSync(process.execPath,[probe,'--alternating425',String(size)]));
    const commands=[];
    for(let i=0;i<12;i++){
      const update=(i<8?i:i+5)*8;
      const mask=1<<(i%2);
      if(edges.some(([u,min])=>u===update && size>=min))commands.push([update,mask<<3]);
      for(let pair=0;pair<2;pair++)commands.push([update,139],[update,mask<<4]);
    }
    assert.deepEqual(expected,commands,size+' bytes');
  }
});

test('SF2CE alternating Stop positions reflect FM work and mid-song tempo changes',()=>{
  // MAME 0.289, --oki-alternating-load425. Compare by attack index so
  // the expected update mapping is independent of the JS playback clock.
  for(const [tempo,change,sizes] of [[64,0,[1440,1450]],[96,0,[955,960,969]],
      [128,0,[715,725]],[96,128,[725,835]]]){
    for(const fm of [0,1,2,8])for(const size of sizes){
      const {expected}=JSON.parse(execFileSync(process.execPath,
        [probe,'--alternating425',size,tempo,fm,change].map(String)));
      let stops;
      if(change){
        stops=size===725?[7,11]:[6,7,10,11];
        if(size===835 && fm>=2)stops.unshift(5);
      }else{
        const minFm={1440:2,1450:1,955:2,960:1,969:0,715:2,725:0};
        stops=fm>=minFm[size]?[2,3,5,7,11]:[2];
        if(size===969)stops.push(10);
      }
      const commands=[];
      for(let i=0;i<12;i++){
        const beat=i<8?i:i+5;
        const u=Math.min(beat,4)*768/tempo+Math.max(0,beat-4)*768/(change||tempo);
        const mask=1<<(i%2);
        if(stops.includes(i))commands.push([u,mask*8]);
        for(let pair=0;pair<2;pair++)commands.push([u,139],[u,mask*16]);
      }
      assert.deepEqual(expected,commands,JSON.stringify({tempo,change,fm,size}));
    }
  }
});

function checkAlternating(fm,gates,size,stops,masks=null,offset=0){
  const {expected,timing}=JSON.parse(execFileSync(process.execPath,
    [probe,'--alternating425',String(size),'96',JSON.stringify(fm),'0',JSON.stringify(gates),JSON.stringify(masks),JSON.stringify(offset)]));
  const commands=[];
  for(const [i,u] of [0,8,16,24,32,40,48,56,104,112,120,128].entries()){
    const mask=1<<(i%2);
    if(stops.includes(u))commands.push([u,mask*8]);
    for(let pair=0;pair<2;pair++)commands.push([u,139],[u,mask*16]);
  }
  assert.deepEqual(expected,commands,JSON.stringify({fm,gates,size,masks,offset}));
  return timing;
}

test('SF2CE alternating OKI stops with sparse FM tracks and mixed gates',()=>{
  const single=[16], all=[16,24,40,56,128], late=[16,40,56,128];
  for(const [fm,short,long] of [
    [[1],single,all],[[2],single,all],[[8],single,single],[[1,2],all,all],
    [[1,8],single,all],[[2,7],single,all],[[3,8],single,single]
  ]){
    checkAlternating(fm,192,955,short);
    checkAlternating(fm,192,965,long);
  }
  for(const [gates,at951] of [
    [64,single],[128,single],[255,all],[[64,128],single],[[128,192],late],[[192,128],late]
  ]){
    checkAlternating([1,2],gates,951,at951);
    checkAlternating([1,2],gates,952,all);
    checkAlternating([1,8],gates,959,single);
    checkAlternating([1,8],gates,960,all);
  }
});

test('SF2CE independent FM rests during and between alternating OKI attacks',()=>{
  const single=[16], all=[16,24,40,56,128], skip40=[16,24,56,128];
  // Columns are the observed Stop updates at 960 bytes for FM1+2 and FM1+8.
  for(const [pattern,pair,sparse] of [
    ['31203120213120312',skip40,skip40],
    ['12121212121212121',all,[16,128]],
    ['20202020000002020',single,single],
    ['03030303333330303',all,all],
    ['32103210000003210',skip40,single],
    ['01230123012301230',all,[16,24,40,56]],
    ['31011122200003123',all,all],
    ['30320312102103123',[16,40,56,128],[16,56,128]]
  ]){
    const masks=Array.from(pattern,Number);
    for(const second of [2,8]){
      const fm=[1,second];
      checkAlternating(fm,192,951,second===2 && pattern==='01230123012301230'?[16,40]:single,masks);
      checkAlternating(fm,192,960,second===2?pair:sparse,masks);
      checkAlternating(fm,192,968,all,masks);
    }
  }
});

test('SF2CE FM attacks one or two ticks after alternating OKI beats',()=>{
  for(const second of [2,8])for(const offset of [2,4]){
    for(const pattern of ['33333333000003333','12121212121212121','31203120213120312','01230123012301230']){
      const masks=Array.from(pattern,Number);
      let short=[16];
      if(second===2 && offset===4){
        if(pattern==='33333333000003333')short=[16,40,56];
        if(pattern==='01230123012301230')short=[16,56];
      }
      checkAlternating([1,second],192,966,short,masks,offset);
      for(const size of [967,968])
        checkAlternating([1,second],192,size,[16,24,40,56,128],masks,offset);
    }
  }
});

test('SF2CE staggered FM tracks retain independent gate and poll timing',()=>{
  for(const second of [2,8])for(const offset of [[2,4],[4,2]]){
    for(const pattern of ['33333333000003333','12121212121212121','31203120213120312','01230123012301230']){
      const masks=Array.from(pattern,Number);
      const mixed=pattern==='31203120213120312';
      const stop40=second===2 && (pattern==='33333333000003333' || (mixed && offset[0]===4));
      const timing=checkAlternating([1,second],192,966,stop40?[16,40]:[16],masks,offset);
      if(second===2 && mixed){
        // The previous OKI2 trigger shifts by 306 clocks. Its next
        // poll stays fixed, but the extra Stop costs 44 clocks.
        assert.deepEqual(timing[3],stop40?[1350099,1354719]:[1350096,1354413]);
        assert.deepEqual(timing[5],[2267591,stop40?2272011:2271967]);
      }
      for(const size of [967,968])
        checkAlternating([1,second],192,size,[16,24,40,56,128],masks,offset);
    }
  }
});
