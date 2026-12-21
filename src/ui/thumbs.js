// Small pictures of found files. The engine sends the photo, and the browser makes it small
// away from the main thread. What has scrolled out of sight is given up, newest wishes go
// first, and the pictures that were made are kept until they take too much memory.
import { blob } from './core.js';

const AT_ONCE = 4;
const PIXELS = 48e6;

const made = new Map();
const wishes = new Map();
let pixels = 0;
let busy = 0;

const id = f => `${f.scan}/${f.id}`;

function remember(key, picture) {
  const old = made.get(key);
  if (old) { pixels -= old.width * old.height; made.delete(key); }
  made.set(key, picture);
  pixels += picture.width * picture.height;
  for (const [k, p] of made) {
    if (pixels <= PIXELS) break;
    pixels -= p.width * p.height;
    made.delete(k);
  }
}

/** Loads a file that `createImageBitmap` refuses, such as an SVG or a photo that breaks off. */
async function lenient(src, width, signal) {
  const i = new Image();
  i.src = src;
  signal.addEventListener('abort', () => { i.src = ''; });
  await i.decode().catch(() => { if (!i.naturalWidth) throw new Error('not a picture'); });
  const w = Math.min(width, i.naturalWidth || width);
  const c = new OffscreenCanvas(w, Math.max(1, Math.round(w * (i.naturalHeight || w) / (i.naturalWidth || w))));
  c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
  return c.transferToImageBitmap();
}

async function photo(f, width, signal) {
  const path = `file/thumb?id=${f.id}&width=${width}&scan=${f.scan}`;
  // Safari makes an empty picture of a photo that breaks off, and says nothing.
  if (f.health !== 'good') return lenient(`/api/${path}`, width, signal);
  const b = await blob(path, signal);
  try {
    return await createImageBitmap(b, { resizeWidth: width, resizeQuality: 'medium' });
  } catch {
    if (signal.aborted) throw new Error('late');
    return lenient(`/api/${path}`, width, signal);
  }
}

/** A frame from the first seconds of a video, with its length. */
function film(f, width, signal) {
  return new Promise((ok, no) => {
    const v = document.createElement('video');
    const end = (g, x) => { clearTimeout(timer); v.removeAttribute('src'); v.load(); g(x); };
    const timer = setTimeout(() => end(no, new Error('slow')), 15000);
    signal.addEventListener('abort', () => end(no, new Error('late')));
    v.muted = true;
    v.preload = 'auto';
    v.onerror = () => end(no, new Error('not a video'));
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, v.duration / 4 || 0); };
    v.onseeked = () => {
      if (!v.videoWidth) return end(no, new Error('no picture'));
      const c = new OffscreenCanvas(width, Math.round(width * v.videoHeight / v.videoWidth));
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const picture = c.transferToImageBitmap();
      picture.seconds = v.duration;
      end(ok, picture);
    };
    v.src = `/api/file/raw?id=${f.id}&scan=${f.scan}`;
  });
}

async function next() {
  if (busy >= AT_ONCE || !wishes.size) return;
  const [canvas, w] = [...wishes].at(-1);
  wishes.delete(canvas);
  busy++;
  try {
    const picture = await (w.file.group === 'video' ? film : photo)(w.file, w.width, w.stop.signal);
    remember(id(w.file), picture);
    if (!w.stop.signal.aborted) w.done(picture);
  } catch {
    if (!w.stop.signal.aborted) { made.set(id(w.file), null); w.done(null); }
  }
  busy--;
  next();
}

export const drawable = f => f.group === 'image' || f.group === 'video';

/**
 * Draws a file's picture on a canvas. `done` gets it, or null if there is none. Returns a
 * function that gives up.
 */
export function thumb(file, canvas, width, done) {
  const key = id(file);
  const put = p => {
    if (p) {
      canvas.width = p.width;
      canvas.height = p.height;
      canvas.getContext('2d').drawImage(p, 0, 0);
    }
    done?.(p);
  };
  if (made.has(key)) {
    const p = made.get(key);
    made.delete(key);
    made.set(key, p);
    put(p);
    // A small one is there at once. A sharper one follows if this is much larger.
    if (!p || p.width >= width * 0.7) return () => {};
  }
  const stop = new AbortController();
  // The sizes come in steps, so that a slider doesn't load each photo ten times.
  wishes.set(canvas, { file, width: width <= 160 ? 160 : Math.ceil(width / 200) * 200, stop, done: put });
  next();
  next();
  return () => { stop.abort(); wishes.delete(canvas); };
}

/** Forgets every picture, for a new scan. */
export function forget() {
  made.clear();
  wishes.clear();
  pixels = 0;
}
