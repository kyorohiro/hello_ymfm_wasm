// SPDX-License-Identifier: BSD-3-Clause
import {installSequenceLanguage, validateSequence} from './language.js';
import {createMonitors} from './monitors.js';
import {AuditionClock} from './audition-clock.js';
import {playableSamples} from '../sample-view.js';
import {createOkiAuditionRom, okiStartBytes, okiStopByte} from './oki-audition.js';
import {loadMonacoRuntime} from '../../playground/playground_monaco.js?v=fm2610-code-monaco-1';
import {auditionPatch, demoFm425, readFm425Table} from './fm-audition.js';
import {assembleSongWithLines} from './assembler.js';
import {readOkiInstrumentTable} from './oki-phrase.js';
import {Cps1Score} from './score.js';

const hex = (value, digits = 2) => value.toString(16).toUpperCase().padStart(digits, '0');
const hexBytes = bytes => Array.from(bytes, byte => hex(byte)).join(' ');

export function setupSequencer($, audio) {
  const monitors = createMonitors($,showLine);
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
  let customTable, customFm;
  const fmBank = $('seqFmTable'), fmFile = $('seqFmFile');

  const voice = $('seqOkiVoice'), attenuation = $('seqOkiAtt');
  for (let code = 0; code < 16; code++) attenuation.add(new Option(String(code), String(code)));
  attenuation.value = '1';
  $('seqOkiStop').onclick = () => {
    const command = okiStopByte(Number(voice.value));
    if (audio.stopOki(command) && score) {
      const state = score.getState();
      monitors.record(state.tick,state,[{slot:'MSM6295',writes:[],commands:[command]}]);
    }
    status.textContent = 'Stop voice '+voice.value+' · $'+hex(command);
  };

  const sampleBank = $('seqSampleBank'), demoRom = createOkiAuditionRom();
  let banks = new Map(), rom = demoRom, phrases = playableSamples(rom);
  function selectSampleBank() {
    const next = banks.get(sampleBank.value)?.bytes ?? demoRom;
    if (rom === next) return;
    rom = next;
    phrases = playableSamples(rom);
    reset();
  }
  sampleBank.onchange = selectSampleBank;

  const audibleSlots = new Set();
  let generation = 0, pendingAudio = false;
  const play = $('seqPlay'), pause = $('seqPause');
  let playing = false, paused = false, timer, deadline = 0, remaining = 0;
  let clock = new AuditionClock();
  function controls() {
    step.disabled = source.disabled || playing || pendingAudio || !!score?.ended || !!score?.getState().fault;
    play.disabled = source.disabled || playing || paused || pendingAudio;
    pause.disabled = (!playing && !paused) || pendingAudio;
    pause.textContent = paused ? 'Resume' : 'Pause';
  }
  function cancelPlayback() {
    clearTimeout(timer);
    playing = paused = false;
    audio.pause(false);
  }
  function stopChips() {
    audio.stop();
    monitors.silence();
  }
  function silence() {
    cancelPlayback();
    generation++;
    pendingAudio = false;
    stopChips();
    controls();
  }

  function reset() {
    silence();
    monitors.reset();
    audibleSlots.clear();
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
    clock = new AuditionClock();
    remaining = 0;
    controls();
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

  function scoreOptions() {
    const options = {version:$('seqVersion').value,base:0x4000};
    if (options.version === '4.25') {
      options.fmInstrumentTable = fmBank.value === 'custom' ? customFm : demoFm425;
      if (bank.value === 'duet') options.okiInstrumentTable = duetTable;
      if (bank.value === 'custom') options.okiInstrumentTable = customTable;
    }
    return options;
  }

  async function advance() {
    const current = generation;
    step.disabled = true;
    try {
      if (!score) {
        const options = scoreOptions();
        const built = assembleSongWithLines(source.value,options);
        score = Cps1Score.fromBinary(built.bytes,options);
        lines = built.lines;
        binary = built.bytes;
        baseAddress = options.base;
        binaryView.hidden = false;
        showBinary();
      }
      const frame = score.stepTick();
      const state = score.getState();
      showTracks(state);
      table.replaceChildren();
      markings?.clear();
      const releases = frame.gateReleases.map(({slot,notePc,noteTick,write}) => ({
        slot, pc:notePc, mnemonic:'Gate end', operands:['(note at tick '+noteTick+')'], fmPreview:{writes:[write]}
      }));
      const events = [...releases, ...frame.instructions];
      const writes = [], okiCommands = [], groups = [];
      for (const item of events) {
        const fmStart = writes.length, pcmStart = okiCommands.length;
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
        if (item.slot.startsWith('FM') && item.mnemonic === 'INSTR') {
          const channel = Number(item.slot.slice(2)) - 1;
          const patch = $('seqVersion').value === '4.25' ? item.fmPatch?.writes : auditionPatch(channel, item.bytes[1]);
          if (patch) {
            audibleSlots.add(item.slot);
            writes.push(...patch);
            const details = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = item.fmPatch ? 'Voice '+item.bytes[1]+' · Alg '+item.fmPatch.algorithm+' · FB '+item.fmPatch.feedback+' · Key mask $'+hex(item.fmPatch.keyMask << 3) : 'Demo voice 0';
            const registers = document.createElement('div');
            const fields = ['DT1/MUL','TL','KS/AR','AM/D1R','DT2/D2R','D1L/RR'];
            patch.forEach(({register,value}, index) => {
              const word = '$'+hex(register)+'←$'+hex(value);
              if (!index) { registers.append(word); return; }
              const field = (index - 1) % fields.length;
              if (!field) {
                const slot = Math.floor((index - 1) / fields.length);
                // Parameter register order differs from key-bit order for the middle slots.
                const enabled = !item.fmPatch || (item.fmPatch.keyMask & [1,4,2,8][slot]);
                registers.append(document.createElement('br'), 'Slot '+(slot+1)+(enabled ? ' On' : ' Off')+' · ');
              }
              registers.append(fields[field]+' '+word+(field < fields.length-1 ? ' · ' : ''));
            });
            details.append(summary, registers);
            preview.append(details);
          } else {
            if (audibleSlots.delete(item.slot)) writes.push({register:8,value:channel});
            preview.textContent = 'No audition instrument';
          }
        } else if (item.fmPreview?.writes) {
          if (audibleSlots.has(item.slot)) writes.push(...item.fmPreview.writes);
          const hex = value => '$' + value.toString(16).toUpperCase().padStart(2, '0');
          preview.textContent = item.fmPreview.writes.map(({register,value}) => {
            const name = item.mnemonic === 'VOL' ? 'TL (audition)' : register === 8 ? ((value & 0x78) ? 'Key On' : 'Key Off') : register < 0x28 ? 'Pan' : register < 0x30 ? 'KC' : 'KF';
            return name + ' ' + hex(register) + '←' + hex(value);
          }).join(' · ');
        } else if (item.okiPreview?.phrase) {
          const hex = n => '$'+n.toString(16).toUpperCase().padStart(2,'0');
          const phrase = item.okiPreview.phrase;
          preview.textContent = 'Phrase '+hex(phrase)+' · Select '+hex(item.okiPreview.selectByte);
          if (phrases.includes(phrase)) {
            const commands = okiStartBytes(phrase, Number(voice.value), Number(attenuation.value));
            okiCommands.push(...commands);
            preview.textContent += ' · Start '+hex(commands[1])+' · Voice '+voice.value+' · Attenuation '+attenuation.value;
          } else preview.textContent = 'Phrase '+phrase+' · Empty';
        } else preview.textContent = item.okiPreview?.reason ?? item.fmPreview?.reason ?? '';
        if (writes.length !== fmStart || okiCommands.length !== pcmStart) {
          groups.push({slot:item.slot,line,writes:writes.slice(fmStart),commands:okiCommands.slice(pcmStart)});
        }
      }
      status.textContent = 'Tick '+frame.tick+(score.ended ? ' · End' : '');
      const last = events.at(-1);
      if (last) showLine(lines.get(last.pc));
      if (frame.fault) {
        showLine(lines.get(frame.fault.pc));
        throw Error(frame.fault.slot+' · '+frame.fault.message);
      }
      if (writes.length || okiCommands.length) {
        pendingAudio = true;
        controls();
        const [port, okiPort] = await Promise.all([
          writes.length ? audio.prepare() : null,
          okiCommands.length ? audio.prepareOki(rom) : null
        ]);
        if (current !== generation) return;
        pendingAudio = false;
        if (paused) audio.pause(true);
        port?.postMessage(writes.map(({register,value}) => ({method:'writeRegister',args:[register,value]})));
        okiPort?.postMessage({commands:okiCommands});
      }
      monitors.record(frame.tick,state,groups);
      remaining = clock.nextDelay(frame.instructions);
      if (score.ended) {
        cancelPlayback();
        stopChips();
      }
      controls();
    } catch (error) {
      if (current !== generation) return;
      pendingAudio = false;
      cancelPlayback();
      stopChips();
      controls();
      status.textContent = error.message;
      step.disabled = true;
    }
  }
  step.onclick = advance;
  function schedule(delay, origin = performance.now()) {
    if (!Number.isFinite(delay)) {
      status.textContent += ' · TEMPO 0';
      return;
    }
    deadline = origin + delay;
    timer = setTimeout(run, Math.max(0, deadline - performance.now()));
  }
  async function run() {
    const origin = score ? deadline : null;
    const current = generation;
    await advance();
    if (playing && current === generation) schedule(remaining, origin ?? performance.now());
  }
  play.onclick = () => {
    if (score?.ended || score?.getState().fault) reset();
    playing = true;
    controls();
    if (score) schedule(remaining);
    else run();
  };
  pause.onclick = () => {
    if (paused) {
      paused = false;
      playing = true;
      audio.pause(false);
      schedule(remaining);
    } else {
      clearTimeout(timer);
      if (Number.isFinite(remaining)) remaining = Math.max(0, deadline - performance.now());
      paused = true;
      playing = false;
      audio.pause(true);
    }
    controls();
  };
  let currentPath, onEdit;
  source.oninput = () => {
    reset();
    if (currentPath) onEdit(source.value);
  };
  $('seqVersion').onchange = () => {
    $('seqFmBank').hidden = $('seqVersion').value !== '4.25';
    $('seqOkiBank').hidden = $('seqVersion').value !== '4.25';
    reset();
  };
  let selectedFm = fmBank.value;
  fmBank.onchange = () => {
    if (fmBank.value === 'load') {
      fmBank.value = selectedFm;
      fmFile.click();
    } else { selectedFm = fmBank.value; reset(); }
  };
  fmFile.onchange = async () => {
    const picked = fmFile.files[0];
    if (!picked) return;
    fmFile.value = '';
    try {
      if (picked.size > 5120) throw Error('Expected an extracted FM table of at most 5120 bytes');
      const bytes = new Uint8Array(await picked.arrayBuffer());
      readFm425Table(bytes);
      customFm = bytes;
      let option = fmBank.querySelector('[value="custom"]');
      if (!option) { option = new Option('', 'custom'); fmBank.add(option); }
      option.textContent = picked.name;
      fmBank.value = selectedFm = 'custom';
      reset();
    } catch (error) { status.textContent = error.message; }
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
    try {
      const monaco = await loadMonacoRuntime();
      const language = installSequenceLanguage(monaco,scoreOptions);
      host.hidden = !currentPath;
      editor = monaco.editor.create(host, {value:source.value, language, theme:'vs-dark', wordBasedSuggestions:'off',
        ariaLabel:'Sequence source', automaticLayout:true, minimap:{enabled:false}, scrollBeyondLastLine:false});
      markings = editor.createDecorationsCollection();
      const validate = () => validateSequence(monaco,editor.getModel(),scoreOptions());
      let validationTimer;
      editor.onDidChangeModelContent(() => {
        clearTimeout(validationTimer);
        validationTimer = setTimeout(validate,120);
      });
      $('seqVersion').addEventListener('change',validate);
      validate();
      editor.onDidChangeModelContent(() => {
        const text = editor.getValue();
        if (source.value === text) return;
        source.value = text;
        source.oninput();
      });
      source.hidden = true;
    } catch {
      host.hidden = true;
    }
  }
  return {
    setSource(path,text,edit) {
      onEdit = edit;
      if (currentPath === path && source.value === text) return;
      currentPath = path;
      source.disabled = !path;
      source.value = text;
      source.hidden = !!editor || !path;
      if (editor) {
        host.hidden = !path;
        editor.setValue(source.value);
        editor.setPosition({lineNumber:1,column:1});
        editor.setScrollTop(0);
        editor.layout();
      }
      reset();
    },
    positions:monitors.positions,
    setBanks(entries) {
      const selected = sampleBank.value;
      banks = new Map(entries);
      sampleBank.replaceChildren(new Option('Duet (example)', ''),
        ...Array.from(banks.keys(), path => new Option(path, path)));
      sampleBank.value = banks.has(selected) ? selected : '';
      selectSampleBank();
    },
    leave() { if (pendingAudio) reset(); else silence(); },
    open() {
      loading ??= load().catch(error => {status.textContent = error.message; loading = null;});
      editor?.layout();
    }
  };
}
