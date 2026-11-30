import {groupSelectedScoreChannels} from './score_groups.js';
import {getScoreGroups} from './score_group_ui.js';
import {createMusicXmlScore} from './vgm_musicxml.js?v=snes-score-1';
let rendererLoading;
function loadRenderer() {
  if (globalThis.opensheetmusicdisplay) return Promise.resolve(globalThis.opensheetmusicdisplay);
  if (!rendererLoading) rendererLoading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/osmd/opensheetmusicdisplay.min.js', import.meta.url).href;
    script.onload = () => {
      if (globalThis.opensheetmusicdisplay) resolve(globalThis.opensheetmusicdisplay);
      else { rendererLoading = null; script.remove(); reject(new Error('Music sheet renderer did not initialize')); }
    };
    script.onerror = () => { rendererLoading = null; script.remove(); reject(new Error('Could not load music sheet renderer. Please retry.')); };
    document.head.append(script);
  });
  return rendererLoading;
}
export function mountMusicSheet({getTrack, tempoSettings, setStatus}) {
  const $ = id => document.getElementById(id);
  const settings = $('musicSheetExportDialog'), preview = $('musicSheetPreviewDialog');
  const bpm = $('musicSheetBpmInput'), list = $('musicSheetChannels');
  const panel = $('sheetMusicPanel');
  let target = preview, panelSource, panelBuffer;
  const renderers = new Map();
  let source, sourceBuffer, analysis, fileName, generation = 0;
  const identity = track => track.source ?? track.buffer;
  const current = (expectedSource, expectedBuffer) => {
    const track = getTrack();
    return !!track.available && track.buffer === expectedBuffer && identity(track) === expectedSource;
  };
  preview.addEventListener('close', () => { if (target === preview) generation++; });
  let pending;
  async function openSettings(destination) {
    const track = getTrack(); if (!track.buffer || !track.available) return;
    if (pending) return;
    let job;
    try {
      const nextSource = identity(track);
      if (source !== nextSource || sourceBuffer !== track.buffer) {
        if (track.prepareSheet) {
          job = {controller:new AbortController(), track};
          pending = job;
          setStatus('Preparing VSU sheet music…');
          const prepared = await track.prepareSheet(job.controller.signal);
          if (job.controller.signal.aborted || !current(nextSource, track.buffer)) return;
          analysis = prepared;
          bpm.value = '120';
          $('musicSheetTempoHelp').textContent = 'VSU CH1–5 use the pitch at key-on. Choose channels and a BPM for the 1/16 grid.';
          setStatus('');
        } else {
          analysis = tempoSettings.getAnalysis(nextSource);
          tempoSettings.prepare(nextSource, bpm, $('musicSheetTempoHelp'));
        }
        source = nextSource; sourceBuffer = track.buffer; fileName = track.fileName;
        list.replaceChildren();
        analysis.channels.forEach((ch, i) => {
          const count = ch.notes.filter(n => Number.isFinite(n.midi) && n.end > n.start).length;
          const input = document.createElement('input'); input.type = 'checkbox'; input.value = i; input.checked = count > 0;
          const label = document.createElement('label'); label.style.display = 'block';
          label.append(input, document.createTextNode(` ${ch.name} (${count} pitch intervals)`)); list.append(label);
        });
      }
      target = destination; settings.showModal();
    } catch(e) { if (!job?.controller.signal.aborted) setStatus(`Music sheet analysis failed: ${e.message}`); }
    finally { if (pending === job) pending = undefined; }
  }
  $('exportMusicSheetButton').addEventListener('click', () => openSettings(preview));
  $('showSheetMusicButton').addEventListener('click', () => openSettings(panel));
  settings.querySelector('form').addEventListener('submit', async event => {
    const action = event.submitter?.value;
    if (!['preview','export'].includes(action)) return;
    event.preventDefault();
    if (!bpm.reportValidity()) return;
    try {
      if (!analysis || !current(source, sourceBuffer)) throw new Error('Reopen Export Music Sheet for the current analysis');
      const selected = new Set([...list.querySelectorAll('input:checked')].map(i => Number(i.value)));
      const result = createMusicXmlScore(groupSelectedScoreChannels(analysis.channels, analysis.channels.filter((_,i) => selected.has(i)), getScoreGroups(sourceBuffer)), analysis.time,
        {bpm:Number(bpm.value), fileName, warnings:analysis.warnings, chipKind:analysis.chipKind});
      if (action === 'export') {
        const url = URL.createObjectURL(new Blob([result.text], {type:'application/vnd.recordare.musicxml+xml'}));
        const a = document.createElement('a'); a.href = url; a.download = (fileName.replace(/\.[^.]+$/, '') || 'analysis') + '.musicxml'; a.click();
        setTimeout(() => URL.revokeObjectURL(url),1000); settings.close();
        setStatus(`Exported MusicXML: ${result.noteCount} notes, ${result.skippedNotes} omitted intervals.`); return;
      }
      settings.close(); const job = ++generation;
      const container = target, trackSource = source, trackBuffer = sourceBuffer;
      const status = container.querySelector('[data-status]'), pages = container.querySelector('[data-pages]');
      renderers.get(container)?.clear(); renderers.delete(container); pages.replaceChildren();
      if (container === panel) {panelSource = source; panelBuffer = sourceBuffer;}
      const active = () => job === generation && current(trackSource, trackBuffer) && (container !== preview || preview.open);
      status.textContent = 'Loading music sheet…'; if (container === preview) preview.showModal();
      container.querySelector('[data-notices]').textContent = result.warnings.join('\n');
      try {
        const library = await loadRenderer(); if (!active()) return;
        const renderer = new library.OpenSheetMusicDisplay(pages, {autoResize:false, backend:'svg', autoBeam:true, autoBeamOptions:{groups:[[1,4]]}});
        await renderer.load(result.text); if (!active()) return;
        renderers.set(container, renderer);
        if (container !== panel || !panel.hidden) renderer.render(); status.textContent = `${result.noteCount} notes · ${result.skippedNotes} omitted intervals`;
      } catch(e) { if (active()) status.textContent = `Preview failed: ${e.message}. MusicXML export is still available.`; }
    } catch(e) { setStatus(`Music sheet export failed: ${e.message}`); }
  });
  return {setVisible(visible) {
    if (visible && current(panelSource, panelBuffer)) renderers.get(panel)?.render();
  }, updateTrack() {
    if (pending && !current(identity(pending.track), pending.track.buffer)) {
      pending.controller.abort();
      pending = undefined;
    }
    if (source && !current(source, sourceBuffer)) {
      generation++;
      if (preview.open) preview.close();
      if (settings.open) settings.close();
      source = undefined; sourceBuffer = undefined; analysis = undefined;
    }
    if (panelSource && !current(panelSource, panelBuffer)) {
      renderers.get(panel)?.clear(); renderers.delete(panel);
      panel.querySelector('[data-pages]').replaceChildren();
      panel.querySelector('[data-notices]').textContent = '';
      panel.querySelector('[data-status]').textContent = 'Press Show Sheet Music to generate the current track.';
      panelSource = undefined; panelBuffer = undefined;
    }
  }};
}
