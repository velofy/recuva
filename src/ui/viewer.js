// Shows what is in a found file: the photo itself, the film, the sound, the page or the bytes.
import { h, icon, size, text } from './core.js';
import { exif } from './exif.js';
import { entries, words } from './zip.js';

export const url = (f, what = 'raw') => `/api/file/${what}?id=${f.id}&scan=${f.scan}`;

const range = f => async (from, length) => {
  const r = await fetch(url(f), { headers: { Range: `bytes=${from}-${from + length - 1}` } });
  return r.arrayBuffer();
};

const sorry = (f, title, words) => h('div', { class: 'empty' }, icon(f.group), h('h2', null, title), h('p', null, words));

/** The addresses to try for a photo, best first. */
export function sources(f, how) {
  return how === 'raw' ? [url(f, 'preview')] : how === 'photo' ? [url(f), url(f, 'preview')] : [url(f)];
}

export function cannot(f, how) {
  if (how === 'photo' && f.ext.startsWith('hei')) return sorry(f, 'This browser can’t show HEIC photos', 'Safari and the Recuva app for macOS can. The file itself is not affected.');
  if (how === 'photo') return sorry(f, `This browser can’t show .${f.ext} pictures`, 'You can still recover the file and open it in another program.');
  if (how === 'raw') return sorry(f, 'No preview inside this file', 'Recuva found no smaller picture in it. You can still recover it and open it in your photo editor.');
  return sorry(f, 'This picture can’t be shown', 'Its content is damaged, or belongs to another file now. Look at its bytes to see what is left.');
}

function image(f, how, on) {
  const all = sources(f, how);
  const i = h('img', { alt: f.name, draggable: false });
  const e = h('div', { class: 'photo' }, i);
  i.onload = () => { e.classList.add('ready'); on.shape?.(i.naturalWidth, i.naturalHeight, i.src.includes('/preview')); };
  i.onerror = () => { all.shift(); if (all.length) i.src = all[0]; else e.replaceWith(cannot(f, how)); };
  i.src = all[0];
  if (/^(jpe?g|tiff?|cr2|nef|nrw|arw|sr2|dng|orf|pef|srw|rw2|3fr|erf)$/.test(f.ext)) {
    range(f)(0, Math.min(f.size, 262144)).then(b => on.exif?.(exif(b))).catch(() => {});
  }
  return e;
}

function video(f, on) {
  // The fragment makes Safari show the first picture, and not a black one.
  const v = h('video', { controls: true, preload: 'metadata', playsinline: true, src: `${url(f)}#t=0.01` });
  const e = h('div', { class: 'film' }, v);
  v.onloadedmetadata = () => {
    on.shape?.(v.videoWidth, v.videoHeight);
    on.length?.(v.duration);
    if (!v.videoWidth) v.onerror();
  };
  v.onerror = () => e.replaceWith(sorry(f, `This browser can’t play this .${f.ext}`, f.health === 'good' ? 'Its format isn’t one that browsers know. Recover it, and open it in a video player.' : 'Its content is damaged, or its format isn’t one that browsers know.'));
  e.stop = () => { v.pause(); v.removeAttribute('src'); v.load(); };
  return e;
}

/** A sound, with its whole wave drawn, so that silence and damage can be seen. */
function audio(f, on) {
  const a = h('audio', { controls: true, preload: 'metadata', src: url(f) });
  const wave = h('canvas', { class: 'wave' });
  const e = h('div', { class: 'sound' }, wave, a);
  let peaks = null;
  const paint = () => {
    const w = wave.clientWidth;
    if (!w || !peaks) return;
    const d = devicePixelRatio;
    wave.width = w * d;
    wave.height = wave.clientHeight * d;
    const c = wave.getContext('2d');
    c.scale(d, d);
    const look = getComputedStyle(wave);
    const mid = wave.clientHeight / 2;
    const n = Math.floor(w / 3);
    const at = a.duration ? a.currentTime / a.duration : 0;
    for (let i = 0; i < n; i++) {
      const p = Math.max(0.01, peaks[Math.floor(i / n * peaks.length)]);
      c.fillStyle = look.getPropertyValue(i / n < at ? '--accent' : '--edge');
      c.fillRect(i * 3, mid - p * mid, 2, p * mid * 2);
    }
  };
  a.ontimeupdate = paint;
  a.onloadedmetadata = () => on.length?.(a.duration);
  a.onerror = () => e.replaceWith(sorry(f, `This browser can’t play this .${f.ext}`, 'Its content is damaged, or its format isn’t one that browsers know.'));
  wave.onclick = m => { if (a.duration) { a.currentTime = m.offsetX / wave.clientWidth * a.duration; paint(); } };
  if (f.size < 6e7) {
    fetch(url(f)).then(r => r.arrayBuffer()).then(b => new OfflineAudioContext(1, 1, 22050).decodeAudioData(b)).then(s => {
      const x = s.getChannelData(0);
      const n = 1200;
      const step = Math.max(1, Math.floor(x.length / n));
      peaks = new Float32Array(n);
      let top = 0;
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (let k = i * step; k < Math.min(x.length, (i + 1) * step); k += 4) m = Math.max(m, Math.abs(x[k]));
        peaks[i] = m;
        top = Math.max(top, m);
      }
      if (top > 0.01) for (let i = 0; i < n; i++) peaks[i] /= top;
      paint();
    }).catch(() => { wave.hidden = true; });
  } else wave.hidden = true;
  addEventListener('repaint', paint);
  new ResizeObserver(paint).observe(wave);
  e.stop = () => { a.pause(); a.removeAttribute('src'); a.load(); removeEventListener('repaint', paint); };
  return e;
}

function page(f, on) {
  const e = h('div', { class: 'page' }, h('p', { class: 'wait muted' }, 'Loading…'));
  text(`file/text?id=${f.id}&scan=${f.scan}`).then(t => {
    const lines = t.split('\n').length;
    on.lines?.(lines);
    e.replaceChildren(h('pre', { tabindex: '0' }, t), f.size > 524288 && h('p', { class: 'muted' }, `These are the first 512 KB of ${size(f.size)}.`) || '');
  }).catch(x => { e.replaceChildren(sorry(f, 'This text can’t be shown', x.message)); });
  return e;
}

function pdf(f) {
  // Browsers without a PDF viewer would download it instead.
  if (navigator.pdfViewerEnabled === false) return sorry(f, 'This browser can’t show PDF files', 'You can still recover the file and open it in another program.');
  return h('iframe', { class: 'pdf', title: f.name, src: `${url(f)}#toolbar=0&navpanes=0&view=FitH` });
}

/** An office file as its words, and any other archive as a list of what is in it. */
function zip(f, on) {
  const e = h('div', { class: 'page' }, h('p', { class: 'wait muted' }, 'Loading…'));
  (async () => {
    const list = await entries(range(f), f.size);
    if (!list) return e.replaceChildren(sorry(f, 'This file can’t be opened', 'The list of its parts, which is at its end, is missing or damaged.'));
    const t = await words(range(f), list, f.ext).catch(() => null);
    if (t) {
      e.replaceChildren(h('p', { class: 'muted note' }, 'The words of this document, without its layout.'), h('pre', { tabindex: '0', class: f.ext === 'xlsx' ? 'table' : 'prose' }, t));
      return;
    }
    on.inside?.(list.length);
    e.replaceChildren(h('ul', { class: 'inside', tabindex: '0' }, list.map(x => h('li', null, h('span', { class: 'grow cut', title: x.name }, x.name), h('span', { class: 'num muted' }, x.name.endsWith('/') ? '' : size(x.size))))));
  })().catch(() => e.replaceChildren(sorry(f, 'This file can’t be opened', 'Its content is damaged.')));
  return e;
}

/** The bytes, from the first to the last, a screen at a time, with `columns` on a line. */
export function bytes(f, columns = 16) {
  const LINE = 18;
  const total = Math.ceil(f.size / columns);
  // Far down in a large file, the handle of the scroll bar moves in steps.
  const tall = Math.min(total * LINE, 4e6);
  const pre = h('pre', { class: 'mono' });
  const e = h('div', { class: 'bytes', tabindex: '0', 'aria-label': `The bytes of ${f.name}` }, h('div', { class: 'spacer' }, pre));
  e.firstChild.style.height = `${tall + 16}px`;
  let shown = -1;
  let turn = 0;
  const draw = async () => {
    const rows = Math.ceil(e.clientHeight / LINE) + 2;
    const room = Math.max(1, tall - e.clientHeight + 16);
    const first = Math.max(0, Math.min(Math.round(e.scrollTop / room * Math.max(0, total - rows + 2)), total - 1));
    if (first === shown) return;
    shown = first;
    const mine = ++turn;
    const t = await text(`file/hex?id=${f.id}&scan=${f.scan}&from=${first * columns}&rows=${rows}&columns=${columns}`).catch(() => '');
    if (mine !== turn) return;
    pre.textContent = t;
    pre.style.top = `${Math.min(e.scrollTop, Math.max(0, tall + 16 - rows * LINE))}px`;
  };
  e.onscroll = draw;
  new ResizeObserver(() => { shown = -1; draw(); }).observe(e);
  return e;
}

/**
 * The best way to show a file. `how` is the engine's word for it. `on` has functions that get
 * what is learned: `shape`, `length`, `exif`, `lines`, `inside`. The result has a `stop` if it plays.
 */
export function view(f, how, on = {}) {
  if (!f.size) return sorry(f, 'This file is empty', 'It has a name, and no content.');
  switch (how) {
    case 'image': case 'photo': case 'raw': return image(f, how, on);
    case 'video': return video(f, on);
    case 'audio': return audio(f, on);
    case 'pdf': return pdf(f);
    case 'text': return page(f, on);
    case 'zip': return zip(f, on);
    default: return bytes(f);
  }
}

