import {useContinuousDriver} from './continuous_driver.js';
// SPDX-License-Identifier: BSD-3-Clause
import {createNesRegisterState} from '../synth-2a03/song_state.js';
import {FdsAudio,fdsAddress} from '../js/fds_audio.js';

import {Ym2612VGM} from '../js/ym2612vgm.js';

import {NesApuAudioEngine} from '../js/nesapuaudioengine.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {mountChannelLevelHistory} from './channel_level_history.js';
import {pulseSweepMuted,createNesFrameCounters,writeNesFrameCounter,advanceNesFrameCounters} from './nes_frame_counters.js';
import {drawSampleWindow} from './sample_window.js';

// Sample the playback core's 7-bit DMC DAC before mixing or filtering.
export function createDmcWaveCursor(buffer) {
  let engine, wave;
  return createStreamMonitorCursor(buffer,{
    configureParser:useContinuousDriver,
    reset(header) {
      engine = new NesApuAudioEngine({clock:header.nesApuClock & 0x3fffffff});
      engine.apu.nes.opts.onAudioSample = () => {};
      wave = {ring:new Float32Array(4410).fill(-1),end:0,level:0};
    },
    targets:{},
    onEvent(event) {
      if (event.chipIndex) return;
      if (event.type === 'nes-apu-data') engine.loadNesMemory(event.data,event.offset);
      if (event.type === 'nes-apu-write' && event.register >= 0x10 && event.register <= 0x15) {
        engine.writeNesApu(event.register,event.value);
        wave.level = engine.apu.dmc.sample;
      }
    },
    advance(count,time) {
      const apu = engine.apu;
      for (let frame=time-count; frame<time; frame++) {
        const cycles = Math.ceil((apu.sampleTimerMax-apu.sampleTimer)/1024);
        apu.clockFrameCounter(cycles);
        wave.level = apu.dmc.sample;
        wave.ring[frame%wave.ring.length] = wave.level/63.5-1;
      }
      wave.end = time;
    },
    snapshot() {return wave;},
  });
}

// Clock the playback core's frame sequencer without rendering oscillator PCM.
export function createNesEnvelopeCursor(buffer, {history=true}={}) {
  const rings=Array.from({length:history?3:0},()=>new Float32Array(4410));
  let engine,channels,remainder;
  return createStreamMonitorCursor(buffer,{
    configureParser:useContinuousDriver,
    targets:{},
    reset(header){
      engine=new NesApuAudioEngine({clock:header.nesApuClock&0x3fffffff});
      channels=[engine.apu.square1,engine.apu.square2,engine.apu.noise];
      remainder=0;
      for(const ring of rings)ring.fill(-1);
    },
    onEvent(event){
      if(event.type==='nes-apu-write' && !event.chipIndex && event.register<0x18)
        engine.writeNesApu(event.register,event.value);
    },
    advance(frames,end){
      const apu=engine.apu;
      if(!history){
        const units=frames*apu.sampleTimerMax;
        const cycles=Math.ceil((units-remainder)/1024);
        remainder+=cycles*1024-units;
        apu.advanceFrameCounter(cycles);
        return;
      }
      for(let i=end-frames;i<end;i++){
        const cycles=Math.ceil((apu.sampleTimerMax-remainder)/1024);
        remainder+=cycles*1024-apu.sampleTimerMax;
        apu.advanceFrameCounter(cycles);
        for(let ch=0;ch<3;ch++)rings[ch][i%4410]=2*channels[ch].masterVolume/15-1;
      }
    },
    snapshot:end=>({end,rings,noiseLength:engine.apu.noise.lengthCounter,levels:channels.map(c=>c.masterVolume),
      modes:channels.map(c=>c.envDecayDisable?'Fixed':c.envDecayLoopEnable?'Envelope · Loop':'Envelope')}),
  });
}

export function createFdsHistoryCursor(buffer) {
  const gain=new Float32Array(22050),pitch=new Float32Array(22050);
  let chip,cyclesPerFrame,remainder,lastOffset;
  return createStreamMonitorCursor(buffer,{
    configureParser:useContinuousDriver,
    targets:{},
    reset(header){
      chip=new FdsAudio();
      // Match the APU playback scheduler's fixed-point CPU cycles per PCM frame.
      cyclesPerFrame=Math.floor(1024*(header.nesApuClock&0x3fffffff)/44100);
      remainder=0;lastOffset=null;gain.fill(-1);pitch.fill(0);
    },
    onEvent(event){
      if(event.type==='nes-apu-write' && !event.chipIndex && event.register>=0x20)
        chip.write(event.register,event.value);
    },
    advance(frames,end){
      for(let i=end-frames;i<end;i++){
        const cycles=Math.ceil((cyclesPerFrame-remainder)/1024);
        remainder+=cycles*1024-cyclesPerFrame;
        // Every supported NES clock advances more than 16 CPU cycles per frame.
        // The last 16 contain exactly one carrier phase update, including wrap.
        chip.tick(cycles-16);
        const before=chip.accumulator;
        chip.tick(16);
        const delta=(chip.accumulator-before)&0xffffff;
        lastOffset=chip.enabled && chip.freq ? delta/(64*chip.freq)-1 : null;
        const slot=i%gain.length;
        gain[slot]=Math.min(32,chip.volGain)/16-1;
        pitch[slot]=lastOffset??0;
      }
    },
    snapshot:end=>({end,gain,pitch,level:Math.min(32,chip.volGain),
      offset:lastOffset}),
  });
}

function mountFdsHistory(root,buffer) {
  const label=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';label.append(toggle,' Show modulation history · last 500 ms');
  const panel=document.createElement('div'),status=document.createElement('small');
  root.append(label,status,panel);panel.hidden=true;
  const rows=['Volume gain','Pitch offset'].map(name=>{
    const row=document.createElement('div'),caption=document.createElement('span'),plot=document.createElement('canvas');
    plot.width=320;plot.height=48;plot.style.maxWidth='100%';plot.setAttribute('aria-label','FDS '+name.toLowerCase()+' history');
    row.append(caption,document.createElement('br'),plot);panel.append(row);
    return {caption,plot};
  });
  let cursor,drawn;
  toggle.onchange=()=>{
    cursor=toggle.checked?createFdsHistoryCursor(buffer):null;
    drawn=undefined;panel.hidden=true;status.textContent='';
  };
  return {render(position,loop){
    if(!cursor)return;
    const state=cursor.read(Math.max(0,Math.floor(position)),loop);
    if(!state){panel.hidden=true;drawn=undefined;status.textContent=' Reading FDS commands…';return;}
    if(drawn===state.end)return;
    drawn=state.end;panel.hidden=false;status.textContent='';
    // A minimum ±12.5% scale keeps subtle vibrato legible and silence stable.
    let range=0.125;
    for(const offset of state.pitch)while(Math.abs(offset)>range)range*=2;
    rows[0].caption.textContent='Volume gain · '+state.level+'/32 (before master volume)';
    const offset=state.offset===null?'—':(state.offset>0?'+':'')+(100*state.offset).toFixed(1)+'%';
    rows[1].caption.textContent='Pitch offset · '+offset+' · scale ±'+(100*range)+'%';
    drawSampleWindow(rows[0].plot,state.gain,drawn);
    drawSampleWindow(rows[1].plot,state.pitch,drawn,1/range);
  }};
}

const voices = ['Pulse 1', 'Pulse 2', 'Triangle', 'Noise', 'DMC', 'FDS'];
const onOff = value => value ? 'On' : 'Off';

export function createNesVoiceCursor(buffer) {
  const parser = useContinuousDriver(new Ym2612VGM(buffer, {logger:null}),buffer);
  const clock = parser.header.nesApuClock;
  const hasFds = Boolean(clock & 0x80000000);
  const state = createNesRegisterState(clock & 0x3fffffff);
  let next = 0, last = -1, loopStart = -1, snapshot;
  let dirty = true, fdsIo;
  function reset() {
    parser.reset();
    state.reset();
    fdsIo = hasFds;
    if (hasFds) state.write(0x4023, 2);
    next = 0;
    loopStart = -1;
    dirty = true;
  }
  reset();
  return {hasFds, read(target, looping) {
    if (target < last) reset();
    last = target;
    for (let steps = 0; next <= target; steps++) {
      if (parser.ended) {
        if (!looping || loopStart < 0 || next <= loopStart) break;
        parser.position = parser.header.loopOffset;
        parser.ended = false;
      }
      if (steps >= 32768) return null;
      if (parser.hasLoop() && parser.position === parser.header.loopOffset) loopStart = next;
      const event = parser.step();
      if (event.type === 'wait') next += event.samples;
      if (event.type === 'nes-apu-write' && !event.chipIndex && (event.register < 32 || hasFds)) {
        const address = event.register < 32 ? 0x4000 + event.register : fdsAddress(event.register);
        if (address === 0x4023) fdsIo = Boolean(event.value & 2);
        else if (event.register >= 32 && !fdsIo) continue;
        state.write(address, event.value);
        dirty = true;
      }
    }
    if (dirty) {
      snapshot = state.snapshot(target);
      dirty = false;
    }
    return snapshot;
  }};
}

function createLengthCursor(buffer){
  let state;
  return createStreamMonitorCursor(buffer,{
    configureParser:useContinuousDriver,
    targets:{},
    reset(header){state=createNesFrameCounters(header.nesApuClock&0x3fffffff);},
    onEvent(e){if(e.type==='nes-apu-write' && !e.chipIndex)writeNesFrameCounter(state,e.register,e.value);},
    advance(frames){advanceNesFrameCounters(state,frames);},
    snapshot(){return state;},
  });
}

function fields(state, index) {
  const voice = state.channels[index], settings = voice.preset[voice.source];
  const rows = [];
  function add(label, value, ...indices) {
    rows.push([label, indices.every(i => state.knownRegisters[i]) ? String(value) : '—']);
  }
  const base = index * 4;
  if (index < 5) add('Channel enable', onOff(voice.enabled), 0x15);
  if (index < 3) {
    add('Timer', voice.period, base + 2, base + 3);
    add('Base pitch', voice.frequencyHz.toFixed(1) + ' Hz', base + 2, base + 3);
  }
  if (index < 2) {
    add('Duty', settings.duty * 100 + '%', base);
    const s = settings.sweep;
    add('Sweep', s.enabled ? (s.negate ? '−' : '+') + ' shift ' + s.shift + ' · period ' + s.period : 'Off', base + 1);
  }
  if (index < 2 || index === 3) {
    add(settings.envelope.enabled ? 'Envelope period' : 'Fixed volume', settings.envelope.period, base);
    add('Length halt / envelope loop', onOff(settings.lengthHalt), base);
  }
  if (index === 2) {
    add('Linear reload', settings.linearReload, base);
    add('Control flag', onOff(settings.control), base);
  }
  if (index === 3) {
    add('Noise period index', settings.period, 14);
    add('LFSR mode', settings.shortMode ? 'Short' : 'Long', 14);
  }
  if (index < 4) add('Length reload index', settings.lengthIndex, base + 3);
  if (index === 4) {
    add('Sample start', '$' + state.dmcSample.address.toString(16).toUpperCase(), 18);
    add('Sample length', state.dmcSample.length + ' bytes', 19);
    add('Rate index', settings.rate, 16);
    add('Loop', onOff(settings.loop), 16);
    add('DAC write', settings.level, 17);
  }
  if (index === 5) {
    add('Base pitch', voice.frequencyHz.toFixed(1) + ' Hz', 0x82, 0x83);
    add('Wave halt', onOff(state.registers[0x83] & 128), 0x83);
    add('Wave write', onOff(state.registers[0x89] & 128), 0x89);
    add(settings.envelope.enabled ? 'Envelope period' : 'Fixed gain', settings.envelope.period, 0x80);
    add('Modulation rate', settings.modulation.rate, 0x86, 0x87);
  }
  return rows;
}

export function mountNesVoiceView(root) {
  const group = document.createElement('div');
  group.className = 'fm-channels';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'NES voice');
  const details = document.createElement('dl');
  const wave = document.createElement('canvas');
  wave.width = 256; wave.height = 64;
  wave.setAttribute('aria-label', 'FDS Wave RAM');
  const dmc = document.createElement('details');
  dmc.innerHTML = '<summary>DMC output waveform · last 100 ms</summary><output></output><br><canvas width="384" height="64" style="max-width:100%" aria-label="NES DMC DAC waveform"></canvas>';
  const plot = dmc.querySelector('canvas'), level = dmc.querySelector('output');
  const envelopes=document.createElement('section');
  const fdsHistoryRoot=document.createElement('section');
  const length=document.createElement('output');
  const pitches=document.createElement('div');pitches.setAttribute('aria-label','Current pulse timers');
  root.append(group, details, pitches, length, envelopes, wave, fdsHistoryRoot, dmc);
  let fdsHistory;
  let history,lengthCursor,lengthState,noiseCursor,noiseState;
  function showLength(){
    length.hidden=selected>3 || !source;
    pitches.hidden=length.hidden || selected>1;
    if(!pitches.hidden && lengthState){
      const text=lengthState.sweeps.map((s,ch)=>{
        const hz=lengthState.clock/(16*(s.progTimerMax+1));
        const pitch=pulseSweepMuted(s)?'sweep muted':hz.toFixed(1)+' Hz';
        return 'Pulse '+(ch+1)+' · Timer '+s.progTimerMax+' · '+pitch;
      }).join(' | ');
      if(pitches.textContent!==text)pitches.textContent=text;
    }else if(!pitches.hidden)pitches.textContent='';
    if(length.hidden)return;
    if(selected===3){
      const text=noiseState?'Length '+noiseState.noiseLength+' · '+noiseState.modes[2]+' '+noiseState.levels[2]:'Reading noise…';
      if(length.textContent!==text)length.textContent=text;
      return;
    }
    const count=lengthState?.remaining[selected];
    const text=count==null?'Reading length…':lengthState.expired[selected]?'Length expired':
      'Length · '+count+(count===1?' tick':' ticks')+(count && lengthState.halt[selected]?' · held':'');
    const tri=lengthState?.triangle;
    const value=selected===2 && tri ? 'Length '+tri.length+' · Linear '+tri.linear+
      (tri.stopped?' · '+tri.stopped+' expired':'') : text;
    if(length.textContent!==value)length.textContent=value;
  }
  let source, waveCursor, drawn;
  function clearDmc() {
    waveCursor = undefined;
    drawn = -1;
    plot.hidden = true;
    level.textContent = '';
  }
  dmc.ontoggle = () => {if (!dmc.open) clearDmc();};
  let cursor, selected, shown, lastVoice;
  function display(state) {
    if (!state || (shown === state && selected === lastVoice)) return;
    shown = state;
    lastVoice = selected;
    const rows = fields(state, selected);
    if (details.children.length !== rows.length * 2) {
      details.replaceChildren(...rows.flatMap(() => [document.createElement('dt'), document.createElement('dd')]));
    }
    rows.flat().forEach((text, i) => {
      if (details.children[i].textContent !== text) details.children[i].textContent = text;
    });
    envelopes.hidden = ![0,1,3].includes(selected);
    dmc.hidden = selected !== 4;
    if (dmc.hidden && waveCursor) clearDmc();
    wave.hidden = selected !== 5;
    fdsHistoryRoot.hidden=wave.hidden;
    if (!wave.hidden) {
      const ctx = wave.getContext('2d');
      ctx.clearRect(0, 0, 256, 64);
      ctx.fillStyle = '#387642';
      state.channels[5].preset.fds.wave.forEach((v, i) => ctx.fillRect(i * 4, 63 - v, 4, 2));
    }
  }
  return {
    load(buffer) {
      source = buffer;noiseState=null;noiseCursor=null;lengthState=null;lengthCursor=buffer && createLengthCursor(buffer);
      envelopes.replaceChildren();
      envelopes.hidden = true;
      history = buffer && mountChannelLevelHistory(envelopes,['Pulse 1','Pulse 2','Noise'],
        'Show envelope history','Envelope',()=>createNesEnvelopeCursor(buffer));
      dmc.hidden = true;
      dmc.open = false;
      clearDmc();
      cursor = buffer ? createNesVoiceCursor(buffer) : null;
      fdsHistoryRoot.replaceChildren();fdsHistoryRoot.hidden=true;
      fdsHistory=cursor?.hasFds && mountFdsHistory(fdsHistoryRoot,buffer);
      selected = 0;showLength();
      shown = null;
      group.replaceChildren();
      details.replaceChildren();
      wave.hidden = true;
      if (!cursor) return;
      voices.slice(0, cursor.hasFds ? 6 : 5).forEach((label, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(i === selected));
        button.onclick = () => {
          group.children[selected].setAttribute('aria-pressed', 'false');
          selected = i;noiseState=null;
          button.setAttribute('aria-pressed', 'true');
          display(shown);showLength();
        };
        group.append(button);
      });
    },
    render(position, loop) {
      if (!cursor) return;
      try {
        display(cursor.read(position, loop));
        if(selected<=2){lengthState=lengthCursor.read(Math.max(0,Math.floor(position)),loop);showLength();}
        if(selected===3){
          noiseCursor??=createNesEnvelopeCursor(source,{history:false});
          noiseState=noiseCursor.read(Math.max(0,Math.floor(position)),loop);
          showLength();
        }
        if(selected===5 && fdsHistory)fdsHistory.render(position,loop);
        if(!envelopes.hidden)history.render(position,loop);
        if (selected === 4 && dmc.open) {
          waveCursor ??= createDmcWaveCursor(source);
          const result = waveCursor.read(Math.max(0,Math.floor(position)),loop);
          const text = result ? 'DAC level '+result.level+' / 127' : 'Reading DMC commands…';
          if (level.textContent !== text) level.textContent = text;
          plot.hidden = !result;
          if (result && result.end !== drawn) {
            drawSampleWindow(plot,result.ring,result.end);
            drawn = result.end;
          }
        }
      }
      catch (error) {
        this.load(null);
        details.textContent = 'NES register display unavailable · ' + error.message;
      }
    }
  };
}
