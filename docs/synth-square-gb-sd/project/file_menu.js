// SPDX-License-Identifier: BSD-3-Clause
import {installSpuFileContextMenu} from '../../synth-spu/file_context_menu.js';
import {fileChange,parentPath} from './file_actions.js';
import {instrumentFile} from './instruments.js';
import {exampleEffect} from './effects.js';

export function bindFileMenu(root,{project,update,attack,add}){
  const histories=new WeakMap();
  const history=()=>{
    const entry=project();
    if(!histories.has(entry))histories.set(entry,[]);
    return histories.get(entry);
  };
  function commit(change,focus){
    const result=fileChange(project().fs,change);
    const log=history();
    log.push({undo:result.undo,focus:change.from});
    if(log.length>20)log.shift();
    update(result.fs,focus,change);
  }
  const folder=p=>p.endsWith('/')?p:parentPath(p);
  const fixed=p=>p==='/'||p==='/project.json'||p.endsWith('/')&&
    (p.startsWith('/tables/')||p.split('/').length<4);
  const menu=installSpuFileContextMenu({root,closeOnScroll:false,onError:e=>alert(e.message),
    getActions(p){
      const lock=fixed(p)||p==='/index.js';
      const lastSong=p.startsWith('/sequences/')&&!project().fs.list().some(f=>
        f.path.endsWith('.seq')&&!(p.endsWith('/')?f.path.startsWith(p):f.path===p));
      return [
        ['undo','Undo file operation',!history().length],
        ['duplicate','Duplicate',fixed(p)],['rename','Rename…',lock],['delete','Delete',lock||lastSong],
        ['new','New instrument…'],['code','New JavaScript file…'],['sequence','New sequence…'],
        ['effect','New SFX…'],...(p.startsWith('/tables/')?[['table','New table…']]:[]),
        ['folder','New folder…',p.startsWith('/tables/')]
      ].map(([id,label,disabled])=>({id,label,disabled}));
    },
    onAction(id,p){
      const {fs,profile}=project();
      if(id==='undo'){
        const log=history(),last=log.at(-1),next=last.undo(fs);
        log.pop();update(next,last.focus,{});return;
      }
      if(id==='delete'){
        if(confirm('Delete '+p+'? References in Code and sequences are not rewritten.'))
          commit({action:id,from:p});
        return;
      }
      const dir=folder(p);
      if(id==='table')return add(dir.split('/')[2]);
      if(id==='sequence')return add('sequences',dir.startsWith('/sequences/')?dir:'/sequences/');
      if(id==='rename'||id==='duplicate'){
        const group=p.endsWith('/'),src=p.replace(/\/$/,'');
        const parent=p==='/index.js'?'/examples/':parentPath(src);
        const ext=group?'':src.slice(src.lastIndexOf('.'));
        const name=src.slice(parentPath(src).length,ext?-ext.length:undefined);
        let to;
        if(id==='rename'){
          const value=prompt('Rename '+p+' · references are not rewritten',name)?.trim();
          if(!value)return;
          if(value.includes('/')||value.includes('\\'))throw Error('Enter a name only');
          to=parent+value.normalize('NFC')+(group?'/':ext);
          if(to===p)return;
        }else{
          let i=1;
          do{to=parent+name.slice(0,38)+'_copy'+(i===1?'':i)+(group?'/':ext);i++;}
          while(fs.list().some(f=>group?f.path.startsWith(to):f.path.toLowerCase()===to.toLowerCase()));
        }
        if(group&&fs.list().some(f=>f.path.startsWith(to)))throw Error('Folder already exists');
        commit({action:id,from:p,to},to);
        return;
      }
      const base={code:'/examples/',effect:'/sfx/',new:'/instruments/',folder:dir==='/'?'/examples/':dir}[id];
      const target=dir.startsWith(base)?dir:base;
      const note=id==='new'?attack():null;
      if(id==='new'&&!note)throw Error('Select a NOTE in Sequence or open a playable sequence first.');
      const name=prompt((id==='folder'?'New folder in ':'File name without extension in ')+target)?.trim();
      if(!name)return;
      if(id!=='new'&&!/^[\w-]+$/.test(name))throw Error('Use letters, digits, underscores or hyphens');
      const file=note&&instrumentFile(name,profile,note);
      const to=target+(file?file.path.split('/').pop():name+({code:'.js',effect:'.sfx',folder:'/.keep'})[id]);
      if(id==='folder'&&fs.list().some(f=>f.path.startsWith(parentPath(to))))throw Error('Folder already exists');
      commit({action:'create',to,data:file?file.data:id==='effect'?exampleEffect:''},id==='folder'?parentPath(to):to);
    }
  });
  root.addEventListener("wheel",()=>menu.close(),{passive:true});
  return commit;
}
