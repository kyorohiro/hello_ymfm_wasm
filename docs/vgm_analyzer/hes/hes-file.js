// Adapted from digital-sound-antiques/hes-js, revision 9b9d20c. See LICENSE.md (ISC).
const MAGIC = [72, 69, 83, 77];
function hasMagic(data) {
  if (data.length < MAGIC.length) return false;
  for (let i = 0; i < MAGIC.length; i++) if (data[i] !== MAGIC[i]) return false;
  return true;
}
function isHESFile(data) {
  return hasMagic(data);
}
function u16(data, at) {
  return data[at] | data[at + 1] << 8;
}
function u32(data, at) {
  return (data[at] | data[at + 1] << 8 | data[at + 2] << 16 | data[at + 3] << 24) >>> 0;
}
function parseHES(data) {
  if (!hasMagic(data)) throw new Error("not a HES file");
  if (data.length < 16) throw new Error("hes: file is shorter than its header");
  const file = {
    version: data[4],
    startSong: data[5],
    requestAddress: u16(data, 6),
    mpr: data.slice(8, 16),
    blocks: []
  };
  let at = 16;
  while (at + 16 <= data.length) {
    const id = String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]);
    if (id !== "DATA") break;
    const size = u32(data, at + 4);
    const physicalAddress = u32(data, at + 8);
    const start = at + 16;
    const end = Math.min(start + size, data.length);
    if (end > start) file.blocks.push({ physicalAddress, data: data.slice(start, end) });
    at = start + size;
  }
  if (file.blocks.length === 0) throw new Error("hes: no DATA chunk");
  return file;
}
export {
  isHESFile,
  parseHES
};
