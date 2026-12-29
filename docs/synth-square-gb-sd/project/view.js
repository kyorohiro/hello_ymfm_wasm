// SPDX-License-Identifier: BSD-3-Clause
import {destination,tableKind,instrumentPath} from './paths.js';
import {bindFileMenu} from './file_menu.js';
import {bindCode} from './code_view.js';
import {macroAddress,legendTableAt,legendSymbols} from './legend_tables.js';
import {compileLegend} from './legend.js';
import {saveInstrument,projectInstruments,journeyProject,newProject,openProject,saveProject,compileProject,createNoteLookup,projectNotes,auditionProjectNote,linkTables,sequenceText,readSequence,
  sequencePath,tableText,readTable,extensions} from './files.js';
import {bindAudition} from '../sequencer/audition.js';
import {hex} from '../sequencer/tables.js';
import {tableGraph} from '../table_editor.js';
import {waveGraph} from '../wave_editor.js';
import {projectZip,importProject} from './archive.js';
import {snapshot} from './storage.js';
import {bindTransport} from '../transport.js';
import {createDriverInstrument} from '../driver/apu.js';
import {streamPlayer,streamLabel} from '../stream_player.js';
import {frame} from '../flow_player.js';
import {convertSequence} from './sequence_js.js';
import {streamWithSfx} from '../sfx_stream.js';
import {bindEffectKeys} from './effect_keys.js';
import {bindEffects} from './effect_view.js';
import {bindPerformance,createPerformanceKeys} from '../keyboard_view.js';
import {bindProjectReference} from './reference.js';
import {bindChip} from '../chip.js';
import {registerSnapshot} from '../analyzer/gbs_playback.js';

export function bindProject(stopAnalyzer,audio,restoreAnalyzer,local){
  const $=id=>document.getElementById(id);
  const panel=$('project'),text=$('projectText'),host=$('projectEditor');
  const play=$('projectPlay'),pause=$('projectPause'),halt=$('projectStop');
  const shortcuts=createPerformanceKeys();
  const chip=bindChip($('projectChip'),current=>audio(current,2),shortcuts);
  const reference=bindProjectReference($('projectReference'));
  const lookupNotes=createNoteLookup();
  const attacks=()=>lookupNotes.read(fs,song,seconds.value==='unlimited'?120:Number(seconds.value));
  const keyboard=bindPerformance($('projectKeyboard'),{chip,audio,shortcuts,saveVoice,
    effectKeys:root=>bindEffectKeys(root,{project:()=>current,audio,send:input=>{
      if(!task?.trigger)throw Error('Sequence ending');
      task.trigger(input);
    }}),
    driver(direct,requested){
      if(direct)return {profile:current.profile};
      const saved=projectInstruments(fs,current.profile);
      let notes=[],error;
      try{notes=attacks().notes;}
      catch(e){if(!saved.length)throw e;error='Sequence unavailable · '+e.message;}
      const selected=saved.find(n=>n.instrumentPath===requested)??audition.selected();
      return {profile:current.profile,channel,call:task?.call,notes:notes.concat(saved),selected,error,tables:linked(),
        instrument:(note,preview)=>createDriverInstrument(null,current.profile,preview?()=>preview:linked,note),
        applyTables(files,bank){
          const source=linked();
          for(const f of files){
            if(!source.files.includes(f))throw Error('Project changed. Reopen Keyboard.');
          }
          for(const f of files){
            const next=replaceBytes(fs.get(f.path).data,bank.subarray(f.base,f.end));
            fs.writeText(f.path,next);
            if(path===f.path){text.value=next;refreshGraph();}
          }
          tables=null;
          lookupNotes.clear();
          current.dirty=true;label();persist();
          return linked();
        }};
    }
  });
  const effects=bindEffects({audio,convert:openConverted,
    save(p,data,fresh){
      fs.writeText(p,data);
      if(fresh)tree(p);
      current.dirty=true;label();persist();
    },
    trigger(input){task.trigger(input);}
  });
  const bar=bindTransport($('projectTransport'),'project',chip,keyboard);
  function transport(state,message){
    bar(state,message);
    $('codeStop').disabled=!task&&!code.active;
    effects.transport(state,!!task?.trigger);
  }
  const code=bindCode(audio,(script,source)=>{
    const fresh=!fs.get(script);
    fs.writeText(script,source);
    if(fresh)appendFile($('projectList'),script);
    current.dirty=true;label();persist();
  },stop,chip,script=>showView('projectCode',script),transport);
  const views=panel.querySelectorAll('.projectViews button');
  function showView(id,requested){
    effects.stopPreview();
    if(id==='projectCode'){
      if(!$(id).hidden&&!requested)return;
      code.show(fs,requested);
    }
    const selected=id==='projectCode'?$('codeExample').value:path;
    for(const b of $('projectList').querySelectorAll('[data-path]')){
      b.toggleAttribute('aria-current',b.dataset.path===selected);
      if(selected===b.dataset.path&&id==='projectCode')
        for(let dir=b.parentElement;dir?.matches('details');dir=dir.parentElement)dir.open=true;
    }
    const fromNote=!$('projectSourceView').hidden&&audition.selected();
    const fromChip=!$('projectChip').hidden;
    keyboard.release();audition.release();chip.release();
    for(const b of views){
      const name=b.getAttribute('aria-controls');
      $(name).hidden=name!==id;
      b.setAttribute('aria-pressed',String(name===id));
    }
    if(id==='projectChip')chip.show();
    if(id==='projectReference')reference(current.profile,channel);
    if(id==='projectKeyboard')keyboard.show(requested?false:fromChip?true:fromNote?false:undefined,false,requested);
  }
  for(const b of views)b.onclick=()=>showView(b.getAttribute('aria-controls'));
  const seconds=$('projectSeconds');
  const tabs=[...$('projectChannels').children];
  let fs,song,path,parts,channel=1,editor,loading,task,player,current;
  const saveState=$('saveState'),menu=$('projectMenu');
  let timer,revision=0;
  function state(message,error=false){
    saveState.textContent=message;
    saveState.classList.toggle('error',error);
  }
  function remember(){
    Object.assign(current,{path,song,channel,scroll:$('projectTree').scrollTop,
      folders:Array.from($('projectList').children,g=>g.open)});
  }
  async function flush(){
    if(!timer)return;
    clearTimeout(timer);timer=null;
    const ticket=revision;
    try{
      remember();
      await local.store.write(snapshot(projects,current.id));
      if(ticket===revision)state('Saved locally');
    }catch(error){
      if(ticket===revision)state('Local save failed · '+error.message+' · Export ZIP',true);
    }
  }
  function persist(){
    if(!local.store)return;
    revision++;
    state('Saving…');
    clearTimeout(timer);timer=setTimeout(flush,250);
  }
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.open=false;});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary').focus();}
  });
  menu.onclick=e=>{if(e.target.closest('button'))menu.open=false;};
  $('menuNew').onclick=()=>$('newProject').click();
  const audition=bindAudition(audio,shortcuts,{
    preview:(note,midi)=>auditionProjectNote(linked(),current.profile,note,midi),
    describe(root,n){
      root.replaceChildren('CH'+n.ch+' · '+hex(n.address));
      function table(kind,address){
        const label=kind[0].toUpperCase()+kind.slice(1);
        if(address===undefined){root.append(label+' —');return;}
        const button=document.createElement('button');
        button.textContent=label+' '+hex(address);
        button.onclick=()=>{
          try{
            const file=linked().find(legend()?'driver':kind,address);
            if(!file)throw Error('Missing '+kind+' table at '+hex(address));
            openTable({path:file.path,offset:address-file.base});
          }catch(error){report(error);}
        };
        root.append(button);
      }
      if(legend()){
        if(n.macros){
          root.append('Level '+n.level);
          table('volume',macroAddress(linked(),n.macros[0]));
          table('vibrato',macroAddress(linked(),64+n.macros[1]));
        }else{
          if(n.ch===3)root.append('NR32 '+hex(n.level,2));
          else table('volume',n.env);
          if(n.ch===4)root.append('Noise '+n.key+' · All keys retrigger this sound');
          else table('vibrato',n.mod);
        }
        if(n.ch===3)table('wave',n.wave);
        return;
      }
      if(n.ch===3){
        root.append('NR32 '+hex(n.volume,2));
        table('wave',n.wave);
      }else{
        root.append('Duty '+['12.5','25','50','75'][n.duty>>6]+'%');
        table('volume',n.volume);
      }
      table('vibrato',n.vibrato);
      root.append('Output '+['Off','R','L','L + R'][n.pan]);
    }
  });
  function saveVoice(note,files=[]){
    const name=prompt(files.length?'Instrument name · copy edited tables':'Instrument name in /instruments/ or /path · shares Project tables');
    if(name===null)return;
    const {instrumentPath,...attack}=note;
    const saved=saveInstrument(fs,name,attack,files);
    if(files.length){
      tables=null;
      lookupNotes.clear();
    }
    tree(saved);
    current.dirty=true;label();persist();
    return saved;
  }
  $('saveInstrument').onclick=()=>{
    const note=audition.selected();
    if(!note)return;
    try{
      const saved=saveVoice(note);
      if(saved)$('projectKeyStatus').textContent='Saved '+saved;
    }catch(error){$('projectKeyStatus').textContent=error.message;}
  };
  function pickNote(line){
    if(path!==song)return;
    try{
      const call=task?.call??0;
      stop();
      const notes=projectNotes(attacks(),channel,line);
      audition.select(notes,call);
      const focus=notes.length?$('projectAudition'):$('projectClose');
      focus.focus();
    }catch(error){audition.close();report(error);}
  }
  function stop(){
    code.stop();
    keyboard.release();audition.release();
    task=null;player?.stop();player=null;
    effects.display(null);
    editor?.highlight(null);
    transport('Stopped');
  }
  function changed(){
    lookupNotes.clear();
    tables=null;
    if(path===song)audition.close();
    else{audition.release();$('projectLimit').textContent='';}
    if(task)stop();
    current.dirty=true;label();persist();if(!code.active)transport('Edited');
  }
  function openConverted(file){
    stop();
    fs.writeText(file.path,file.source);
    tree(file.path);current.dirty=true;label();persist();
    showView('projectCode',file.path);
  }
  $('projectConvert').onclick=()=>{
    try{openConverted(convertSequence(fs,song));}
    catch(error){report(error);}
  };
  $('toggleFiles').onclick=()=>{
    const tree=$('projectTree');
    tree.hidden=!tree.hidden;
    $('toggleFiles').setAttribute('aria-expanded',String(!tree.hidden));
  };
  function show(active){
    if(active===!panel.hidden)return;
    if(active)stopAnalyzer();else stop();
    panel.hidden=!active;$('trace').hidden=active;
    $('toProject').setAttribute('aria-pressed',String(active));
    $('toAnalyzer').setAttribute('aria-pressed',String(!active));
  }
  function report(error){stop();transport('Error',error.message);}
  const legend=()=>current.profile==='ffl1'||current.profile==='ffl3';
  function selectChannel(ch){
    audition.close();channel=ch;persist();
    tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',String(i+1===ch)));
    if(parts)editor?.select(parts[ch],ch);
    task?.highlight?.();
  }
  tabs.forEach((tab,i)=>tab.onclick=()=>selectChannel(i+1));
  const graph=$('projectGraph'),waves=$('projectWave');
  function saveText(){
    fs.writeText(path,text.value);
    changed();
  }
  function writeGraph(bytes){
    // Keep the address, whitespace and any untouched bytes as typed.
    if(graph.hidden&&waves.hidden)return;
    text.value=replaceBytes(text.value,bytes);
    saveText();
  }
  function replaceBytes(source,bytes){
    let i=0;
    return source.replace(/\b[\da-f]{2}\b/gi,token=>{
      const byte=bytes[i++];
      return byte===parseInt(token,16)?token:byte.toString(16).padStart(2,'0').toUpperCase();
    });
  }
  const loadGraph=tableGraph(graph,writeGraph),wave=waveGraph($,writeGraph);
  function refreshGraph(offset=0){
    graph.hidden=waves.hidden=true;
    let kind=tableKind(path);
    if(!kind)return;
    if(kind==='driver')kind=/^(wave|volume|vibrato)_/i.exec(path.split('/').at(-1))?.[1]??kind;
    const hint=$('projectHint');
    try{
      const {base,bytes}=readTable(text.value,path);
      if(kind==='driver'){
        hint.textContent='Driver table · Hex bytes at '+hex(base)+' · Keep addresses fixed when editing.';
      }else if(kind==='wave'){
        waves.hidden=false;
        wave.load(()=>bytes,base,true,offset);
        hint.textContent='CH3 · Draw or use arrow keys. Each waveform uses 16 bytes at the address shown.';
      }else{
        graph.hidden=false;
        const volume=kind==='volume';
        $('projectValue').textContent=volume?'Level':'Pitch offset';
        loadGraph(()=>bytes,base,volume,offset,legend()?current.profile:undefined);
        if(legend()){
          hint.textContent=(volume?'Level 0–15 · Low nibble preserved':'Signed pitch offset')+
            ' · Drag vertically to edit. '+(current.profile==='ffl1'?'00 + byte offset jumps within this macro.':'00 + low, high bytes jumps to an address.');
          return;
        }
        hint.textContent=(volume?'CH1 / CH2 · Level 0–15':'CH1–3 · Signed period offset')+
          ' · Drag vertically to edit. Hex pairs are duration / value. 00 lo hi jumps to an address.';
      }
    }catch(error){hint.textContent=error.message;}
  }
  const back=$('backToSequence');
  let tables;
  const linked=()=>tables??=linkTables(fs);
  const symbols=()=>linked().symbols??=legendSymbols(linked(),current.profile);
  function lookup(line,column){
    if(path!==song)return;
    if(legend()){
      try{return legendTableAt(linked(),current.profile,channel,line,column,symbols);}catch{return;}
    }
    if(!/^\s*(?:[a-z_]\w*:\s*)?(?:F_)?(?:volume|wave|vibrato)\s/i.test(line))return;
    try{return linked().tableAt(line,channel,column);}catch{return;}
  }
  function openTable(hit){
    if(path!==song&&back.hidden)return;
    const previous=back.onclick;
    const view=previous?null:editor.saveView(),folderScroll=$('projectTree').scrollTop;
    select(hit.path,null,hit.offset,true);
    back.hidden=false;
    back.onclick=previous??(()=>{
      select(song,view);
      $('projectTree').scrollTop=folderScroll;
    });
    const item=$('projectList').querySelector('[aria-current]');
    item.closest('details').open=true;
    item.scrollIntoView({block:'nearest'});
    const token=Array.from(text.value.matchAll(/\S+/g))[hit.offset+1];
    if(token){
      if(!$('projectAudition').hidden)$('projectAudition').focus({preventScroll:true});
      else text.focus({preventScroll:true});
      text.setSelectionRange(token.index,token.index+2);
    }
  }
  async function select(next,view,offset=0,keepAudition=false){
    if(!keepAudition&&!view)audition.close();
    back.hidden=true;back.onclick=null;
    tables=null;
    show(true);stop();showView('projectSourceView');
    if(next!==song&&next.endsWith('.seq'))chip.clear();
    path=next;persist();
    const owner=current;
    const file=fs.get(path),isSong=path.endsWith('.seq');
    for(const b of $('projectList').querySelectorAll('[data-path]'))b.toggleAttribute('aria-current',b.dataset.path===path);
    $('projectPath').textContent=path;
    $('projectConvert').hidden=$('projectChannels').hidden=!isSong;
    host.hidden=!isSong;text.hidden=isSong;
    graph.hidden=waves.hidden=true;
    const hint=$('projectHint');
    transport('Ready');
    if(!isSong){
      text.value=file.data;text.readOnly=path==='/project.json';
      if(text.readOnly)hint.textContent='Project metadata';
      else refreshGraph(offset);
      return;
    }
    song=path;
    $('projectSong').title=$('projectSong').textContent=song.split('/').pop();
    if(!view)parts=readSequence(file.data,current.profile);
    for(const part of Object.values(parts))part.resolveTable=(kind,name)=>
      linked().resolveTable(kind,name);
    hint.textContent='Right-click NOTE to audition its instrument, or a table name / $address to edit it.';
    if(legend()){
      hint.textContent=(current.profile==='ffl1'?'I · NOTE 0–11, length code 0–15 (0, 15 = WAIT_0F)':'III · NOTE / CH4 NOISE 0–11, length code 0–15')+' · Right-click NOTE or NOISE to audition. Ctrl/Cmd-click table operands.';
      const profile=current.profile;
      for(const part of Object.values(parts)){
        part.profile=profile;
        part.legendSymbols=symbols;
        part.compile=ch=>compileLegend(part,ch,profile);
      }
    }
    if(view){
      editor.restoreView(view);
      return;
    }
    try{
      loading??=import('../sequencer/editor.js').then(m=>m.createEditor(host,()=>{
        fs.writeText(song,sequenceText(parts));changed();
      },null,{lookup,symbols,open:openTable,read:p=>fs.get(p).data,audition:pickNote}));
      editor=await loading;
      if(current!==owner||path!==next)return;
      editor.clear();selectChannel(channel);

    }catch(error){loading=null;report(error);}
  }
  text.oninput=()=>{if(!text.readOnly){saveText();refreshGraph();}};
  function add(kind,dir='/sequences/'){
    const name=prompt('New file in '+dir+' · name or /path');
    if(!name)return;
    try{
      if(legend()&&['volume','wave','vibrato'].includes(kind)){
        const dest=destination(dir,name,'.dat'),slash=dest.lastIndexOf('/')+1;
        const stem=dest.slice(slash,-4);
        if(!/^\w+$/.test(stem))throw Error('Use letters, numbers and underscores for sequence table names.');
        const id=kind+'_'+(stem.toLowerCase().startsWith(kind+'_')?stem.slice(kind.length+1):stem);
        if(linked().files.some(f=>f.path.split('/').pop().toUpperCase()===id.toUpperCase()+'.DAT'))
          throw Error('Table name already used · '+id);
        const to=dest.slice(0,slash)+id+'.dat';
        return commitFile({action:'newTable',to},to);
      }
      const next=destination(dir,name,kind==='sequences'?'.seq':'.'+extensions[kind]);
      if(fs.list().some(f=>f.path.toLowerCase()===next.toLowerCase()))throw Error('Name already in use');
      let data;
      if(kind==='sequences'){
        const parts={1:{base:0x5000,text:'END'},2:{base:0x6000,text:'TEMPO 128\nEND'},3:{base:0x7000,text:'END'}};
        if(current.profile==='ffl3')parts[4]={base:0x4000,text:'END'};
        data=sequenceText(parts);
      }else{
        const addr=prompt('Start address in hex, e.g. 4400');
        if(addr===null)return;
        if(!/^[0-7][0-9a-f]{3}$/i.test(addr))throw Error('Expected 0000–7FFF');
        const base=parseInt(addr,16);
        data=tableText(base,kind==='driver'?[0]:kind==='wave'?new Uint8Array(16):[8,kind==='volume'?0x80:0,0,base&255,base>>8]);
      }
      commitFile({action:'create',to:next,data},next);
    }catch(error){report(error);}
  }
  function openFile(p){
    if(p.endsWith('.sfx')){showView('projectSfx');effects.select(p);}
    else if(p.endsWith('.js'))showView('projectCode',p);
    else if(instrumentPath.test(p))showView('projectKeyboard',p);
    else return select(p);
    for(const b of $('projectList').querySelectorAll('[data-path]'))b.toggleAttribute('aria-current',b.dataset.path===p);
  }
  const commitFile=bindFileMenu($('projectTree'),{
    project:()=>current,add,
    attack:()=>keyboard.currentAttack()??audition.selected()??attacks().notes.find(n=>n.ch===channel),
    update(next,focus,{action,from,to}){
      const mapped=p=>action==='rename'&&p&&(p===from||from.endsWith('/')&&p.startsWith(from))?to+p.slice(from.length):p;
      const effect=mapped($('effectFile').value);
      stop();audition.close();
      current.fs=fs=next;
      song=mapped(song);
      if(!fs.get(song))song=fs.list().find(f=>f.path.endsWith('.seq')).path;
      const previous=mapped(path);
      changed();
      effects.refresh(fs,effect&&fs.get(effect)?effect:'');
      tree(focus);
      const target=focus&&!focus.endsWith('/')?focus:null;
      if(target&&(target.endsWith('.seq')||tableKind(target)))return select(target);
      // Keep the underlying Sequence view valid even when opening Code or SFX.
      $('projectSong').title=$('projectSong').textContent=song.split('/').pop();
      select(previous&&fs.get(previous)?previous:song);
      if(target)openFile(target);
    }
  });
  function appendFile(parent,p){
    const b=document.createElement('button');
    b.dataset.path=b.dataset.filePath=p;b.textContent=p.split('/').pop();
    b.onclick=()=>openFile(p);
    b.toggleAttribute('aria-current',p===path);
    parent.append(b);
  }
  function tree(next){
    const list=$('projectList');
    const open=new Map([...list.querySelectorAll('details')].map(g=>[g.dataset.folder,g.open]));
    list.replaceChildren();
    const paths=fs.list().map(f=>f.path).sort();
    // Suggested folders are shortcuts only. File types never depend on them.
    const groups=new Map([['/',list]]);
    function folder(prefix,kind){
      if(groups.has(prefix))return groups.get(prefix);
      const slash=prefix.lastIndexOf('/',prefix.length-2);
      const parent=folder(prefix.slice(0,slash+1));
      const group=document.createElement('details'),label=document.createElement('summary');
      label.textContent=prefix.slice(slash+1);
      group.dataset.folder=label.dataset.filePath=prefix;
      if(kind){
        const plus=document.createElement('button');
        plus.textContent='+';plus.title='Add '+kind;plus.className='addFile';
        plus.onclick=e=>{e.preventDefault();add(kind,prefix);};
        label.append(plus);
      }
      group.append(label);
      group.open=!!next?.startsWith(prefix)||(open.get(prefix)??(!kind||paths.length<12));
      parent.append(group);
      groups.set(prefix,group);
      return group;
    }
    folder('/sequences/','sequences');
    for(const kind of legend()?['volume','vibrato','wave','driver']:['volume','vibrato','wave'])folder('/tables/'+kind+'/',kind);
    folder('/instruments/').className='instruments';
    folder('/sfx/');
    folder('/examples/');
    for(const p of paths)folder(p.slice(0,p.lastIndexOf('/')+1));
    for(const p of paths)if(!p.endsWith('/.keep'))appendFile(groups.get(p.slice(0,p.lastIndexOf('/')+1)),p);
  }
  const projects=[],picker=$('projectSelect'),dialog=$('newDialog');
  const notice=$('projectNotice');
  function label(){
    picker.options[current.id].textContent=current.name+' · '+current.profile.toUpperCase()+(current.dirty?' *':'');
  }
  function activate(entry,initial=false){
    if(current){
      remember();
      stop();
      editor?.clear();parts=null;
    }
    lookupNotes.clear();
    chip.clear();current=entry;
    tabs[3].hidden=entry.profile!=='ffl3';
    ({fs,song,channel}=entry);
    path=null;
    picker.value=String(entry.id);
    label();
    notice.textContent='';
    $('filesOrigin').textContent=entry.profile.toUpperCase()+(entry.count?' · '+entry.count+' tracks':'');
    $('projectSong').title=$('projectSong').textContent=song.split('/').pop();
    effects.open(fs,current.profile);
    // Don't inherit collapsed folders from the previous project.
    $('projectList').replaceChildren();
    tree(entry.path??song);
    if(entry.folders)entry.folders.forEach((open,i)=>{if(open!==undefined)$('projectList').children[i].open=open;});
    $('projectTree').scrollTop=entry.scroll??0;
    if(initial)return;
    select(entry.path??song);
    restoreAnalyzer(entry.source);
  }
  function addProject(files,fallback,source,saved){
    const meta=JSON.parse(files.get('/project.json').data);
    const base=typeof meta.name==='string'&&meta.name.trim()?meta.name.trim():fallback;
    let name=base;
    for(let i=2;projects.some(p=>p.name===name);i++)name=base+' ('+i+')';
    files.writeText('/project.json',JSON.stringify({...meta,name},null,2));
    const entry={id:projects.length,fs:files,name,profile:meta.profile,count:meta.source?.tracks,
      source,channel:1,song:source?sequencePath(source.track):files.list().find(f=>f.path.endsWith('.seq')).path};
    if(saved)Object.assign(entry,saved);
    projects.push(entry);
    picker.add(new Option(name,entry.id));
    if(saved)picker.options[entry.id].textContent=name+' · '+meta.profile.toUpperCase()+(entry.dirty?' *':'');
    else activate(entry,entry.id===0);
    return entry;
  }
  picker.onchange=()=>activate(projects[picker.selectedIndex]);
  const sourceDialog=$('projectSource');
  $('newProject').onclick=()=>sourceDialog.showModal();
  $('fromGBS').onclick=()=>{
    sourceDialog.close();
    $('file').click();
  };
  $('fromTemplate').onclick=()=>{
    sourceDialog.close();
    $('projectName').value='Untitled';
    $('projectProfile').value='ffl2-journey';
    dialog.showModal();$('projectName').select();
  };
  $('cancelProject').onclick=()=>dialog.close();
  $('createProject').onsubmit=e=>{
    e.preventDefault();
    const name=$('projectName').value.trim();
    if(!name)return;
    dialog.close();
    const choice=$('projectProfile').value;
    addProject(choice==='ffl2-journey'?journeyProject():newProject(choice),name);
  };
  if(local.data){
    for(const saved of local.data.items)addProject(saved.fs,'Untitled',null,saved);
    activate(projects[local.data.active],true);
    state('Saved locally');
  }else{
    addProject(journeyProject(),'Journey');
    if(local.error)state('Local storage unavailable · Export ZIP',true);
    else state('Local autosave on');
  }
  $('toProject').onclick=()=>path?show(true):select(song);
  $('toAnalyzer').onclick=()=>show(false);
  function download(zip){
    const link=document.createElement('a');
    link.download=current.name.replace(/[^\p{L}\p{N}._ -]/gu,'_')+(zip?'.project.zip':'.project.json');
    try{link.href=URL.createObjectURL(new Blob([zip?projectZip(fs):saveProject(fs)],{type:zip?'application/zip':'application/json'}));}
    catch(error){notice.textContent=error.message;return;}
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    current.dirty=false;label();persist();notice.textContent='Downloaded '+link.download;
  };
  $('exportZip').onclick=()=>download(true);
  $('saveProject').onclick=()=>download(false);
  $('openProject').onclick=()=>$('projectFile').click();
  $('projectFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    try{
      if(file.size>4194304)throw Error('Project archive exceeds 4 MiB');
      addProject(await importProject(new Uint8Array(await file.arrayBuffer())),file.name.replace(/(?:\.project)?\.(zip|json)$/i,'')||'Untitled');
    }catch(error){notice.textContent=error.message;}
  };
  pause.onclick=()=>player?.toggle();
  halt.onclick=stop;
  seconds.onchange=()=>{
    audition.close();if(task)stop();
    if(!$('projectKeyboard').hidden)keyboard.show();
  };
  play.onclick=()=>start(false);
  $('projectStep').onclick=()=>{keyboard.release();if(player)player.step();else start(true);};
  async function start(step){
    audition.close();stop();transport('Loading','Loading audio…');
    const token=task={},isCurrent=()=>task===token;
    try{
      const unlimited=seconds.value==='unlimited';
      const prepared=await audio(isCurrent,true);
      if(!isCurrent())return;
      const {apu,context}=prepared;
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      if(!isCurrent())return;
      chip.output(context);
      let lastLine,lastChannel;
      const lines=[];
      token.highlight=()=>{
        if(song!==path)return;
        lastChannel=channel;lastLine=lines[channel];
        editor?.highlight(lastLine,true);
      };
      const {track,profile,programs}=compileProject(fs,song),ahead=[],values=[],last=[];
      const seq=streamWithSfx(null,track,profile,programs);
      const end=unlimited?Infinity:Number(seconds.value)*44100;
      token.trigger=seq.start;
      function next(){
        const tick=seq();
        if(!unlimited){
          tick.done=frame(tick.call+1)>=end;
          if(tick.done)tick.endSample=end;
        }
        if(tick.done){token.trigger=null;effects.transport(false);}
        return tick;
      }
      player=streamPlayer(context,apu,next,tick=>{
        for(const e of tick.events)ahead[e.channel]=programs[e.channel].lines.get(e.address);
        return {lines:ahead.slice(),snapshot:registerSnapshot(values,tick.words,tick.call?3:0,last)};
      },(state,tick)=>{
        effects.display(tick.sfx);
        chip.update(tick.view.snapshot);
        token.call=tick.call;
        if(state==='End')stop();
        else{
          Object.assign(lines,tick.view.lines);
          if(channel!==lastChannel||lines[channel]!==lastLine)token.highlight();
        }
        transport(state,streamLabel(state,tick));
      },report,{ahead:.08});
      if(step)player.step();
      else player.resume();
    }catch(error){if(isCurrent())report(error);}
  }
  return {stop,resume(){select(current.path??song);},analyze:()=>show(false),activate,
    importGbs:(data,name,source)=>addProject(openProject(data),name,source)};
}
