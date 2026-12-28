// SPDX-License-Identifier: BSD-3-Clause
import {createParamControl} from '../synth/synth_controls.js';
import {createOperatorEnvelopeView} from '../synth/synth_operator_envelope.js';
import {mountPreview} from './voice_preview.js';
import {commonFields,operatorFields} from './voice.js';

const routes=[
  '1 → 2 → 3 → 4', '(1 + 2) → 3 → 4', '(1 + (2 → 3)) → 4',
  '((1 → 2) + 3) → 4', '(1 → 2) + (3 → 4)', '1 → (2 + 3 + 4)',
  '(1 → 2) + 3 + 4', '1 + 2 + 3 + 4'
];

export function mountVoice(root,{state,edit,bytes},onDraft,options) {
  const preview=mountPreview(root,bytes,options);
  const controls=new Map();
  const route=root.querySelector('[data-route]');
  function showRoute() {
    route.textContent='OP routing · '+routes[state[0].algorithm]+' → OUT';
  }
  function update(op,patch) {
    let text;
    for(const [key,value] of Object.entries(patch)) {
      text=edit(op,key,Number(value));
      controls.get(op+key).updateVisual(value);
    }
    showRoute();
    envelope.invalidate();
    onDraft(text);
    preview.refresh();
  }
  function populate(parent,fields,op) {
    for(const [key,[,,max]] of Object.entries(fields)) {
      const name=op?key.toUpperCase():key[0].toUpperCase()+key.slice(1);
      const control=createParamControl({
        label:name,min:0,max,step:1,value:state[op][key],booleanMode:key==='am',
        wheelAdjust:false,onChange:value=>update(op,{[key]:value})
      });
      const label=(op?'OP'+op+' ':'')+name;
      const value=control.element.querySelector('.param-value');
      value.setAttribute('aria-label',label);
      if(key==='am') {
        // The shared toggle handles pointerdown. Also support keyboard activation.
        value.onclick=event=>{ if(event.detail===0) update(op,{am:!state[op].am}); };
      }
      control.element.querySelectorAll('.param-button').forEach((button,i)=>
        button.setAttribute('aria-label',(i?'Increase ':'Decrease ')+label));
      controls.set(op+key,control);
      parent.append(control.element);
    }
  }
  const common=root.querySelector('[data-common]');
  const rows=root.querySelector('[data-operators]');
  common.replaceChildren();
  rows.replaceChildren();
  populate(common,commonFields,0);
  showRoute();
  for(let op=1;op<=4;op++) {
    const row=document.createElement('div');
    const selector=document.createElement('strong');
    selector.textContent='OP'+op;
    row.append(selector);
    populate(row,operatorFields,op);
    rows.append(row);
  }
  const envelope=createOperatorEnvelopeView({
    root,getOperators:()=>state,onEdit:update,isOpen:()=>!root.hidden
  });
  envelope.setVisible(true);
  const dispose=()=>{preview.dispose(); envelope.dispose();};
  dispose.stop=preview.stop;
  return dispose;
}
