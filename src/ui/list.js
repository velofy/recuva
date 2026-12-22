// The found files, as a grid of pictures or as rows. Only what is in sight is in the page, and
// only the pages of the list that are near are loaded, so a million files cost as much as ten.
import { command, day, get, h, health, icon, ORIGIN, post, say, settings, size } from './core.js';
import { drawable, thumb } from './thumbs.js';

const ROWS = 200;
/** Browsers can't scroll further than some 16 million pixels. A longer list is scaled. */
const TALL = 4e6;
const PAD = 16;
const GAP = 12;
const LINE = 32;

export const COLUMNS = [['name', 'Name'], ['health', 'Health'], ['size', 'Size'], ['modified', 'Changed'], ['origin', 'Found as'], ['path', 'Folder']];

export class List {
  /**
   * `params` gives the filters and the order. `onpage` gets each new answer, `onmove` the file
   * that is looked at, `onopen` one to see in full, and `onpick` the size of the selection.
   */
  constructor({ params, onpage, onmove, onopen, onpick }) {
    Object.assign(this, { params, onpage, onmove, onopen, onpick });
    this.total = 0;
    this.pages = new Map();
    this.cells = new Map();
    this.at = -1;
    this.current = null;
    this.anchor = -1;
    this.range = null;
    this.top = 0;
    this.turn = 0;
    this.layer = h('div', { class: 'layer' });
    this.spacer = h('div', { class: 'spacer' }, this.layer);
    this.el = h('div', {
      class: 'files', tabindex: '0', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Found files',
      onscroll: () => this.scrolled(),
      onkeydown: e => this.key(e),
      onmousedown: e => this.press(e),
      // A finger has no second button and no hover: one tap opens the file.
      onclick: e => { if (!matchMedia('(pointer: coarse)').matches) return; const i = this.index(e); if (i >= 0 && !e.target.closest('.box')) this.onopen(i); },
      ondblclick: e => { const i = this.index(e); if (i >= 0 && !e.target.closest('.box')) this.onopen(i); },
    }, this.spacer);
    new ResizeObserver(() => this.resized()).observe(this.el);
  }

  // Loading

  /** Loads the list from its start, for new filters or another order. Keeps `current` in sight if it still fits. */
  async reload() {
    this.turn++;
    this.pages.clear();
    this.range = null;
    this.anchor = -1;
    const turn = this.turn;
    const answer = await this.fetch(0, this.current?.id);
    if (turn !== this.turn) return;
    this.at = answer.at ?? -1;
    this.top = 0;
    this.measure();
    if (this.at >= 0) this.reveal(this.at);
    else if (this.current) { this.current = null; this.onmove(null, -1); }
    this.jump();
    this.draw(true);
  }

  /** Loads what is in sight again, since a running scan found more. */
  async refresh() {
    const turn = ++this.turn;
    const near = new Set([0, ...this.near()]);
    const old = this.pages;
    this.pages = new Map([...old].filter(([p]) => near.has(p)));
    const answers = await Promise.all([...near].map(p => this.fetch(p, this.current?.id)));
    if (turn !== this.turn) return;
    if (answers[0].at !== undefined) this.at = answers[0].at;
    for (const p of [...this.pages.keys()]) if (!near.has(p)) this.pages.delete(p);
    this.measure();
    this.draw(true);
  }

  async fetch(page, find) {
    const turn = this.turn;
    const q = this.params();
    q.set('from', page * ROWS);
    q.set('rows', ROWS);
    if (find !== undefined) q.set('find', find);
    if (!this.pages.has(page)) this.pages.set(page, null);
    const answer = await get(`files?${q}`);
    if (turn !== this.turn) return answer;
    for (const f of answer.files) f.scan = this.scan;
    this.pages.set(page, answer.files);
    if (this.total !== answer.total) {
      this.total = answer.total;
      this.measure();
    }
    this.onpage(answer);
    return answer;
  }

  file(i) {
    return this.pages.get(Math.floor(i / ROWS))?.[i % ROWS];
  }

  /** The file at a place, loaded if it has to be. */
  async load(i) {
    if (i < 0 || i >= this.total) return null;
    if (!this.file(i)) await this.fetch(Math.floor(i / ROWS));
    return this.file(i);
  }

  near() {
    const [a, b] = this.sight();
    const out = [];
    for (let p = Math.floor(a / ROWS); p <= Math.floor(Math.max(a, b - 1) / ROWS); p++) out.push(p);
    return out;
  }

  // Layout

  measure() {
    const w = this.el.clientWidth;
    this.high = this.el.clientHeight;
    // The titles above the rows leave room for the scroll bar, if it takes any.
    this.el.parentElement?.parentElement?.style.setProperty('--bar', `${this.el.offsetWidth - w}px`);
    if (settings.view === 'grid') {
      this.columns = Math.max(1, Math.round((w - 2 * PAD + GAP) / (settings.thumb + GAP)));
      this.wide = (w - 2 * PAD - GAP * (this.columns - 1)) / this.columns;
      this.tall = Math.round(this.wide * 0.75) + 46;
      this.line = this.tall + GAP;
      this.pad = PAD;
    } else {
      this.columns = 1;
      this.wide = w;
      this.tall = this.line = LINE;
      this.pad = 0;
    }
    const rows = Math.ceil(this.total / this.columns);
    this.length = rows ? rows * this.line - (this.line - this.tall) + 2 * this.pad : 0;
    this.scroll = Math.min(this.length, TALL);
    this.spacer.style.height = `${this.scroll}px`;
    this.top = Math.max(0, Math.min(this.top, this.length - this.high));
  }

  resized() {
    if (!this.el.isConnected) return;
    const first = this.at >= 0 && this.seen(this.at) ? this.at : this.sight()[0] || 0;
    this.measure();
    const y = this.pad + Math.floor(first / this.columns) * this.line;
    if (y < this.top || y + this.tall > this.top + this.high) this.top = Math.max(0, Math.min(y - this.pad, this.length - this.high));
    this.jump();
    this.draw(true);
  }

  /** The first place in sight, and the one past the last. */
  sight(extra = 0) {
    if (!this.line) return [0, 0];
    const a = Math.floor((this.top - this.pad) / this.line) - extra;
    const b = Math.ceil((this.top - this.pad + this.high) / this.line) + extra;
    return [Math.max(0, a * this.columns), Math.min(this.total, Math.max(0, b * this.columns))];
  }

  seen(i) {
    const y = this.pad + Math.floor(i / this.columns) * this.line;
    return y + this.tall > this.top && y < this.top + this.high;
  }

  /** Puts the scroll bar where `top` is. */
  jump() {
    const room = this.length - this.high;
    this.last = this.length <= TALL ? this.top : room > 0 ? Math.round(this.top / room * (this.scroll - this.high)) : 0;
    this.el.scrollTop = this.last;
  }

  scrolled() {
    const s = this.el.scrollTop;
    const by = s - this.last;
    if (!by) return;
    this.last = s;
    if (this.length <= TALL) this.top = s;
    else {
      const room = this.length - this.high;
      // The wheel moves by pixels. The scroll bar's handle moves through all of the list.
      this.top = Math.abs(by) < this.high * 1.5 ? Math.max(0, Math.min(this.top + by, room)) : s / (this.scroll - this.high) * room;
      clearTimeout(this.rest);
      this.rest = setTimeout(() => { this.jump(); this.draw(true); }, 160);
    }
    this.draw();
  }

  reveal(i) {
    const y = this.pad + Math.floor(i / this.columns) * this.line;
    if (y - this.pad < this.top) this.top = y - this.pad;
    else if (y + this.tall + this.pad > this.top + this.high) this.top = y + this.tall + this.pad - this.high;
    else return;
    this.top = Math.max(0, Math.min(this.top, this.length - this.high));
  }

  // Drawing

  draw(again) {
    const [a, b] = this.sight(2);
    const base = Math.floor(a / this.columns) * this.line;
    this.layer.style.transform = `translateY(${this.last - this.top + base}px)`;
    for (const [i, c] of this.cells) {
      if (i < a || i >= b) this.drop(i, c);
    }
    for (let i = a; i < b; i++) {
      const f = this.file(i);
      let c = this.cells.get(i);
      // The same file in the same place stays, so that nothing flickers.
      if (c && (c.view !== settings.view || c.key !== (f ? f.id : -1))) { this.drop(i, c); c = null; }
      if (!c) {
        c = this.make(f, i);
        this.cells.set(i, c);
        this.layer.append(c.el);
      } else if (again) this.mark(c, f, i);
      const x = this.pad + (i % this.columns) * (this.wide + GAP);
      const y = this.pad + Math.floor(i / this.columns) * this.line - base;
      c.el.style.transform = `translate(${x}px, ${y}px)`;
      if (settings.view === 'grid') {
        c.el.style.width = `${this.wide}px`;
        c.el.style.height = `${this.tall}px`;
        c.want?.(this.wide);
      }
    }
    for (const p of this.near()) if (!this.pages.has(p)) this.fetch(p).then(() => this.draw(true)).catch(() => this.pages.delete(p));
    if (this.at >= a && this.at < b) this.el.setAttribute('aria-activedescendant', `f${this.at}`);
    else this.el.removeAttribute('aria-activedescendant');
  }

  drop(i, c) {
    c.stop?.();
    c.el.remove();
    this.cells.delete(i);
  }

  make(f, i) {
    const c = { view: settings.view, key: f ? f.id : -1 };
    const grid = settings.view === 'grid';
    c.el = h('div', { class: grid ? 'cell' : 'line', role: 'option', id: `f${i}` });
    c.el.dataset.i = i;
    if (!f) {
      c.el.classList.add('blank');
      return c;
    }
    c.box = h('input', { type: 'checkbox', tabindex: '-1', 'aria-hidden': 'true' });
    const mark = icon('check');
    mark.classList.add('i-check');
    const check = h('span', { class: 'box' }, c.box, mark);
    if (grid) this.picture(c, f, check);
    else {
      c.el.append(check, icon(f.group),
        h('span', { class: 'c-name cut' }, f.name), h('span', { class: 'c-health' }, health(f)),
        h('span', { class: 'c-size num' }, size(f.size)), h('span', { class: 'c-modified num' }, day(f.modified, f.fs)),
        h('span', { class: 'c-origin' }, ORIGIN[f.origin]), h('span', { class: 'c-path cut', title: f.path }, f.path || '–'));
    }
    this.mark(c, f, i);
    return c;
  }

  picture(c, f, check) {
    const well = h('div', { class: `well ${f.health}` }, h('div', { class: 'type' }, icon(f.group), h('span', null, f.ext || 'file')));
    if (drawable(f)) {
      const canvas = h('canvas', { hidden: true });
      well.append(canvas);
      let width = 0;
      c.want = w => {
        const need = Math.round(w * Math.min(devicePixelRatio, 2));
        if (need <= width) return;
        width = need;
        c.stop?.();
        c.stop = thumb(f, canvas, need, p => {
          if (!p) return;
          canvas.hidden = false;
          well.classList.add('has');
          if (p.seconds && !well.querySelector('.length')) well.append(h('span', { class: 'length' }, clock(p.seconds)));
        });
      };
    }
    c.el.append(well, check,
      h('div', { class: 'cut', title: f.name }, f.name),
      h('div', { class: 'more' }, h('span', null, size(f.size)), f.health !== 'good' && health(f)));
  }

  mark(c, f, i) {
    if (!f || !c.box) return;
    c.box.checked = f.picked;
    c.el.setAttribute('aria-selected', String(!!f.picked));
    c.el.setAttribute('aria-label', `${f.name}, ${size(f.size)}, ${f.health}`);
    c.el.classList.toggle('current', i === this.at);
    c.el.classList.toggle('picked', !!f.picked);
  }

  // Moving and selecting

  index(e) {
    const c = e.target.closest('[data-i]');
    return c ? +c.dataset.i : -1;
  }

  async move(i, quiet) {
    if (i < 0 || i >= this.total) return;
    this.at = i;
    this.reveal(i);
    this.jump();
    this.draw(true);
    const f = await this.load(i);
    if (this.at !== i || !f) return;
    this.current = f;
    this.draw(true);
    if (!quiet) this.onmove(f, i);
  }

  press(e) {
    const i = this.index(e);
    if (e.button || i < 0) return;
    if (e.target.closest('.box') || command(e)) {
      e.preventDefault();
      this.el.focus({ preventScroll: true });
      this.toggle(i);
      this.anchor = i;
      if (!e.target.closest('.box')) this.move(i);
      return;
    }
    if (e.shiftKey) {
      e.preventDefault();
      this.el.focus({ preventScroll: true });
      this.stretch(i);
      this.move(i);
      return;
    }
    this.anchor = i;
    this.range = null;
    this.move(i);
  }

  key(e) {
    const c = this.columns;
    const page = Math.max(1, Math.floor(this.high / this.line)) * c;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -c, ArrowDown: c, PageUp: -page, PageDown: page, Home: -Infinity, End: Infinity };
    if (e.key in steps) {
      e.preventDefault();
      if (!this.total) return;
      let to = Math.max(0, Math.min(this.at + steps[e.key], this.total - 1));
      if (this.at < 0) to = e.key === 'End' ? this.total - 1 : 0;
      // The last row can be short. Up and down stay in their column.
      else if (Math.abs(steps[e.key]) === c && c > 1 && (this.at + steps[e.key] < 0)) to = this.at;
      if (e.shiftKey) {
        if (this.anchor < 0) this.anchor = Math.max(0, this.at);
        this.stretch(to);
      } else { this.anchor = to; this.range = null; }
      this.move(to);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (this.at >= 0) this.onopen(this.at);
    } else if (e.key === 'Enter' || e.key === 'x') {
      if (this.at >= 0) this.toggle(this.at);
    } else if (command(e) && e.key === 'a') {
      e.preventDefault();
      this.pickAll(true);
    } else return;
    e.stopPropagation();
  }

  async toggle(i) {
    const f = await this.load(i);
    if (f) this.pick([i, i + 1], !f.picked);
  }

  /** Selects from the anchor to a place, and lets go what the last stretch had beyond it. */
  stretch(i) {
    const a = this.anchor < 0 ? 0 : this.anchor;
    const now = [Math.min(a, i), Math.max(a, i) + 1];
    if (this.range) {
      if (this.range[0] < now[0]) this.pick([this.range[0], now[0]], false);
      if (this.range[1] > now[1]) this.pick([now[1], this.range[1]], false);
    }
    this.pick(now, true);
    this.range = now;
  }

  /** Selects a stretch of the list, or takes it out. The marks show at once. */
  async pick([a, b], on) {
    const ids = [];
    for (let i = a; i < b; i++) {
      const f = this.file(i);
      if (f) { f.picked = on; ids.push(f.id); }
    }
    this.draw(true);
    // Ids say what the person saw, even if the list has changed since. A long stretch is sent as places.
    const whole = ids.length === b - a;
    await this.send(whole ? { ids, on } : { from: a, to: b, on });
  }

  async pickAll(on) {
    for (const p of this.pages.values()) for (const f of p || []) f.picked = on;
    this.draw(true);
    await this.send({ on });
  }

  async clear() {
    for (const p of this.pages.values()) for (const f of p || []) f.picked = false;
    this.range = null;
    this.draw(true);
    await this.send({ none: true });
  }

  /** Changes go one after the other, so that the last one wins. */
  send(body) {
    this.sent = (this.sent || Promise.resolve()).then(async () => {
      const now = await post(`pick?${this.params()}`, body);
      this.onpick(now);
      say(`${now.picked} selected`);
    }).catch(() => {});
    return this.sent;
  }
}

export function clock(s) {
  const m = Math.floor(s / 60);
  return `${m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
