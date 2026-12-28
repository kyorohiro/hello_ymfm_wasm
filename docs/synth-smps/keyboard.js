// SPDX-License-Identifier: BSD-3-Clause
import {buildKeyboard,createFretboardLayout,createFretboardState,renderFretboardControls,
  setInstrument,setFretPosition,setStringWindowIndex} from '../synth/synth_keyboard.js';
import {hex,noteName} from './driver.js';
import {commandFM,initFM,updateFM} from './fm.js';
import {commandPSG,initPSG,updatePSG} from './psg.js';
import {initDAC,renderDAC,triggerDAC} from './dac.js';
import {previewAudio} from './voice_preview.js';

// A private track per keyboard source. No song PC or tempo carries.
export function liveTrack(song,bank,settings,write,channel=0) {
  if(bank==='dac') {
    const d=initDAC({dac:song.dac,tracks:[{label:'DAC'}]},write);
    return {
      play(event){ if(event) triggerDAC(d,event); },
      render:(chip,n,rate)=>renderDAC(d,chip,n,rate),
      get ended(){ return !d.active; }
    };
  }
  const fm=bank==='fm';
  const t={label:(fm?'FM':'PSG')+(channel+1),volume:0,transpose:0};
  const state=fm?(t.fm=initFM(t,song.profile==='sonic1')):(t.psg=initPSG(t,song.psg,write));
  function command(op,...args) {
    const row={op,raw:[op,...args]};
    if(fm) commandFM(song,t,row,write);
    else commandPSG(state,row);
  }
  function update(trigger) {
    if(fm) updateFM(t,write,trigger);
    else updatePSG(t,trigger);
  }
  return {
    play(event) {
      if(!event) return command(0xf2);
      const {id,volume,mod}=settings();
      state.volume=volume;
      command(fm?0xef:0xf5,id);
      if(mod) command(0xf0,...mod);
      else command(0xf4);
      t.event=event;
      update(true);
    },
    tick(){ if(state.key) update(false); }
  };
}

export function mountKeyboard({volume,mix,showError,trace,renderClock}) {
  const get=id=>document.getElementById(id);
  const panel=get('keyboardPanel'), keys=get('kbKeys'), sound=get('kbSound');
  const banks=[...panel.querySelectorAll('[data-bank]')];
  const [att,...params]=panel.querySelectorAll('input');
  const letters='AWSEDFTGYHUJKOLP;';
  const board=createFretboardState(), shortcuts=new Map();
  const octaves={fm:0,psg:-1}, levels={fm:0,psg:7}, selected={};
  let bank='fm',project,buttons,audio,held,mod=false,ready=false;
  function settings() {
    return {id:parseInt(sound.value.split('/')[1],16),
      volume:att.valueAsNumber,mod:mod?params.map(p=>p.valueAsNumber):null};
  }
  function paint() {
    get('kbNote').textContent=audio&&!ready?'Loading…':held?.label??'Ready';
    for(const b of shortcuts.values()) b.setAttribute('aria-pressed',String(b===held?.button));
  }
  function release(id) {
    if(!held || held.id!==id) return;
    held=null;
    if(bank!=='dac') audio?.play(null);
    paint();
  }
  function stop() {
    if(!audio && !trace.active) return;
    audio?.close();
    audio=held=null;
    trace.clear();
    renderClock();
    ready=false;
    paint();
  }
  function fail(e){stop(); showError(e);}
  function press(button,id) {
    if(!button || button.disabled) return;
    try {
      if(!audio) {
        trace.start();
        const makeTrack=write=>liveTrack(project.song,bank,settings,bank==='psg'?value=>{
          write(value);
          trace.psg(value);
        }:(reg,value,port)=>{
          write(reg,value,port);
          trace.fm(reg,value,port);
        });
        audio=previewAudio(null,{mix,volume,psg:bank==='psg',makeTrack,trace},()=>{ready=true;paint();},fail);
        renderClock();
      }
      if(bank==='dac') sound.value=selected.dac=button.dataset.path;
      held={button,id,label:button.title};
      audio.play(Number(button.dataset.event));
      paint();
    } catch(e) {fail(e);}
  }
  function register(b,code) {
    shortcuts.set(code,b);
    b.onclick=e=>{
      if(e.detail) return;
      const id=Symbol();
      press(b,id);
      setTimeout(()=>release(id),350);
    };
  }
  function drawBoard() {
    function change(set,value) {
      stop();
      set(board,value);
      draw();
    }
    renderFretboardControls({state:board,instrumentRoot:get('kbInstrument'),positionRoot:get('kbPosition'),
      fretDisplayRoot:get('kbFret'),stringDisplayRoot:get('kbRange'),stringWindowRoot:get('kbStrings'),
      onInstrumentChange:v=>change(setInstrument,v),onPositionPresetSelect:v=>change(setFretPosition,v),
      onStringWindowChange:v=>change(setStringWindowIndex,v)});
    for(const b of get('kbBoard').querySelectorAll('button'))
      b.setAttribute('aria-pressed',String(b.classList.contains('is-selected')));
    // Like Code, map MIDI 60 to written SMPS C4. PSG uses its own period table.
    function playable(index) {
      if(index<0 || index>94) return false;
      if(bank==='fm') return true;
      const period=project.song.psg.periods[index];
      return period!=null && !(period&0x8000);
    }
    let octave=octaves[bank];
    let layout=createFretboardLayout({state:board,octave});
    // Changing tuning or fret at an extreme octave can move every string out of range.
    while(octave && !layout.entries.some(n=>playable(n.midi-12))) {
      octave-=Math.sign(octave);
      layout=createFretboardLayout({state:board,octave});
    }
    octaves[bank]=octave;
    get('kbOct').textContent='Octave '+(octave>0?'+':'')+octave;
    get('kbDown').disabled=!layout.entries.some(n=>playable(n.midi-24));
    get('kbUp').disabled=!layout.entries.some(n=>playable(n.midi));
    buildKeyboard({root:keys,rowDefs:layout.rowDefs,layoutEntries:layout.entries,showPitch:false,
      onPointerDown:(e,entry,b)=>{if(e.button===0) press(b,e.pointerId);},
      onPointerUp:e=>release(e.pointerId),onPointerCancel:e=>release(e.pointerId)});
    for(const b of keys.querySelectorAll('.key')) {
      const entry=layout.entries.find(n=>n.key===b.dataset.key);
      const index=entry.midi-12;
      b.disabled=!playable(index);
      b.dataset.event=129+index;
      b.title=b.disabled?'Outside the SMPS pitch range':noteName(129+index);
      register(b,(/^[0-9]$/.test(entry.key)?'Digit':'Key')+entry.label);
    }
  }
  function drawPads() {
    for(let i=0;i<sound.length;i++) {
      const b=document.createElement('button');
      const event=parseInt(sound.options[i].value.slice(4,-4),16);
      b.dataset.event=event;
      b.dataset.path=sound.options[i].value;
      b.title='DRUM $'+hex(event)+' → Sample $'+hex(project.song.dac.get(event).id);
      b.append(letters[i],document.createElement('br'),'$'+hex(event));
      b.onpointerdown=e=>{
        if(e.button!==0) return;
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        press(b,e.pointerId);
      };
      b.onlostpointercapture=e=>release(e.pointerId);
      register(b,letters[i]===';'?'Semicolon':'Key'+letters[i]);
      keys.append(b);
    }
  }
  function draw() {
    const pads=bank==='dac';
    keys.classList.toggle('pads',pads);
    keys.replaceChildren();
    shortcuts.clear();
    get('kbTone').hidden=pads;
    get('kbHit').hidden=!pads;
    if(pads) drawPads();
    else drawBoard();
    paint();
  }
  function choose(next) {
    stop();
    bank=next;
    for(const b of banks) b.setAttribute('aria-pressed',String(b.dataset.bank===bank));
    sound.replaceChildren();
    for(const path of buttons.keys()) {
      if(path.startsWith(bank+'/')) sound.add(new Option(path,path));
    }
    if(buttons.has(selected[bank])) sound.value=selected[bank];
    if(bank!=='dac') {
      att.max=bank==='fm'?127:15;
      att.value=levels[bank];
      att.oninput();
    }
    get('kbInfo').textContent=bank==='dac'?'One shot per key. A new drum cuts the previous sample.':
      'Each row is a string. Move right one fret per key. Last key wins. Attenuation and MOD apply on the next note. Higher attenuation is quieter.';
    draw();
  }
  for(const b of banks) b.onclick=()=>choose(b.dataset.bank);
  for(const slider of [att,...params]) {
    slider.oninput=()=>{
      slider.nextElementSibling.value=slider.value;
      if(slider===att) levels[bank]=slider.valueAsNumber;
    };
    if(slider!==att) slider.oninput();
  }
  get('kbMod').onclick=e=>{
    mod=!mod;
    e.target.textContent=mod?'MOD On':'MOD Off';
    e.target.setAttribute('aria-pressed',String(mod));
  };
  get('kbDown').onclick=()=>{stop(); octaves[bank]--; draw();};
  get('kbUp').onclick=()=>{stop(); octaves[bank]++; draw();};
  get('kbStop').onclick=stop;
  get('kbHit').onclick=()=>keys.children[sound.selectedIndex].click();
  get('kbEdit').onclick=()=>buttons.get(sound.value)?.click();
  sound.onchange=()=>{selected[bank]=sound.value;sound.blur();};
  window.addEventListener('keydown',e=>{
    if((panel.hidden && get('chipPanel').hidden) || get('keyboard').disabled || document.querySelector('dialog[open]') || e.repeat || e.metaKey || e.ctrlKey || e.altKey ||
       e.target.closest?.('select,textarea,input:not([type=range]),[contenteditable]')) return;
    if(e.code==='Escape') return stop();
    const button=shortcuts.get(e.code);
    if(button && !button.disabled) {e.preventDefault(); press(button,e.code);}
  });
  window.addEventListener('keyup',e=>release(e.code));
  window.addEventListener('blur',stop);
  return {stop,get active(){return !!audio;},bind(p,files) {
    stop();
    if(project!==p) for(const k in selected) delete selected[k];
    project=p;
    buttons=files;
    for(const b of banks) b.disabled=![...files.keys()].some(path=>path.startsWith(b.dataset.bank+'/'));
    const first=banks.find(b=>!b.disabled);
    get('keyboard').disabled=!first;
    if(first) choose(banks.find(b=>!b.disabled && b.dataset.bank===bank)?.dataset.bank??first.dataset.bank);
  }};
}
