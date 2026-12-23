// SPDX-License-Identifier: BSD-3-Clause
import {referencePanel,referenceFiles} from '../synth/synth_reference.js';
import {apiEntries,opcodeEntries,types,typeName,aiName,aiGuide,chipExample,codeExample,scoreExample,
  numbering,notation,durations} from './reference.js';

export function setupReference($){
  const snippet={name:'play-sequence.js',content:''};
  const files=referenceFiles($('refDialog'),{snippet,
    types:{name:typeName,content:types},guide:{name:aiName,content:aiGuide()}
  });
  for(const file of $('referenceFiles').querySelectorAll('button'))
    file.onclick=()=>files.show(file.dataset.referenceFile);
  const common={openTypes:()=>files.show('types'),copyGuide:files.copyGuide};
  const driver=$('seqVersion');
  const refresh=referencePanel($('seqRefToggle'),$('seqRef'),{
    ...common,title:()=>'Opcodes · '+driver.value,entries:()=>opcodeEntries(driver.value),
    start:()=>({help:notation,example:scoreExample+'\n\n'+durations(driver.value)})
  });
  driver.addEventListener('revisionchange',refresh);
  referencePanel($('codeRefToggle'),$('codeRef'),{
    ...common,title:()=>'JavaScript API',entries:apiEntries,
    start:()=>({help:numbering,example:chipExample+'\n\n// Or load a score\n'+codeExample})
  });
  return content=>{
    snippet.content=content;
    files.show('snippet','Press Ctrl+C or Cmd+C to copy.');
    $('refDialog').querySelector('textarea').select();
  };
}
