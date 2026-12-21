// What a camera wrote into a photo: when, with what, and how. It reads JPEG and the raw formats
// that are built like TIFF. Each offset comes from a damaged disk, so each is checked.

const NAMES = { 0x010F: 'make', 0x0110: 'model', 0x0112: 'turn', 0x829A: 'time', 0x829D: 'aperture', 0x8827: 'iso', 0x9003: 'taken', 0x920A: 'focal', 0xA434: 'lens' };

function tiff(v, base) {
  const out = {};
  const order = v.getUint16(base);
  if (order !== 0x4949 && order !== 0x4D4D) return out;
  const le = order === 0x4949;
  const u16 = o => v.getUint16(base + o, le);
  const u32 = o => v.getUint32(base + o, le);
  const todo = [u32(4)];
  const done = new Set();
  while (todo.length && done.size < 8) {
    const at = todo.shift();
    if (!at || done.has(at)) continue;
    done.add(at);
    try {
      const n = Math.min(u16(at), 200);
      for (let i = 0; i < n; i++) {
        const e = at + 2 + i * 12;
        const [tag, type, many] = [u16(e), u16(e + 2), u32(e + 4)];
        if (tag === 0x8769) { todo.push(u32(e + 8)); continue; }
        const name = NAMES[tag];
        if (!name || out[name] !== undefined) continue;
        if (type === 3) out[name] = u16(e + 8);
        else if (type === 4) out[name] = u32(e + 8);
        else if (type === 5) { const o = u32(e + 8); const d = u32(o + 4); if (d) out[name] = u32(o) / d; }
        else if (type === 2) {
          const o = many > 4 ? u32(e + 8) : e + 8;
          let s = '';
          for (let k = 0; k < Math.min(many, 80); k++) {
            const c = v.getUint8(base + o + k);
            if (!c) break;
            s += String.fromCharCode(c);
          }
          if (s.trim()) out[name] = s.trim();
        }
      }
    } catch { /* The rest is past what was read, or not a table. */ }
  }
  return out;
}

export function exif(buffer) {
  const v = new DataView(buffer);
  try {
    if (v.getUint16(0) !== 0xFFD8) return tiff(v, 0);
    for (let at = 2; at + 10 < v.byteLength;) {
      const mark = v.getUint16(at);
      if (mark < 0xFFE0 || mark === 0xFFDA) {
        if (mark !== 0xFFDB && mark !== 0xFFC4) break;
      }
      if (mark === 0xFFE1 && v.getUint32(at + 4) === 0x45786966) return tiff(v, at + 10);
      at += 2 + v.getUint16(at + 2);
    }
  } catch { /* It is too short to have any. */ }
  return {};
}

/** The same as short facts, for people. */
export function camera(x) {
  const out = [];
  const m = x.taken?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/);
  if (m && +m[1] > 1980) {
    const d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
    out.push(['Taken', new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d)]);
  }
  if (x.model) out.push(['Camera', x.make && !x.model.startsWith(x.make.split(' ')[0]) ? `${x.make} ${x.model}` : x.model]);
  if (x.lens) out.push(['Lens', x.lens]);
  const how = [
    x.time && (x.time < 0.4 ? `1/${Math.round(1 / x.time)} s` : `${+x.time.toFixed(1)} s`),
    x.aperture && `f/${+x.aperture.toFixed(1)}`, x.iso && `ISO ${x.iso}`, x.focal && `${+x.focal.toFixed(0)} mm`].filter(Boolean);
  if (how.length) out.push(['Exposure', how.join(' \u00b7 ')]);
  return out;
}
