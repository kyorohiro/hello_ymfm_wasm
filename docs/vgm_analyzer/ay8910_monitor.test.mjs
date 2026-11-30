import {chipSupportContext} from './test_helpers/chip_support_context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Ay8910} from '../js/ay8910.js';
import ayFactory from '../generated/ay8910_wasm.js';
import {createAyEnvelopeCursor,describeAy8910,mountAy8910Monitor} from './ay8910_monitor.js';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('AY pitch uses tone period and suppresses noise-only and zero-volume notes',()=>{
  const regs=new Uint8Array(16);regs[0]=100;regs[7]=0x3e;regs[8]=15;
  let ch=describeAy8910(regs,1600000)[0];assert.equal(ch.frequency,1000);assert.notEqual(ch.midi,null);
  assert.equal(describeAy8910(regs,1600000,16,17)[0].frequency,500);
  regs[7]=0x37;ch=describeAy8910(regs,1600000)[0];assert.equal(ch.noise,true);assert.equal(ch.midi,null);
  regs[7]=0x3e;regs[8]=0;assert.equal(describeAy8910(regs,1600000)[0].midi,null);
});
test('AY monitor shows written registers and restores mute controls on file changes',()=>{
  const element=()=>({children:[],checked:false,hidden:false,events:{},append(...x){this.children.push(...x);},addEventListener(n,f){this.events[n]=f;},blur(){}});
  const before=globalThis.document;globalThis.document={createElement:element};
  try{
    const root=element(),events=[];const monitor=mountAy8910Monitor(root,(...x)=>events.push(x));
    monitor.load({ay8910Clock:1789773,ym2413Clock:3579545});
    monitor.write(0,100);monitor.write(7,62);monitor.write(8,15);monitor.render();
    assert.match(root.children[2].children[1].textContent,/Tone: On/);
    monitor.toggle('0');
    assert.deepEqual(events,[[0,true]]);
    monitor.reset();assert.equal(monitor.controls().find(c=>c.key==='0').muted,true);
    monitor.load({ay8910Clock:1789773,ay8910Type:16});assert.equal(monitor.controls().find(c=>c.key==='0').muted,false);
    assert.equal(root.children[0].textContent,'YM2149');assert.equal(monitor.controls().some(c=>c.key==='opll'),false);
  }finally{globalThis.document=before;}
});
test('Analyzer AY mode enables monitor, notes and MIDI/MML while disabling FM patches',()=>{
  const text=readFileSync(new URL('./vgm_analyzer.js',import.meta.url),'utf8');
  const start=text.indexOf('function updateChipSupport('),end=text.indexOf('\n}',start)+2;
  const names=['operatorInfoTab','noteishTab','tfiInfoTab','sampleTab','parsedOutputTab','exportMidiButton','exportMmlButton','exportSnapshotTfiButton','exportSnapshotVgiButton','exportSnapshotButton','exportAllTfiButton','exportAllVgiButton'];
  const notice={},context={...chipSupportContext(),currentChipKind:'ay8910',opnMonitorRoot:{},ayMonitorRoot:{},document:{getElementById:()=>notice},selected:null,setOutputTab(name){context.selected=name;}};
  for(const name of names)context[name]={disabled:false,getAttribute:()=> 'false'};
  vm.createContext(context);vm.runInContext(text.slice(start,end),context);context.updateChipSupport();
  assert.equal(context.operatorInfoTab.disabled,false);assert.equal(context.exportMidiButton.disabled,true);
  assert.equal(context.noteishTab.disabled,false);assert.equal(context.selected,'operator-info');
  assert.equal(context.opnMonitorRoot.hidden,true);assert.equal(context.ayMonitorRoot.hidden,false);
  context.currentBuffer={};context.midiExportAvailable=true;context.updateChipSupport();
  assert.equal(context.exportMidiButton.disabled,false);assert.equal(context.exportMmlButton.disabled,false);
  assert.equal(context.exportAllTfiButton.disabled,true);assert.equal(context.exportAllVgiButton.disabled,true);
  context.currentChipKind='ym2612';context.updateChipSupport();assert.equal(context.noteishTab.disabled,false);
  assert.equal(context.opnMonitorRoot.hidden,false);assert.equal(context.ayMonitorRoot.hidden,true);
});

for(const [type,flags] of [[0,1],[16,1],[16,17]])test('Shared envelope levels match the playback core for every shape, type '+type+' flags '+flags,async()=>{
  // One native tick per VGM frame lets us read the envelope ladder directly.
  const clock=44100*((flags&16)?16:8),mask=type?31:15;
  const chip=await Ay8910.create({moduleFactory:ayFactory,moduleOptions:{wasmBinary:readFileSync(new URL('../generated/ay8910_wasm.wasm',import.meta.url))},clock,type,flags});
  const header=Buffer.alloc(256),commands=[],audio=[];
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(clock,0x74);header[0x78]=type;header[0x79]=flags;
  function write(r,v){chip.writeRegister(r,v);commands.push(0xa0,r,v);}
  function advance(n){audio.push(...chip.generateStereo(n).left);commands.push(0x61,n&255,n>>8);}
  try{
    write(7,63);write(8,16);write(9,8);write(10,16);
    for(let shape=0;shape<16;shape++){
      write(11,2);write(13,shape);advance(177);
      write(13,shape);advance(13);write(11,0);advance(70);
    }
    const ladder=[...new Set(audio)].sort((a,b)=>a-b);
    assert.equal(ladder.length,mask+1);
    const bytes=Buffer.concat([header,Buffer.from([...commands,0x66])]);bytes.writeUInt32LE(bytes.length-4,4);
    const cursor=createAyEnvelopeCursor(bytes);
    for(const end of [audio.length,190,audio.length]){
      const state=cursor.read(end);
      assert.deepEqual(Array.from(state.ring.slice(0,end),v=>Math.round((v+1)*mask/2)),
        audio.slice(0,end).map(v=>ladder.indexOf(v)));
    }
  }finally{chip.dispose();}
});
