// One file in the whole window: zoom and move through a photo, play a film, and go on to the
// next one with the arrow keys or the strip of pictures below.
import { box, count, dialog, get, h, health, icon, mac, size, tool } from './core.js';
import { clock } from './list.js';
import { drawable, thumb } from './thumbs.js';
import { bytes, cannot, sources, view } from './viewer.js';

const WIDE = 92;

export function lightbox(list, start) {
  let at = start;
  let file = null;
  let stop = null;
  let turn = 0;

  const name = h('h2', { class: 'cut' });
  const facts = h('p', { class: 'cut' });
  const percent = h('output', { class: 'num' });
  const zooms = h('div', { class: 'zooms' },
    tool('zoom-out', 'Smaller (−)', { onclick: () => zoom(1 / 1.5) }), percent, tool('zoom-in', 'Larger (+)', { onclick: () => zoom(1.5) }),
    h('button', { type: 'button', class: 'plain', title: 'All of the picture (0)', onclick: () => fit() }, 'Fit'),
    h('button', { type: 'button', class: 'plain', title: 'One pixel of the picture on one of the screen (1)', onclick: () => actual() }, '100%'),
    tool('rotate', 'Turn it (R)', { onclick: () => { turned = (turned + 270) % 360; fit(); } }));
  const check = box('checkbox', { onchange: () => pick() });
  const stage = h('div', { class: 'stage' });
  const strip = h('div', { class: 'film-strip', role: 'group', 'aria-label': 'Files' });
  const d = dialog('File', 'lightbox',
    h('header', null, h('div', { class: 'grow' }, name, facts), zooms, h('label', { class: 'also', title: 'Select it for recovery (X)' }, check, 'Select'), tool('close', 'Close (Esc)', { onclick: () => d.close() })),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'tool side', title: 'Previous (←)', 'aria-label': 'Previous', onclick: () => go(at - 1) }, icon('left')),
      stage,
      h('button', { type: 'button', class: 'tool side', title: 'Next (→)', 'aria-label': 'Next', onclick: () => go(at + 1) }, icon('right'))),
    strip);
  d.addEventListener('close', () => { stop?.(); for (const s of cells.values()) s.stop?.(); list.move(at); list.el.focus({ preventScroll: true }); });

  // The photo

  let img = null;
  let scale = 1;
  let x = 0;
  let y = 0;
  let turned = 0;
  let fitted = true;

  const room = () => [stage.clientWidth, stage.clientHeight];
  const natural = () => (turned % 180 ? [img.naturalHeight, img.naturalWidth] : [img.naturalWidth, img.naturalHeight]);
  /** The scale that shows it all. A small picture isn't made larger than twice its pixels. */
  const whole = () => { const [w, t] = natural(); const [a, b] = room(); return Math.min(a / w, b / t, 2 / devicePixelRatio); };

  function place() {
    if (!img) return;
    const [w, t] = natural();
    const [a, b] = room();
    // It can't be pushed out of sight.
    const mx = Math.max(0, (w * scale - a) / 2);
    const my = Math.max(0, (t * scale - b) / 2);
    x = Math.max(-mx, Math.min(mx, x));
    y = Math.max(-my, Math.min(my, y));
    img.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) rotate(${turned}deg) scale(${scale})`;
    img.style.imageRendering = scale * devicePixelRatio >= 4 ? 'pixelated' : '';
    stage.classList.toggle('loose', mx > 0 || my > 0);
    percent.textContent = `${Math.round(scale * devicePixelRatio * 100)}%`;
  }
  function fit() { if (img) { fitted = true; scale = whole(); x = y = 0; place(); } }
  function actual() { if (img) { fitted = false; scale = 1 / devicePixelRatio; place(); } }
  /** Zooms, and keeps the point under the pointer where it is. */
  function zoom(by, px = 0, py = 0) {
    if (!img) return;
    const to = Math.max(Math.min(whole(), 1 / devicePixelRatio) / 2, Math.min(16 / devicePixelRatio, scale * by));
    x = px - (px - x) * to / scale;
    y = py - (py - y) * to / scale;
    scale = to;
    fitted = Math.abs(scale - whole()) < 1e-6;
    place();
  }
  const point = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };

  stage.addEventListener('wheel', e => {
    if (!img) return;
    e.preventDefault();
    // Two fingers move a photo that is larger than the window. A wheel or a pinch zooms.
    const wheel = !e.deltaX && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY);
    if (!e.ctrlKey && !e.metaKey && !fitted && !wheel) { x -= e.deltaX; y -= e.deltaY; place(); return; }
    zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.006)), ...point(e));
  }, { passive: false });
  stage.addEventListener('pointerdown', e => {
    if (!img || e.button) return;
    const [ox, oy] = [e.clientX - x, e.clientY - y];
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('held');
    stage.onpointermove = m => { x = m.clientX - ox; y = m.clientY - oy; place(); };
    stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = null; stage.classList.remove('held'); };
  });
  stage.addEventListener('dblclick', e => {
    if (!img) return;
    if (fitted) { const [px, py] = point(e); const by = Math.max(1 / devicePixelRatio, whole() * 2) / scale; zoom(by, px, py); } else fit();
  });
  new ResizeObserver(() => { if (fitted) fit(); else place(); drawStrip(); }).observe(stage);

  function photo(f, how) {
    const all = sources(f, how);
    const next = h('img', { alt: f.name, draggable: false });
    const mine = turn;
    // What is known already is there at once, and the sharp one takes its place.
    const quick = h('canvas', { class: 'quick' });
    const give = thumb(f, quick, 400, () => {});
    stage.replaceChildren(quick, next);
    next.onload = () => {
      if (mine !== turn) return;
      give();
      quick.remove();
      img = next;
      next.classList.add('ready');
      fit();
      say(f, [`${count(img.naturalWidth)} × ${count(img.naturalHeight)}`]);
    };
    next.onerror = () => {
      all.shift();
      if (all.length) next.src = all[0];
      else if (mine === turn) { zooms.hidden = true; stage.replaceChildren(cannot(f, how)); }
    };
    next.src = all[0];
  }

  // Going through the files

  const say = (f, more = []) => { facts.replaceChildren(`${count(at + 1)} of ${count(list.total)}`, ...[size(f.size), ...more].flatMap(t => ['  ·  ', t]), '  ·  ', health(f)); };

  async function go(to) {
    if (to < 0 || to >= list.total) return;
    at = to;
    const mine = ++turn;
    drawStrip();
    const f = await list.load(to);
    if (mine !== turn || !f) return;
    const known = await get(`file?id=${f.id}&scan=${f.scan}`).catch(() => null);
    if (mine !== turn) return;
    stop?.();
    stop = null;
    file = f;
    img = null;
    turned = 0;
    name.textContent = f.name;
    say(f);
    check.firstChild.checked = !!f.picked;
    const how = known?.show || 'bytes';
    const pictured = ['image', 'photo', 'raw'].includes(how);
    zooms.hidden = !pictured;
    percent.textContent = '';
    stage.className = `stage ${pictured ? 'pictured' : how}`;
    if (pictured) photo(f, how);
    else {
      const e = how === 'bytes' ? bytes(f) : view(f, how, { length: s => { if (Number.isFinite(s)) say(f, [clock(s)]); } });
      stop = e.stop;
      stage.replaceChildren(e);
    }
    // The next photo is on its way before it is asked for.
    const after = list.file(at + 1);
    if (after?.group === 'image' && after.size < 4e7 && ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(after.ext)) new Image().src = sources(after, 'image')[0];
    drawStrip();
  }

  async function pick() {
    if (!file) return;
    await list.pick([at, at + 1], !file.picked);
    check.firstChild.checked = !!file.picked;
    drawStrip();
  }

  // The strip

  const cells = new Map();
  function drawStrip() {
    const half = Math.ceil(strip.clientWidth / WIDE / 2) + 1;
    const [a, b] = [Math.max(0, at - half), Math.min(list.total, at + half + 1)];
    for (const [i, c] of cells) if (i < a || i >= b || (c.blank && list.file(i))) { c.stop?.(); c.el.remove(); cells.delete(i); }
    for (let i = a; i < b; i++) {
      const f = list.file(i);
      let c = cells.get(i);
      if (!c) {
        const canvas = h('canvas', { hidden: true });
        const b = h('button', { type: 'button', tabindex: '-1', 'aria-label': f?.name || '', onclick: () => go(i) }, f && icon(f.group), canvas);
        c = { el: b, blank: !f };
        if (f && drawable(f)) c.stop = thumb(f, canvas, 160, p => { if (p) { canvas.hidden = false; b.classList.add('has'); } });
        cells.set(i, c);
        strip.append(b);
      }
      c.el.style.transform = `translateX(${strip.clientWidth / 2 - WIDE / 2 + (i - at) * WIDE}px)`;
      c.el.classList.toggle('current', i === at);
      c.el.classList.toggle('picked', !!f?.picked);
    }
    if (list.total) list.load(Math.min(list.total - 1, at + half)).then(f => { if (f && [...cells.values()].some(c => c.blank)) drawStrip(); }).catch(() => {});
  }

  d.addEventListener('keydown', e => {
    if (e.target.closest('video, audio') && (e.key === ' ' || e.key.startsWith('Arrow'))) return;
    const keys = {
      ArrowLeft: () => go(at - 1), ArrowRight: () => go(at + 1), Home: () => go(0), End: () => go(list.total - 1),
      '+': () => zoom(1.5), '=': () => zoom(1.5), '-': () => zoom(1 / 1.5), 0: fit, 1: actual, r: () => { turned = (turned + 270) % 360; fit(); }, x: pick, ' ': () => d.close(),
    };
    if (e.key === ' ' && e.target.closest('button, input')) return;
    if (!keys[e.key] || e.altKey || (mac ? e.metaKey : e.ctrlKey)) return;
    e.preventDefault();
    keys[e.key]();
  });

  stage.tabIndex = -1;
  stage.focus();
  go(start);
}
