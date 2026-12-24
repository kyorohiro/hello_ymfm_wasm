// SPDX-License-Identifier: BSD-3-Clause
// Exercise the real editor with an inert DOM; no browser or audio is created.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEditor} from './editor.js';
import {createDefaultPreset,waveShape} from './preset.js';

class Element {
  constructor(doc,tag='div'){
    Object.assign(this,{ownerDocument:doc,tagName:tag.toUpperCase(),children:[],style:{},dataset:{},attributes:{},listeners:new Map(),value:'',textContent:'',disabled:false,hidden:false,checked:false,clientWidth:320,clientHeight:180});
    const classes=new Set();this.classList={add:(...v)=>v.forEach(x=>classes.add(x)),remove:(...v)=>v.forEach(x=>classes.delete(x)),contains:x=>classes.has(x)};
  }
  append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);this.value=nodes[0]?.value??'';}
  prepend(...nodes){for(const node of nodes)node.parentElement=this;this.children.unshift(...nodes);}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(node=>node!==this);this.parentElement=null;}
  setAttribute(key,value){this.attributes[key]=String(value);}removeAttribute(key){delete this.attributes[key];}getAttribute(key){return this.attributes[key]??null;}
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  async fire(type,extra={}){if(this.disabled&&['click','pointerdown','keydown'].includes(type))return;
    const event={target:this,button:0,pointerId:1,clientX:10,clientY:10,preventDefault(){this.defaultPrevented=true;},stopPropagation(){},...extra};
    for(const fn of this.listeners.get(type)??[])await fn(event);return event;
  }
  focus(){this.ownerDocument.activeElement=this;}blur(){if(this.ownerDocument.activeElement===this)this.ownerDocument.activeElement=null;}
  setPointerCapture(id){this.capture=id;}hasPointerCapture(id){return this.capture===id;}releasePointerCapture(){this.capture=null;}
  querySelectorAll(selector){return walk(this).slice(1).filter(node=>selector==='button'&&node.tagName==='BUTTON');}
  getContext(){return null;}getBoundingClientRect(){return{left:0,top:0,width:320,height:180};}
}
const walk=node=>[node,...node.children.flatMap(walk)];
function fixture(t,options={}){
  const doc={activeElement:null},root=new Element(doc),changes=[],errors=[];
  doc.defaultView=new Element(doc);doc.createElement=tag=>new Element(doc,tag);doc.getElementById=id=>walk(root).find(node=>node.id===id);
  const editor=createEditor({root,...options,onChange:value=>changes.push(value),onError:error=>errors.push(error)});t.after(()=>editor.dispose());
  return{editor,root,changes,errors,get:id=>doc.getElementById(id),choice:(id,value)=>walk(root).find(node=>node.dataset.choiceFor===id&&node.dataset.choiceValue===value),step:(id,delta)=>walk(root).find(node=>node.dataset.stepperFor===id&&node.dataset.stepperDelta===String(delta))};
}
const live=(channel=0,extra={})=>({physical:true,readOnly:false,origin:'VGM',channel,waveKnown:true,lfoWaveKnown:true,unknownFields:[],...extra});

test('Live highlight bindings cache hardware scalar controls and card visibility without layout or source edits',t=>{
  const f=fixture(t),controls=f.editor.getLiveHighlightControls(),preset=createDefaultPreset();
  assert.equal(controls.length,15);assert.equal(new Set(controls.map(control=>control.element)).size,15);
  assert(controls.every(control=>control.element.classList.contains('huc-live-value')));
  assert(!controls.some(control=>/^(dda|envelope)|wave/.test(control.path)));
  for(const node of walk(f.root))node.getBoundingClientRect=()=>assert.fail('Highlight must not read layout');
  const byPath=path=>controls.find(control=>control.path===path);
  assert.equal(byPath('source').read(preset),'wave');assert.equal(byPath('volume').read(preset),24);
  assert.equal(byPath('lfo.enabled').element,f.get('lfoEnabled').parentElement);
  assert.equal(byPath('noise.frequency').available(),false);
  assert.equal(byPath('volume').available(),true);
  f.get('levelSection').open=false;assert.equal(byPath('volume').available(),false);
  f.get('levelSection').open=true;preset.source='noise';f.editor.update(preset,live(4));
  assert.equal(byPath('noise.frequency').available(),true);assert.equal(byPath('source').read(preset),'noise');
  const next=f.editor.getLiveHighlightControls();assert.deepEqual(next.map(control=>control.element),controls.map(control=>control.element));
  assert(controls.every(control=>['number','boolean','string'].includes(typeof control.read(preset))));
  assert.equal(f.changes.length,0);assert.equal(f.errors.length,0);
});

test('LFO Off keeps the schema fallback depth outside hardware highlighting',t=>{
  const f=fixture(t),controls=f.editor.getLiveHighlightControls(),preset=createDefaultPreset();
  const depth=controls.find(control=>control.path==='lfo.depth'),enabled=controls.find(control=>control.path==='lfo.enabled');
  preset.lfo.enabled=true;preset.lfo.depth=3;f.editor.update(preset,live());
  assert.equal(depth.available(),true);assert.equal(depth.read(preset),3);
  preset.lfo.enabled=false;preset.lfo.depth=1;f.editor.update(preset,live());
  assert.equal(depth.available(),false);assert.equal(enabled.available(),true);assert.equal(enabled.read(preset),false);
  preset.lfo.enabled=true;f.editor.update(preset,live());assert.equal(depth.available(),true);
  assert.equal(f.changes.length,0);
});

test('playing VGM keeps hardware controls editable while software Envelope, PCM source and follow-mode remain unavailable',async t=>{
  const f=fixture(t),preset=createDefaultPreset();preset.lfo.enabled=true;f.editor.update(preset,live());
  assert.equal(f.step('volume',1).disabled,false);assert.equal(f.get('envelopeEnabled').disabled,true);
  assert(f.get('lfoMode').querySelectorAll('button').every(button=>button.disabled));
  assert.equal(f.choice('source','dda').disabled,true);assert.equal(f.choice('source','noise').disabled,true);
  await f.step('volume',1).fire('click');assert.equal(f.changes.at(-1).volume,preset.volume+1);
  f.editor.update(preset,{physical:true,origin:'Code',channel:0});
  assert.equal(f.get('envelopeEnabled').disabled,false);assert.equal(f.choice('source','dda').disabled,false);
  assert.equal(f.errors.length,0);
});

test('source keyboard navigation skips unsupported live DDA and early-channel Noise choices',async t=>{
  const f=fixture(t),preset=createDefaultPreset();f.editor.update(preset,live(0));
  await f.get('source').fire('keydown',{key:'End'});assert.equal(f.changes.length,0,'CH1 cannot navigate into Noise or DDA');
  f.editor.update(preset,live(4));await f.get('source').fire('keydown',{key:'End'});assert.equal(f.changes.at(-1).source,'noise');
  const dda=createDefaultPreset();dda.source='dda';f.editor.update(dda,live(4));
  assert.equal(f.choice('source','dda').disabled,true);assert.equal(f.choice('source','wave').tabIndex,0,'a readable DDA indicator does not remove keyboard access to valid source choices');
  await f.get('source').fire('keydown',{key:'Home'});assert.equal(f.changes.at(-1).source,'wave');assert.equal(f.errors.length,0);
});

test('Synth view keeps its software controls and source choices while a VGM is playing',async t=>{
  const f=fixture(t),preset=createDefaultPreset();
  f.editor.update(preset,live(0));assert.equal(f.get('envelopeEnabled').disabled,true);
  f.editor.update(preset,live(null,{physical:false}));
  assert.equal(f.get('envelopeEnabled').disabled,false);assert.equal(f.choice('source','noise').disabled,false);assert.equal(f.choice('source','dda').disabled,false);
  preset.source='dda';f.editor.update(preset,live(0));assert.equal(f.get('loadDdaAudio').parentElement.hidden,true);
  f.editor.update(preset,live(null,{physical:false}));assert.equal(f.get('loadDdaAudio').parentElement.hidden,false);assert.equal(f.get('ddaLoadStatus').hidden,false);
  await f.get('envelopeEnabled').fire('change');assert.equal(f.errors.length,0);
});

test('unknown live fields stay disabled and unknown Wave RAM cannot be filled by a partial mouse stroke',async t=>{
  const f=fixture(t),preset=createDefaultPreset();preset.wave.fill(0);f.editor.update(preset,live(0,{waveKnown:false,unknownFields:['volume','pan.left','pan.right']}));
  assert.equal(f.step('volume',1).disabled,true);assert.equal(f.get('volume').textContent,'—');assert.equal(f.step('panLeft',1).disabled,true);
  await f.get('waveCanvas').fire('pointerdown');await f.get('waveCanvas').fire('pointerup');assert.equal(f.changes.length,0);
  await walk(f.root).find(node=>node.dataset.waveShape==='sine').fire('click');assert.deepEqual(f.changes.at(-1).wave,waveShape('sine'),'an explicit complete replacement is allowed');
  f.editor.update(preset,live(0,{readOnly:true}));assert.equal(f.step('volume',1).disabled,true);assert(walk(f.root).filter(node=>node.dataset.waveShape).every(node=>node.disabled));assert.equal(f.errors.length,0);
});

test('Pointer release is the default and Immediate limits uploads while retaining the last point',async t=>{
  const f=fixture(t),canvas=f.get('waveCanvas');
  f.editor.update(createDefaultPreset());
  assert.equal(f.choice('waveTiming','release').getAttribute('aria-checked'),'true');
  await canvas.fire('pointerdown',{clientX:25,clientY:18});
  await canvas.fire('pointermove',{clientX:100,clientY:18});
  assert.equal(f.changes.length,0);
  await canvas.fire('pointerup',{clientX:295,clientY:18});
  assert.equal(f.changes.length,1);assert.equal(f.changes[0].wave[31],31);
  await f.choice('waveTiming','immediate').fire('click');
  await canvas.fire('pointerdown',{clientX:25,clientY:155,timeStamp:0});
  assert.equal(f.changes.length,2);
  for(let n=1;n<50;n++)await canvas.fire('pointermove',{clientX:25+n,clientY:155,timeStamp:n});
  assert.equal(f.changes.length,2);
  await canvas.fire('pointermove',{clientX:150,clientY:155,timeStamp:50});
  assert.equal(f.changes.length,3);
  await canvas.fire('pointerup',{clientX:295,clientY:155,timeStamp:51});
  assert.equal(f.changes.length,4);assert(f.changes.at(-1).wave.every(x=>x===0));
  assert.equal(f.changes[1].wave[31],31);assert.deepEqual(f.errors,[]);
});

test('Manual combines strokes, preserves other edits, supports Revert and isolates Main and LFO',async t=>{
  const f=fixture(t),canvas=f.get('waveCanvas'),p=createDefaultPreset();
  f.editor.update(p);
  await f.choice('waveTiming','apply').fire('click');
  const draw=async x=>{
    await canvas.fire('pointerdown',{clientX:x,clientY:18});
    await canvas.fire('pointerup',{clientX:x,clientY:18});
  };
  await draw(25);await draw(295);assert.equal(f.changes.length,0);
  await f.step('volume',-1).fire('click');assert.deepEqual(f.changes[0].wave,p.wave);
  await f.get('waveApply').fire('click');
  const applied=f.changes.at(-1);
  assert.equal(applied.volume,p.volume-1);assert.equal(applied.wave[0],31);assert.equal(applied.wave[31],31);
  await walk(f.root).find(n=>n.dataset.waveTarget==='lfo').fire('click');
  await draw(25);await f.get('waveRevert').fire('click');
  assert(f.get('waveApply').disabled);assert.equal(f.changes.length,2);
  await draw(295);await f.get('waveApply').fire('click');
  assert.deepEqual(f.changes.at(-1).wave,applied.wave);assert.equal(f.changes.at(-1).lfo.wave[31],31);
  assert.deepEqual(f.errors,[]);
});

test('a pending waveform or active stroke cannot follow physical channel switches',async t=>{
  const f=fixture(t),p=createDefaultPreset(),canvas=f.get('waveCanvas');
  f.editor.update(p,live(0));
  await f.choice('waveTiming','apply').fire('click');
  await canvas.fire('pointerdown');await canvas.fire('pointerup');assert(!f.get('waveApply').disabled);
  f.editor.update(p,live(1));assert(f.get('waveApply').disabled);
  await canvas.fire('pointerdown');f.editor.syncDrawingTarget(live(2));await canvas.fire('pointerup');
  assert(!f.editor.isInteracting());assert.equal(f.changes.length,0);assert.deepEqual(f.errors,[]);
});

test('PCM trim uses exclusive bounds, undo restores the selection and a cancelled drag changes nothing',async t=>{
  const {encodeDdaData,decodeDdaData}=await import('./dda_pcm.js');
  const f=fixture(t),p=createDefaultPreset();
  p.source='dda';p.dda.data=encodeDdaData([1,2,3,4,5,6,7,8]);f.editor.update(p);
  const canvas=f.get('ddaCanvas');
  assert.equal(f.get('ddaTrim').disabled,true);
  await canvas.fire('pointerdown',{clientX:27});
  await canvas.fire('pointermove',{clientX:96});
  assert.equal(f.get('ddaStart').textContent,'2');
  await canvas.fire('pointercancel');
  assert.equal(f.get('ddaStart').textContent,'0');
  await canvas.fire('pointerdown',{clientX:305});
  await canvas.fire('pointerup',{clientX:235});
  assert.equal(f.get('ddaEnd').textContent,'6');
  await f.step('ddaStart',1).fire('click');
  assert.equal(f.changes.length,0);
  await f.get('ddaTrim').fire('click');
  assert.deepEqual([...decodeDdaData(f.changes[0].dda.data)],[2,3,4,5,6]);
  await f.get('ddaUndo').fire('click');
  assert.deepEqual(f.changes[1],p);
  assert.equal(f.get('ddaStart').textContent,'1');
  assert.equal(f.get('ddaEnd').textContent,'6');
  await f.get('ddaFull').fire('click');
  assert.equal(f.get('ddaTrim').disabled,true);
});

test('PCM drawing interpolates five-bit codes on release and cannot affect a new or physical target',async t=>{
  const {encodeDdaData,decodeDdaData}=await import('./dda_pcm.js');
  const f=fixture(t),p=createDefaultPreset();
  p.source='dda';p.dda.data=encodeDdaData([4,4,4,4,4]);f.editor.update(p);
  const canvas=f.get('ddaCanvas');
  await f.get('ddaDraw').fire('click');
  await canvas.fire('pointerdown',{clientX:319,clientY:0});
  await canvas.fire('pointermove',{clientX:0,clientY:180});
  assert.equal(f.changes.length,0);
  await canvas.fire('pointerup',{clientX:0,clientY:180});
  assert.deepEqual([...decodeDdaData(f.changes[0].dda.data)],[0,8,16,23,31]);
  assert.deepEqual([...decodeDdaData(p.dda.data)],[4,4,4,4,4]);
  await canvas.fire('pointerdown');await canvas.fire('lostpointercapture');await canvas.fire('pointerup');
  await canvas.fire('pointerdown');f.editor.update(p);await canvas.fire('pointerup');
  assert.equal(f.get('ddaUndo').disabled,true);
  f.editor.update(p,live(2));assert(f.get('ddaTools').hidden);
  await canvas.fire('pointerdown');await canvas.fire('pointerup');
  assert.equal(f.changes.length,1);
});

test('DDA zoom keeps absolute sample positions, clips drawing and restores the viewport on undo',async t=>{
  const {encodeDdaData,decodeDdaData}=await import('./dda_pcm.js');
  const f=fixture(t),p=createDefaultPreset();
  p.source='dda';p.dda.data=encodeDdaData([1,2,3,4,5,6,7,8]);f.editor.update(p);
  const click=id=>f.get(id).fire('click'),visible=()=>f.get('ddaVisible').textContent;
  await click('ddaZoomIn');assert.equal(visible(),'2–5 / 8');
  const heads=walk(f.root).filter(el=>el.className==='huc-dda-head');
  f.editor.showDdaPositions([1,4,6]);
  assert.deepEqual(heads.map(el=>el.hidden),[true,false,true,true,true,true]);
  assert.equal(heads[1].style.left,'50%');
  await click('ddaDraw');
  const canvas=f.get('ddaCanvas');
  await canvas.fire('pointerdown',{clientX:0,clientY:0});
  await canvas.fire('pointerup',{clientX:320,clientY:0});
  assert.deepEqual([...decodeDdaData(f.changes[0].dda.data)],[1,2,31,31,31,31,7,8]);
  assert(heads.every(el=>el.hidden));
  await click('ddaUndo');assert.equal(visible(),'2–5 / 8');
  await click('ddaZoomIn');await click('ddaZoomIn');
  assert.equal(visible(),'3–3 / 8');
  await click('ddaPrev');assert.equal(visible(),'2–2 / 8');
  await click('ddaNext');assert.equal(visible(),'3–3 / 8');
  await click('ddaZoomFit');
  await f.step('ddaStart',1).fire('click');await click('ddaZoomSelection');
  assert.equal(visible(),'1–7 / 8');assert.equal(f.changes.length,2);
  await click('ddaTrim');assert.equal(visible(),'0–6 / 7');
  await click('ddaUndo');assert.equal(visible(),'1–7 / 8');
  assert.deepEqual(f.changes.at(-1),p);
});

test('DDA sample picker follows nested WAV changes and cancels a replaced source',async t=>{
  let refresh,signal,finish;
  const f=fixture(t,{onLoadAudio(file,options){
    assert.equal(file.name,'Test.WAV');assert.equal(options.projectWav,true);
    signal=options.signal;return new Promise(resolve=>{finish=resolve;});
  }});
  const preset=createDefaultPreset();preset.source='dda';f.editor.update(preset);
  const entries=['/other.wav','/samples/x.bin'].map(path=>({path,fileType:'binary'}));
  f.editor.connectSamples({
    listEntries:()=>entries,onDidChange(fn){refresh=fn;return ()=>{};},
    fs:{get:()=>({type:'binary',revision:1,data:Uint8Array.of(1)})}
  });
  const select=f.get('ddaSampleSelect'),button=f.get('ddaLoadSample');
  assert(button.disabled);
  entries.push({path:'/samples/nested/Test.WAV',fileType:'binary',revision:1});refresh();
  assert.equal(select.value,entries[2].path);assert(!button.disabled);
  const pending=button.fire('click');
  assert(!signal.aborted);
  entries[2].revision++;refresh();assert(signal.aborted);
  finish();await pending;
  assert.match(f.get('ddaLoadStatus').textContent,/Sample changed/);
  f.editor.update(preset,live(2));assert(button.disabled);assert(select.disabled);
  entries.pop();refresh();assert.equal(select.value,'');
  assert.deepEqual(f.changes,[]);
});
