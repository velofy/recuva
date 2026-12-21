// What every part of the interface uses: elements, requests, words for numbers, and settings.

/** Makes an element. Strings become text nodes, never HTML: names come from a damaged disk. */
export function h(tag, props, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat(9).filter(c => c != null && c !== false));
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name, title) {
  const s = document.createElementNS(SVG, 'svg');
  const u = document.createElementNS(SVG, 'use');
  s.setAttribute('class', 'icon');
  if (title) {
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', title);
  } else s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}

export function button(label, props = {}, name) {
  return h('button', { type: 'button', ...props }, name && icon(name), label && h('span', null, label));
}

/** A button that is an icon alone. Its label is a tooltip, and what screen readers say. */
export function tool(name, label, props = {}) {
  return h('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, ...props }, icon(name));
}

/** A check box or a round one, with a mark that is drawn. */
export function box(type, props) {
  const mark = name => { const i = icon(name); i.classList.add(`i-${name}`); return i; };
  return h('span', { class: 'box' }, h('input', { type, ...props }), type === 'checkbox' && [mark('check'), mark('dash')]);
}

// Requests

/** The engine writes plain apostrophes. A page has better ones. */
export const typeset = t => t.replace(/(\w)'(\w)/g, '$1\u2019$2');

export class Refused extends Error {}
let gone = null;
/** Calls `f` once if the engine stops answering. */
export const onGone = f => { gone = f; };

async function ask(path, options) {
  let r;
  try {
    r = await fetch(`/api/${path}`, options);
  } catch (e) {
    if (e.name !== 'AbortError' && gone) { gone(); gone = null; }
    throw e;
  }
  if (!r.ok) {
    const said = await r.json().catch(() => ({}));
    throw new Refused(typeset(said.error || `The engine answered with ${r.status}.`));
  }
  return r;
}

export const get = async (path, signal) => (await ask(path, { signal })).json();
export const text = async (path, signal) => (await ask(path, { signal })).text();
export const blob = async (path, signal) => (await ask(path, { signal })).blob();
export const post = async (path, body = {}) => (await ask(path, { method: 'POST', body: JSON.stringify(body) })).json();

// Words for numbers

const whole = new Intl.NumberFormat();
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
export const count = n => whole.format(n);
export const files = n => `${count(n)} ${n === 1 ? 'file' : 'files'}`;

/** `1.4 GB`, in powers of 1000, as disks are sold. */
export function size(n) {
  let i = 0;
  while (n >= 999.5 && i < 5) { n /= 1000; i++; }
  return `${i && n < 99.95 ? n.toFixed(1) : whole.format(Math.round(n))} ${UNITS[i]}`;
}

/** A time in words, for a guess: `about 3 min`. */
export function span(s) {
  if (s < 60) return s < 10 ? 'a few seconds' : `${Math.ceil(s / 10) * 10} seconds`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const rest = Math.round((m % 60) / 10) * 10;
  return rest && rest < 60 ? `${Math.floor(m / 60)} h ${rest} min` : `${Math.round(m / 60)} h`;
}

/** A time that has passed: `42 s` or `3 min 20 s`. */
export function took(ms) {
  const s = ms / 1000;
  if (s < 10) return `${Math.max(s, 0.1).toFixed(1)} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ${Math.round(s % 60)} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** FAT keeps the clock on the wall, with no zone. The engine reads that as UTC. */
const zone = fs => (fs && fs.startsWith('FAT') ? 'UTC' : undefined);

export function day(t, fs) {
  return t ? new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: zone(fs) }).format(t * 1000) : '';
}

export function when(t, fs) {
  return t ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone(fs) }).format(t * 1000) : 'Unknown';
}

// Settings. They are in a cookie: storage belongs to a port, and the port changes each time.

export const settings = { theme: 'auto', view: 'grid', thumb: 176, side: 0, inspector: 0, pane: true, sort: 'name', down: false };
try {
  const c = document.cookie.split('; ').find(c => c.startsWith('recuva_settings='));
  if (c) Object.assign(settings, JSON.parse(decodeURIComponent(c.slice(16))));
} catch { /* An old or broken cookie means the defaults. */ }

export function keep(change) {
  Object.assign(settings, change);
  document.cookie = `recuva_settings=${encodeURIComponent(JSON.stringify(settings))}; Path=/; SameSite=Strict; Max-Age=31536000`;
}

const night = matchMedia('(prefers-color-scheme: dark)');
export function paint() {
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && night.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  dispatchEvent(new Event('repaint'));
}
night.addEventListener('change', paint);
paint();

// Small helpers

/** Says something to screen readers. */
export const say = t => { document.getElementById('say').textContent = t; };

export function later(f, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); };
}

export const mac = /Mac/.test(navigator.platform);
/** Cmd on a Mac, Ctrl elsewhere. */
export const command = e => (mac ? e.metaKey : e.ctrlKey);

const HEALTH = { good: 'Good', partial: 'Partial', poor: 'Poor', unknown: 'Not checked' };
export function health(f, words = true) {
  return h('span', { class: `health ${f.health}` }, icon(f.health, words ? '' : HEALTH[f.health]), words && HEALTH[f.health]);
}

export const ORIGIN = { deleted: 'Deleted', lost: 'Lost folder', carved: 'Rebuilt', live: 'Not deleted' };
export const GROUP = { image: 'Photos', video: 'Video', audio: 'Audio', document: 'Documents', archive: 'Archives', database: 'Databases', code: 'Code', other: 'Other' };

/** Opens a dialog over the window. The browser keeps the focus in it, and Escape closes it. */
export function dialog(title, name, ...children) {
  const d = h('dialog', { class: name, 'aria-label': title, onclose() { d.remove(); } }, ...children);
  document.body.append(d);
  d.showModal();
  return d;
}

/** Moves the focus with the arrow keys between the elements that fit `selector`. */
export function arrows(e, selector) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const all = [...e.currentTarget.querySelectorAll(selector)];
  const next = all[all.indexOf(document.activeElement) + step];
  if (next) next.focus();
  e.preventDefault();
}
