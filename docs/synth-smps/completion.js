// SPDX-License-Identifier: BSD-3-Clause
import {flags,hex,noteName} from './driver.js';

const commands=['NOTE','REST','DRUM','DURATION','DATA',
  ...flags.filter(([name])=>!name.startsWith('UNUSED')).map(([name])=>name.replaceAll(' ','_'))];
const folders={VOICE:'fm',PSG_ENV:'psg',DRUM:'dac'};

// Only replace the current token. Leave labels, durations and comments intact.
export function completions(text,start,end,files,sonic1=false) {
  const line=text.lastIndexOf('\n',start-1)+1;
  const before=text.slice(line,start);
  if(before.includes(';') || /[^\w$#]/.test(text.slice(start,end))) return [];
  const prefix=before.match(/[\w$#]*$/)[0];
  const suffix=text.slice(end).match(/^[\w$#]*/)[0];
  const from=start-prefix.length, to=end+suffix.length;
  const context=text.slice(line,from).replace(/^\s*(?:[a-z_]\w*:\s*)?/i,'').toUpperCase();
  const choices=[];
  function add(value,detail='',space=false) {
    if(start===end && !value.toUpperCase().startsWith(prefix.toUpperCase())) return;
    choices.push({from,to,insert:value+(space && !/[ \t,]/.test(text[to])?' ':''),
      title:detail?value+' · '+detail:value});
  }
  if(!context && text[to]!==':') {
    if(sonic1) {
      add('CLEAR_PUSH','$ED');
      add('STOP_SPECIAL_FM4','$EE');
    }
    for(const name of commands) {
      const index=flags.findIndex(([flag])=>flag.replaceAll(' ','_')===name);
      add(name,index<0?'':'$'+hex(224+index),index<0 || flags[index][1]>1);
    }
  } else if(/^(VOICE|DRUM|PSG_ENV)\s+$/.test(context)) {
    const command=context.trim();
    if(command==='PSG_ENV') add('$00','Off');
    for(const path of files.keys()) {
      const match=/^(fm|dac|psg)\/([\da-f]{2})\.hex$/i.exec(path);
      if(match && match[1]===folders[command]) add('$'+match[2],path);
    }
  } else if(/^NOTE\s+$/.test(context)) {
    for(let op=0x81;op<=0xdf;op++) add(noteName(op));
  } else if(/^(CALL|JUMP)\s+$/.test(context) ||
    /^LOOP\s+(?:(?:\$[A-F\d]+|\d+)(?:\s*,\s*|\s+)){2}$/.test(context)) {
    for(const [i,row] of text.split('\n').entries()) {
      const match=/^\s*([a-z_]\w*):/i.exec(row);
      if(match) add(match[1],'L'+(i+1));
    }
  }
  return choices;
}

export function bindCompletion(editor,button,menu,files,sonic1=false) {
  button.hidden=!files;
  menu.hidden=true;
  editor.onkeydown=button.onclick=menu.onclick=menu.onkeydown=null;
  if(!files) return;
  let choices;
  function close() {
    menu.hidden=true;
    editor.focus({preventScroll:true});
  }
  function accept() {
    const choice=choices[menu.selectedIndex];
    close();
    if(!choice) return;
    editor.setRangeText(choice.insert,choice.from,choice.to,'end');
    editor.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function open() {
    choices=completions(editor.value,editor.selectionStart,editor.selectionEnd,files,sonic1);
    menu.replaceChildren(...choices.map(c=>new Option(c.title)));
    if(!choices.length) menu.add(new Option('No suggestions'));
    menu.selectedIndex=0;
    menu.size=Math.max(2,Math.min(6,menu.length));
    menu.hidden=false;
    const line=editor.value.slice(0,editor.selectionStart).split('\n').length;
    const y=line*parseFloat(getComputedStyle(editor).lineHeight)+10-editor.scrollTop;
    menu.style.top=Math.max(0,Math.min(y,editor.clientHeight-menu.offsetHeight))+'px';
    menu.focus();
  }
  button.onclick=open;
  editor.onkeydown=e=>{
    if(e.ctrlKey && e.code==='Space' && !e.isComposing) {
      e.preventDefault();
      open();
    }
  };
  menu.onblur=()=>{menu.hidden=true;};
  menu.onclick=e=>{if(!menu.hidden) accept();};
  menu.onkeydown=e=>{
    if(e.key==='Escape' || e.key==='Enter' || e.key==='Tab') {
      e.preventDefault();
      if(e.key==='Escape') close();
      else accept();
    }
  };
}
