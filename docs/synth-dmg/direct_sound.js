// SPDX-License-Identifier: BSD-3-Clause
export function setupDirectSound({panel, ensureAudio, wake, report}) {
  const stops = [];
  let moduleContext, moduleReady;
  async function prepareModule(context) {
    if (moduleContext !== context || !moduleReady) {
      moduleContext = context;
      moduleReady = context.audioWorklet.addModule(new URL('./direct_sound_processor.js', import.meta.url));
    }
    try { await moduleReady; }
    catch (error) { if (moduleContext === context) moduleReady = null; throw error; }
  }
  for (const row of panel.querySelectorAll('fieldset')) {
    const file = row.querySelector('input[type=file]');
    const play = row.querySelector('[data-play]'), stop = row.querySelector('[data-stop]');
    const info = row.querySelector('output');
    let sample, node, request = 0, load = 0;
    function finish() {
      if (node) {
        node.port.onmessage = null;
        node.port.postMessage('stop');
        node.port.close();
        node.disconnect();
        node = null;
      }
      stop.disabled = true;
    }
    function cancel() { request++; finish(); }
    stops.push(cancel);
    stop.addEventListener('click', cancel);
    file.addEventListener('change', async () => {
      const selected = file.files[0];
      if (!selected) return;
      const version = ++load;
      cancel(); sample = null; play.disabled = true; info.textContent = '';
      try {
        const {decodeWav} = await import('../synth-gba-mp2k/pcm-wav.mjs');
        const decoded = decodeWav(await selected.arrayBuffer());
        if (version !== load) return;
        // The shared MP2K decoder appends one interpolation guard byte.
        sample = {samples:decoded.samples.subarray(0,-1), rate:decoded.rate};
        info.textContent = sample.rate+' Hz · '+sample.samples.length+' frames';
        play.disabled = false;
      } catch (error) { if (version === load) info.textContent = error.message; }
    });
    play.addEventListener('click', async () => {
      cancel();
      if (!sample) return;
      const version = request;
      stop.disabled = false;
      try {
        const audio = await ensureAudio();
        if (version !== request) return;
        await prepareModule(audio.context);
        if (version !== request) return;
        const route = row.querySelector('select').value;
        node = new AudioWorkletNode(audio.context,'tetorica-direct-sound-preview',{
          numberOfInputs:0, numberOfOutputs:1, outputChannelCount:[2],
          processorOptions:{...sample,left:route!=='right',right:route!=='left'}
        });
        node.port.onmessage = () => { if (version === request) finish(); };
        node.onprocessorerror = () => { if (version === request) { cancel(); report(Error('Direct Sound preview failed')); } };
        node.connect(audio.directSoundInput); wake();
      } catch (error) { if (version === request) { cancel(); report(error); } }
    });
    row.querySelector('select').addEventListener('change', () => {
      if (!node) return;
      const route = row.querySelector('select').value;
      node.port.postMessage({left:route!=='right',right:route!=='left'});
    });
  }
  return {stop(){for (const stop of stops) stop();}};
}
