// SPDX-License-Identifier: BSD-3-Clause
export function createSsgPicker(select) {
  let previous;
  return (entries, busy) => {
    if (!select) return;
    const signature = JSON.stringify(entries);
    if (signature !== previous) {
      previous = signature;
      const option = (path, label) => {
        const node = select.ownerDocument.createElement('option');
        node.value = path;
        node.textContent = label;
        return node;
      };
      const prompt = option('', entries.length ? 'Load SSG preset…' : 'No saved SSG presets');
      prompt.disabled = true;
      select.replaceChildren(prompt, ...entries.map(({path, channel}) => option(path,
        (Number.isInteger(channel) ? 'CH' + (channel + 1) : 'All 3 CH') + ' · ' + path.slice('/presets/'.length))));
      select.selectedIndex = 0;
    }
    select.disabled = busy || !entries.length;
  };
}
