import {getOperatorEnvelopeGeometry} from './synth_envelope.js';

// Each column describes a written chip setting or an observed output.
const columns={
  ym2151:['Voice','Gate','Pitch','Alg','FB','Pan'],
  ym2203:['Voice','Gate','Block / F-num','Alg','FB'],
  ym2612:['Voice','Gate','Block / F-num','Alg','FB','Pan'],
  psg:['Voice','State','Period / clock','Frequency','Att.'],
  pcm:['Voice','State','Start','Loop','Step','Volume','Pan L / R'],
  cdda:['Output','Transport','Track','Mixer'],
  pwm:['Output','Peak','Mixer'],
};
const counts={ym2151:8,ym2203:3,ym2612:6,psg:4,pcm:8,cdda:1,pwm:2};
const address=n=>'$'+n.toString(16).padStart(4,'0').toUpperCase();

function channelRow(chip,index,snapshot){
  const voice=snapshot?.channels[index];
  const name=chip==='psg'?(index===3?'Noise':`Tone ${index+1}`):`CH${index+1}`;
  if(!voice)return [name];
  if(chip==='ym2151'){
    const pan=(voice.pan.left?'L':'')+(voice.pan.right?'R':'') || 'Mute';
    return [name,voice.active?'On':'Off',voice.frequency.toFixed(1)+' Hz',voice.algorithm,voice.feedback,pan];
  }
  if(chip==='ym2612'||chip==='ym2203'){
    const preset=voice.preset;
    const mode=index===5&&snapshot.dacEnabled?'DAC':index===2&&snapshot.csmEnabled?'CSM':voice.gate?'On':'Off';
    const row=[name,mode,`${voice.block} / ${voice.fnum}`,preset.algorithm,preset.feedback];
    if(chip!=='ym2203')row.push((preset.pan.left?'L':'')+(preset.pan.right?'R':'')||'Mute');
    return row;
  }
  if(chip==='psg')return [name,voice.active?'On':'Off',index===3?`${voice.preset.noiseType} · ${voice.preset.noiseRate}`:voice.period,
    Number.isFinite(voice.frequencyHz)?voice.frequencyHz.toFixed(1)+' Hz':'—',voice.attenuation];
  return [name,voice.active?'On':'Off',address(voice.start),address(voice.loopStart),voice.step,voice.volume,`${voice.panLeft} / ${voice.panRight}`];
}

const operatorFields=['dt','multi','tl','rs','ar','am','d1r','d2r','sl','rr','ssg'];
const colors=['#f2c078','#ff93bc','#9dff9b','#89b7ff'];

function makeCanvas(cell,width,height,label){
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;canvas.setAttribute('aria-label',label);
  cell.append(canvas);
  return canvas;
}

function fmDetail(container,index,routes,chip){
  const opm = chip === 'ym2151';
  const parameters = opm ? ['dt1','dt2','mul','tl','ks','ar','am','d1r','d2r','d1l','rr'] : chip === 'ym2203' ? operatorFields.filter(name => name !== 'am') : operatorFields;
  const routing = routes ? document.createElement('div') : null;
  if (routing) {
    routing.className = 'overview-routing';
    container.before(routing);
  }
  const canvas=makeCanvas(container,176,82,`CH${index+1} operator envelope guides`);
  const ctx=canvas.getContext('2d');
  const table=document.createElement('table');
  container.append(table);
  const head=table.createTHead().insertRow();
  for(const name of ['op',...parameters]){
    const th=document.createElement('th');
    th.textContent=name.toUpperCase();head.append(th);
  }
  const body=table.createTBody();
  const fields=colors.map((color,i)=>{
    const tr=body.insertRow(),op=tr.insertCell();
    op.textContent='OP'+(i+1);op.style.setProperty('--op-color',color);op.style.color='var(--op-ink, var(--op-color))';
    return parameters.map(()=>tr.insertCell());
  });
  let pitchColumns;
  function updatePitchColumns(pitches) {
    if (!pitches && !pitchColumns) return;
    if (!pitchColumns) {
      const headings = ['BLOCK','F-NUM'].map(title => {
        const th = document.createElement('th');
        th.textContent = title;
        head.append(th);
        return th;
      });
      const cells = Array.from(body.rows, row => [row.insertCell(),row.insertCell()]);
      pitchColumns = {headings,cells};
    }
    for (const heading of pitchColumns.headings) heading.hidden = !pitches;
    pitchColumns.cells.forEach(([block,fnum],i) => {
      block.hidden = fnum.hidden = !pitches;
      if (pitches) {
        if (block.textContent !== String(pitches[i].block)) block.textContent = pitches[i].block;
        if (fnum.textContent !== String(pitches[i].fnum)) fnum.textContent = pitches[i].fnum;
      }
    });
  }
  let previousMask;
  let previousOps;
  return snapshot=>{
    const voice=snapshot?.channels[index];
    if (routing) {
      const formula = routes[opm ? voice?.algorithm : voice?.preset.algorithm] ?? '';
      if (routing.textContent !== formula) routing.textContent = formula;
    }
    const mask = opm ? voice?.keyMask : voice?.writtenKeyMask;
    if (mask !== previousMask) {
      for (let i = 0; i < 4; i++) {
        const label = body.rows[i].cells[0];
        const on = Boolean(mask & (1 << i));
        label.classList.toggle('operator-key-on', on);
        if (mask == null) {
          label.removeAttribute('title');
          label.removeAttribute('aria-label');
        } else {
          label.title = on ? 'Key on' : 'Key off';
          label.setAttribute('aria-label', label.textContent + ' · ' + label.title);
        }
      }
      previousMask = mask;
    }
    if (index === 2) updatePitchColumns(voice?.operatorPitches);
    const ops=opm ? voice?.operators : voice?.preset.operators;
    if(ops&&ops===previousOps)return;
    previousOps=ops;
    let redraw=false;
    fields.forEach((cells,i)=>cells.forEach((cell,j)=>{
      const value=ops?.[opm ? i : i+1]?.[parameters[j]];
      const text=value==null?'—':typeof value==='boolean'?(value?'On':'Off'):String(value);
      if(cell.textContent!==text){cell.textContent=text;redraw=true;}
    }));
    if(!redraw)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if(!ops)return;
    colors.forEach((color,i)=>{
      const geometry=getOperatorEnvelopeGeometry({width:canvas.width,height:canvas.height,settings:opm ? {...ops[i],sl:ops[i].d1l} : ops[i+1]});
      if(!geometry)return;
      ctx.beginPath();
      geometry.points.forEach(({x,y},j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.strokeStyle=color;ctx.stroke();
    });
  };
}

function pcmDetail(container,index){
  const canvas=makeCanvas(container,200,48,`CH${index+1} source sample`);
  const ctx=canvas.getContext('2d');
  let previousRam,previousKnown,previousStart;
  return snapshot=>{
    const start=snapshot?.channels[index]?.start,ram=snapshot?.ram,known=snapshot?.known;
    if(previousRam===ram&&previousKnown===known&&previousStart===start)return;
    previousRam=ram;previousKnown=known;previousStart=start;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if(!ram||!known||!Number.isInteger(start))return;
    let length=0;
    while(length<ram.length){
      const addr=(start+length)&0xffff;
      if(!known[addr]||ram[addr]===255)break;
      length++;
    }
    if(!length)return;
    const mid=canvas.height/2;
    ctx.strokeStyle='#83c8e6';ctx.beginPath();
    for(let x=0;x<canvas.width;x++){
      const first=Math.floor(x*length/canvas.width);
      const end=Math.max(first+1,Math.floor((x+1)*length/canvas.width));
      let low=127,high=-127;
      for(let i=first;i<end;i++){
        const byte=ram[(start+i)&0xffff],value=(byte&127)*(byte&128?1:-1);
        low=Math.min(low,value);high=Math.max(high,value);
      }
      ctx.moveTo(x+.5,mid-high*(mid-1)/127);
      ctx.lineTo(x+.5,mid-low*(mid-1)/127+1);
    }
    ctx.stroke();
  };
}

export function createChannelOverview(root, fmRoutes, onSelect){
  let currentChip,currentLayout,rows,details;
  return function render(chip,snapshot,outputRows){
    const slots = snapshot?.physicalChannels;
    const layout = slots?.join(',');
    if(currentChip!==chip || currentLayout!==layout){
      details=[];
      const fm = chip==='ym2151'||chip==='ym2612'||chip==='ym2203';
      if(fm||chip==='pcm'){
        const grid=document.createElement('div');
        grid.className='overview-grid';
        rows=Array.from({length:slots?.length ?? counts[chip]},(_,row)=>{
          const index = slots?.[row] ?? row;
          const card=document.createElement('section'),header=document.createElement(onSelect?'div':'header'),body=document.createElement('div');
          card.className='overview-card';body.className='overview-detail';
          card.setAttribute('aria-label',`CH${index+1}`);
          const cells=columns[chip].map((title,i)=>{
            const group=document.createElement('span'),value=document.createElement(i===0?'strong':'b');
            if(i)group.append(title+' ');
            group.append(value);header.append(group);
            return value;
          });
          if (onSelect) {
            header.className='overview-heading';
            const button=document.createElement('button');
            button.type='button';button.dataset.overviewChannel=String(index);
            button.setAttribute('aria-label','Select CH'+(index+1));
            cells[0].replaceWith(button);cells[0]=button;
            button.onclick=()=>onSelect(index);
          }
          card.append(header,body);grid.append(card);
          details.push(fm?fmDetail(body,index,fmRoutes,chip):pcmDetail(body,index));
          return cells;
        });
        root.replaceChildren(grid);
      }else{
        const table=document.createElement('table'),head=table.createTHead().insertRow();
        table.setAttribute('aria-label','All channel states');
        for(const title of columns[chip]){
          const th=document.createElement('th');th.scope='col';th.textContent=title;head.append(th);
        }
        const body=table.createTBody();
        rows=Array.from({length:counts[chip]},()=>{
          const row=body.insertRow();
          return columns[chip].map(()=>row.insertCell());
        });
        root.replaceChildren(table);
      }
      currentChip=chip;
      currentLayout=layout;
    }
    rows.forEach((cells,i)=>{
      details[i]?.(snapshot);
      const values=outputRows?.[i]??channelRow(chip,slots?.[i] ?? i,snapshot);
      cells.forEach((cell,col)=>{
        const value=String(values[col]??'—');
        if(cell.textContent!==value)cell.textContent=value;
      });
    });
  };
}
