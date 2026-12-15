// SPDX-License-Identifier: BSD-3-Clause
import {loadMonacoRuntime} from '../../playground/playground_monaco.js?v=fm2610-code-monaco-1';
import {assembleSongWithLines} from './assembler.js';
import {readOkiInstrumentTable} from './oki-phrase.js';
import {Cps1Score} from './score.js';

const hex = (value, digits = 2) => value.toString(16).toUpperCase().padStart(digits, '0');
const hexBytes = bytes => Array.from(bytes, byte => hex(byte)).join(' ');

export function setupSequencer($) {
  const source = $('seqText'), host = $('seqEditor'), status = $('seqStatus');
  const step = $('seqStep'), table = $('seqTrace').tBodies[0];
  const monitor = $('seqTracks'), tracksBody = monitor.querySelector('tbody');
  const binaryView = $('seqHex'), dump = binaryView.querySelector('pre');
  let binary, baseAddress;
  function showBinary() {
    if (!binaryView.open || !binary || dump.textContent) return;
    const rows = [];
    for (let offset = 0; offset < binary.length; offset += 16) {
      rows.push('$'+hex(baseAddress + offset, 4)+'  '+hexBytes(binary.subarray(offset, offset+16)));
    }
    dump.textContent = rows.join('\n');
  }
  binaryView.ontoggle = showBinary;
  let editor, markings, score, lines, loading;

  // Original example entries for instruments 0 and 1, independent of any game ROM.
  const duetTable = Uint8Array.of(0x80,1,0,0, 0x80,11,0,0);
  const bank = $('seqOkiTable'), file = $('seqOkiFile');
  let customTable;

  function reset() {
    binary = null;
    binaryView.hidden = true;
    dump.textContent = '';
    monitor.hidden = true;
    tracksBody.replaceChildren();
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

  function showTracks({tracks, fault}) {
    monitor.hidden = false;
    tracksBody.replaceChildren();
    for (const [slot, track] of Object.entries(tracks)) {
      const row = tracksBody.insertRow();
      const loops = track.loops.flatMap((loop, index) => loop ? [index+' / '+loop.remaining] : []);
      const state = fault?.slot === slot ? 'Fault' : track.ended ? 'End' : track.wait ? 'Waiting' : 'Ready';
      for (const value of [slot, state, '$'+track.pc.toString(16).toUpperCase().padStart(4,'0'),
        track.wait, track.gate, loops.join(', ') || '—']) row.insertCell().textContent = value;
    }
  }

  step.onclick = () => {
    try {
      if (!score) {
        const options = {version:$('seqVersion').value,base:0x4000};
        if (options.version === '4.25') {
          if (bank.value === 'duet') options.okiInstrumentTable = duetTable;
          if (bank.value === 'custom') options.okiInstrumentTable = customTable;
        }
        const built = assembleSongWithLines(source.value,options);
        score = Cps1Score.fromBinary(built.bytes,options);
        lines = built.lines;
        binary = built.bytes;
        baseAddress = options.base;
        binaryView.hidden = false;
        showBinary();
      }
      const frame = score.stepTick();
      showTracks(score.getState());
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
        row.insertCell().textContent = item.bytes ? hexBytes(item.bytes) : '—';
        const preview = row.insertCell();
        if (item.fmPreview?.writes) {
          const hex = value => '$' + value.toString(16).toUpperCase().padStart(2, '0');
          preview.textContent = item.fmPreview.writes.map(({register,value}) => {
            const name = register === 8 ? ((value & 0x78) ? 'Key On' : 'Key Off') : register < 0x30 ? 'KC' : 'KF';
            return name + ' ' + hex(register) + '←' + hex(value);
          }).join(' · ');
        } else if (item.okiPreview?.phrase) {
          const hex = n => '$'+n.toString(16).toUpperCase().padStart(2,'0');
          preview.textContent = 'Phrase '+hex(item.okiPreview.phrase)+' · Select '+hex(item.okiPreview.selectByte);
        } else preview.textContent = item.okiPreview?.reason ?? item.fmPreview?.reason ?? '';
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
  $('seqVersion').onchange = () => {
    $('seqOkiBank').hidden = $('seqVersion').value !== '4.25';
    reset();
  };
  let selectedTable = bank.value;
  bank.onchange = () => {
    if (bank.value === 'load') {
      bank.value = selectedTable;
      file.click();
      return;
    }
    selectedTable = bank.value;
    reset();
  };
  file.onchange = async () => {
    const picked = file.files[0];
    if (!picked) return;
    file.value = '';
    try {
      const bytes = new Uint8Array(await picked.slice(0,512).arrayBuffer());
      if (!readOkiInstrumentTable(bytes).length) throw Error('No active OKI instrument entries');
      customTable = bytes;
      let option = bank.querySelector('[value="custom"]');
      if (!option) { option = new Option('', 'custom'); bank.add(option); }
      option.textContent = picked.name;
      bank.value = selectedTable = 'custom';
      reset();
    } catch (error) { status.textContent = error.message; }
  };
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
