// SPDX-License-Identifier: BSD-3-Clause
const hex=(n,width)=>'$'+n.toString(16).toUpperCase().padStart(width,'0');
const write=w=>w?hex(0xff10+w.reg,4)+' ← '+hex(w.value,2):'—';

export function bindComparison(compile){
  const $=id=>document.getElementById(id);
  const file=$('compareFile'),scope=$('compareScope'),run=$('compareRun');
  const result=$('compareResult'),rows=$('compareRows'),table=$('compareTable');
  let worker;
  function reset(){
    worker?.terminate();
    worker=null;
    rows.replaceChildren();
    table.hidden=true;
    result.textContent='';
    run.disabled=!file.files.length;
  }
  function report(data){
    reset();
    if(data.error){result.textContent=data.error;return;}
    const {expectedCount,actualCount,matched,differences,sequenceSamples,vgmSamples,loop}=data;
    const count=Math.max(expectedCount,actualCount);
    const status=!count?'No writes in scope':differences.length?'Different writes':
      sequenceSamples===vgmSamples?'Match':'Writes match · length differs';
    result.textContent=status+' · '+matched+'/'+count+' exact pairs · Sequence / VGM '+
      expectedCount+' / '+actualCount+' writes · '+sequenceSamples+' / '+vgmSamples+' samples'+
      (loop?' · first pass only':'');
    table.hidden=!differences.length;
    for(const {index,a,b} of differences){
      const row=rows.insertRow();
      for(const v of [index,a?(a.play||'INIT'):'—',write(a),a?.sample??'—',write(b),b?.sample??'—',a&&b?b.sample-a.sample:'—'])
        row.insertCell().textContent=v;
    }
  }
  function compare(){
    reset();
    if(!file.files.length)return;
    try{
      const calls=compile();
      const task=worker=new Worker(new URL('./vgm_compare_worker.js',import.meta.url),{type:'module'});
      run.disabled=true;
      result.textContent='Comparing…';
      task.onmessage=e=>{if(task===worker)report(e.data);};
      task.onerror=()=>{if(task===worker)report({error:'Could not load the VGM comparison worker.'});};
      task.postMessage({calls,file:file.files[0],scope:scope.value});
    }catch(error){report({error:error.message});}
  }
  file.onchange=scope.onchange=run.onclick=compare;
  window.addEventListener('pagehide',reset);
  return reset;
}
