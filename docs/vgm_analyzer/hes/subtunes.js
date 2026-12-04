// SPDX-License-Identifier: BSD-3-Clause
const pathOf = file => (file.webkitRelativePath || file.name).replaceAll('\\', '/').toLowerCase();

function relativePath(directory, name) {
  const parts = directory.split('/').filter(Boolean);
  for (const part of name.replaceAll('\\', '/').toLowerCase().split('/')) {
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function playSeconds(value) {
  const text = value?.trim() ?? '';
  if (!/^\d+(?::[0-5]\d){0,2}(?:\.\d+)?$/.test(text)) return null;
  const seconds = text.split(':').reduce((total, field) => total * 60 + Number(field), 0);
  return Number.isFinite(seconds) ? seconds : null;
}

// NEZplug counts the loop in the first traversal. The HES driver keeps running
// through subsequent loops, so only the time at which to begin fading changes.
function playlistPlayTime(play, loop, count) {
  const firstPass = playSeconds(play);
  if (!firstPass) return null;
  const field = loop?.trim() ?? '';
  let loopLength;
  if (field === '-') loopLength = firstPass;
  else if (field.endsWith('-')) {
    const start = playSeconds(field.slice(0,-1));
    if (start !== null) loopLength = firstPass - start;
  } else loopLength = playSeconds(field);
  if (!(loopLength > 0 && loopLength <= firstPass)) return firstPass;

  const repeats = count?.trim() || '2';
  if (!/^\d+$/.test(repeats) || !Number.isSafeInteger(Number(repeats))) return firstPass;
  return Number(repeats) === 0 ? null : firstPass + (Number(repeats) - 1) * loopLength;
}

export async function readHesPlaylists(files, tracks) {
  const byPath = new Map(tracks.filter(f => /\.(hes|nsf|gbs)$/i.test(f.name)).map(f => [pathOf(f), f]));
  const lists = new Map();
  if (!byPath.size) return lists;
  for (const file of files.filter(f => /\.m3u$/i.test(f.name))) {
    if (file.size > 2 * 1024 * 1024) continue;
    const path = pathOf(file);
    const directory = path.slice(0, path.lastIndexOf('/') + 1);
    let bytes;
    try { bytes = await file.arrayBuffer(); }
    catch (error) { console.warn('Could not read HES playlist', file.name, error); continue; }
    let text;
    try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
    catch {
      // Some Zophar lists are ASCII with a Latin-1 copyright date.
      const western = new TextDecoder('windows-1252').decode(bytes);
      const onlyCopyright = /^[\x00-\x7f]*$/.test(western.replace(/©(?=\s*\d{4})/g, ''));
      text = onlyCopyright ? western : new TextDecoder('shift_jis').decode(bytes);
    }
    for (const line of text.split(/\r\n?|\n/)) {
      const match = /^\s*([^#].*?\.(?:hes|nsf|gbs))::(hes|nsf|gbs),\s*(\$[\da-f]+|\d+)\s*,((?:\\,|[^,])*)/i.exec(line);
      if (!match) continue;
      const track = byPath.get(relativePath(directory, match[1].trim()));
      const nsf = match[2].toLowerCase() === 'nsf';
      const gbs = match[2].toLowerCase() === 'gbs';
      if (!match[1].toLowerCase().endsWith('.' + match[2].toLowerCase())) continue;
      const id = Number(gbs) + (match[3].startsWith('$') ? parseInt(match[3].slice(1),16) + Number(nsf) : Number(match[3]));
      if (!track || id > 255 || (nsf && !id)) continue;
      if (!lists.has(track)) lists.set(track, []);
      const [, play, loop, fade, count] = line.slice(match[0].length).split(',');
      const duration = playlistPlayTime(play,loop,count);
      const fadeSeconds = playSeconds(fade) ?? 0;
      lists.get(track).push({id, ...(duration === null ? {} : {seconds:duration}), ...(duration !== null && fadeSeconds ? {fadeSeconds} : {}), title:match[4].replaceAll('\\,', ',').trim()});
    }
  }
  return lists;
}

export function hesPlaylistRow(source, entry, listed) {
  const label = entry.title ? entry.id+' · '+entry.title : 'Subtune '+entry.id;
  return {name:source.name, webkitRelativePath:source.webkitRelativePath,
    playlistLabel:source.name+' · '+label, source, entry, listed,
    playlistSeconds:entry.seconds === undefined ? Infinity : entry.seconds + (entry.fadeSeconds ?? 0),
    arrayBuffer:()=>source.arrayBuffer()};
}

export function expandHesPlaylist(files, lists) {
  return files.flatMap(file => {
    if (!/\.hes$/i.test(file.name)) return [file];
    const listed = lists.get(file);
    const entries = listed ?? Array.from({length:256}, (_,id)=>({id}));
    return entries.map(entry=>hesPlaylistRow(file,entry,listed));
  });
}
