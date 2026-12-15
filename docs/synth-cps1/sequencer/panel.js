// SPDX-License-Identifier: BSD-3-Clause
import {loadMonacoRuntime} from '../../playground/playground_monaco.js?v=fm2610-code-monaco-1';
import {assembleSongWithLines} from './assembler.js';
import {Cps1Score} from './score.js';

export function setupSequencer($) {
  const source = $('seqText'), host = $('seqEditor'), status = $('seqStatus');
  const step = $('seqStep'), table = $('seqTrace').tBodies[0];
  let editor, markings, score, lines, loading;

  function reset() {
    score = null;
    lines = null;
    table.replaceChildren();
    markings?.clear();
    status.textContent = '';
    step.disabled = source.disabled;
  }

  function showLine(line, focus = false) {
    if (!line) return;
    if (editor) {
      markings.set([{range: {startLineNumber:line, endLineNumber:line, startColumn:1, endColumn:1},
        options:{isWholeLine:true,className:'seq-current-line'}}]);
      editor.revealLineInCenterIfOutsideViewport(line);
    } else {
      const text = source.value.split('\n');
      const start = text.slice(0,line-1).reduce((n,s) => n+s.length+1,0);
      if (focus) source.focus({preventScroll:true});
      source.setSelectionRange(start,start+text[line-1].length);
    }
  }

  step.onclick = () => {
    try {
      if (!score) {
        const options = {version:$('seqVersion').value,base:0x4000};
        const built = assembleSongWithLines(source.value,options);
        score = Cps1Score.fromBinary(built.bytes,options);
        lines = built.lines;
      }
      const frame = score.stepTick();
      table.replaceChildren();
      markings?.clear();
      const releases = frame.gateReleases.map(({slot,notePc,noteTick,write}) => ({
        slot, pc:notePc, mnemonic:'Gate end', operands:['(note at tick '+noteTick+')'], fmPreview:{writes:[write]}
      }));
      const events = [...releases, ...frame.instructions];
      for (const item of events) {
        const row = table.insertRow();
        const line = lines.get(item.pc);
        for (const value of [item.slot, '$'+item.pc.toString(16).toUpperCase(), line,
          [item.mnemonic, item.operands.join(', ')].join(' ').trim()]) row.insertCell().textContent = value;
        const button = document.createElement('button');
        button.textContent = String(line);
        button.setAttribute('aria-label','Show source line '+line);
        button.onclick = () => showLine(line,true);
        row.cells[2].replaceChildren(button);
        const preview = row.insertCell();
        if (item.fmPreview?.writes) {
          const hex = value => '$' + value.toString(16).toUpperCase().padStart(2, '0');
          preview.textContent = item.fmPreview.writes.map(({register,value}) => {
            const name = register === 8 ? ((value & 0x78) ? 'Key On' : 'Key Off') : register < 0x30 ? 'KC' : 'KF';
            return name + ' ' + hex(register) + '←' + hex(value);
          }).join(' · ');
        } else preview.textContent = item.fmPreview?.reason ?? '';
      }
      status.textContent = 'Tick '+frame.tick+(score.ended ? ' · End' : '');
      const last = events.at(-1);
      if (last) showLine(lines.get(last.pc));
      if (frame.fault) {
        showLine(lines.get(frame.fault.pc));
        throw Error(frame.fault.slot+' · '+frame.fault.message);
      }
      step.disabled = score.ended;
    } catch (error) {
      status.textContent = error.message;
      step.disabled = true;
    }
  };
  source.oninput = reset;
  $('seqVersion').onchange = reset;
  $('seqReset').onclick = reset;

  async function load() {
    const response = await fetch(new URL('./duet.seq', import.meta.url));
    if (!response.ok) throw Error('Could not load duet.seq');
    source.value = await response.text();
    source.disabled = false;
    reset();
    try {
      const monaco = await loadMonacoRuntime();
      host.hidden = false;
      editor = monaco.editor.create(host, {value:source.value, language:'plaintext', theme:'vs-dark',
        ariaLabel:'Sequence source', automaticLayout:true, minimap:{enabled:false}, scrollBeyondLastLine:false});
      markings = editor.createDecorationsCollection();
      editor.onDidChangeModelContent(() => {source.value = editor.getValue(); reset();});
      source.hidden = true;
    } catch {
      host.hidden = true;
    }
  }
  return () => {
    loading ??= load().catch(error => {status.textContent = error.message; loading = null;});
    editor?.layout();
  };
}
