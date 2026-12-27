// SPDX-License-Identifier: BSD-3-Clause
import {bindInstrumentEditor} from './project/instrument_editor.js';
import {chipOutput} from './chip_output.js';
import {createFretboardState,createFretboardLayout,renderFretboardControls,buildKeyboard,
  setInstrument,setFretPosition,setStringWindowIndex} from '../synth/synth_keyboard.js';
import {frame} from './flow_player.js';
import {hex} from './sequencer/tables.js';

export function playable(profile,ch,midi){
  if(ch===4)return true;
  const wave=ch===3;
  if(!profile)return midi>=(wave?24:36);
  const low=wave&&['ffl1','ffl3'].includes(profile)?24:36;
  return midi>=low&&midi<low+(profile==='ffl1'?60:85);
}

// Each workspace shares the Keyboard tab's tuning across its audition panels.
export function createPerformanceKeys(){
  const keys={
    layout:createFretboardLayout({state:createFretboardState()}),
    bind(visible,press,release){
      let owner;
      function cancel(){if(owner)release();}
      window.addEventListener('keydown',e=>{
        if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||e.target.isContentEditable||
          e.target.closest?.('input,select,textarea,dialog')||!visible()||document.querySelector('dialog[open]'))return;
        const char=e.code.replace(/^(Key|Digit)/,'').toLowerCase();
        const entry=keys.layout.entries.find(n=>n.key===char);
        if(!entry)return;
        e.preventDefault();
        cancel();
        owner=e.code;
        press(entry.midi);
      });
      window.addEventListener('keyup',e=>{if(e.code===owner)cancel();});
      window.addEventListener('blur',cancel);
      document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
      return ()=>{owner=null;};
    }
  };
  return keys;
}

// Schedule small batches on the audio clock. Keep the fractional frame
// remainder across batches and cancel every queued node on key release.
export function holdNote({context,apu},instrument,midi,fail,monitor){
  // Driver reads happen ahead of playback. Schedule visual changes at the
  // same sample offsets as the APU, including gaps between audio buffers.
  const queue=[];
  let animation,last;
  function paint(){
    animation=undefined;
    let current;
    while(queue.length&&queue[0].time<=context.currentTime)current=queue.shift();
    if(current)monitor.display(current.position);
    if(queue.length)animation=requestAnimationFrame(paint);
  }
  const nodes=new Set();
  let timer,elapsed=0,next,closed=false;
  function send(writes){
    for(const word of writes)apu.writeGameboyApu(word>>8,word&255);
  }
  function stop(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    if(animation!==undefined)cancelAnimationFrame(animation);
    monitor?.display();
    for(const node of nodes){node.onended=null;node.stop();node.disconnect();}
    nodes.clear();
    try{send(instrument.noteOff());}catch(error){fail(error);}
  }
  function pump(){
    if(closed)return;
    try{
      const start=frame(elapsed),changes=[];

      const buffer=context.createBuffer(apu.outputs,frame(elapsed+4)-start,44100);
      for(let i=0;i<4;i++,elapsed++){
        send(elapsed?instrument.tick():instrument.noteOn(midi));
        if(monitor){
          const position=monitor.read();
          if(position!==last){
            changes.push({time:(frame(elapsed)-start)/44100,position});
            last=position;
          }
        }
        apu.render(buffer,frame(elapsed+1)-frame(elapsed),frame(elapsed)-start);
      }
      const node=context.createBufferSource();
      node.buffer=buffer;
      node.connect(chipOutput(context));
      node.onended=()=>{nodes.delete(node);node.disconnect();};
      next=Math.max(next??0,context.currentTime);
      node.start(next);
      nodes.add(node);
      if(changes.length){
        // A background tab can suspend animation frames.
        while(queue.length>1&&queue[1].time<=context.currentTime)queue.shift();
        for(const change of changes){change.time+=next;queue.push(change);}
        if(animation===undefined)animation=requestAnimationFrame(paint);
      }
      next+=buffer.duration;
      timer=setTimeout(pump,Math.max(0,(next-context.currentTime-.05)*1000));
    }catch(error){stop();fail(error);}
  }
  pump();
  return stop;
}

export function instrumentExample({ch,instrumentPath},midi=60,source=instrumentPath){
  return [
    'const gb = await useSoundChip("square-gb");',
    'gb.setInstrument(CH'+ch+', '+JSON.stringify(source,null,2)+');',
    'gb.noteOn(CH'+ch+', '+midi+');',
    'await beat(1);',
    'gb.noteOff(CH'+ch+');'
  ].join('\n');
}

export function bindPerformance(root,{chip,audio,driver,shortcuts,effectKeys,saveVoice}){
  root.innerHTML=`<div class="row"><div class="modeSwitch"><button>Sound Driver</button><button>Sound Chip</button></div>
    <div class="channels"></div><select aria-label="Note source"></select></div>
    <div class="voiceEdit" hidden>
      <div class="row"><strong>Instrument</strong><button class="reset">Reset</button>
      <button class="save">Save as…</button><span role="status"></span></div>
      <div class="settings"></div>
      <div class="editTables"></div>
      <button class="applyTables" hidden>Apply shared tables…</button>
      <details><summary>Driver writes · 96 PLAY calls · MIDI 60</summary><div class="graphs"></div></details>
    </div>
    <details hidden class="keyExample"><summary>Use in Code</summary>
      <label>Source <select aria-label="JS source"><option>File</option><option>Object</option></select></label>
      <small>Uses shared tables in this Project. Object includes unsaved edits.</small>
      <pre></pre><button>Copy JS</button> <span role="status"></span></details>
    <p></p>
    <div class="row"><div class="instrument"></div><div class="position"></div><div class="strings"></div></div>
    <div class="row"><div class="octave"><button aria-label="Lower octave">−</button> Octave <b></b> <button aria-label="Raise octave">+</button></div>
    <span class="fret"></span><span class="range"></span><output></output></div>
    <div class="board"></div>`;
  const get=s=>root.querySelector(s),keys=get('.board'),choice=get('select'),status=get('output');
  const [sd,apuMode]=root.querySelectorAll('.modeSwitch button');
  const example=get('.keyExample'),snippet=get('.keyExample pre'),message=get('.keyExample span');
  const editor=saveVoice&&bindInstrumentEditor(get('.voiceEdit'),(note,files)=>{
    const path=saveVoice(note,files);
    if(path)show(false,false,path);
  },()=>updateExample());
  const format=get('.keyExample select'),copy=get('.keyExample button');
  let lastKey=60,preferObject=false;
  format.onchange=()=>{preferObject=format.value==='Object';updateExample();format.blur();};
  function updateExample(midi=lastKey){
    lastKey=midi;
    const note=editor?.note;
    example.hidden=!note;
    snippet.textContent=message.textContent='';
    if(!note){example.open=false;return;}
    const file=note.instrumentPath&&!editor.dirty&&note===notes[choice.selectedIndex];
    format.options[0].disabled=!file;
    format.value=file&&!preferObject?'File':'Object';
    try{
      const source=format.value==='File'?note.instrumentPath:editor.object();
      snippet.textContent=instrumentExample(note,midi,source);
      copy.disabled=false;
    }catch(e){copy.disabled=true;message.textContent=e.message;}
  }
  get('.keyExample button').onclick=async()=>{
    const source=snippet.textContent;
    try{
      await navigator.clipboard.writeText(source);
      if(snippet.textContent===source)message.textContent='Copied';
    }catch{
      window.getSelection().selectAllChildren(snippet);
      message.textContent='Press Ctrl+C or ⌘C to copy';
    }
  };
  const pads=effectKeys?.(root);
  let effects=false;
  const [lower,higher]=root.querySelectorAll('.octave button');
  const state=createFretboardState();
  let direct=false,octave=0,ch=1,data,notes=[],owner,busy=false,layout;
  function release(){
    if(effects)pads.cancel();
    if(!owner)return;
    const prev=owner;owner=null;
    prev.key.setAttribute('aria-pressed','false');
    if(prev.direct)chip.release();
    prev.stop?.();
    status.textContent='';
  }
  function up(id){if(owner?.id===id)release();}
  async function down(id,{midi},key){
    if(key.disabled||busy||root.closest('[hidden]')||document.querySelector('dialog[open]'))return;
    release();
    const token=owner={id,key,direct};
    key.setAttribute('aria-pressed','true');
    status.textContent=ch===4?'Noise':'MIDI '+midi;
    function fail(error){if(token===owner){release();status.textContent=error.message;}}
    if(direct)return chip.play(midi,fail);
    try{
      const {voice,monitor}=editor?.note?editor.performance():{voice:data.instrument(notes[choice.selectedIndex])};
      updateExample(midi);
      const ready=await audio(()=>owner===token,2);
      if(token!==owner)return;
      if(!ready)return release();
      token.stop=holdNote(ready,voice,midi,fail,monitor);
    }catch(error){fail(error);}
  }
  function render(){
    release();
    shortcuts.layout=layout=createFretboardLayout({state,octave});
    renderFretboardControls({instrumentRoot:get('.instrument'),positionRoot:get('.position'),
      fretDisplayRoot:get('.fret'),stringDisplayRoot:get('.range'),stringWindowRoot:get('.strings'),state,
      onInstrumentChange(v){setInstrument(state,v);render();},
      onPositionPresetSelect(v){setFretPosition(state,v);render();},
      onStringWindowChange(v){setStringWindowIndex(state,v);render();}});
    lower.disabled=octave<=-2;higher.disabled=octave>=2;
    get('b').textContent=octave;
    buildKeyboard({root:keys,rowDefs:layout.rowDefs,layoutEntries:layout.entries,showPitch:false,
      onPointerDown(e,entry,b){if(!e.button)down(e.pointerId,entry,b);},
      onPointerUp:e=>up(e.pointerId),onPointerCancel:e=>up(e.pointerId)});
    for(const b of keys.querySelectorAll('.key')){
      const entry=layout.entries.find(n=>n.key===b.dataset.key);
      b.disabled=busy||(!direct&&!notes.length)||!playable(direct?null:data.profile,ch,entry.midi);
      if(ch===4)b.querySelector('span').textContent='•';
      b.onkeydown=e=>{
        if(['Space','Enter'].includes(e.code)){e.preventDefault();if(!e.repeat)down(e.code,entry,b);}
      };
    }
  }
  lower.onclick=()=>{octave--;render();};
  higher.onclick=()=>{octave++;render();};
  choice.onchange=()=>{release();data.selected=notes[choice.selectedIndex];editor?.select(data.selected,data);updateExample(60);choice.blur();};
  function refresh(){
    status.textContent='';
    notes=direct?[]:data.notes.filter(n=>n.ch===ch);
    choice.hidden=direct||!notes.length;
    const kind=ch===4?'NOISE':'NOTE';
    choice.replaceChildren(...notes.map(n=>new Option(n.instrumentPath??(kind+' '+hex(n.address)+' · PLAY '+n.call))));
    const selected=data.selected;
    if(notes.length)choice.selectedIndex=Math.max(0,notes.findLastIndex(n=>{
      if(n.instrumentPath)return n.instrumentPath===selected?.instrumentPath;
      if(selected?.ch!==ch)return n.call<=data.call;
      return !selected.instrumentPath&&n.address===selected.address&&n.call===selected.call;
    }));
    editor?.select(notes[choice.selectedIndex],data);
    updateExample(60);
    const v=chip.registers(),i=ch-1;
    const muted=!(v[21]&(17<<i))||!(v[5*i+2]&(ch===3?96:248));
    get('p').textContent=busy?'Pause or stop playback to audition.':direct?
      (muted?'Channel muted · check level and routing in Sound Chip.':'Uses the current Sound Chip settings.'):
      data.error||(!notes.length?'No attack on this channel in the analysis window.':
        'Hold a key to follow the selected attack and modulation tables.');
    if(ch===4)get('p').textContent+=' All keys trigger the same noise.';
    for(const b of get('.channels').children)b.setAttribute('aria-pressed',String(b.textContent==='CH'+ch));
    render();
  }
  function show(useChip=direct,keepChannel=false,requested){
    release();
    effects=false;
    root.classList.remove('showEffects');
    pads?.mode.setAttribute('aria-pressed','false');
    try{data=driver(useChip,requested);}
    catch(error){data={notes:[],error:error.message};}
    direct=useChip||(!data.profile&&!data.error);
    sd.disabled=!data.profile&&!data.error;
    sd.setAttribute('aria-pressed',String(!direct));apuMode.setAttribute('aria-pressed',String(direct));
    if(!keepChannel)ch=direct?chip.channel()+1:data.selected?.ch||data.channel||data.notes[0]?.ch||1;
    const group=get('.channels');
    group.replaceChildren();
    for(let i=1;i<=(direct||data.profile==='ffl3'?4:3);i++){
      const button=document.createElement('button');
      button.textContent='CH'+i;
      button.onclick=()=>{ch=i;if(direct)chip.select(i-1);refresh();};
      group.append(button);
    }
    refresh();
  }
  if(pads)pads.mode.onclick=()=>{
    release();
    effects=true;
    root.classList.add('showEffects');
    for(const button of [sd,apuMode,pads.mode])button.setAttribute('aria-pressed',String(button===pads.mode));
    pads.show();
  };
  sd.onclick=()=>show(false);apuMode.onclick=()=>show(true);
  root.onmousedown=e=>{if(e.target.closest('button'))e.preventDefault();};
  window.addEventListener('keydown',e=>{
    if(root.closest('[hidden]')||e.repeat||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||
      e.target.isContentEditable||e.target.closest?.('input,select,textarea,dialog')||!layout)return;
    const char=e.code.replace(/^(Key|Digit)/,'').toLowerCase();
    if(effects){if(pads.key(char))e.preventDefault();return;}
    const entry=layout.entries.find(n=>n.key===char);
    if(!entry)return;
    e.preventDefault();
    down(e.code,entry,get('[data-key="'+char+'"]'));
  });
  window.addEventListener('keyup',e=>up(e.code));
  window.addEventListener('blur',release);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)release();});
  return {show,release,currentAttack(){
    if(root.closest('[hidden]')||direct||effects||!editor?.note)return;
    if(editor.dirty)throw Error('Save or apply the table edits in Keyboard first.');
    return editor.object().attack;
  },transport(state){
    pads?.transport(state);
    busy=['Playing','Loading','Code'].includes(state);
    if(effects)return;
    if(root.closest('[hidden]')||!layout)return;
    if(state==='Paused'&&!direct)show(false,true);
    else refresh();
  }};
}
