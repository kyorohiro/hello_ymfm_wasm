// SPDX-License-Identifier: BSD-3-Clause
// A single audition channel. Releasing an older key must not cut the newer note.
export function bindKeyboard(root,visible,press,release){
  const keys='awsedftgyhujk';
  const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B','C'];
  const buttons=[];
  let owner=null;
  function reset(){
    owner=null;
    for(const key of buttons)key.setAttribute('aria-pressed','false');
  }
  function down(id,index){
    release();
    owner=id;
    buttons[index].setAttribute('aria-pressed','true');
    press(60+index);
  }
  function up(id){
    if(id===owner)release();
  }
  let column=1;
  for(const [i,char] of [...keys].entries()){
    const key=document.createElement('button');
    const note=names[i]+(i===12?5:4);
    const sharp=names[i].includes('♯');
    key.classList.toggle('sharp',sharp);
    key.style.gridColumn=(sharp?column-1:column)+' / span 2';
    if(!sharp)column+=2;
    key.type='button';
    key.textContent=char.toUpperCase();
    key.title=note;
    key.setAttribute('aria-label',note+' · '+char.toUpperCase());
    key.setAttribute('aria-keyshortcuts',char.toUpperCase());
    key.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();
      key.focus({preventScroll:true});
      key.setPointerCapture(e.pointerId);
      down(e.pointerId,i);
    };
    key.onpointerup=key.onpointercancel=key.onlostpointercapture=e=>up(e.pointerId);
    key.onkeydown=e=>{
      if(e.code==='Space'||e.code==='Enter'){
        e.preventDefault();
        if(!e.repeat)down(e.code,i);
      }
    };
    buttons.push(key);
    root.append(key);
  }
  reset();
  window.addEventListener('keydown',e=>{
    if(!visible()||e.repeat||e.isComposing||e.metaKey||e.ctrlKey||e.altKey||
      e.target.closest?.('input,textarea,select,[contenteditable]'))return;
    const index=buttons.findIndex((_,i)=>e.code==='Key'+keys[i].toUpperCase());
    if(index<0)return;
    e.preventDefault();
    down(e.code,index);
  });
  window.addEventListener('keyup',e=>up(e.code));
  const cancel=()=>{if(owner!==null)release();};
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
  return reset;
}
