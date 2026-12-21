// The pane on the right: a large view of one file, and what is known about it.
import { box, count, get, h, health, icon, ORIGIN, size, tool, typeset, when } from './core.js';
import { camera } from './exif.js';
import { clock } from './list.js';
import { bytes, view } from './viewer.js';

const HOW = {
  deleted: 'Its record in the file system is still there',
  lost: 'Its record was found outside the file system',
  carved: 'By its content. The name and folder are lost.',
  live: 'It isn’t deleted',
};

export class Inspector {
  constructor(list) {
    this.list = list;
    this.mode = 'view';
    this.el = h('aside', { id: 'inspector', 'aria-label': 'File' });
    this.show(null);
  }

  /** Shows a file of the list, or that none is chosen. */
  show(file) {
    this.stop?.();
    this.stop = null;
    this.file = file;
    if (!file) {
      this.el.replaceChildren(h('div', { class: 'empty grow' }, icon('image'), h('h2', null, 'No file chosen'), h('p', null, 'Choose a file to see what is in it. Press Space to see it in the whole window.')));
      return;
    }
    // Holding an arrow key passes many files. Only the one where it stops is loaded.
    clearTimeout(this.wait);
    const quick = Date.now() - (this.since || 0) < 140;
    this.since = Date.now();
    this.wait = setTimeout(() => this.load(file), quick ? 140 : 0);
  }

  async load(file) {
    const d = await get(`file?id=${file.id}&scan=${file.scan}`).catch(() => null);
    if (!d || this.file !== file) return;
    this.details = d;
    const extra = h('dl', { class: 'facts' });
    const learn = (name, value) => {
      const old = [...extra.querySelectorAll('dt')].find(t => t.textContent === name);
      if (old) old.nextSibling.textContent = value;
      else extra.append(h('dt', null, name), h('dd', null, value));
    };
    const on = {
      shape: (w, t, small) => { if (w) learn(small ? 'Preview' : 'Dimensions', `${count(w)} × ${count(t)}`); },
      length: s => { if (Number.isFinite(s)) learn('Length', clock(s)); },
      exif: x => { for (const [k, v] of camera(x)) learn(k, v); },
      lines: n => learn('Lines', count(n)),
      inside: n => learn('Inside', `${count(n)} ${n === 1 ? 'entry' : 'entries'}`),
    };
    const look = h('div', { class: 'look' });
    const fill = () => {
      this.stop?.();
      const e = this.mode === 'bytes' ? bytes(file, 8) : view(file, d.show, on);
      this.stop = e.stop;
      look.replaceChildren(e);
      for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.mode === 'bytes') === (this.mode === 'bytes')));
    };
    if (d.show === 'bytes') this.mode = 'bytes';
    else if (this.auto) this.mode = 'view';
    this.auto = d.show === 'bytes';
    const tab = (mode, name) => {
      const b = h('button', { type: 'button', onclick: () => { this.mode = mode; this.auto = false; fill(); } }, name);
      b.dataset.mode = mode;
      return b;
    };
    const tabs = h('div', { class: 'switch', role: 'group', 'aria-label': 'Show' },
      d.show !== 'bytes' && tab('view', { text: 'Text', zip: 'Contents' }[d.show] || 'Preview'), tab('bytes', 'Bytes'));
    look.addEventListener('click', e => { if (e.target.closest('.photo')) this.list.onopen(this.list.at); });
    this.check = box('checkbox', { checked: file.picked, onchange: () => this.list.toggle(this.list.at) });
    const at = d.runs[0]?.[0];
    this.el.replaceChildren(look,
      h('div', { class: 'under' }, tabs, h('div', { class: 'grow' }), h('label', { class: 'also' }, this.check, 'Select'), tool('expand', 'See it in the whole window (Space)', { onclick: () => this.list.onopen(this.list.at) })),
      h('div', { class: 'about' },
        h('h2', null, file.name),
        h('div', { class: 'why' }, health(file), h('p', null, typeset(d.why))),
        h('dl', { class: 'facts' },
          h('dt', null, 'Size'), h('dd', null, size(file.size), file.size > 999 && h('span', { class: 'muted' }, `  ${count(file.size)} bytes`)),
          file.origin !== 'carved' && [h('dt', null, 'Folder'), h('dd', null, [d.volume, file.path].filter(Boolean).join('/'))],
          file.modified !== 0 && [h('dt', null, 'Changed'), h('dd', null, when(file.modified, file.fs))],
          d.created !== 0 && d.created !== file.modified && [h('dt', null, 'Created'), h('dd', null, when(d.created, file.fs))]),
        extra,
        h('dl', { class: 'facts' },
          h('dt', null, ORIGIN[file.origin]), h('dd', null, HOW[file.origin]),
          h('dt', null, 'File system'), h('dd', null, file.fs === 'Raw' ? 'Not known' : file.fs),
          at !== undefined && [h('dt', null, 'Starts at'), h('dd', { title: `Byte ${at} of the source` }, `${size(at)} into the source`)],
          h('dt', null, 'Fragments'), h('dd', null, count(d.fragments)))));
    fill();
  }

  /** Follows a change of the selection. */
  mark() {
    if (this.check && this.file) this.check.firstChild.checked = !!this.file.picked;
  }
}
