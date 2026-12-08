// SPDX-License-Identifier: BSD-3-Clause
export function mountPresetProtection(input, storageKey) {
  try { input.checked = localStorage.getItem(storageKey) !== 'off'; } catch {}
  input.addEventListener('change', () => {
    try { localStorage.setItem(storageKey, input.checked ? 'on' : 'off'); } catch {}
  });
}

export function fmEditPath(channel, protect, loadedPath) {
  if (!protect && loadedPath && !/^\/presets\/(?:auto|ch[1-6])\.fm\.json$/i.test(loadedPath)) return loadedPath;
  return '/presets/' + (channel === 'auto' ? 'auto' : 'ch' + (channel + 1)) + '.fm.json';
}

export function ssgEditPath(protect, loadedPath) {
  return (!protect && loadedPath) || '/presets/current.ssg.json';
}
