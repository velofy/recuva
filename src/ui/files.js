// Looking through this computer's folders: a browser can't give a program a path.
import { arrows, button, dialog, get, h, icon, post, size, tool } from './core.js';

const IMAGE = /\.(img|dd|raw|iso|bin|image|cdr|00[01])$/i;
const PLACE = { Home: 'home', Desktop: 'desktop', Downloads: 'download', Documents: 'document' };

/**
 * A list of places and of the folders in the one that is open. `onopen` gets each folder that
 * is opened. With `onfile`, files are listed too, and it gets the one that is chosen.
 */
export function browser({ onopen, onfile, ondone }) {
  let here = null;
  const side = h('nav', { class: 'places', 'aria-label': 'Places', onkeydown: e => arrows(e, 'button') });
  const path = h('div', { class: 'path grow' });
  const list = h('div', { class: 'folders', onkeydown: e => arrows(e, 'button') });
  const up = tool('up', 'Up one folder', { onclick: () => go(here.parent) });
  const make = !onfile && button('New folder', { class: 'plain', onclick: create }, 'plus');
  const root = h('div', { class: 'browser' }, side, h('div', { class: 'inside' }, h('div', { class: 'head' }, up, path, make), list));

  function draw(focus) {
    up.disabled = !here.parent;
    path.replaceChildren(h('span', { class: 'cut', title: here.path }, here.path));
    for (const b of side.children) b.setAttribute('aria-current', String(b.dataset.path === here.path));
    const rows = here.folders.map(f => h('button', { type: 'button', onclick: () => go(f.path) }, icon('folder'), h('span', { class: 'grow cut' }, f.name), icon('right')));
    if (onfile) {
      for (const f of here.files) {
        rows.push(h('button', {
          type: 'button', class: IMAGE.test(f.name) ? '' : 'unlikely',
          onclick() {
            for (const x of list.children) x.removeAttribute('aria-pressed');
            this.setAttribute('aria-pressed', 'true');
            onfile(f);
          },
          ondblclick: () => ondone?.(),
        }, icon('image-file'), h('span', { class: 'grow cut' }, f.name), h('span', { class: 'num muted' }, size(f.size))));
      }
    }
    list.replaceChildren(...(rows.length ? rows : [h('p', { class: 'none muted' }, onfile ? 'This folder is empty.' : 'There are no folders in this one.')]));
    list.scrollTop = 0;
    if (focus) (list.querySelector('button') || up).focus();
  }

  async function go(to, focus = true) {
    try {
      here = await get(`folder?${new URLSearchParams({ path: to || '', files: onfile ? 1 : 0 })}`);
    } catch (e) {
      list.replaceChildren(h('p', { class: 'none', role: 'alert' }, e.message));
      return;
    }
    draw(focus);
    onopen?.(here);
  }

  function create() {
    if (list.querySelector('input')) return;
    const name = h('input', { type: 'text', 'aria-label': 'Name of the new folder', placeholder: 'Name of the new folder' });
    const row = h('form', {
      class: 'new',
      async onsubmit(e) {
        e.preventDefault();
        try {
          here = await post('folder', { path: here.path, name: name.value });
          draw(true);
          onopen?.(here);
        } catch (e) {
          row.querySelector('p')?.remove();
          row.append(h('p', { role: 'alert' }, e.message));
        }
      },
      onkeydown(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); row.remove(); make.focus(); } },
    }, icon('folder'), name, h('button', { type: 'submit' }, 'Make'));
    list.prepend(row);
    name.focus();
  }

  root.go = go;
  const add = all => {
    side.append(...all.map(p => h('button', { type: 'button', 'data-path': p.path, title: p.path, 'aria-current': String(here?.path === p.path), onclick: () => go(p.path) },
      icon(p.disk ? 'volume' : PLACE[p.name] || 'folder'),
      h('span', { class: 'grow cut' }, p.name),
      p.blocked && icon('lock', 'On the disk that you are recovering from'))));
    return all;
  };
  // The disks can take a second to list.
  root.ready = get('places').then(add);
  root.ready.then(() => get('places?disks=1')).then(add);
  return root;
}

/** Asks for a file of this computer. Gives null if the person changes their mind. */
export function pick() {
  return new Promise(done => {
    let file = null;
    const open = button('Open', { class: 'primary', disabled: true, onclick: () => finish(file) });
    const list = browser({
      onopen() { file = null; open.disabled = true; },
      onfile(f) { file = f; open.disabled = false; },
      ondone: () => finish(file),
    });
    const d = dialog('Open a disk image', 'wide',
      h('header', null, h('h2', { class: 'grow' }, 'Open a disk image'), tool('close', 'Close', { onclick: () => d.close() })),
      list,
      h('footer', null, h('p', { class: 'grow muted' }, 'A plain copy of a disk, such as .img, .dd, .raw or .iso.'), button('Cancel', { onclick: () => d.close() }), open));
    d.addEventListener('close', () => done(null));
    const finish = f => { done(f); d.close(); };
    list.go('');
  });
}
