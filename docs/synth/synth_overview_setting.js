// SPDX-License-Identifier: BSD-3-Clause
export function mountOverviewSetting(inputs, storageKey, refresh) {
  function apply(enabled) {
    for (const input of inputs) input.checked = enabled;
    refresh(enabled);
  }
  let enabled = false;
  try { enabled = localStorage.getItem(storageKey) === 'on'; } catch {}
  apply(enabled);
  for (const input of inputs) {
    input.addEventListener('change', () => {
      try { localStorage.setItem(storageKey, input.checked ? 'on' : 'off'); } catch {}
      apply(input.checked);
    });
  }
}
