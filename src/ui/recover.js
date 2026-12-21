// Copying the selected files to another disk: where to, how far it is, and what came of it.
import { box, button, count, dialog, files, get, h, icon, post, size, span, tool, took } from './core.js';
import { browser } from './files.js';
import { state } from './shell.js';

const MANAGER = { macos: 'Show in Finder', windows: 'Show in Explorer' };

/** Asks for a folder and copies the selected files there. */
export function recover(status) {
  let here = null;
  const bytes = status.pickedBytes;
  const name = h('input', { type: 'text', value: `Recovered from ${status.name.replace(/[/\\:*?"<>|]/g, ' ').trim()}`, 'aria-label': 'Name of the new folder', oninput: draw });
  const own = box('checkbox', { checked: true, onchange: draw });
  const line = h('div', { class: 'room' });
  const go = button('Recover', { class: 'primary', disabled: true, onclick: begin });
  const list = browser({ onopen(f) { here = f; draw(); } });
  const d = dialog('Recover files', 'wide recover',
    h('header', null, h('div', { class: 'grow' }, h('h2', null, `Where should ${files(status.picked)} go?`), h('p', { class: 'muted' }, `${size(bytes)}. Choose a folder on another disk.`)), tool('close', 'Close', { onclick: () => d.close() })),
    list,
    line,
    h('footer', null, h('label', { class: 'also' }, own, h('span', null, 'In a new folder')), name, h('div', { class: 'grow' }), button('Cancel', { onclick: () => d.close() }), go));

  function draw() {
    name.disabled = !own.firstChild.checked;
    if (!here) return;
    const full = here.free !== undefined && here.free < bytes;
    go.disabled = here.blocked || full || (!name.disabled && !name.value.trim());
    line.className = `room${here.blocked || full ? ' alarm' : ''}`;
    line.replaceChildren(...(here.blocked
      ? [icon('warn'), h('p', null, h('b', null, 'This folder is on the disk that you are recovering from. '), 'Writing there can destroy the files that you want back. Choose another disk.')]
      : full
        ? [icon('warn'), h('p', null, h('b', null, 'These files don’t fit here. '), `They need ${size(bytes)}, and this disk has ${size(here.free)} free.`)]
        : [icon('volume'), h('p', null, here.free === undefined ? 'This system doesn’t say how much space is free.' : `${size(here.free)} free of ${size(here.total)}`)]));
  }

  async function begin() {
    go.disabled = true;
    try {
      const job = await post('recover', { to: here.path, name: own.firstChild.checked ? name.value : '' });
      d.close();
      follow(job);
    } catch (e) {
      line.className = 'room alarm';
      line.replaceChildren(icon('warn'), h('p', { role: 'alert' }, e.message));
      go.disabled = false;
    }
  }
  // The person's own Desktop is where people look first.
  list.ready.then(all => list.go((all.find(p => p.name === 'Desktop') || all[0]).path, false));
}

/** Shows a recovery until it has ended, and then what came of it. */
async function follow(job) {
  const title = h('h2', { class: 'grow' }, 'Recovering files');
  const body = h('div', { class: 'report' });
  const foot = h('footer');
  const d = dialog('Recovery', 'job', h('header', null, title), body, foot);
  let over = false;
  d.addEventListener('cancel', e => { if (!over) e.preventDefault(); });
  const bar = h('div');
  const line = h('p', { class: 'muted' });
  body.append(h('div', { class: 'track' }, bar), line, h('p', { class: 'cut muted', title: job.to }, `To ${job.to}`));
  foot.append(h('div', { class: 'grow' }), button('Stop', { onclick() { this.disabled = true; post('recover/stop'); } }, 'stop'));

  while (!job.ended) {
    const part = job.bytes ? job.bytesDone / job.bytes : job.filesDone / job.files;
    bar.style.transform = `scaleX(${part})`;
    const speed = job.bytesDone / Math.max(1, job.millis) * 1000;
    line.textContent = [`${count(job.filesDone)} of ${files(job.files)}`, `${size(job.bytesDone)} of ${size(job.bytes)}`, job.millis > 1500 && speed ? `${span((job.bytes - job.bytesDone) / speed)} left` : ''].filter(Boolean).join(' · ');
    await new Promise(r => setTimeout(r, 200));
    job = await get('recover');
  }

  over = true;
  const well = job.filesDone - job.failed;
  title.replaceChildren(job.stopped ? 'Recovery stopped' : job.failed ? `${files(well)} recovered, ${count(job.failed)} not` : `${files(well)} recovered`);
  const place = h('p', { class: 'place mono' }, job.to);
  body.replaceChildren(
    h('p', null, `${size(job.bytesDone)} in ${took(job.millis)}. They are in this folder:`), place,
    job.errors.length > 0 && h('details', null, h('summary', null, `Why ${job.failed === 1 ? 'one file is' : `${count(job.failed)} files are`} missing`), h('ul', null, job.errors.map(e => h('li', null, e)))) || '',
    h('p', { class: 'muted' }, 'Open a few of them before you use or erase the old disk. The file recuva-manifest.json lists each one, with its checksum.'));
  const copy = button('Copy path', {
    async onclick() {
      await navigator.clipboard.writeText(job.to).catch(() => {});
      this.lastChild.textContent = 'Copied';
    },
  }, 'copy');
  const done = button('Done', { class: 'primary', onclick: () => d.close() });
  foot.replaceChildren(MANAGER[state.system] ? button(MANAGER[state.system], { onclick: () => post('recover/show').catch(e => body.prepend(h('p', { role: 'alert' }, e.message))) }, 'folder') : '', copy, h('div', { class: 'grow' }), done);
  done.focus();
}
