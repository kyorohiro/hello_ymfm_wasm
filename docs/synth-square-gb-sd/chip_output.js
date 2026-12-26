// SPDX-License-Identifier: BSD-3-Clause
// Tap the scheduled output, never the future PCM being prepared by the renderer.
const inputs=new WeakMap();
const taps=new WeakMap();
export const chipOutput=context=>inputs.get(context)??context.destination;
function analyser(context){
  let tap=taps.get(context);
  if(!tap){
    tap=context.createAnalyser();
    tap.fftSize=2048;
    tap.connect(context.destination);
    taps.set(context,tap);
  }
  return tap;
}

// The chip exposes one stereo pair per instance. Keep the same writes and
// clock on every instance, isolating only its output with the APU mute mask.
export async function createChannelApu(create,live=true){
  const engines=[];
  try{
    for(let i=0;i<(live?4:1);i++)engines.push(await create());
  }catch(error){
    for(const engine of engines)engine.dispose();
    throw error;
  }
  return {
    outputs:engines.length*2,
    reset(muted=[]){
      engines.forEach((engine,i)=>{
        engine.reset();
        for(let ch=0;ch<4;ch++)engine.setChannelMuted(ch,live?ch!==i:!!muted[ch]);
      });
    },
    dispose(){for(const engine of engines)engine.dispose();},
    writeGameboyApu(r,v){for(const engine of engines)engine.writeGameboyApu(r,v);},
    render(buffer,count,start){
      engines.forEach((engine,i)=>{
        const {left,right}=engine.processFrames(count);
        buffer.copyToChannel(left,i*2,start);
        buffer.copyToChannel(right,i*2+1,start);
      });
    }
  };
}

// Both workspaces share one post-render mixer, including pre-rendered notes.
export function bindMixer(changeMode){
  const master=document.getElementById('masterVolume');
  const panels=[...document.querySelectorAll('.gbMixer')];
  const channels=['CH1 · Pulse + Sweep','CH2 · Pulse','CH3 · Wave','CH4 · Noise'];
  const muted=channels.map(()=>false);
  const settings=[...document.querySelectorAll('.gbSetting')];
  let gb=28,bus,output,gains=[],splitter,live=false;
  const preference='square-gb-sd.live-mute';
  try{live=localStorage.getItem(preference)==='true';}catch{}
  function syncMode(){
    const busy=['transport','projectTransport'].some(id=>
      ['Loading','Playing','Paused'].includes(document.getElementById(id).dataset.state));
    for(const panel of settings){
      panel.querySelectorAll('button').forEach((b,i)=>{
        b.disabled=busy;
        b.setAttribute('aria-pressed',String(Boolean(i)===live));
      });
      panel.querySelector('small').hidden=!busy;
    }
    for(const panel of panels){
      panel.querySelectorAll('button').forEach(b=>b.disabled=busy&&!live);
      panel.querySelector('small').hidden=live;
    }
  }
  for(const panel of settings){
    panel.innerHTML=`<div class="row">GB rendering
      <div class="modeSwitch"><button>Stereo</button><button>Live CH mute</button></div></div>
      <p>Stereo uses less CPU and memory. Set channel mutes before Play.</p>
      <p>Live CH mute renders four stereo pairs so you can mute channels during playback.</p>
      <small>Stop playback to switch modes.</small>`;
    panel.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
      if(live===Boolean(i))return;
      live=Boolean(i);
      try{localStorage.setItem(preference,String(live));}catch{}
      changeMode();
      if(bus)inputs.set(bus.context,live?splitter:bus);
      syncMode();
    });
  }
  const observer=new MutationObserver(syncMode);
  for(const id of ['transport','projectTransport'])
    observer.observe(document.getElementById(id),{attributeFilter:['data-state']});
  function ramp(node,value){
    if(!node)return;
    const param=node.gain,now=node.context.currentTime;
    if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(now);
    else{
      const current=param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(current,now);
    }
    param.linearRampToValueAtTime(value/100,now+.01);
  }
  function display(input,value){
    input.value=value;
    input.nextElementSibling.value=value+'%';
    input.setAttribute('aria-valuetext',value+'%');
    input.dataset.boost=String(value>100);
  }
  function update(){
    for(const panel of panels){
      display(panel.querySelector('input'),gb);
      panel.querySelectorAll('button').forEach((button,i)=>button.setAttribute('aria-pressed',String(muted[i])));
    }
    ramp(bus,gb);
    gains.forEach((gain,i)=>ramp(gain,muted[i]?0:100));
  }
  for(const panel of panels){
    const id=panel.id+'Volume';
    panel.innerHTML=`<div class="row"><label class="volumeControl">GB APU
      <input type="range" id="${id}" min="0" max="380" aria-label="GB volume"><output for="${id}"></output>
      </label></div>
      <small>Set mutes before Play. For live control, choose Setting → Live CH mute.</small>
      ${channels.map(label=>`<div class="row"><span>${label}</span><button aria-label="Mute ${label}">Mute</button></div>`).join('')}`;
    const input=panel.querySelector('input');
    input.oninput=()=>{gb=input.valueAsNumber;update();};
    input.onchange=()=>input.blur();
    panel.querySelectorAll('button').forEach((button,i)=>{
      button.onclick=()=>{muted[i]=!muted[i];update();};
    });
  }
  master.oninput=()=>{
    display(master,master.valueAsNumber);
    ramp(output,master.valueAsNumber);
  };
  master.onchange=()=>master.blur();
  display(master,master.valueAsNumber);
  update();
  syncMode();
  function connect(context){
    bus=context.createGain();
    output=context.createGain();
    bus.gain.value=gb/100;
    output.gain.value=master.valueAsNumber/100;
    bus.connect(output);
    output.connect(analyser(context));
    splitter=context.createChannelSplitter(8);
    gains=channels.map((_,i)=>{
      const pair=context.createChannelMerger(2),gain=context.createGain();
      splitter.connect(pair,i*2,0);
      splitter.connect(pair,i*2+1,1);
      gain.gain.value=muted[i]?0:1;
      pair.connect(gain);
      gain.connect(bus);
      return gain;
    });
    inputs.set(context,live?splitter:bus);
  }
  return {connect,muted,get live(){return live;}};
}

export function bindOutput(root){
  const panel=document.createElement('details');
  panel.open=true;
  panel.innerHTML='<summary>Output</summary><div><button aria-pressed="true">Waveform</button><button aria-pressed="false">Spectrum</button></div><canvas width="960" height="112" aria-label="Mixed audio output"></canvas>';
  panel.className='chipOutput';
  root.prepend(panel);
  const buttons=panel.querySelectorAll('button'),ctx=panel.querySelector('canvas').getContext('2d');
  let spectrum=false,visible=false,tap,animation;
  const samples=new Float32Array(1024),bins=new Uint8Array(1024);
  function draw(){
    cancelAnimationFrame(animation);
    if(!visible||!panel.open||root.closest('[hidden]'))return;
    ctx.clearRect(0,0,960,112);
    ctx.fillStyle=ctx.strokeStyle='#99e2bf';
    if(spectrum){
      tap?.getByteFrequencyData(bins);
      let from=1;
      for(let i=0;i<96;i++){
        const end=Math.round(2**(10*(i+1)/96));
        let peak=0;
        for(let j=from;j<=Math.min(1023,end);j++)peak=Math.max(peak,bins[j]);
        ctx.fillRect(10*i,112,8,-peak*110/255);
        from=end;
      }
    }else{
      tap?.getFloatTimeDomainData(samples);
      ctx.beginPath();
      for(let i=0;i<960;i++)ctx.lineTo(i,56-55*samples[i]);
      ctx.stroke();
    }
    if(tap)animation=requestAnimationFrame(draw);
  }
  buttons.forEach((button,i)=>button.onclick=()=>{
    spectrum=!!i;
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
    draw();
  });
  panel.ontoggle=draw;
  return context=>{
    visible=true;
    if(context)tap=analyser(context);
    draw();
  };
}
