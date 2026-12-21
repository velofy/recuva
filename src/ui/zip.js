// Looking into a ZIP, which is also what Word, Excel, PowerPoint and OpenDocument files are.
// It reads the list at the end, and then only the parts that it shows.

const MOST = 2000;
const PART = 8e6;

export async function entries(read, length) {
  const tail = Math.min(length, 66000);
  const b = new DataView(await read(length - tail, tail));
  let at = b.byteLength - 22;
  while (at >= 0 && b.getUint32(at, true) !== 0x06054B50) at--;
  if (at < 0) return null;
  const from = b.getUint32(at + 16, true);
  const long = Math.min(b.getUint32(at + 12, true), 4e6);
  if (from >= length) return null;
  const d = new DataView(await read(from, long));
  const out = [];
  for (let o = 0; o + 46 <= d.byteLength && out.length < MOST && d.getUint32(o, true) === 0x02014B50;) {
    const [n, x, c] = [28, 30, 32].map(k => d.getUint16(o + k, true));
    if (o + 46 + n > d.byteLength) break;
    out.push({
      name: new TextDecoder().decode(new Uint8Array(d.buffer, o + 46, n)), method: d.getUint16(o + 10, true),
      packed: d.getUint32(o + 20, true), size: d.getUint32(o + 24, true), at: d.getUint32(o + 42, true),
    });
    o += 46 + n + x + c;
  }
  return out;
}

async function part(read, e) {
  if (!e || e.packed > PART || e.size > PART * 4) return '';
  const h = new DataView(await read(e.at, 30));
  if (h.getUint32(0, true) !== 0x04034B50) return '';
  const data = await read(e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), e.packed);
  if (e.method === 0) return new TextDecoder().decode(data);
  if (e.method !== 8) return '';
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

const SIGNS = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' };
const plain = x => x.replace(/<[^>]*>/g, '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, n) => SIGNS[n] ?? (n[0] === '#' ? String.fromCodePoint(Math.min(0x10FFFF, parseInt(n.slice(n[1] === 'x' ? 2 : 1), n[1] === 'x' ? 16 : 10) || 0xFFFD)) : all));

/** The words of an office file, or null if there are none to find. */
export async function words(read, list, ext) {
  const get = name => part(read, list.find(e => e.name === name));
  if (ext === 'docx') {
    const x = await get('word/document.xml');
    return plain(x.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>\s*<\/w:tc>/g, '\t').replace(/<\/w:tr>/g, '\n').replace(/<w:br[^>]*>|<\/w:p>/g, '\n')).trim() || null;
  }
  if (ext === 'odt' || ext === 'odp') {
    const x = await get('content.xml');
    return plain(x.replace(/<\/text:(p|h)>/g, '\n')).trim() || null;
  }
  if (ext === 'pptx') {
    const all = list.filter(e => /^ppt\/slides\/slide\d+\.xml$/.test(e.name)).sort((a, b) => parseInt(a.name.slice(16), 10) - parseInt(b.name.slice(16), 10)).slice(0, 60);
    const out = [];
    for (const [i, e] of all.entries()) out.push(`Slide ${i + 1}\n${plain((await part(read, e)).replace(/<\/a:p>/g, '\n')).trim()}`);
    return out.join('\n\n') || null;
  }
  if (ext === 'xlsx') {
    const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<si>(.*?)<\/si>/gs)].map(m => plain(m[1]));
    const sheet = list.filter(e => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))[0];
    const rows = [...(await part(read, sheet)).matchAll(/<row[^>]*>(.*?)<\/row>/gs)].slice(0, 500);
    return rows.map(r => [...r[1].matchAll(/<c([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map(c => (/t="s"/.test(c[1]) ? shared[+plain(c[2] || '')] : plain((c[2] || '').replace(/<f>.*?<\/f>/gs, '')))).join('\t')).join('\n') || null;
  }
  return null;
}
