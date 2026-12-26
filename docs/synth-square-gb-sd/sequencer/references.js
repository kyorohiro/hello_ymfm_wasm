// SPDX-License-Identifier: BSD-3-Clause

// All targets are in this channel. A local list avoids creating a second
// editor whose pending tree and highlight work can outlive the peek widget.
export function bindReferences(m,editor,host,uses){
  const panel=document.createElement('div');
  panel.className='branchList';
  panel.hidden=true;
  const heading=document.createElement('strong');
  const list=document.createElement('div');
  list.setAttribute('role','menu');
  panel.append(heading,list);
  host.append(panel);

  function close(){
    if(panel.hidden)return;
    panel.hidden=true;
    list.replaceChildren();
  }
  function jump(ref){
    close();
    editor.focus();
    editor.setPosition({lineNumber:ref.line,column:ref.from+1});
    editor.revealLineInCenterIfOutsideViewport(ref.line);
  }
  // Keep focus inside the list until click, including WebKit button clicks.
  panel.onmousedown=e=>e.preventDefault();
  panel.onfocusout=e=>{
    if(!panel.contains(e.relatedTarget))close();
  };
  panel.onkeydown=e=>{
    const n=list.childElementCount;
    const index=Array.prototype.indexOf.call(list.children,e.target);
    if(e.key==='Escape'){
      close();
      editor.focus();
    }else if(!n)return;
    else if(e.key==='ArrowDown')list.children[(index+1)%n].focus();
    else if(e.key==='ArrowUp')list.children[(index+n-1)%n].focus();
    else if(e.key==='Home')list.firstElementChild.focus();
    else if(e.key==='End')list.lastElementChild.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  editor.onDidChangeModel(close);
  editor.onDidChangeModelContent(close);
  editor.addAction({
    id:'square-gb.findBranches',label:'Find label references',
    keybindings:[m.KeyMod.Shift|m.KeyCode.F12],
    contextMenuGroupId:'navigation',contextMenuOrder:2,
    run(){
      const model=editor.getModel();
      if(!model)return;
      const hit=uses(model,editor.getPosition());
      const refs=hit?.references??[];
      if(refs.length===1)return jump(refs[0]);
      close();
      heading.textContent=hit?hit.token.word+' · '+refs.length+' references':'Select a label or branch target';
      list.setAttribute('aria-label',heading.textContent);
      for(const ref of refs){
        const button=document.createElement('button');
        button.type='button';
        button.setAttribute('role','menuitem');
        button.tabIndex=-1;
        button.textContent=ref.line+'  '+model.getLineContent(ref.line).trim();
        button.onclick=()=>jump(ref);
        list.append(button);
      }
      panel.hidden=false;
      list.scrollTop=0;
      panel.tabIndex=-1;
      (list.firstElementChild??panel).focus({preventScroll:true});
    }
  });
}
