import {isPocketClock} from './t6w28_playback.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {chipSupportContext} from './test_helpers/chip_support_context.mjs';
import {createWonderSwanMonitor,applyWonderSwanWrite,describeWonderSwanNotes} from './wonderswan_notes.js';
const source=readFileSync(new URL('./vgm_analyzer.js',import.meta.url),'utf8');
const fn=name=>{const start=source.indexOf(`function ${name}(`);return source.slice(start,source.indexOf('\n}',start)+2);};

test('WonderSwan opens Note-ish, enables score exports and disables unsupported views',()=>{
  const context={...chipSupportContext(),currentChipKind:'wonderswan',currentBuffer:{},midiExportAvailable:true,
    setOutputTab(name){context.selected=name;}};
  vm.createContext(context);vm.runInContext(fn('updateChipSupport'),context);
  context.updateChipSupport();assert.equal(context.selected,'noteish');
  for(const key of ['operatorInfoTab','tfiInfoTab','exportMmlButton','exportSnapshotButton'])assert.equal(context[key].disabled,true,key);
  for(const key of ['sampleTab','noteishTab','sheetMusicTab','exportMidiButton','exportLilyPondButton'])assert.equal(context[key].disabled,false,key);
  vm.runInContext(fn('chipSupportMessage'),context);
  const message = context.chipSupportMessage(context.currentChipKind,context.noteishHeader,[]);
  assert.match(message,/CH3 sweep steps are included as MIDI pitch bends/);
  assert.match(message,/Sample Explorer exports Wave RAM and timed Voice PCM/);
  context.currentBuffer=null;context.updateChipSupport();
  for(const key of ['sheetMusicTab','exportMidiButton','exportLilyPondButton'])assert.equal(context[key].disabled,true,key);
  context.currentChipKind='ym2612';context.updateChipSupport();assert.equal(context.operatorInfoTab.disabled,false);
});

test('WonderSwan exposes four independent channel mute controls',()=>{
  const mutes=Array(4).fill(false),context=vm.createContext({wonderswanChannelMutes:mutes});
  vm.runInContext(fn('channelMutesForChip'),context);
  assert.equal(context.channelMutesForChip('wonderswan'),mutes);
  assert.match(source,/const CHANNEL_MUTE_CHIPS = \[[^\]]*'wonderswan'/);
});

test('header display and Song file loading identify WonderSwan',()=>{
  const context=vm.createContext({isPocketClock});
  vm.runInContext(source.slice(source.indexOf('function formatClockHz('),source.indexOf('function applyYm2203WriteToMonitor(')),context);
  assert.deepEqual([...context.detectHeaderChips({wonderswanClock:3072000})],['WonderSwan (3.07 MHz)']);
  const start=source.indexOf('  currentBuffer = buffer;'),end=source.indexOf('  playbackSeek.max',start);
  const buffer=new Uint8Array(1),loads=[];
  vm.runInNewContext(source.slice(start,end),{buffer,wonderSwanNoteCursor:null,currentBuffer:null,currentChipKind:'wonderswan',songTimeline:{load:value=>loads.push(value)}});
  assert.deepEqual(loads,[buffer]);
});

test('deployed Analyzer entry, Worker, player and score graph invalidate older parsers together',()=>{
  const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
  const token='pokey-vgm-1';
  assert.match(read('./index.html'),new RegExp('vgm_analyzer\\.js\\?v='+token));
  assert.match(read('./note_timeline_view.js'),new RegExp('note_timeline_worker\\.js\\?v='+token));
  for(const file of ['./vgm_analyzer.js','./playback_core.js','./analyzer_core.js','./note_timeline_worker.js',
    './vgm_lilypond.js','./vgm_midi.js','./vgm_notes.js','./wonderswan_notes.js','./command_editor.js',
    './pokey_notes.js','./pokey_monitor.js','./pokey_playback.js','../js/vgmplayer.js']){
    const text=read(file);
    for(const ref of text.matchAll(/['"]([^'"\n]*(?:ym2612vgm|vgmplayer|playback_core|analyzer_core|vgm_lilypond|vgm_midi|vgm_notes|wonderswan_notes|source_mutes|command_editor|note_timeline_view|pokey_notes|pokey_monitor|pokey_playback)\.js)(?:\?([^'"\n]*))?['"]/g)){
      const mixerRevision = ref[1].endsWith('playback_core.js') ||
        (file === './vgm_analyzer.js' && ref[1].endsWith('analyzer_core.js'));
      assert.equal(ref[2],'v='+token+(mixerRevision ? '&mix=console-songs-1' : ''),`${file}: ${ref[1]}`);
    }
  }
  // The website revision must not create a second package class identity.
  assert(!read('../../tetorica_src/runtime/vgmplayer.js').includes(token));
});

test('live Note-ish restores sweep pitch and history across paused seeks inside long waits',async()=>{
  const {createWonderSwanNoteCursor}=await import('./wonderswan_monitor.js');
  const {wonderSwanSweepFixture}=await import('../../test/helpers/wonderswan_sweep_fixture.mjs');
  const context=vm.createContext({describeWonderSwanNotes,currentChipKind:'wonderswan',
    noteishHeader:{wonderswanClock:3072000},apuNoteChannels:[],apuNoteMonitor:null,isOpl:()=>false,
    requestNoteishRender(){},pruneChannelNoteHistory(){},
    buildMonitorChannel:()=>({noteHistory:[],noteMinMidi:null,noteMaxMidi:null})});
  vm.runInContext(fn('updateApuNoteMonitor'),context);
  const cursor=createWonderSwanNoteCursor(wonderSwanSweepFixture().buffer,(state,time,rewound)=>{
    context.apuNoteMonitor=state;
    if(rewound)context.apuNoteChannels=[];
    context.updateApuNoteMonitor(time/44.1);
  });
  for(const [seconds,freq] of [[.5,1644],[1.6,1636],[.4,1636]]){
    while(cursor.read(seconds*44100)===null){}
    const ch=context.apuNoteChannels[2];
    assert.equal(ch.freq,freq);assert(ch.steppedPitch);assert(ch.keyOn);
    assert(ch.noteHistory.at(-1).time<=seconds*1000);
  }
});
