// SPDX-License-Identifier: BSD-3-Clause
const splash = document.querySelector('#hucStartup');
const message = splash.querySelector('[role=status]');
try {
  const {projectReady} = await import('./synth.js?v=huc-code-reference-1');
  message.textContent = 'Restoring project and presets…';
  await projectReady;
  document.querySelector("main").inert = false;
  splash.remove();
} catch (error) {
  console.error(error);
  message.textContent = 'Could not start the synth. ' + error.message;
  splash.querySelector('progress').remove();
  splash.querySelector('button').hidden = false;
  splash.querySelector('button').onclick = () => location.reload();
}
