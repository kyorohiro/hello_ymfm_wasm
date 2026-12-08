// FM2612 Synth: a VGM and a person write to the same reference RF5C164 PCM.
// Self-authored fixtures only. Every destination is intercepted before app JS
// at gain zero; Chromium is additionally launched with --mute-audio.
const {selectSynthChannel,copySynthChannel,setSynthLive}=require('./synth_channel_browser_helpers.cjs');
const {samplePcmReferenceTiming,createPcmReferenceTools,pcmCaptureWorkletSource,installPcmWindowAudit,renderPcmScheduledWindow}=require('./synth_pcm_reference_timing.cjs');
const pcmReferenceTools=createPcmReferenceTools();
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http'),path=require('node:path');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url'),{tmpdir}=require('node:os');
const {chromium,webkit}=require('playwright');
const repository=path.resolve(__dirname,'..'),config={root:path.join(repository,'docs'),entry:'/synth/index.html',engines:'chromium,webkit',
  out:path.join(tmpdir(),'fm2612-synth-pcm-song-manual-browser.json'),screenshots:path.join(tmpdir(),'fm2612-synth-pcm-song-manual-browser')};
for(const argument of process.argv.slice(2)){const match=/^--(root|entry|engines|out|screenshots)=(.+)$/.exec(argument);assert(match,'Unknown argument '+argument);config[match[1]]=match[2];}
config.root=path.resolve(config.root);assert(config.entry.startsWith('/')&&!/[?#]/.test(config.entry));
const engines=config.engines.split(',');assert(engines.length&&engines.every(name=>['chromium','webkit'].includes(name)));
const CLOCK=7670454,RF_CLOCK=12500000,RATE=53267,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const served=new Map(),missing=[],external=[],httpErrors=[],blockedMonaco=[],results=[];
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
async function until(predicate,label,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(await predicate())return;await wait(25);}throw Error('Timeout: '+label);}
const ready=page=>page.waitForFunction(()=>document.querySelector('.synth-editor')?.getAttribute('aria-busy')==='false');

function installSilentAudit(){
  const connect=AudioNode.prototype.connect,Context=window.AudioContext??window.webkitAudioContext,Worklet=window.AudioWorkletNode,post=MessagePort.prototype.postMessage,start=AudioBufferSourceNode.prototype.start,disconnect=AudioNode.prototype.disconnect;
  const contexts=[],worklets=[],meters=[],commands=[],schedules=[],connections=new WeakMap();let graphConnections=0,graphDisconnections=0;
  window.AudioContext=class extends Context{constructor(...args){super(...args);contexts.push(this);}};
  if(window.webkitAudioContext)window.webkitAudioContext=window.AudioContext;
  window.AudioWorkletNode=class extends Worklet{constructor(context,name,...args){super(context,name,...args);worklets.push(name);}};
  AudioBufferSourceNode.prototype.start=function(when=0,offset=0,...args){
    if(typeof this.context.startRendering!=='function'){schedules.push({when,offset,contextTime:this.context.currentTime,frames:this.buffer?.length??0,sampleRate:this.buffer?.sampleRate??0});if(schedules.length>256)schedules.shift();}return start.call(this,when,offset,...args);
  };
  MessagePort.prototype.postMessage=function(data,...args){for(const command of Array.isArray(data)?data:[data])if(command?.type==='write'||command?.method)commands.push({port:command.port,register:command.register,value:command.value,method:command.method,args:command.method==='loadMemory'?[command.args?.[0]?.length,command.args?.[1]]:command.args});if(commands.length>15000)commands.splice(0,commands.length-15000);return post.call(this,data,...args);};
  AudioNode.prototype.connect=function(destination,...args){
    if(destination&&typeof destination==='object'){let edges=connections.get(this);if(!edges){edges=new Set();connections.set(this,edges);}edges.add(destination);graphConnections++;}
    if(destination!==this.context.destination)return connect.call(this,destination,...args);
    const split=this.context.createChannelSplitter(2),left=this.context.createAnalyser(),right=this.context.createAnalyser(),mute=this.context.createGain();left.fftSize=right.fftSize=8192;mute.gain.value=0;
    connect.call(this,split,...args);connect.call(split,left,0);connect.call(split,right,1);connect.call(left,mute);connect.call(right,mute);connect.call(mute,destination);meters.push({source:this,destination,active:true,left,right,mute});return destination;
  };
  AudioNode.prototype.disconnect=function(...args){const result=disconnect.apply(this,args);graphDisconnections++;for(const meter of meters)if(meter.source===this&&(!args.length||args[0]===meter.destination||typeof args[0]==='number'))meter.active=false;if(!args.length)connections.delete(this);else if(args[0]&&typeof args[0]==='object')connections.get(this)?.delete(args[0]);else connections.delete(this);return result;};
  const sample=analyser=>{const values=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(values);let sum=0,squares=0,peak=0;for(const value of values){sum+=value;squares+=value*value;peak=Math.max(peak,Math.abs(value));}const mean=sum/values.length;return{finite:values.every(Number.isFinite),peak,mean,acRms:Math.sqrt(Math.max(0,squares/values.length-mean*mean))};};
  window.__pcmManualOutput={primitives:()=>({connect,start,disconnect}),connections:()=>connections,meterNodes:()=>meters,drain:()=>commands.splice(0),schedules:()=>schedules.slice(),graph:()=>({contexts:contexts.length,worklets:worklets.slice(),destinations:meters.length,graphConnections,graphDisconnections,muted:meters.every(item=>item.mute.gain.value===0)}),read(){return meters.map(({source,left,right,mute})=>{const l=sample(left),r=sample(right);return{sampleRate:source.context.sampleRate,contextTime:source.context.currentTime,windowFrames:left.fftSize,state:source.context.state,muted:mute.gain.value===0,finite:l.finite&&r.finite,peak:Math.max(l.peak,r.peak),acRms:Math.sqrt((l.acRms*l.acRms+r.acRms*r.acRms)/2),left:l,right:r};}).sort((a,b)=>b.acRms-a.acRms);}};
}

// Audit the actual native reference engine without another renderer or a RAM
// readback API. The observed register writes are those reaching its native core.
async function installReferenceAudit(page){await page.evaluate(async()=>{
  const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/\/genesisaudioengine\.js(?:\?|$)/.test(name));if(!url)throw Error('GenesisAudioEngine module missing');
  const {GenesisAudioEngine}=await import(url),prototype=GenesisAudioEngine.prototype,records=[],entries=new WeakMap();let next=0;
  const empty=()=>({selected:0,bank:0,enabled:false,mask:255,control:0,channels:Array.from({length:8},()=>Array(7).fill(0))});
  function entry(engine){let item=entries.get(engine);if(!item){item={id:++next,closed:false,resets:0,frames:0,sampleRate:engine.sampleRate(),processCalls:0,finite:true,rf:empty(),ram:new Uint8Array(65536),known:new Uint8Array(65536),memoryWrites:0,ramRevision:0,ramHash:null,writes:[],fmWrites:[],left:[],right:[]};entries.set(engine,item);records.push(item);}return item;}
  const write=prototype.writeRf5c164,memory=prototype.writeRf5c164Memory,load=prototype.loadRf5c164Memory,fm=prototype.writeYm2612,reset=prototype.reset,process=prototype.processFrames,dispose=prototype.dispose;
  prototype.writeRf5c164=function(register,value){const item=entry(this),result=write.call(this,register,value),rf=item.rf;if(register<7)rf.channels[rf.selected][register]=value;else if(register===7){rf.enabled=Boolean(value&128);rf.control=value;if(value&64)rf.selected=value&7;else rf.bank=(value&15)<<12;}else rf.mask=value;item.writes.push({frame:item.frames,register,value,selected:rf.selected,bank:rf.bank});if(item.writes.length>20000)item.writes.shift();return result;};
  const put=(item,address,bytes)=>{item.ram.set(bytes,address);item.known.fill(1,address,address+bytes.length);item.memoryWrites+=bytes.length;item.ramRevision++;item.ramHash=null;};
  prototype.writeRf5c164Memory=function(offset,value){const item=entry(this),result=memory.call(this,offset,value);put(item,item.rf.bank|offset,[value]);return result;};
  prototype.loadRf5c164Memory=function(bytes,offset){const item=entry(this),result=load.call(this,bytes,offset);put(item,item.rf.bank|offset,bytes);return result;};
  prototype.writeYm2612=function(port,register,value){const item=entry(this),result=fm.call(this,port,register,value);item.fmWrites.push({frame:item.frames,port,register,value});if(item.fmWrites.length>10000)item.fmWrites.shift();return result;};
  prototype.reset=function(...args){const item=entry(this),result=reset.apply(this,args);item.resets++;item.frames=0;item.rf=empty();item.left=[];item.right=[];return result;};
  prototype.processFrames=function(frames){const item=entry(this),pcm=process.call(this,frames);item.frames+=frames;item.processCalls++;for(const [field,channel]of[['left',pcm.left],['right',pcm.right]])for(const value of channel){if(!Number.isFinite(value))item.finite=false;item[field].push(value);}for(const field of['left','right'])if(item[field].length>8192)item[field].splice(0,item[field].length-8192);return pcm;};
  prototype.dispose=function(...args){entry(this).closed=true;return dispose.apply(this,args);};
  const sample=values=>{let sum=0,squares=0,peak=0;for(const value of values){sum+=value;squares+=value*value;peak=Math.max(peak,Math.abs(value));}const mean=values.length?sum/values.length:0;return{frames:values.length,mean,peak,acRms:values.length?Math.sqrt(Math.max(0,squares/values.length-mean*mean)):0};};
  function snapshot(item){if(!item)return null;const {left,right,ram,known,...value}=item;if(item.ramHash===null){let digest=2166136261;for(let i=0;i<ram.length;i++)digest=Math.imul(digest^ram[i],16777619)>>>0;item.ramHash=digest.toString(16);value.ramHash=item.ramHash;}const l=sample(left),r=sample(right);return structuredClone({...value,rf:{...item.rf,channels:item.rf.channels.map((bytes,ch)=>({channel:ch,volume:bytes[0],panLeft:bytes[1]&15,panRight:bytes[1]>>4,step:bytes[2]|bytes[3]<<8,loopStart:bytes[4]|bytes[5]<<8,start:bytes[6]<<8,keyOn:!(item.rf.mask&(1<<ch))}))},signal:{left:l,right:r,firstFrame:item.frames-l.frames,endFrame:item.frames,frames:l.frames,peak:Math.max(l.peak,r.peak),acRms:Math.sqrt((l.acRms*l.acRms+r.acRms*r.acRms)/2)}});}
  const current=()=>records.findLast(item=>!item.closed);
  window.__pcmManualReference={nativePcm:()=>{const item=current();if(!item)throw Error('No native reference PCM');return{id:item.id,resets:item.resets,sampleRate:item.sampleRate,firstFrame:item.frames-item.left.length,left:item.left,right:item.right};},read:()=>records.map(snapshot),current:()=>snapshot(current()),ram:(address,length)=>Array.from(current().ram.slice(address,address+length))};
});}
const reference=page=>page.evaluate(()=>__pcmManualReference.current());
const view=page=>page.evaluate(()=>{const root=document.getElementById('synthSongPlayer');return{state:root.dataset.state,frame:Number(root.dataset.consumedFrames),
  manualReady:root.dataset.manualReady,pcmManualReady:root.dataset.pcmManualReady,target:document.getElementById('synthSongChannelSelect').value,live:document.getElementById('synthSongLiveToggle').checked,
  status:document.getElementById('synthSongLiveStatus').textContent,inputMode:document.getElementById('synthInputSection').dataset.inputMode,code:document.getElementById('synthCodeState').textContent};});
const readOutput=page=>page.evaluate(()=>__pcmManualOutput.read());
async function pcm(page,audible=true){let readings;await until(async()=>{readings=await readOutput(page);return readings.every(value=>value.muted&&value.finite)&&(audible?readings.some(value=>value.acRms>.0001):readings.every(value=>value.acRms<1e-7));},audible?'actual muted PCM':'actual output silence');return readings[0];}
const channel=(page,value)=>selectSynthChannel(page,String(value));
async function change(node,direction,count=1){await node.locator('..').locator('.param-button').nth(direction>0?1:0).evaluate((button,count)=>{for(let i=0;i<count;i++)button.click();},count);}
async function range(page,selector,value){await page.locator(selector).first().evaluate((node,value)=>{node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));},value);}
async function captureMasterWindow(page,value){return page.evaluate(async value=>{const node=document.getElementById('masterVolumeRange');node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));const afterTime=__pcmWindowAudit.time();return __pcmWindowAudit.capture(afterTime);},value);}
async function keyboard(page){await page.locator('#synthInputKeyboardTab').click();await until(()=>view(page).then(value=>value.inputMode==='keyboard'),'Keyboard mode');}
async function pressed(page,key,value){await until(()=>page.locator(`#keyboard .key[data-key="${key}"]`).evaluate((node,value)=>node.classList.contains('is-active')===value,value),`Keyboard ${key} ${value}`);}
async function seek(page,seconds,state='playing'){await page.locator('#synthSongSeek').evaluate((node,value)=>{node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));},seconds);
  await until(()=>view(page).then(value=>value.state===state&&value.frame/RATE>=seconds-.002&&value.frame/RATE<seconds+.6),'seek '+seconds);}
// The source changes Step's high byte at 10 s. Slow Playwright RPCs must not
// let the hand edit happen after that source write: act on the first resumed
// browser task, before another pump or automation round trip can advance time.
async function seekAndFreezeStep(page){return page.evaluate(rate=>new Promise((resolve,reject)=>{
  const root=document.getElementById('synthSongPlayer'),range=document.getElementById('synthSongSeek');
  const timer=setTimeout(()=>finish(Error('Timed out waiting for the Step-edit seek transition')),20000);
  let seeking=false;
  const observer=new MutationObserver(records=>{
    seeking ||= root.dataset.state==='seeking'||records.some(record=>record.oldValue==='seeking');
    if(!seeking||root.dataset.state!=='playing')return;
    try{
      const before=__pcmManualReference.current(),toggle=document.getElementById('synthSongLiveToggle');
      if(before.frames<9*rate||before.frames>=10*rate)throw Error('Step hand edit missed the source-free 9–10 second interval');
      if(toggle.checked)toggle.click();
      const step=document.getElementById('synthPcmStep'),button=step.parentElement.querySelectorAll('.param-button')[1];
      if(!button||button.disabled||button.closest('[inert]'))throw Error('Step hand-edit control is unavailable after Seek');
      const displayedBefore=step.textContent;button.click();
      const after=__pcmManualReference.current();
      finish(null,{beforeFrame:before.frames,afterFrame:after.frames,beforeStep:before.rf.channels[0].step,afterStep:after.rf.channels[0].step,
        displayedBefore,displayedAfter:step.textContent,live:toggle.checked,writeStart:before.writes.length,writeEnd:after.writes.length,
        writes:after.writes.slice(before.writes.length)});
    }catch(error){finish(error);}
  });
  function finish(error,value){clearTimeout(timer);observer.disconnect();if(error)reject(error);else resolve(value);}
  observer.observe(root,{attributes:true,attributeFilter:['data-state'],attributeOldValue:true});
  range.value='9';range.dispatchEvent(new Event('input',{bubbles:true}));range.dispatchEvent(new Event('change',{bubbles:true}));
}),RATE);}
async function chooseFile(page,file){if(!await page.locator('#synthFilesPanel').isVisible())await page.locator('#synthFilesToggle').click();
  for(let i=0;i<16;i++){const closed=page.locator('#synthFilesTree details:not([open]) > summary[data-file-path]');if(!await closed.count())break;await closed.first().click();}
  await page.locator('#synthFilesTree button.file-entry').locator(`xpath=self::*[@data-file-path=${JSON.stringify(file)}]`).click();await ready(page);}
async function storedFiles(page){return page.evaluate(()=>new Promise((resolve,reject)=>{
  const request=indexedDB.open('tetorica-fm2612-synth-drafts',1);request.onerror=()=>reject(request.error);request.onsuccess=()=>{
    const db=request.result,get=db.transaction('projects','readonly').objectStore('projects').get('current');get.onerror=()=>{db.close();reject(get.error);};
    get.onsuccess=async()=>{const files=get.result.project.files;db.close();try{resolve((await Promise.all(files.map(async file=>{
      const bytes=typeof file.data==='string'?new TextEncoder().encode(file.data):file.data,digest=await crypto.subtle.digest('SHA-256',bytes);
      return{path:file.path,bytes:bytes.length,sha256:[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('')};
    }))).sort((a,b)=>a.path.localeCompare(b.path)));}catch(error){reject(error);}};
  };
}));}
async function code(page,source){await page.locator('#synthInputCodeTab').click();await page.locator('#synthCodeEditor').waitFor({state:'visible'});await page.locator('#synthCodeEditor').fill(source);}
async function runCode(page){await page.locator('#synthCodeRunButton').click();await until(async()=>{const error=await page.locator('#synthCodeError').textContent();if(error)throw Error(error);return /Running|Playing/.test(await page.locator('#synthCodeState').textContent());},'Code running');}

const u32=value=>[value&255,value>>8&255,value>>16&255,value>>>24&255];
const encoded=value=>Math.round(Math.abs(value)*45)|(value>=0?128:0);
const wave1=Buffer.from(Array.from({length:256},(_,i)=>encoded(Math.sin(i*2*Math.PI/32))));
const wave2=Buffer.from(Array.from({length:256},(_,i)=>encoded(Math.sin(i*2*Math.PI/48))));
// Leave both the channel and RAM cursor selected across waits: hand writes
// must restore both even when the most recent control byte selects RAM bank1.
function fixture({disabled=false,other=false,disjoint=false}={}){
  const c=[],write=(r,v)=>c.push(0xb1,r,v),delay=seconds=>{let n=Math.round(seconds*44100);while(n){const take=Math.min(n,65535);c.push(0x61,take&255,take>>8);n-=take;}},block=(offset,wave)=>{const data=Buffer.concat([wave,Buffer.alloc(33,255)]);c.push(0x67,0x66,0xc1,...u32(data.length+2),offset&255,offset>>8,...data);},setup=(ch,start,step,volume,pan)=>{write(7,0xc0|ch);for(const[r,v]of[[0,volume],[1,pan],[2,step&255],[3,step>>8],[4,start&255],[5,start>>8],[6,start>>8]])write(r,v);};
  write(7,0x80);block(0x100,wave1);write(7,0x81);block(0x100,wave2);
  setup(0,0x100,other?0x0934:0x0834,64,0xb5);setup(1,0x1100,2048,50,0x8c);setup(4,0x100,0,40,0xff);setup(5,0x3000,2048,40,0xff);setup(7,0x100,4096,72,0xf0);
  write(8,0xfc);write(7,disabled?1:0x81);
  if(disjoint){
    write(7,0x80);block(0,Buffer.from(Array.from({length:10238},(_,i)=>wave1[i%256])));
    write(7,0x8e);block(0xf00,wave2);
    setup(1,0,1024,80,0xff);write(5,0xef);write(8,0xfd);
  }
  delay(5);write(0,90); // Still CH7, not the hand-selected CH0.
  delay(1);c.push(0xc2,0x20,0,0xab); // Still bank1, not bank0.
  delay(4);write(7,0xc0);write(1,0xe4);write(3,0x13);write(7,0x81);
  delay(4);write(8,0xfc); // Explicit source gates defeat an older keyboard up.
  delay(2);write(7,0xc0);write(2,0x44);write(7,0x81);
  delay(4);write(7,0x81);c.push(0xc2,0x80,0x01,0xff); // End marker in RAM bank 1 at $1180.
  setup(0,0x1100,1024,39,0x72);write(4,0x40);write(8,0xfd);
  delay(1);write(2,0);write(3,0); // Stopped Step, same sample bytes.
  delay(19);c.push(0x66);
  const bytes=Buffer.alloc(256+c.length),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);bytes.write('Vgm ');v.setUint32(4,bytes.length-4,true);v.setUint32(8,0x171,true);v.setUint32(0x6c,RF_CLOCK,true);v.setUint32(0x18,40*44100,true);v.setUint32(0x34,204,true);bytes.set(c,256);return bytes;
}
function fmFixture(){
  const c=[],write=(register,value)=>c.push(0x52,register,value);write(0xb0,7);write(0xb4,0xc0);
  for(const [operator,slot]of[0,8,4,12].entries())for(const [register,value]of[[0x30,1],[0x40,operator===3?48:127],[0x50,31],[0x60,0],[0x70,0],[0x80,15]])write(register+slot,value);
  write(0xa4,0x22);write(0xa0,0x40);write(0x28,0x80);
  let remaining=30*44100;while(remaining){const frames=Math.min(remaining,65535);c.push(0x61,frames&255,frames>>8);remaining-=frames;}c.push(0x66);
  const bytes=Buffer.alloc(256+c.length),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);bytes.write('Vgm ');
  v.setUint32(4,bytes.length-4,true);v.setUint32(8,0x171,true);v.setUint32(0x2c,CLOCK,true);v.setUint32(0x18,30*44100,true);v.setUint32(0x34,204,true);bytes.set(c,256);return bytes;
}
const volume=page=>page.locator('#synthPcmVolume'),leftPan=page=>page.locator('#synthPcmPanLeft'),rightPan=page=>page.locator('#synthPcmPanRight'),stepControl=page=>page.locator('#synthPcmStep');
const locked=node=>node.evaluate(value=>Boolean(value.disabled||value.inert||value.closest('[inert]')||value.closest('[hidden]')));
async function c4Key(page){return page.evaluate(clock=>{let best=null;for(const node of document.querySelectorAll('#keyboard .key[data-key]')){const match=/b(\d+)\s*\/\s*f(\d+)/.exec(node.querySelector('small')?.textContent??'');if(!match||node.dataset.key.length!==1)continue;const hz=Number(match[2])*clock*2**(Number(match[1])-1)/(144*2**20),distance=Math.abs(Math.log2(hz/(440*2**((60-69)/12))));if(!best||distance<best.distance)best={key:node.dataset.key,hz,distance};}if(!best||best.distance>.02)throw Error('C4 key not found');return best;},CLOCK);}
async function chooseSong(page,path,target='pcm:0'){if((await view(page)).state==='playing'||(await view(page)).state==='paused')await page.locator('#synthSongStopButton').click();await page.locator('#synthSongSelect').selectOption(path);await channel(page,target);await page.locator('#synthSongPlayButton').click();await until(()=>view(page).then(value=>value.state==='playing'),'play '+path);}
async function check(browser,name,origin,presetBytes,fmPresetBytes){
  const page=await browser.newPage({viewport:{width:1240,height:1100},acceptDownloads:true,serviceWorkers:'block'}),errors=[],consoleErrors=[],checks=[],measurements={};let stage='startup';
  page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.stack??error.message));page.on('console',message=>{if(message.type()==='error'&&!/cdnjs|Failed to load resource/.test(message.text()+' '+message.location().url))consoleErrors.push(message.text());});page.on('response',response=>{if(response.status()>=400)httpErrors.push({url:response.url(),status:response.status()});});
  await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname==='cdnjs.cloudflare.com'){blockedMonaco.push(url.href);return route.abort();}if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){external.push(url.href);return route.abort();}return route.continue();});await page.addInitScript({content:`(${installSilentAudit.toString()})();(${installPcmWindowAudit.toString()})((${createPcmReferenceTools.toString()})(),${JSON.stringify(pcmCaptureWorkletSource())},${renderPcmScheduledWindow.toString()});`});
  const mark=label=>{stage=label;checks.push(label);console.log(`CHECK ${name}: ${label}`);};
  try{
    await page.goto(origin+config.entry);await ready(page);await installReferenceAudit(page);
    mark('RF-only import stays passive; selected CH hardware controls share one reference engine with calibrated stereo output');
    await page.locator('#tfiFile').setInputFiles([{name:'PCM manual reference.vgm',mimeType:'application/octet-stream',buffer:fixture()},{name:'PCM other reference.vgm',mimeType:'application/octet-stream',buffer:fixture({other:true})},{name:'PCM separate loop.vgm',mimeType:'application/octet-stream',buffer:fixture({disjoint:true})},{name:'PCM disabled.vgm',mimeType:'application/octet-stream',buffer:fixture({disabled:true})},{name:'YM only reference.vgm',mimeType:'application/octet-stream',buffer:fmFixture()},{name:'PCM author preset.pcm.json',mimeType:'application/json',buffer:presetBytes},{name:'Cross FM preset.tfi',mimeType:'application/octet-stream',buffer:fmPresetBytes}]);await ready(page);
    assert.equal((await page.evaluate(()=>__pcmManualOutput.graph())).contexts,0);assert.equal((await page.evaluate(()=>__pcmManualReference.read())).length,0);await wait(650);
    const originalFiles=await storedFiles(page),presetPath=originalFiles.find(file=>file.path.endsWith('/PCM author preset.pcm.json'))?.path,fmPresetPath=originalFiles.find(file=>file.path.endsWith('/Cross FM preset.tfi'))?.path;assert(presetPath&&fmPresetPath);
    await page.locator('#synthSongSelect').selectOption('/vgm/PCM manual reference.vgm');
    await page.locator('#synthSongPlayButton').click();
    await until(()=>view(page).then(value=>value.state==='playing'),'start with FM tab open');
    await page.locator('#synthChipTabPcm').click();
    await until(()=>view(page).then(value=>value.target==='pcm:0'),'RF5C164 tab follows a sounding VGM channel');
    assert.match(await page.locator('#synthPcmSampleInfo').textContent(),/PCM CH1.*frames.*Start.*Loop/);
    await keyboard(page);await until(()=>view(page).then(value=>value.pcmManualReady==='true'&&value.frame>RATE*.1),'PCM manual ready');await until(()=>volume(page).textContent().then(value=>value==='64'),'initial volume');
    assert.equal(await page.locator('#keyboard').getAttribute('aria-disabled'),'false');assert.equal(await page.locator('#keyboard').getAttribute('data-song-audition'),'live');assert(!await locked(volume(page)));assert(!await locked(stepControl(page)));
    for(const selector of['#synthPcmCanvas','#synthPcmRootNote','#synthPcmLoopEnabled','#synthPcmLoopStart','#synthPcmLoopEnd','#synthPcmLoadButton','[data-pcm-builtin="sine"]'])assert(await locked(page.locator(selector)),selector+' cannot replace source RAM or sample routing');
    await page.evaluate(()=>__pcmWindowAudit.prepare());
    measurements.calibrationInitial=await captureMasterWindow(page,100);measurements.initial=measurements.calibrationInitial.actual;
    const timing=await page.evaluate(samplePcmReferenceTiming,true),initial=timing.reference,identity={id:initial.id,resets:initial.resets};
    assert.equal(initial.sampleRate,RATE,'The native render rate remains the calibrated RF5C164 fixture rate');
    measurements.native=initial.signal;measurements.referenceTiming={id:initial.id,renderedFrames:initial.frames,consumedFrames:timing.consumedFrames,playback:timing.playback,sampleRate:RATE};measurements.initialSchedules=await page.evaluate(()=>__pcmManualOutput.schedules());
    measurements.renderAheadSeconds=(initial.frames-timing.consumedFrames)/RATE;
    assert(measurements.renderAheadSeconds>=0&&measurements.renderAheadSeconds<.11,'coherent native/consumed reference timing: '+JSON.stringify(measurements.referenceTiming));
    pcmReferenceTools.calibratedPair(measurements.calibrationInitial);
    measurements.calibrationHalf=await captureMasterWindow(page,50);measurements.half=measurements.calibrationHalf.actual;
    measurements.calibrationGains=pcmReferenceTools.calibratedPair(measurements.calibrationInitial,measurements.calibrationHalf);
    await page.evaluate(()=>__pcmWindowAudit.finish());await range(page,'#masterVolumeRange',100);
    await change(volume(page),1,3);await until(()=>volume(page).textContent().then(value=>value==='67'),'rapid volume retains latest edit');let native=await reference(page);assert.equal(native.rf.channels[0].volume,67);assert.equal(native.id,identity.id);assert.equal(native.resets,identity.resets);assert.equal(native.rf.selected,7);assert.equal(native.rf.bank,0x1000);assert(native.rf.enabled);

    mark('Live CH1 follows source changes to sample extent, loop, rate, Step, Volume and Pan');
    await seek(page,19.5);
    await until(()=>volume(page).textContent().then(value=>value==='39'),'source volume after 20 s');
    assert.equal(await leftPan(page).textContent(),'2');assert.equal(await rightPan(page).textContent(),'7');
    assert.equal(await stepControl(page).textContent(),'1024');
    assert.equal(await page.locator('#synthPcmStartAddress').textContent(),'$1100');
    assert.equal(await page.locator('#synthPcmLoopStart').textContent(),String(0x40));
    assert.equal(await page.locator('#synthPcmLoopEnd').textContent(),String(0x80));
    assert.equal(await page.locator('#synthPcmSampleLength').inputValue(),'128');
    assert.equal(Number(await page.locator('#synthPcmSampleRate').inputValue()),Number((RF_CLOCK/384/2).toFixed(1)));
    await until(()=>stepControl(page).textContent().then(value=>value==='0'),'source zero step');
    assert.equal(await page.locator('#synthPcmSampleRate').inputValue(),'0');
    assert.equal(await page.locator('#synthPcmSampleLength').inputValue(),'128');

    mark('Manual CH writes restore both source channel and RAM bank; following implicit writes reach their original destinations');
    await seek(page,4.4);await change(volume(page),1);await until(()=>reference(page).then(value=>value.rf.channels[0].volume===65),'manual volume before source continuation');native=await reference(page);assert.equal(native.rf.selected,7);assert.equal(native.rf.bank,0x1000);
    await until(()=>view(page).then(value=>value.frame>5.15*RATE),'source CH continuation');native=await reference(page);assert.equal(native.rf.channels[7].volume,90);assert.equal(native.rf.channels[0].volume,65);
    await until(()=>view(page).then(value=>value.frame>6.15*RATE),'source RAM continuation');assert.equal((await page.evaluate(()=>__pcmManualReference.ram(0x1020,1)))[0],0xab);assert.equal((await page.evaluate(()=>__pcmManualReference.ram(0x20,1)))[0],0);

    mark('Live Off freezes observations while packed Pan and partial 16-bit source Step keep the latest native companions');
    measurements.liveOffEdit=await seekAndFreezeStep(page);const handStep=measurements.liveOffEdit;
    assert(handStep.beforeFrame>=9*RATE&&handStep.afterFrame<10*RATE);assert.equal(handStep.beforeStep,0x0834);assert.equal(handStep.afterStep,0x0835);assert.equal(handStep.displayedBefore,String(0x0834));assert.equal(handStep.displayedAfter,String(0x0835));assert.equal(handStep.live,false);assert.deepEqual(handStep.writes.filter(value=>value.register===2||value.register===3).map(({register,value})=>[register,value]),[[2,0x35],[3,8]]);
    await until(()=>page.locator('#synthPcmSampleInfo').textContent().then(value=>value.includes('C4 reference step '+0x0835)),'Live Off derived C4 metadata follows hand Step');
    await until(()=>view(page).then(value=>value.frame>10.15*RATE),'source Pan and Step high byte');native=await reference(page);assert.equal(native.rf.channels[0].step,0x1335);assert.equal(native.rf.channels[0].panLeft,4);assert.equal(native.rf.channels[0].panRight,14);assert.equal(await stepControl(page).textContent(),String(0x0835));assert.equal(await rightPan(page).textContent(),'11');
    const laterSourceHighByte=native.writes.slice(handStep.writeEnd).find(value=>value.register===3&&value.value===0x13);assert(laterSourceHighByte,'The real VGM high-byte write follows the manual low-byte edit');assert.equal(laterSourceHighByte.frame,10*RATE);measurements.sourceHighByteAfterEdit=laterSourceHighByte;
    await change(leftPan(page),1);await until(()=>reference(page).then(value=>value.rf.channels[0].panLeft===6),'left Pan sparse edit');native=await reference(page);assert.equal(native.rf.channels[0].panRight,14);assert.equal(await rightPan(page).textContent(),'11');await setSynthLive(page,true);await until(()=>rightPan(page).textContent().then(value=>value==='14'),'Live catches up');

    mark('Keyboard reuses the selected sample at recorded C4 speed and stale key-up cannot overwrite later VGM gates');
    await seek(page,13);await keyboard(page);const key=await c4Key(page),before=await reference(page);await page.evaluate(()=>__pcmManualOutput.drain());await page.keyboard.down(key.key);await pressed(page,key.key,true);native=await reference(page);assert.equal(native.id,before.id);assert.equal(native.resets,before.resets);assert(Math.abs(native.rf.channels[0].step-before.rf.channels[0].step)<4,'C4 anchors the current recorded step');assert.equal(native.rf.mask&2,0,'Other active CH2 is retained');assert.equal(native.rf.channels[0].start,before.rf.channels[0].start);assert.equal(native.rf.channels[0].loopStart,before.rf.channels[0].loopStart);assert.equal(native.ramHash,before.ramHash);
    assert(!(await page.evaluate(()=>__pcmManualOutput.drain())).some(value=>['keyOn','loadMemory'].includes(value.method)),'No layered author PCM chip or copied sample bank');await range(page,'[data-pitch-bend-wheel]',500);
    await until(()=>view(page).then(value=>value.frame>14.15*RATE),'source gate owns channel');const reclaimed=await reference(page),count=reclaimed.writes.length;assert.equal(reclaimed.rf.mask,0xfc);await page.keyboard.up(key.key);await range(page,'[data-pitch-bend-wheel]',0);await wait(90);native=await reference(page);assert.equal(native.rf.mask,0xfc);assert(!native.writes.slice(count).some(item=>item.register===8&&item.value&1),'Old keyboard Up does not mute source CH1');assert.equal(native.rf.channels[0].step,reclaimed.rf.channels[0].step,'Old Pitch cleanup cannot retune source owner');
    await channel(page,'pcm:7');const ch8=await reference(page);await page.keyboard.down(key.key);await pressed(page,key.key,true);native=await reference(page);assert.equal(native.rf.mask&0x80,0);assert.equal(native.rf.mask&3,0);assert(Math.abs(native.rf.channels[7].step-ch8.rf.channels[7].step)<8);await page.keyboard.up(key.key);await wait(70);assert.equal((await reference(page)).rf.mask&0x80,0x80);assert.equal((await reference(page)).rf.mask&3,0);
    await wait(650);assert.deepEqual(await storedFiles(page),originalFiles,'Temporary source edits do not rewrite original VGM or author instruments');

    mark('Mixer mute preserves hardware gates and desired Pan while manual edits stay on the same reference channel');
    await channel(page,'pcm:0');await seek(page,1);const mixBefore=await reference(page);await page.locator('#synthSongMixButton').click();await page.locator('[data-song-mute="pcm:0"]').click();await until(()=>reference(page).then(value=>value.rf.channels[0].panLeft===0&&value.rf.channels[0].panRight===0),'Mixer physical Pan mute');
    await page.locator('#synthChipTabPcm').click();await change(rightPan(page),1);await until(()=>rightPan(page).textContent().then(value=>value==='12'),'muted desired Pan edit');native=await reference(page);assert.equal(native.rf.channels[0].panRight,0);assert.equal(native.rf.mask,mixBefore.rf.mask);
    await page.locator('#synthSongMixButton').click();await page.locator('[data-song-mute="pcm:0"]').click();await until(()=>reference(page).then(value=>value.rf.channels[0].panRight===12&&value.rf.channels[0].panLeft===5),'Unmute restores new desired Pan');native=await reference(page);assert.equal(native.rf.selected,7);assert.equal(native.rf.bank,0x1000);assert.equal(native.rf.mask,mixBefore.rf.mask);await page.locator('#synthChipTabPcm').click();

    mark('Global Disable, zero Step and unknown RAM are explained without enabling the chip or replacing source memory');
    for(const [target,reason]of[['pcm:4',/zero|step/i],['pcm:5',/RAM|sample|known|incomplete|unavailable/i]]){await channel(page,target);await until(()=>page.locator('#keyboard').getAttribute('aria-disabled').then(value=>value==='true'),'unavailable '+target);assert.match((await view(page)).status,reason);const old=await reference(page),number=Number(target.split(':')[1]);await page.keyboard.down(key.key);await wait(60);await page.keyboard.up(key.key);const blocked=await reference(page);assert.deepEqual(blocked.rf.channels[number],old.rf.channels[number],'An unavailable key does not alter that channel');assert(!blocked.writes.slice(old.writes.length).some(value=>value.register===7&&(value.value&64)&&(value.value&7)===number),'No manual channel selection for the blocked note');await pressed(page,key.key,false);}
    await chooseSong(page,'/vgm/PCM disabled.vgm');await until(()=>view(page).then(value=>value.pcmManualReady==='true'),'disabled reference ready');await until(()=>page.locator('#keyboard').getAttribute('aria-disabled').then(value=>value==='true'),'disabled keyboard');assert.match((await view(page)).status,/global|disabled/i);const disabled=await reference(page);assert.equal(disabled.rf.enabled,false);await change(volume(page),1);await wait(70);native=await reference(page);assert.equal(native.rf.enabled,false);assert(native.writes.slice(disabled.writes.length).filter(item=>item.register===7).every(item=>!(item.value&128)));

    mark('CH2 with 10238 frames and a separate loop at $EF00 can be played from the paused keyboard');
    await chooseSong(page,'/vgm/PCM separate loop.vgm','pcm:1');
    await page.locator('#synthSongPlayButton').click();
    await until(()=>page.locator('#keyboard').getAttribute('data-song-audition').then(value=>value==='ready'),'separate loop audition');
    assert.equal(await page.locator('#synthPcmLoopStart').textContent(),'10238');
    assert.equal(await page.locator('#synthPcmLoopEnd').textContent(),String(10238+wave2.length));
    await change(volume(page),-1);
    assert.equal(await volume(page).textContent(),'79');
    await change(page.locator('#synthPcmLoopEnd'),-1);
    assert.equal(await page.locator('#synthPcmLoopEnd').textContent(),String(10238+wave2.length-1));
    await pcm(page,false);await page.keyboard.down(key.key);await pcm(page);await page.keyboard.up(key.key);await pcm(page,false);
    await page.locator('#synthSongStopButton').click();
    await until(()=>page.locator('#keyboard').getAttribute('data-song-audition').then(value=>value==='ready'),'separate loop after Stop');
    assert.equal(await volume(page).textContent(),'79');
    assert.equal(await page.locator('#synthPcmLoopEnd').textContent(),String(10238+wave2.length-1));
    await page.keyboard.down(key.key);await pcm(page);await page.keyboard.up(key.key);

    mark('Pause audition stays independent; Copy and original-source Seek preserve samples, cursor and transport ownership');
    await chooseSong(page,'/vgm/PCM manual reference.vgm','pcm:7');await seek(page,1);await page.locator('#synthSongPlayButton').click();await until(()=>view(page).then(value=>value.state==='paused'),'Pause');await until(()=>page.locator('#keyboard').getAttribute('data-song-audition').then(value=>value==='ready'),'independent audition');const paused=await reference(page),pausedFrame=(await view(page)).frame;await page.keyboard.down(key.key);await pressed(page,key.key,true);await pcm(page);await page.keyboard.up(key.key);assert.equal((await reference(page)).writes.length,paused.writes.length);assert.equal((await view(page)).frame,pausedFrame);
    const oldVolume=Number(await volume(page).textContent());
    await change(volume(page),-1);assert.equal(Number(await volume(page).textContent()),oldVolume-1);
    await change(page.locator('#synthPcmLoopEnd'),-1);
    const editedEnd=await page.locator('#synthPcmLoopEnd').textContent();
    await page.locator('#synthSongStopButton').click();
    await until(()=>page.locator('#keyboard').getAttribute('data-song-audition').then(value=>value==='ready'),'stopped editable audition');
    assert.equal(await page.locator('#synthPcmLoopEnd').textContent(),editedEnd);
    assert.equal(Number(await volume(page).textContent()),oldVolume-1);
    await page.keyboard.down(key.key);await pressed(page,key.key,true);await pcm(page);await page.keyboard.up(key.key);
    await copySynthChannel(page);await ready(page);assert.equal((await view(page)).target,'synth');assert.equal((await view(page)).state,'stopped');
    await page.locator('#synthSongPlayButton').click();await until(()=>view(page).then(value=>value.state==='playing'),'Resume');await channel(page,'pcm:0');await seek(page,1);native=await reference(page);assert.equal(native.rf.channels[0].volume,64);assert.equal(native.rf.channels[0].step,0x0834);assert.equal(native.rf.channels[0].panLeft,5);assert.equal(native.rf.channels[0].panRight,11);

    mark('Author sample presets stay separate, editable and playable while reference RAM and source voices keep running');
    await channel(page,'synth');const songBefore=await reference(page),frameBefore=(await view(page)).frame;await chooseFile(page,presetPath);await until(()=>page.locator('#keyboard').getAttribute('aria-disabled').then(value=>value==='false'),'author keyboard ready');assert.equal((await view(page)).state,'playing');assert.equal((await view(page)).target,'synth');assert((await view(page)).frame>frameBefore);native=await reference(page);assert.equal(native.id,songBefore.id);assert.equal(native.ramHash,songBefore.ramHash);assert.deepEqual(native.rf.channels,songBefore.rf.channels);assert.equal(await page.locator('#synthPcmPresetSelect').inputValue(),'vfs:'+presetPath);
    await page.evaluate(()=>__pcmManualOutput.drain());await page.keyboard.down(key.key);await pressed(page,key.key,true);await page.keyboard.up(key.key);assert((await page.evaluate(()=>__pcmManualOutput.drain())).some(value=>value.method==='keyOn'),'Synth mode uses the independent author sample bank');assert.equal((await reference(page)).ramHash,songBefore.ramHash);
    await chooseFile(page,fmPresetPath);assert.equal((await view(page)).target,'synth');assert.equal((await view(page)).state,'playing');assert.equal(await page.locator('#synthChipTabYm2612').getAttribute('aria-selected'),'true');await page.locator('#synthSongSelect').selectOption('/vgm/YM only reference.vgm');await channel(page,0);await page.locator('#synthSongPlayButton').click();await until(()=>view(page).then(value=>value.state==='playing'),'YM source');await chooseFile(page,presetPath);await until(()=>page.locator('#keyboard').getAttribute('aria-disabled').then(value=>value==='false'),'cross-kind author PCM ready');assert.equal((await view(page)).target,'synth');assert.equal((await view(page)).state,'playing');assert.equal(await page.locator('#synthChipTabPcm').getAttribute('aria-selected'),'true');

    mark('Code and VGM remain exclusive while manual author PCM controls and Keyboard view preserve the Code loop');
    await code(page,`const chip=await useSoundChip('rf5c164');globalThis.__pcmManualCode={ticks:0};await chip.noteOn(CH1,'C4');chip.setChannel(CH1,{volume:123,pan:{left:15,right:3},loopStart:7,step:4096});liveLoop('clock',async()=>{__pcmManualCode.ticks++;if(__pcmManualCode.pending){const edit=__pcmManualCode.pending;chip.setChannel(edit.channel,edit.settings);__pcmManualCode.pending=null;}await sleep(.05);});`);await runCode(page);await until(()=>view(page).then(value=>value.state==='stopped'),'Code retires VGM');const ticks=await page.evaluate(()=>__pcmManualCode.ticks);await keyboard(page);await wait(200);
    const authorLeft=Number(await leftPan(page).textContent());assert(authorLeft>0);await page.evaluate(()=>__pcmManualOutput.drain());await change(leftPan(page),-1);await wait(120);
    const panMessages=await page.evaluate(()=>__pcmManualOutput.drain()),panWrites=panMessages.filter(value=>value.method==='writeRegister');assert(panWrites.some(value=>value.args[0]===1&&value.args[1]===(3<<4|authorLeft-1)),'UI left Pan keeps Code rightPan3');assert(panWrites.every(value=>[1,7].includes(value.args[0])),'Left Pan does not overwrite Code volume123, Step4096 or loop7');assert(!panMessages.some(value=>['loadMemory','keyOn','keyOff','releaseNote'].includes(value.method)),'Left Pan does not restart the Code-owned sample');
    const expectedPanRatio=3/(authorLeft-1);await until(async()=>{const reading=await pcm(page);return Math.abs(reading.right.acRms/reading.left.acRms-expectedPanRatio)<.08;},'actual Code PCM stereo Pan ratio');
    await page.evaluate(()=>__pcmManualOutput.drain());await change(volume(page),1);await wait(120);const volumeMessages=await page.evaluate(()=>__pcmManualOutput.drain()),volumeWrites=volumeMessages.filter(value=>value.method==='writeRegister');assert(volumeWrites.some(value=>value.args[0]===0&&value.args[1]===92),'UI volume applies its own explicit level');assert(volumeWrites.every(value=>[0,7].includes(value.args[0])),'Volume does not overwrite Code Pan, Step4096 or loop7');assert(!volumeMessages.some(value=>['loadMemory','keyOn','keyOff','releaseNote'].includes(value.method)));assert(await page.evaluate(()=>__pcmManualCode.ticks)>ticks);
    await page.evaluate(()=>__pcmManualOutput.drain());await page.keyboard.down(key.key);await pressed(page,key.key,true);const handDown=await page.evaluate(()=>__pcmManualOutput.drain()),handChannel=handDown.findLast(value=>value.method==='keyOn')?.args[0];assert(Number.isInteger(handChannel),'Keyboard owns an author PCM channel during Code');
    await page.evaluate(channel=>{__pcmManualCode.pending={channel,settings:{volume:111,pan:{left:12,right:4},loopStart:9,step:3072}};},handChannel);await until(()=>page.evaluate(()=>__pcmManualCode.pending===null),'Code parameter update while keyboard owns gate');await wait(120);await page.evaluate(()=>__pcmManualOutput.drain());
    const handLeft=Number(await leftPan(page).textContent())-1;await change(leftPan(page),-1);await wait(100);const handPanMessages=await page.evaluate(()=>__pcmManualOutput.drain()),handPanWrites=handPanMessages.filter(value=>value.method==='writeRegister');let selectedChannel=0,handPacked=null;for(const value of handPanWrites){if(value.args[0]===7&&value.args[1]&64)selectedChannel=value.args[1]&7;if(value.args[0]===1&&selectedChannel===handChannel)handPacked=value.args[1];}assert.equal(handPacked,4<<4|handLeft,'Keyboard-owned voice preserves the later Code rightPan4');assert(handPanWrites.every(value=>[1,7].includes(value.args[0])),'Keyboard ownership must not restore author volume, step or loop');assert(!handPanMessages.some(value=>['loadMemory','keyOn','keyOff','releaseNote'].includes(value.method)));
    await change(volume(page),1);await wait(100);const handVolumeMessages=await page.evaluate(()=>__pcmManualOutput.drain()),handVolumeWrites=handVolumeMessages.filter(value=>value.method==='writeRegister');assert(handVolumeWrites.some(value=>value.args[0]===0&&value.args[1]===93));assert(handVolumeWrites.every(value=>[0,7].includes(value.args[0])),'Keyboard-owned volume edit preserves later Code Pan/Step3072/loop9');assert(!handVolumeMessages.some(value=>['loadMemory','keyOn','keyOff','releaseNote'].includes(value.method)));await pcm(page);await page.keyboard.up(key.key);await pressed(page,key.key,false);assert((await page.evaluate(()=>__pcmManualOutput.drain())).some(value=>value.method==='releaseNote'&&value.args[0]===handChannel),'Code parameter changes do not steal the keyboard gate');
    await chooseFile(page,presetPath);assert(await page.evaluate(()=>__pcmManualCode.ticks)>ticks);
    await page.locator('#synthSongSelect').selectOption('/vgm/PCM other reference.vgm');await channel(page,'pcm:0');await page.locator('#synthSongPlayButton').click();await until(()=>view(page).then(value=>value.state==='playing'),'VGM retires Code');assert.match(await page.locator('#synthCodeState').textContent(),/Stopped/i);const stoppedTicks=await page.evaluate(()=>__pcmManualCode.ticks);await wait(150);assert.equal(await page.evaluate(()=>__pcmManualCode.ticks),stoppedTicks);await keyboard(page);await page.keyboard.down(key.key);await pressed(page,key.key,true);await page.locator('#synthSongStopButton').click();await until(()=>view(page).then(value=>value.state==='stopped'),'Stop');await page.keyboard.up(key.key);await pcm(page,false);
    await channel(page,'synth');assert.equal(await locked(page.locator('#synthPcmLoadButton')),false);assert.equal(await locked(page.locator('#synthPcmRootNote')),false);
    for(const width of[1240,390]){await page.setViewportSize({width,height:1100});await page.locator('#synthSongPlayer').scrollIntoViewIfNeeded();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await fs.mkdir(config.screenshots,{recursive:true});await page.screenshot({path:path.join(config.screenshots,`${name}-${width}.png`)});}
    const finalFiles=new Map((await storedFiles(page)).map(file=>[file.path,file]));for(const file of originalFiles.filter(file=>file.path.startsWith('/vgm/')))assert.deepEqual(finalFiles.get(file.path),file);assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);assert.equal(await page.locator('#synthCodeError').textContent(),'');assert((await page.evaluate(()=>__pcmManualOutput.graph())).muted);
    return{browser:name,passed:true,checks,measurements,graph:await page.evaluate(()=>__pcmManualOutput.graph()),references:await page.evaluate(()=>__pcmManualReference.read().map(({writes,fmWrites,...item})=>({...item,writeCount:writes.length,fmWriteCount:fmWrites.length}))),errors,consoleErrors};
  }catch(error){await fs.mkdir(config.screenshots,{recursive:true});await page.screenshot({path:path.join(config.screenshots,`${name}-failure.png`)}).catch(()=>{});error.receipt={browser:name,passed:false,stage,error:error.stack,checks,measurements,diagnostic:{view:await view(page).catch(()=>null),references:await page.evaluate(()=>__pcmManualReference?.read()).catch(()=>null),output:await readOutput(page).catch(()=>null)},errors,consoleErrors};throw error;}finally{await page.close();}
}

const server=http.createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://localhost').pathname;if(pathname==='/favicon.ico'){res.writeHead(204).end();return;}
  const filename=path.resolve(config.root,'.'+decodeURIComponent(pathname));assert(filename.startsWith(config.root+path.sep));const bytes=await fs.readFile(filename),key=path.relative(config.root,filename).split(path.sep).join('/'),meta={bytes:bytes.length,sha256:hash(bytes)};
  if(served.has(key))assert.deepEqual(served.get(key),meta,'Asset changed during browser check');served.set(key,meta);res.setHeader('Content-Type',mime[path.extname(filename)]??'application/octet-stream');res.end(bytes);
}catch(error){missing.push({url:req.url,error:error.message});res.writeHead(404).end(error.message);}});
(async()=>{
  const {createPcmBuiltinPreset}=await import(pathToFileURL(path.join(repository,'docs/synth/synth_pcm.js')).href),preset=createPcmBuiltinPreset('triangle');preset.settings.volume=91;preset.settings.panLeft=7;preset.settings.panRight=13;const presetBytes=Buffer.from(JSON.stringify(preset));
  const {createTfiFromPreset}=await import(pathToFileURL(path.join(repository,'docs/js/tfi.js')).href),fmPreset={algorithm:7,feedback:0,operators:{}};
  for(let operator=1;operator<=4;operator++)fmPreset.operators[operator]={multi:1,dt:0,tl:operator===4?36:127,rs:0,ar:31,d1r:0,d2r:0,sl:0,rr:15,ssg:0};const fmPresetBytes=Buffer.from(createTfiFromPreset(fmPreset));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin=`http://127.0.0.1:${server.address().port}`;let failure=null;
  try{for(const name of engines){const browser=await({chromium,webkit})[name].launch({headless:true,...(name==='chromium'?{args:['--mute-audio']}:{})});try{results.push(await check(browser,name,origin,presetBytes,fmPresetBytes));}catch(error){results.push(error.receipt??{browser:name,passed:false,error:error.stack});throw error;}finally{await browser.close();}}assert.deepEqual(missing,[]);assert.deepEqual(external,[]);assert.deepEqual(httpErrors,[]);
  }catch(error){failure=error;}finally{server.closeIdleConnections?.();server.closeAllConnections?.();if(server.listening)await new Promise(resolve=>server.close(resolve));}
  const receipt={schemaVersion:1,passed:!failure,root:config.root,entry:config.entry,physicalOutputMuted:true,listeningPerformed:false,results,missing,external,httpErrors,expectedBlockedMonaco:blockedMonaco,
    assets:Object.fromEntries([...served].sort(([a],[b])=>a.localeCompare(b))),...(failure?{error:failure.stack??String(failure)}:{})};await fs.mkdir(path.dirname(path.resolve(config.out)),{recursive:true});await fs.writeFile(config.out,JSON.stringify(receipt,null,2)+'\n');if(failure)throw failure;console.log('PASS receipt '+config.out);
})().catch(error=>{console.error(error);process.exitCode=1;});

