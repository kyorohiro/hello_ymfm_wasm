// SPDX-License-Identifier: BSD-3-Clause
import {extendMap,refPath,refLabel} from './fm-map.js';

import {okiPassTiming5} from './timer5.js';
import {postEffect5,postFmSequence,postSequence} from '../timed-audio.js';
import {installSequenceLanguage, validateSequence} from './language.js';
import {trackFields, explainEvent} from './inspection.js';
import {createMonitors} from './monitors.js';
import {slotOrder} from './song-header.js';
import {musicWrites5} from './fm-effects5.js';
import {prepareEffect5} from './effect-song5.js';
import {MusicFade5} from './fade5.js';
import {MusicFade425} from './fade425.js';
import {recoverOkiGap,scheduleGates,PlaybackClock} from './audition-clock.js';
import {renderAdpcm} from './adpcm-table.js';
import {samples} from '../kit.js';
import {playableSamples} from '../sample-view.js';
import {effectRecord5, createOkiAuditionRom, okiStopByte, OkiSlots200, OkiSlots350, OkiSlots425} from './oki-audition.js';
import {loadMonacoRuntime} from '../../playground/playground_monaco.js?v=fm2610-code-monaco-1';
import {appendOkiBatch, dispatchTick, duetTable, effectRetries} from "./dispatch.js";
import {readFm32Table, readFm425Table, patchRegisterLines} from './fm-audition.js';
import {inspectImage, address} from './image.js';
import {createPcView} from './pc-view.js';
import {assembleSongWithLines} from './assembler.js';
import {readOkiInstrumentTable} from './oki-phrase.js';
import {Cps1Score} from './score.js';

const hex = (value, digits = 2) => value.toString(16).toUpperCase().padStart(digits, '0');
const hexBytes = bytes => Array.from(bytes, byte => hex(byte)).join(' ');

export function setupSequencer($, audio, changed=()=>{}) {
  const monitors = createMonitors($,showLine,changed);
  const source = $('seqText'), host = $('seqEditor'), status = $('seqStatus');
  const step = $('seqStep'), instruction = $('seqInstruction'), table = $('seqTrace').tBodies[0];
  const tracksBody = $('seqTracks').querySelector('tbody');
  const pcView = createPcView($), lastRows = new Map();
  let binary = null, image = null, textVersion = $('seqVersion').value;
  function inspect() {
    if (!image) {
      const options = binary?.mapping ?? {version:$('seqVersion').value,base:0x4000,headerAddress:0x4000};
      const {bytes} = binary ?? assembleSongWithLines(source.value,options);
      image = {bytes,base:options.base,...inspectImage(bytes,options)};
    }
    return image;
  }
  function followPc(state) {
    if ($('seqLocation').hidden || !image) return;
    const track = image.tracks.find(t=>t.slot===selectedSlot) ?? image.tracks[0];
    const current = state?.tracks[track.slot];
    const pc = state?.fault?.slot === track.slot ? state.fault.pc : lastRows.get(track.slot)?.pc ?? track.entry;
    pcView.follow(track.slot,pc,current?.ended ? null : current?.pc,state?.fault?.slot===track.slot ? undefined : lastRows.get(track.slot)?.fetchCount);
  }
  $('seqFollow').onchange = () => {
    selectedSlot = $('seqFollow').value;
    if (visibleState) showTracks(visibleState);
    else followPc();
  };
  function selectPanel(group, id) {
    for (const button of group.children) {
      const target = button.getAttribute('aria-controls');
      button.setAttribute('aria-pressed', String(target === id));
      $(target).hidden = target !== id;
    }
  }
  function selectSection(id) {
    selectPanel($('seqSections'), id);
    if(id==='seqInstruments')refreshFm();
    if(id==='seqSamples') refreshAdpcm();
    if (id === 'seqCode' && !$('seqSource').hidden) editor?.layout();
  }
  for (const button of $('seqSections').children)
    button.onclick = () => selectSection(button.getAttribute('aria-controls'));
  let activeView = 'seqSource';
  function selectView(id) {
    if (binary && id === 'seqSource') id = 'seqListing';
    activeView = id;
    selectPanel($('seqViews'), id);
    $('seqLocation').hidden = true;
    if (id === 'seqTracks' || id === 'seqEvents') return;
    if (id === 'seqWrites') return monitors.refresh();
    if (id === 'seqSource') {
      editor?.layout();
      return;
    }
    try {
      pcView.render(id,inspect());
      $('seqLocation').hidden = false;
      followPc(visibleState);
    } catch (error) {
      const output = id === 'seqHex' ? $('seqHex').querySelector('pre') : $('seqListing');
      output.textContent = error.message;
    }
  }
  for (const button of $('seqViews').children)
    button.onclick = () => selectView(button.getAttribute('aria-controls'));
  let editor, markings, score, lines, loading;

  const bank = $('seqOkiTable'), file = $('seqOkiFile');
  let customTable;
  const fmBank = $('seqFmTable'), fmFile = $('seqFmFile');

  const voice = $('seqOkiVoice'), attenuation = $('seqOkiAtt');
  for (let code = 0; code < 16; code++) attenuation.add(new Option(String(code), String(code)));
  attenuation.value = '1';
  const driver = $('seqDriverOki'), phrase = $('seqPhrase');
  let poll5=false, owners5=[], fmOwners5=[];
  let slots = null, driverPort = null, fmPort = null, fade = null;
  const speed = $('seqFadeSpeed');
  speed.oninput = () => { $('seqFadeValue').value = speed.value; };
  function sendFade(command,value) {
    if (!fade || !driverPort || pendingAudio) return;
    const {writes,commands} = fade.send(command,value,slots);
    if (writes.length) postFmSequence(fmPort,writes);
    const loops=slots?.loopPairs(score,fade.state) ?? [];
    if (commands.length || loops.length) driverPort.postMessage({commands,ticket:slots.sent(),loops});
    if (writes.length || commands.length) {
      const state = score.getState();
      const groups = [];
      if (writes.length) groups.push({slot:'Fade FM',writes,commands:[]});
      if (commands.length) groups.push({slot:'Fade OKI',writes:[],commands});
      monitors.record(state.tick,state,groups);
    }
    controls();
  }
  $('seqFadeIn').onclick = () => sendFade(0xf8,Number(speed.value));
  $('seqFadeOut').onclick = () => sendFade(0xf9,Number(speed.value));
  $('seqFadeClear').onclick = () => sendFade(0xf9,0);
  function showFade() {
    if (!fade) return;
    const {command,active,speed,fm,oki} = fade.state;
    const busy = !driverPort || pendingAudio || !!score?.ended;
    $('seqFadeIn').disabled = busy || !poll5 && command === 0xf8;
    $('seqFadeOut').disabled = busy || !poll5 && command === 0xf9;
    $('seqFadeClear').disabled = busy || !command;
    const direction = command === 0xf8 ? 'In' : 'Out';
    const label = command ? direction+' '+speed+(active ? '' : ' done') : 'Idle';
    const text = poll5 ? label+' · Gain '+fade.state.gain+'/256' : label+' · Att. FM '+fm+' / OKI '+oki;
    if ($('seqFadeState').textContent !== text) $('seqFadeState').textContent = text;
  }
  function configureSlots() {
    const early = driver.checked && $('seqVersion').value === '2.00';
    const magic = driver.checked && $('seqVersion').value === '3.50';
    slots?.reset();
    poll5 = driver.checked && $('seqVersion').value.startsWith('5.');
    $('seqOkiStop').hidden = poll5;
    $('seqSongControls').hidden = !poll5;
    slots = !driver.checked || poll5 ? null : early ? new OkiSlots200() :
      magic ? new OkiSlots350() : new OkiSlots425();
    $('seqFade').hidden = !driver.checked || early || magic;
    $('seqFade').setAttribute('aria-label',poll5 ? '5.x BGM fade' : 'SF2CE music fade');
    $('seqFadeClear').hidden = poll5;
    speed.min=poll5 ? '0' : '1';
    $('seqFadeValue').value=speed.value;
    $('seqFadeState').title=poll5 ? 'BGM gain on new notes. 256 bypasses scaling. Speed 0 holds Fade in or silences Fade out at the next update.' : 'Driver attenuation for subsequent notes. Higher values are quieter.';
    $('seqEffects').hidden = !driver.checked;
    $('seqAttLabel').textContent = driver.checked ? 'Effect attenuation' : 'Attenuation';
    $('seqVoiceLabel').textContent = driver.checked ? 'Effect voice' : 'OKI audition voice';
    reset();
  }
  driver.onchange = configureSlots;
  function showOwners() {
    const names = (poll5 ? owners5.map(active=>({active})) : slots?.slots)?.flatMap(({active},i) =>
      active ? ['V'+(i+1)+' · '+(active.sequence ? 'Seq ' : '')+
        (active.phrase===undefined ? '—' : '#'+active.phrase)+' P'+active.priority] : []);
    if(poll5)names.push(...fmOwners5.map(t=>'FM'+t.channel+' · Seq P'+t.priority));
    $('seqOwners').textContent = names?.length ? names.join(' / ') : 'No effects';
  }
  let loopEndMs;
  function sendEffects(groups,groupStop=false,oneShot) {
    showOwners();
    const commands = groups.flatMap(g=>g.commands);
    if (!commands.length && !oneShot) return;
    // Queue stops behind the final music batch, even during audio lookahead.
    postSequence(driverPort,{commands,groupStop,oneShot,ticket:slots.sent(),loops:slots.loopPairs(score,fade?.state),retries:effectRetries(groups,score)},loopEndMs===undefined ? undefined : audio.planned?.(loopEndMs));
    if (loopEndMs!==undefined && !slots.hasLoops) {
      stopChips(loopEndMs);
      controls();
    }
    if(commands.length)recordEffects(groups);
  }
  function recordEffects(groups) {
    const state = score.getState();
    monitors.record(state.tick,state,groups.map(({voice,commands})=>({
      slot:voice ? 'SFX V'+voice : 'SFX',writes:[],commands
    })));
  }
  let effectSource;
  $('seqTriggerSong').onclick=()=>{
    try{
      const version=$('seqVersion').value;
      const source=effectSource($('seqEffectSong').value);
      const {bytes}=assembleSongWithLines(source,{version,base:0x4000});
      const song=prepareEffect5(bytes,version,phrases,$('seqSongPriority').valueAsNumber,0x4000,scoreOptions().fmInstrumentTable);
      postEffect5(fmPort,driverPort,{song});
    }catch(error){ status.textContent=error.message; }
  };
  $('seqTrigger').onclick = () => {
    const target = Number(voice.value);
    const priority = $('seqPriority');
    if (!priority.reportValidity() || !priority.value) return;
    const settings={priority:priority.valueAsNumber,loop:$('seqLoop').checked,attenuation:Number(attenuation.value)};
    if(poll5){
      const record=effectRecord5(target,Number(phrase.value),settings);
      postEffect5(fmPort,driverPort,{record});
      return;
    }
    const oneShot=slots instanceof OkiSlots200 ? undefined : slots.oneShotRequest(target,Number(phrase.value),settings);
    const commands=slots.effect(target,Number(phrase.value),settings);
    if (commands.length) clock.cancelOkiStart(target);
    if (slots.deferred) driverPort.postMessage({commands:[],ticket:slots.sent(),loops:slots.loopPairs(score,fade?.state)});
    else sendEffects([{voice:target,commands}],false,oneShot);
    if (!commands.length) status.textContent = 'Lower priority · no immediate start';
  };
  $('seqStopEffects').onclick = () => {
    if(!poll5)return sendEffects([{commands:slots.stop()}],loopEndMs!==undefined);
    postEffect5(fmPort,driverPort,{});
  };
  $('seqOkiStop').onclick = () => {
    if (slots) clock.cancelOkiStart(Number(voice.value));
    if (slots) return sendEffects([{voice:voice.value,commands:slots.stop(Number(voice.value))}]);
    const command = okiStopByte(Number(voice.value));
    if (audio.stopOki(command) && score) {
      const state = score.getState();
      monitors.record(state.tick,state,[{slot:'MSM6295',writes:[],commands:[command]}]);
    }
    status.textContent = 'Stop voice '+voice.value+' · $'+hex(command);
  };

  const sampleBank = $('seqSampleBank'), demoRom = createOkiAuditionRom();
  let banks = new Map(), rom = demoRom, phrases = playableSamples(rom);
  function listPhrases() {
    phrase.replaceChildren(...phrases.map(id=>new Option('#'+id,String(id))));
  }
  listPhrases();
  function selectSampleBank() {
    const next = banks.get(sampleBank.value)?.bytes ?? demoRom;
    if (rom === next) return;
    rom = next;
    phrases = playableSamples(rom);
    listPhrases();
    refreshAdpcm();
    reset();
  }
  sampleBank.onchange = selectSampleBank;

  const audibleSlots = new Set();
  let generation = 0, pendingAudio = false;
  const play = $('seqPlay'), pause = $('seqPause');
  let playing = false, paused = false, timer, deadline = 0, remaining = 0;
  let clock = new PlaybackClock();
  // The driver prepares writes ahead of the worklets. Present the matching
  // snapshot only after the audio clock has reached its scheduled frame.
  const presentations = [];
  let visibleState, animation;
  function presentDue() {
    if (paused || !presentations.length) return;
    const now = audio.renderFrame();
    while (presentations.length && presentations[0].at <= now) presentations.shift().paint();
    if (presentations.length && animation === undefined) {
      animation = requestAnimationFrame(() => {
        animation = undefined;
        presentDue();
      });
    }
  }
  function clearPresentations() {
    cancelAnimationFrame(animation);
    animation = undefined;
    presentations.length = 0;
  }
  function controls() {
    changed();
    showFade();
    $('seqStopEffects').disabled = !driverPort || pendingAudio;
    $('seqTriggerSong').disabled = !driverPort || pendingAudio || !!score?.ended || !$('seqEffectSong').value;
    $('seqTrigger').disabled = !driverPort || pendingAudio || !!score?.ended || !phrases.length;
    $('seqOkiStop').disabled = !!slots && (!driverPort || pendingAudio);
    instruction.disabled = step.disabled = !currentPath || !!binary?.problem || playing || pendingAudio || !!score?.ended || !!score?.getState().fault;
    play.disabled = !currentPath || !!binary?.problem || playing || paused || pendingAudio;
    pause.disabled = (!playing && !paused) || pendingAudio;
    pause.textContent = paused ? 'Resume' : 'Pause';
  }
  function cancelPlayback() {
    clearTimeout(timer);
    playing = paused = false;
    audio.pause(false);
  }
  function stopChips(ms) {
    loopEndMs=undefined;
    owners5=[];fmOwners5=[];
    driverPort = fmPort = null;
    fade = poll5 ? new MusicFade5() : slots && $('seqVersion').value==='4.25' ? new MusicFade425() : null;
    slots?.reset();
    if(slots instanceof OkiSlots425)slots.rom=rom;
    showOwners();
    audio.stop(ms);
    if (!Number.isFinite(ms)) monitors.silence();
  }
  function silence() {
    cancelPlayback();
    clearPresentations();
    generation++;
    pendingAudio = false;
    stopChips();
    controls();
  }

  function reset(fileChanged=false) {
    silence();
    visibleState = undefined;
    monitors.reset();
    audibleSlots.clear();
    lastRows.clear();
    pcView.clear();
    image = binary;
    tracksBody.replaceChildren();
    selectedSlot = null;
    skippedNotes.clear();
    showFields();
    score = null;
    lines = null;
    table.replaceChildren();
    markings?.clear();
    status.textContent = binary?.problem ? 'Inspection only · '+binary.problem : '';
    // Replay clears the PC markers, not the user's choice of view.
    if (fileChanged) selectSection('seqCode');
    if (fileChanged) selectView(binary && activeView === 'seqHex' ? 'seqHex' : 'seqSource');
    else if (activeView === 'seqHex' || activeView === 'seqListing') selectView(activeView);
    clock = new PlaybackClock(driver.checked && $('seqVersion').value === '2.00');
    remaining = 0;
    controls();
  }

  function showLine(line, focus = false, slot) {
    if (!line) return;
    if (binary) {
      if (focus) {
        selectedSlot = slot;
        showTracks(visibleState);
        if ($('seqListing').hidden) selectView('seqListing');
        pcView.follow(slot,parseInt(line.slice(1),16));
      }
      return;
    }
    if (focus && $('seqSource').hidden) selectView('seqSource');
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

  let selectedSlot = null;
  const fields = new Map(), skippedNotes = new Map();
  for (const name of Object.keys(trackFields({vibratoIndex:null}))) {
    const pair = document.createElement('div');
    const label = document.createElement('dt'), value = document.createElement('dd');
    label.textContent = name;
    pair.append(label,value);
    $('seqFields').append(pair);
    fields.set(name,value);
  }
  function showFields(track) {
    $('seqSlot').textContent = selectedSlot ?? '—';
    $('seqSkipped').textContent = 'Last skipped NOTE · '+(skippedNotes.get(selectedSlot) ?? '—');
    const values=trackFields(track,visibleState?.globalTranspose);
    for (const [name,cell] of fields) {
      cell.parentElement.hidden=!(name in values);
      const text=String(values[name] ?? '—');
      if (cell.textContent !== text) cell.textContent = text;
    }
  }
  function showTracks({tracks, fault}) {
    const slots = slotOrder.filter(slot=>tracks[slot]);
    if (!selectedSlot) selectedSlot = slots[0];
    // Slots stay in header order until reset. Keep the buttons and focus stable.
    let index = 0;
    for (const slot of slots) {
      const track = tracks[slot];
      let row = tracksBody.rows[index++];
      if (!row) {
        row = tracksBody.insertRow();
        const button = document.createElement('button');
        button.textContent = slot;
        button.setAttribute('aria-controls','seqState');
        button.onclick = () => {
          selectedSlot = slot;
          $('seqState').open = true;
          showTracks(visibleState);
        };
        row.insertCell().append(button);
      }
      row.cells[0].firstChild.setAttribute('aria-pressed',String(slot === selectedSlot));
      const loops = track.loops.flatMap((loop, index) => loop ? [index+' / '+(loop.counter ?? loop.remaining)] : []);
      const state = fault?.slot === slot ? 'Fault' : track.ended ? 'End' : track.wait ? 'Waiting' : 'Ready';
      const values = [state, '$'+hex(track.pc,4), track.wait, track.okiTiePending === undefined ? track.gate : '—', loops.join(', ') || '—'];
      values.forEach((value,i) => {
        const cell = row.cells[i+1] ?? row.insertCell();
        if (cell.textContent !== String(value)) cell.textContent = value;
      });
    }
    showFields(tracks[selectedSlot]);
    followPc({tracks,fault});
  }

  function fmBytes(file) {
    return file?.refs?fmPresets.compile(file,revision.value):file?.bytes;
  }
  function scoreOptions() {
    const options = {...(binary?.mapping ?? {version:$('seqVersion').value,base:0x4000,headerAddress:0x4000})};
    options.fmInstrumentTable=fmBytes(fmFiles.get(fmBank.value));
    if (options.version === '4.25') {
      if(mappingBytes()) options.okiInstrumentTable=mappingBytes();
    }
    return options;
  }

  async function advance(single=false) {
    const current = generation;
    const deliveries = [];
    instruction.disabled = step.disabled = true;
    try {
      if (!score) {
        const options = scoreOptions();
        const built = binary ?? assembleSongWithLines(source.value,options);
        score = Cps1Score.fromBinary(built.bytes,options);
        lines = built.lines;
      }
      if (!playing) while (presentations.length) presentations.shift().paint();
      const frame = clock.advance(score,{single,live:playing,effectMask:slots?.mask,okiIdle:slots?.idleForRecovery ?? score.fmOnly});
      const fading=fade?.state.active;
      fade?.apply(frame);
      const state = {...score.getState(),globalTranspose:score.globalTranspose};
      const ended = score.ended;
      const rows = document.createElement('tbody'), skipped = new Map();
      let at;
      const writes = [], okiCommands = [], groups = [], retries = [], requests5=[];
      for (const [item,result] of dispatchTick(frame,audibleSlots,$('seqVersion').value,phrases,Number(voice.value),Number(attenuation.value),fade ? slots : null,driver.checked ? 'driver' : 'manual')) {
        writes.push(...(poll5 ? musicWrites5(item,result.writes) : result.writes));
        if(result.request5!==undefined)requests5.push(result.request5);
        appendOkiBatch(okiCommands,retries,result);
        const row = rows.insertRow();
        const line = binary ? address(item.pc) : lines.get(item.pc);
        for (const value of [item.slot, '$'+item.pc.toString(16).toUpperCase(), line,
          [item.mnemonic, item.operands.join(', ')].join(' ').trim()]) row.insertCell().textContent = value;
        const button = document.createElement('button');
        button.textContent = binary ? 'View' : String(line);
        button.setAttribute('aria-label',(binary?'Show instruction ':'Show source line ')+line);
        button.onclick = () => showLine(line,true,item.slot);
        row.cells[2].replaceChildren(button);
        row.insertCell().textContent = item.bytes ? hexBytes(item.bytes) : '—';
        const preview = row.insertCell();
        if (item.slot.startsWith('FM') && item.mnemonic === 'INSTR') {
          const {patch} = result;
          if (patch) {
            const details = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = item.fmPatch ? 'Voice '+item.bytes[1]+' · Alg '+item.fmPatch.algorithm+' · FB '+item.fmPatch.feedback+' · Key mask $'+hex(item.fmPatch.keyMask << 3) : 'Demo voice 0';
            const registers = document.createElement('div');
            for (const text of patchRegisterLines(result.writes,item.fmPatch?.keyMask)) {
              const line = document.createElement('div');
              line.textContent = text;
              registers.append(line);
            }
            details.append(summary, registers);
            preview.append(details);
          } else if (result.writes.length) {
            preview.textContent = '$08←$'+hex(result.writes[0].value);
          }
        } else if (item.fmPreview?.writes) {
          const hex = value => '$' + value.toString(16).toUpperCase().padStart(2, '0');
          preview.textContent = item.fmPreview.writes.map(({register,value}) => {
            const name = register === 1 ? 'LFO reset' : register >= 0x60 && register < 0x80 ? 'TL' : register === 8 ? ((value & 0x78) ? 'Key On' : 'Key Off') : register < 0x28 ? 'Pan' : register < 0x30 ? 'KC' : 'KF';
            return name + ' ' + hex(register) + '←' + hex(value);
          }).join(' · ');
        } else if (item.okiStop && result.commands.length) {
          preview.textContent = 'Stop $'+hex(result.commands[0])+' · Start on next update';
        } else if (item.okiStart && result.commands.length) {
          preview.textContent = 'Select $'+hex(result.commands[0])+' · Start $'+hex(item.okiTrigger)+
            ' · Voice mask $'+hex(item.okiTrigger>>4)+' · Attenuation '+item.okiAttenuation;
        } else if (result.commands.length) {
          preview.textContent = (result.request5!==undefined?'Queued · ':'')+'Phrase $'+hex(item.okiPreview.phrase)+' · Select $'+hex(result.commands.at(-2))+
            ' · Start $'+hex(result.commands.at(-1))+' · Voice '+(driver.checked ? item.slot.slice(3) : voice.value)+' · Attenuation '+(result.commands.at(-1)&15);
        }
        const reason = explainEvent(item,result,$('seqVersion').value,driver.checked);
        if (reason) preview.prepend(reason+(preview.textContent ? ' · ' : ''));
        const badge = document.createElement('span');
        badge.className = 'seq-result';
        preview.prepend(badge);
        if (result.writes.length || result.commands.length) {
          badge.textContent = 'Pending · ';
          deliveries.push({badge, fm:result.writes.length > 0});
          groups.push({tick:item.tick ?? frame.tick,timeMs:item.timeMs ?? frame.timeMs,slot:item.slot,line,writes:result.writes,commands:result.commands});
        } else {
          badge.textContent = 'No write · ';
          if (item.mnemonic === 'NOTE') skipped.set(item.slot,'Tick '+frame.tick+(binary?' · PC ':' · Line ')+line+' · '+reason);
        }
      }
      const paint = () => {
        visibleState = state;
        for (const row of frame.instructions) lastRows.set(row.slot,row);
        for (const [slot,reason] of skipped) skippedNotes.set(slot,reason);
        table.replaceChildren(...Array.from(rows.rows));
        markings?.clear();
        showTracks(state);
        status.textContent = 'Tick '+frame.tick+(single && frame.instructions.length ? ' · '+frame.instructions[0].slot+' '+frame.instructions[0].mnemonic : '')+(ended ? ' · End' : '');
        if (!binary && !$('seqSource').hidden) showLine(lines.get(lastRows.get(selectedSlot)?.pc));
        if (!Number.isFinite(frame.delay) && !ended && !single) status.textContent += ' · TEMPO 0';
        monitors.record(frame.tick,state,groups);
        if (ended) monitors.silence(Number.isFinite(at));
      };
      if (frame.fault) {
        paint();
        if (!binary) showLine(lines.get(frame.fault.pc));
        throw Error(frame.fault.slot+' · '+frame.fault.message);
      }
      const refreshLoops=slots?.refreshLoops(frame,fading!==fade?.state.active);
      const needOki = okiCommands.length || refreshLoops || ((slots || poll5) && !driverPort);
      const scheduled=playing ? scheduleGates(writes,frame) : writes;
      if(writes.length && !scheduled.length){
        for(const {badge,fm} of deliveries)if(fm){
          badge.textContent='Sent · ';
          badge.dataset.sent='';
        }
      }
      if (scheduled.length || needOki) {
        pendingAudio = true;
        controls();
        const [port, okiPort] = await Promise.all([
          writes.length || (fade && !fmPort) ? audio.prepare() : null,
          needOki ? audio.prepareOki(rom) : null
        ]);
        if (current !== generation) return;
        pendingAudio = false;
        if (paused) audio.pause(true);
        function markSent(isFm) {
          for (const {badge,fm} of deliveries) if (fm === isFm) {
            badge.textContent = 'Sent · ';
            badge.dataset.sent = '';
          }
        }
        at=playing ? audio.frame?.(frame.timeMs,scheduled,recoverOkiGap(frame,okiCommands)) : undefined;
        if ((slots || poll5) && port) fmPort = port;
        if (scheduled.length) {
          postFmSequence(port,scheduled,at,okiCommands,frame.timeMs,slots?.firstPoll?.tied);
          markSent(true);
        }
        if ((slots || poll5) && okiPort) driverPort = okiPort;
        if (okiCommands.length || refreshLoops) {
          postSequence(okiPort,{commands:okiCommands,retries,requests5,passTiming5:requests5.length?okiPassTiming5(frame,$('seqVersion').value):0,ticket:slots?.sent(),loops:slots?.loopPairs(score,fade?.state,playing,fading && !fade.state.active)},at);
          markSent(false);
        }
      }
      if (playing && at === undefined) at = ended ? audio.frame?.(frame.timeMs) : audio.planned?.(frame.timeMs);
      if (Number.isFinite(at)) {
        // Also drain on ticks when a background tab suspends animation frames.
        // Recovery can bring the next attack ahead of pending rest snapshots.
        for(let i=presentations.length-1;i>=0 && presentations[i].at>at;i--) presentations[i].at=at;
        presentations.push({at,paint});
        presentDue();
      } else paint();
      remaining = frame.delay;
      if (score.ended) {
        const end=playing ? frame.timeMs : undefined;
        cancelPlayback();
        if (Number.isFinite(end) && slots?.hasLoops) {
          loopEndMs=end;
          audio.finishFm(end);
        } else stopChips(end);
      }
      controls();
    } catch (error) {
      if (current !== generation) return;
      for (const {badge} of deliveries)
        if (!badge.hasAttribute('data-sent')) badge.textContent = 'Not sent · ';
      pendingAudio = false;
      clearPresentations();
      cancelPlayback();
      stopChips();
      controls();
      status.textContent = error.message;
      instruction.disabled = step.disabled = true;
    }
  }
  step.onclick = () => advance();
  instruction.onclick = () => advance(true);
  function schedule(delay, origin = performance.now()) {
    if (!Number.isFinite(delay)) return;
    deadline = origin + delay;
    timer = setTimeout(run, Math.max(0, deadline - performance.now()));
  }
  async function run() {
    // After a stall the UI can overtake the previous sample by several
    // hundred ms. Let the worklet report its end before deciding whether
    // to retrigger. Keep the original deadline and ample delivery time.
    if(score && clock.needsOkiFeedback(score,slots)
        && audio.leadMs(clock.nextMs)>160){
      timer=setTimeout(run,16);
      return;
    }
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
      const shift = audio.pause(false) ?? 0;
      for (const item of presentations) item.at += shift;
      presentDue();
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
    if (currentPath && !binary) onEdit(source.value);
  };
  // The import dialog also uses this list of supported revisions.
  const revision = $('seqVersion');
  const driverTabs = Array.from(revision.options, ({value}) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.dataset.driver = value;
    tab.textContent = 'V' + value.replace(/0+$/, '').replace(/\.$/, '');
    tab.onclick = () => {
      if (binary || revision.value === value) return;
      revision.value = value;
      revision.dispatchEvent(new Event('change', {bubbles:true}));
    };
    $('seqDrivers').append(tab);
    return tab;
  });
  function updateVersion() {
    $('seqVersion').dispatchEvent(new Event('revisionchange'));
    const version = $('seqVersion').value;
    for (const tab of driverTabs) {
      tab.disabled = !!binary;
      tab.setAttribute('aria-pressed', String(tab.dataset.driver === version));
    }
    const mapping = version === '4.25' ? 'INSTR → Table → Sample ID'
      : version.startsWith('5.') ? 'Note + octave → Sample ID' : 'INSTR = Sample ID';
    $('seqDriverHint').textContent = (binary ? 'Locked to binary · ' : '') + 'OKI · ' + mapping;
    listFmFiles();
    if (driver.checked) {
      configureSlots();
    }
    $('seqOkiBank').hidden = $('seqVersion').value !== '4.25';
    $('seqVersion').disabled = !!binary;
    refreshFm();
    refreshAdpcm();
    $('seqViews').firstElementChild.hidden = !!binary;
    $('seqMapping').textContent = binary ? 'Read-only · Base '+address(binary.mapping.base)+' · Header '+address(binary.mapping.headerAddress) : '';
    $('seqWrites').querySelectorAll('th')[2].textContent = binary ? 'PC' : 'Line';
    $('seqTrace').querySelectorAll('th')[2].textContent = binary ? 'Jump' : 'Line';
  }
  $('seqVersion').onchange = () => {
    textVersion = $('seqVersion').value;
    updateVersion();
    reset();
  };
  let fmFiles=new Map(), writeFm, fmPresets;
  // Existing V4.25 JSON maps also contain portable preset references.
  const sharedMap=file=>file?.refs&&!file.bytes;
  function listFmFiles(path=fmBank.value) {
    const paths=[...fmFiles].filter(([,file])=>sharedMap(file)||file.version===revision.value)
      .sort(([,a],[,b])=>Number(!!sharedMap(b))-Number(!!sharedMap(a))).map(([key])=>key);
    fmBank.replaceChildren(...paths.map(key=>new Option(key,key)));
    fmBank.disabled=!paths.length;
    if(paths.includes(path)) fmBank.value=path;
  }
  const folder=$('seqFmFolder'), result=$('seqFmResult');
  function saveRefs(path,refs) {
    fmBank.value=fmPresets.writeMap(path,refs,folder.value);
    reset();
    refreshFm();
  }
  function generate(append) {
    try {
      const path=append?fmBank.value:null;
      const previous=append?fmFiles.get(path).refs:[];
      const refs=fmPresets.refs(folder.value).filter(ref=>
        $('seqFmRecursive').checked||!refPath(ref).slice(folder.value.length+1).includes('/'));
      const next=extendMap(refs,previous);
      if(next.length===previous.length){result.textContent='No new presets.';return;}
      saveRefs(path,next);
    }catch(error){result.textContent=error.message;}
  }
  $('seqFmCreate').onclick=()=>generate(false);
  $('seqFmExtend').onclick=()=>generate(true);
  function refreshFm() {
    const enabled=!!fmPresets;
    const file=fmFiles.get(fmBank.value);
    $('seqFmGenerate').hidden=!enabled;
    $('seqFmExtend').hidden=!file?.refs;
    result.textContent='';
    $('seqFmEditor').replaceChildren();
    if(!enabled)return;
    const paths=fmPresets.refs('/');
    const folders=new Set(['/presets']);
    for(const ref of paths){
      const path=refPath(ref);
      for(let i=path.indexOf('/',1);i>=0;i=path.indexOf('/',i+1))folders.add(path.slice(0,i));
    }
    const old=folder.value;
    folder.replaceChildren(...Array.from(folders,p=>new Option(p+'/',p)));
    if(folders.has(old))folder.value=old;
    if(!file?.refs)return;
    const root=$('seqFmEditor');
    const choices=paths.map(refLabel);
    file.refs.forEach((ref,i)=>{
      const row=document.createElement('label'),select=document.createElement('select');
      row.className='bar';
      select.setAttribute('aria-label','INSTR '+i);
      row.append('INSTR '+i+' ',select);
      const key=refLabel(ref);
      if(!choices.includes(key))select.add(new Option('Missing · '+key,''));
      for(const label of choices)select.add(new Option(label,label));
      select.value=choices.includes(key)?key:'';
      select.onchange=()=>{
        if(!select.value)return;
        const refs=file.refs.slice();
        refs[i]=paths[choices.indexOf(select.value)];
        saveRefs(fmBank.value,refs);
      };
      root.append(row);
    });
    try{fmBytes(file);}catch(error){result.textContent=error.message;}
  }
  fmBank.onchange = () => { refreshFm(); reset(); };
  $('seqFmImport').onclick=()=>fmFile.click();
  fmFile.onchange = async () => {
    const picked = fmFile.files[0];
    if (!picked) return;
    fmFile.value = '';
    try {
      const version = $('seqVersion').value;
      const shortRecord = version === '2.00' || version.startsWith('5.');
      if (picked.size > (shortRecord ? 8192 : 5120)) throw Error('Expected an extracted FM table');
      const bytes = new Uint8Array(await picked.arrayBuffer());
      if (version !== $('seqVersion').value) return;
      if (shortRecord) readFm32Table(bytes);
      else readFm425Table(bytes);
      fmBank.value=writeFm(version,bytes,picked.name);
      refreshFm();
      reset();
    } catch (error) { status.textContent = error.message; }
  };
  let selectedTable = bank.value, disconnectWaves;
  const editedMappings=new Map();
  function mappingBytes() {
    if(bank.value==='duet') return duetTable;
    if(bank.value==='custom') return customTable;
    return editedMappings.get(bank.value);
  }
  function refreshAdpcm() {
    disconnectWaves?.();
    if($('seqSamples').hidden) return;
    const version=revision.value;
    const bytes=version==='4.25'?mappingBytes():undefined;
    $('seqSaveMapping').hidden=!bytes;
    disconnectWaves=renderAdpcm($('seqAdpcmRows'),{
      version,rom,ids:phrases,bytes,
      names:rom===demoRom?{...samples,11:samples[0]}:banks.get(sampleBank.value)?.names??[],
      apply(next) {
        if(!editedMappings.has(selectedTable)) {
          const id=editedMappings.size+1;
          selectedTable='edited-'+id;
          bank.add(new Option('Edit '+id,selectedTable));
          bank.value=selectedTable;
        }
        editedMappings.set(selectedTable,next);
        refreshAdpcm();
        reset();
      }
    });
  }
  $('seqSaveMapping').onclick=()=>{
    const link=document.createElement('a');
    link.download='oki-4.25.bin';
    link.href=URL.createObjectURL(new Blob([mappingBytes()],{type:'application/octet-stream'}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  bank.onchange = () => {
    if (bank.value === 'load') {
      bank.value = selectedTable;
      file.click();
      return;
    }
    selectedTable = bank.value;
    refreshAdpcm();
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
      refreshAdpcm();
      reset();
    } catch (error) { status.textContent = error.message; }
  };
  $('seqReset').onclick = () => reset();

  async function load() {
    try {
      const monaco = await loadMonacoRuntime();
      const editorOptions=()=>{
        try{return scoreOptions();}catch{return {version:revision.value,base:0x4000,headerAddress:0x4000};}
      };
      const language = installSequenceLanguage(monaco,editorOptions);
      host.hidden = !currentPath || !!binary;
      editor = monaco.editor.create(host, {value:source.value, language, theme:'vs-dark', wordBasedSuggestions:'off',
        ariaLabel:'Sequence source', automaticLayout:true, minimap:{enabled:false}, scrollBeyondLastLine:false});
      markings = editor.createDecorationsCollection();
      const validate = () => validateSequence(monaco,editor.getModel(),editorOptions());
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
    updateFmFile(path,file) {
      const added=!fmFiles.has(path);
      fmFiles.set(path,file);
      if(added)listFmFiles(path);
    },
    setFmFiles(entries,write,presets) {
      fmPresets=presets;
      const previous=fmFiles.get(fmBank.value);
      fmFiles=new Map(entries);
      writeFm=write;
      const moved=previous && entries.find(([,file])=>file===previous);
      listFmFiles(moved?.[0]??fmBank.value);
      if(previous===fmFiles.get(fmBank.value) && previous?.refs)refreshFm();
      if(previous!==fmFiles.get(fmBank.value)) {
        refreshFm();
        reset();
      }
    },
    openFmFile(path) {
      const file=fmFiles.get(path);
      const version=sharedMap(file)?revision.value:file.version;
      if(binary && version!==revision.value) {
        status.textContent='Binary locked to '+revision.value+'. Open a .seq first.';
        return;
      }
      if(version!==revision.value) {
        revision.value=version;
        revision.dispatchEvent(new Event('change',{bubbles:true}));
      }
      fmBank.value=path;
      fmBank.onchange();
      selectSection('seqInstruments');
    },
    chipView(){
      if(!visibleState)return null;
      return {monitors,rom,playing,paused,ended:!!visibleState.ended};
    },
    playbackJs(path) {
      const version=binary ? textVersion : $('seqVersion').value;
      const fields=['version: '+JSON.stringify(version)];
      const add=(key,value)=>fields.push(key+': '+JSON.stringify(value));
      const table=(key,bytes)=>fields.push(key+': new Uint8Array(['+bytes.join(', ')+'])');
      if(driver.checked) add('okiMode','driver');
      else {
        if(Number(voice.value)!==1) add('voice',Number(voice.value));
        if(Number(attenuation.value)!==1) add('attenuation',Number(attenuation.value));
      }
      if(sampleBank.value) add('sampleBank',sampleBank.value);
      const fm=fmFiles.get(fmBank.value);
      if(sharedMap(fm)||fm?.version===version) table('fmInstrumentTable',fmBytes(fm));
      if(version==='4.25'){
        if(bank.value==='none') fields.push('okiInstrumentTable: undefined');
        if(bank.value!=='duet' && mappingBytes()) table('okiInstrumentTable',mappingBytes());
      }
      return 'const seq = await cps1.sequence.load('+JSON.stringify(path)+', {\n  '+
        fields.join(',\n  ')+'\n});\nawait seq.play();';
    },
    exportWindow(withTrace) {
      if (!currentPath) throw Error('Select a sequence first.');
      if (withTrace && binary?.problem) throw Error('Inspection only · '+binary.problem);
      const options = scoreOptions();
      if (driver.checked) options.okiMode = 'driver';
      const {bytes} = binary ?? assembleSongWithLines(source.value,options);
      return {bytes,options,rom,voice:Number(voice.value),attenuation:Number(attenuation.value)};
    },
    setEffectSources(paths,read){
      const select=$('seqEffectSong'), previous=select.value;
      effectSource=read;
      select.replaceChildren(...paths.map(path=>new Option(path.split('/').pop(),path)));
      if(paths.includes(previous))select.value=previous;
      else if(paths.includes('/sequences/oki-hit.seq'))select.value='/sequences/oki-hit.seq';
      controls();
    },
    setBinary(path,file) {
      if (currentPath === path && binary?.bytes === file.bytes) return;
      const inspection = inspectImage(file.bytes,file.mapping);
      binary = {...file,...inspection,base:file.mapping.base};
      currentPath = path;
      source.disabled = source.hidden = host.hidden = true;
      $('seqVersion').value = file.mapping.version;
      updateVersion();
      reset(true);
    },
    setSource(path,text,edit) {
      onEdit = edit;
      if (!binary && currentPath === path && source.value === text) return;
      binary = null;
      $('seqVersion').value = textVersion;
      updateVersion();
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
      reset(true);
    },
    positions(voices,ticket,local) {
      if(local?.fmEffects5){
        if(poll5 && fmPort){fmOwners5=local.fmEffects5;showOwners();}
        return;
      }
      monitors.positions(voices);
      if(poll5 && driverPort && local?.effects5){
        owners5=local.effects5;
        showOwners();
      }
      if (!slots || !driverPort || ticket !== slots.ticket) return;
      const busy = voices.reduce((mask,v,i)=>v.playing ? mask|(1<<i) : mask,0);
      const before = slots.mask;
      const handoff = local?.resumed && slots.slots.some((s,i)=>
        (local.resumed & (1<<i)) && s.active!==s.saved);
      if (local?.restarts.length) recordEffects(local.restarts);
      const restarts = slots.poll(ticket,busy,local?.mask,local?.resumed,local?.overwrite);
      slots.resumePending?.(sendEffects);
      if (restarts.length || slots.mask !== before) sendEffects(restarts);
      else if (handoff || local?.overwrite) showOwners();
    },
    setBanks(entries) {
      const selected = sampleBank.value;
      banks = new Map(entries);
      sampleBank.replaceChildren(new Option('Duet (example)', ''),
        ...Array.from(banks.keys(), path => new Option(path, path)));
      sampleBank.value = banks.has(selected) ? selected : '';
      selectSampleBank();
    },
    open() {
      loading ??= load().catch(error => {status.textContent = error.message; loading = null;});
      editor?.layout();
    }
  };
}
