// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createMultipcmPlayback} from './multipcm_playback.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {drawInstrumentWave} from './pcm_instrument_samples.js';

export function createMultipcmCursor(buffer,index=0,hit){
  let core,frame,slot,reg,revision=0;
  function advance(time){
    if(hit)return;
    const until=Math.floor(time*core.sampleRate()/44100);
    core.inspection.advance(until-frame);
    frame=until;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createMultipcmPlayback(header.multipcmClock&0x3fffffff);
    frame=slot=reg=0;
    revision++;
  },(event,time)=>{
    if(event.chipIndex!==index || !event.type.startsWith('multipcm-'))return;
    advance(time);
    const target=core.multipcmTarget;
    if(event.type==='multipcm-rom-data'){
      target.loadSampleMemory(event.data,event.offset,event.memorySize);
      hit?.rom(event);
      revision++;
    }else if(event.type==='multipcm-bank'){
      target.setBank(event.mask,event.page);
      revision++;
    }else{
      const {register,value}=event;
      target.writeRegister(register,value);
      if(register>=0x10 && register<=0x12)revision++;
      if(register===1)slot=value&31;
      if(register===2)reg=value;
      if(hit && register===0 && (slot&7)!==7 && reg===4 && (value&128))
        hit.note(core.inspection,slot-(slot>>3),time);
    }
  },advance);
  return {seek:cursor.seek,get state(){return core.inspection;},get revision(){return revision;}};
}

function drawSample(canvas,view,state,ch,v,revision,detail){
  const key=[revision,v.start,v.length,v.bits].join('/');
  if(view.waveKey!==key){
    const wave=view.wave??=document.createElement('canvas');
    wave.width=canvas.width;wave.height=canvas.height;
    drawInstrumentWave(wave,{pcm:Int16Array.from({length:v.length},(_,i)=>state.decode(ch,i))});
    view.waveKey=key;
    view.markers=null;
  }
  const x=frame=>Math.min(canvas.width-2,Math.floor(canvas.width*frame/v.length));
  const loop=v.loop<v.length?x(v.loop):-1,pos=v.playing?x(v.position):-1;
  const markers=loop+'/'+pos;
  if(view.markers===markers)return;
  view.markers=markers;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(view.wave,0,0);
  if(loop>=0){
    ctx.fillStyle='#ffbe64';
    ctx.fillRect(loop,0,2,canvas.height);
    if(detail)ctx.fillText('Loop',Math.min(loop+4,canvas.width-28),12);
  }
  if(pos>=0){
    ctx.fillStyle='#7cecff';
    ctx.fillRect(pos,loop===pos?canvas.height/2:0,2,canvas.height);
    if(detail)ctx.fillText('Play',Math.min(pos+4,canvas.width-26),canvas.height-5);
  }
}

function drawEnvelope(canvas,{levels,keyOff}){
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#10191a';ctx.fillRect(0,0,640,96);
  ctx.fillStyle='#ffbe64';ctx.fillRect(keyOff,0,1,96);
  ctx.font='12px sans-serif';
  ctx.fillText('Key off · 1 s',keyOff+5,91);
  ctx.fillStyle='#c3ded6';ctx.fillText('Envelope guide',6,91);
  ctx.beginPath();
  levels.forEach((level,x)=>{
    const y=74-70*level/1023;
    if(x)ctx.lineTo(x,y);else ctx.moveTo(x,y);
  });
  ctx.strokeStyle='#7cecff';ctx.lineWidth=2;ctx.stroke();
}

export function mountMultipcmMonitor(root,buffer,index){
  const cursor=createMultipcmCursor(buffer,index);
  const labels=['Sample','ROM start','Frames / loop','Playback rate','TL / pan','Envelope','Position',
    'AR / D1R / DL / D2R / RR','Key rate scaling','LFO','Vibrato','Tremolo'];
  const guide=document.createElement('canvas');
  guide.width=640;guide.height=96;guide.hidden=true;
  guide.style.maxWidth='100%';
  guide.setAttribute('aria-label','MultiPCM envelope guide with key off at one second');
  guide.title='Current envelope settings at this pitch, assuming a 1 s hold. Ignores sample end.';
  const depth=(value,phase)=>value?value+' / 7 · phase '+Math.floor(100*phase/65536)+'%':'Off';
  const panel=mountPcmVoicePanel(root,'MultiPCM',28,cursor,labels,
    ch=>cursor.state.active(ch),(ch,canvas,view)=>{
      const state=cursor.state,v=state.settings(ch),detail=canvas===wave;
      canvas.hidden=!v.length;
      if(detail)guide.hidden=!v.length;
      if(!v.length)return labels.map(()=>'—');
      drawSample(canvas,view,state,ch,v,cursor.revision,detail);
      const rows=['#'+v.id+' · '+v.bits+' bit','0x'+v.start.toString(16).toUpperCase(),
        v.length+' / '+(v.loop<v.length?v.loop:'Off'),v.rate.toFixed(1)+' Hz',v.level+' / '+v.pan,
        ['Off','Attack','Decay 1','Decay 2','Release'][v.stage],v.position];
      if(!detail)return rows;
      const m=state.modulation(ch);
      const rates=[m.ar,m.d1r,m.dl,m.d2r,m.rr].join(' / ');
      const key=[rates,m.krs,v.rate].join('/');
      if(view.envKey!==key){
        drawEnvelope(guide,state.envelope(ch));
        view.envKey=key;
      }
      rows[5]+=' · '+m.level+' / 1023';
      return [...rows,rates,m.krs,m.speed+' · '+m.hz.toFixed(3)+' Hz',
        depth(m.vibrato,m.pmPhase),depth(m.tremolo,m.amPhase)];
    },['Sample','Playback rate','TL / pan','Envelope'],ready=>{if(!ready)guide.hidden=true;});
  const wave=root.querySelector('canvas');
  const plots=document.createElement('div');
  plots.className='multipcm-plots';
  wave.before(plots);
  plots.append(wave,guide);
  return panel;
}
